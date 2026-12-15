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
import { generateAnswerCard } from "@/lib/answer/generate";
import { findByKey, findBySlug, saveCard } from "@/lib/answer/store";

const cardText = (c: Omit<AnswerCard, "slug">) => {
  const b = c.block;
  const block =
    b.type === "article" ? `${b.ref} ${b.quote}`
    : b.type === "relation" ? [...b.nodes.map((n) => n.label), ...b.edges.map((e) => e.label)].join(" ")
    : b.type === "timeline" ? b.events.map((e) => `${e.date} ${e.label}`).join(" ")
    : b.type === "stat" ? `${b.value} ${b.unit} ${b.label}`
    : `${b.unit} ${b.items.map((i) => `${i.label} ${i.value}`).join(" ")}`;
  return `${c.shortAnswer}\n${c.why}\n${block}`;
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
    const key = answerKey(question, asOf);

    const cached = await findByKey(key);
    if (cached) return { status: "answered", card: cached };

    const chunks = retrieveRelevantChunks(question, 5);
    const none = (): AskResult => ({
      status: "no_sourced_answer", question,
      nearest: chunks.slice(0, 3).map((c): NearestLink => {
        const art = c.articleRefs[0];
        return { ref: art ? `Art. ${art}` : c.title, label: c.title, href: art ? `/constitution?article=${art}` : "/power" };
      }),
    });

    const generated = await generateAnswerCard(question, asOf, chunks);
    if (!generated) return none();

    const check = autoCheckResponse(cardText(generated));
    if (!check.safe) {
      await auditEvent({
        action: "ask.neutrality_block", userId: user?.id, ipAddress: ip,
        payload: { issues: check.issues.slice(0, 3), score: check.neutralityScore },
        result: "blocked", reason: "Neutrality scanner flagged answer card",
      });
      return none();
    }

    const card = await saveCard(key, { ...generated, slug: answerSlug(question, key) });
    return { status: "answered", card };
  });

  app.get("/answers/:slug", { schema: { params: z.object({ slug: z.string().regex(/^[a-z0-9-]{3,80}$/) }) } },
    async (req, reply) => {
      const card = await findBySlug(req.params.slug);
      return card ?? reply.code(404).send({ error: "Not found" });
    });
};
