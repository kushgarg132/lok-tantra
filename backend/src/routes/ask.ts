import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AnswerCard, AskResult, NearestLink } from "@/types/answer-card";
import { getSessionUser } from "@/lib/auth/session";
import { getRateMultiplier } from "@/lib/auth/permissions";
import { retrieveRelevantChunks } from "@/lib/rag/knowledge";
import { enforceRateLimit } from "@/lib/security/rate-limiter";
import { sanitizeQuery } from "@/lib/security/sanitizer";
import { autoCheckResponse } from "@/lib/moderation/service";
import { auditEvent } from "@/lib/audit/service";
import { AskRequestSchema } from "@/lib/answer/schema";
import { answerKey, answerSlug } from "@/lib/answer/key";
import { generateAnswerCard, isOffline, templateCard } from "@/lib/answer/generate";
import { checkCard, chunkFacts } from "@/lib/answer/check";
import { findByKey, findBySlug, saveCard } from "@/lib/answer/store";
import { takeAskLlmCall } from "@/lib/answer/cap";

const cardText = (c: Omit<AnswerCard, "slug">, q: string) => {
  const b = c.block;
  const block =
    b.type === "article" ? `${b.ref} ${b.quote}`
    : b.type === "relation" ? [...b.nodes.map((n) => n.label), ...b.edges.map((e) => e.label)].join(" ")
    : b.type === "timeline" ? b.events.map((e) => `${e.date} ${e.label}`).join(" ")
    : b.type === "stat" ? `${b.value} ${b.unit} ${b.label}`
    : `${b.unit} ${b.items.map((i) => `${i.label} ${i.value}`).join(" ")}`;
  return `${q}\n${c.shortAnswer}\n${c.why}\n${block}\n${c.followUps.join("\n")}`;
};

export const askRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post("/ask", { schema: { body: AskRequestSchema } }, async (req, reply): Promise<AskResult | void> => {
    const ip = req.ip;
    const user = await getSessionUser(req);

    const rl = await enforceRateLimit(user?.id ?? ip, "ai", getRateMultiplier(user?.role));
    if (rl.blocked) {
      return reply.code(429).headers(rl.headers)
        .send({ error: "AI assistant rate limit reached. Please wait a moment." });
    }

    const question = sanitizeQuery(req.body.question, 500);
    const asOf = req.body.on ?? new Date().toISOString().slice(0, 10);
    if (!question) return reply.code(400).send({ error: "Invalid request" });
    // Offline fallback cards live under their own key and slug so they never shadow real answers.
    const hash = answerKey(question, asOf);
    let offline = isOffline();
    const keyFor = (off: boolean) => (off ? "offline:" : "") + hash;
    const slugFor = (off: boolean) => (off ? "offline-" : "") + answerSlug(question, hash);

    const cached = await findByKey(keyFor(offline));
    if (cached) return { status: "answered", card: cached };

    const chunks = retrieveRelevantChunks(question, 5);
    // Story 12.5: past the daily LLM cap (or Redis down) the card is the template one, stored as an offline card.
    if (!offline && chunks.length > 0 && !(await takeAskLlmCall("card"))) {
      offline = true;
      const offlineCached = await findByKey(keyFor(true));
      if (offlineCached) return { status: "answered", card: offlineCached };
    }
    const none = (): AskResult => ({
      status: "no_sourced_answer", question,
      nearest: chunks.slice(0, 3).map((c): NearestLink => {
        const art = c.articleRefs[0];
        return { ref: art ? `Art. ${art}` : c.title, label: c.title, href: art && /^\d{1,3}[A-Z]{0,2}$/.test(art) ? `/constitution?article=${art}` : "/power-explorer" };
      }),
    });

    let generated = await generateAnswerCard(question, asOf, chunks, { offline });
    if (!generated) return none();

    // Output checker (D23 step 4): an unsourced name, number or date ships the template card instead.
    if (!offline) {
      const checked = checkCard(generated, chunkFacts(chunks));
      if (!checked.ok) {
        const unsourced = checked.unsourced.slice(0, 10);
        req.log.warn({ unsourced }, "ask: output check failed, template card served");
        await auditEvent({
          action: "ask.output_check_fail", userId: user?.id, ipAddress: ip,
          payload: { question, unsourced }, result: "blocked", reason: "Unsourced name, number or date in card text",
        });
        generated = templateCard(question, asOf, chunks[0]);
      }
    }

    const check = autoCheckResponse(cardText(generated, question));
    if (!check.safe) {
      await auditEvent({
        action: "ask.neutrality_block", userId: user?.id, ipAddress: ip,
        payload: { issues: check.issues.slice(0, 3), score: check.neutralityScore },
        result: "blocked", reason: "Neutrality scanner flagged answer card",
      });
      return none();
    }

    const card = await saveCard(keyFor(offline), { ...generated, slug: slugFor(offline) });
    return { status: "answered", card };
  });

  app.get("/answers/:slug", { schema: { params: z.object({ slug: z.string().regex(/^[a-z0-9-]{3,80}$/) }) } },
    async (req, reply) => {
      const card = await findBySlug(req.params.slug);
      return card ?? reply.code(404).send({ error: "Not found" });
    });
};
