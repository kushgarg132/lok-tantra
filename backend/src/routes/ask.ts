import { z } from "zod";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AnswerCard, AskResult, Missing, NearestLink } from "@/types/answer-card";
import { canSeeCoverage } from "@/lib/auth/guard";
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
import { declineOf, layerOf, RELATED } from "@/lib/answer/classify";
import { declaredCases } from "@/lib/answer/intents/declared-cases";
import { isRelevant } from "@/lib/answer/relevance";
import { answerIntent, isFactCard, routeByLlm, routeByPattern, routeOfCard, type Choices, type RoutedIntent } from "@/lib/answer/route-intent";
import { findByKey, findBySlug, isStale, replaceCard, saveCard, type StoredCard } from "@/lib/answer/store";
import { takeAskLlmCall } from "@/lib/answer/cap";
import { writeGap } from "@/lib/data/gap";

const cardText = (c: Omit<AnswerCard, "slug">, q: string) => {
  const b = c.block;
  const block =
    b.type === "article" ? `${b.ref} ${b.quote}`
    : b.type === "relation" ? [...b.nodes.map((n) => n.label), ...b.edges.map((e) => e.label)].join(" ")
    : b.type === "timeline" ? b.events.map((e) => `${e.date} ${e.label}`).join(" ")
    : b.type === "stat" ? `${b.value} ${b.unit} ${b.label}`
    : b.type === "holder" ? `${b.office.title} ${b.holders.map((h) => h.name).join(" ")}`
    : b.type === "record" ? `${b.title} ${b.rows.map((r) => `${r.label} ${r.value ?? ""}`).join(" ")}`
    : b.type === "table" ? `${b.title} ${b.rows.map((r) => `${r.office.title} ${r.holder?.person.name ?? ""} ${r.holder?.party ?? ""}`).join(" ")}`
    : `${b.unit} ${b.items.map((i) => `${i.label} ${i.value}`).join(" ")}`;
  return `${q}\n${c.shortAnswer}\n${c.why}\n${block}\n${c.followUps.join("\n")}`;
};

/** Neutrality scan of all card text; a block is audited. */
async function isNeutral(req: FastifyRequest, c: Omit<AnswerCard, "slug">, question: string): Promise<boolean> {
  const check = autoCheckResponse(cardText(c, question));
  if (check.safe) return true;
  await auditEvent({
    action: "ask.neutrality_block", userId: (await getSessionUser(req))?.id, ipAddress: req.ip,
    payload: { issues: check.issues.slice(0, 3), score: check.neutralityScore },
    result: "blocked", reason: "Neutrality scanner flagged answer card",
  });
  return false;
}

/**
 * Rebuilds a stale stored card in place, same key, slug and date (Story 12.7). Null when the record no longer answers it
 * (hidden, gone, unsourced): the old card is not shown. No model call: this runs on an unauthenticated GET without a
 * rate limit, so a RAG card from before 12.7 becomes the template card.
 */
async function rebuildCard(req: FastifyRequest, { key, question, asOf, card }: StoredCard): Promise<AnswerCard | null> {
  if (declineOf(question)) return null; // stored before Ask declined such questions
  const routed = routeOfCard(card);
  if (routed) {
    const built = await answerIntent(routed, question, asOf, new Date().toISOString().slice(0, 10));
    if (!built || "nearest" in built || !(await isNeutral(req, built.card, question))) return null;
    return replaceCard(key, { ...built.card, slug: card.slug }, built.entityRefs, built.builtAt);
  }
  const [chunk] = retrieveRelevantChunks(question, 5).filter((c) => isRelevant(question, c));
  const built = chunk && templateCard(question, asOf, chunk);
  if (!built || !(await isNeutral(req, built, question))) return null;
  return replaceCard(key, { ...built, slug: card.slug }, [], new Date());
}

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
    const today = new Date().toISOString().slice(0, 10);
    const asOf = req.body.on ?? today;
    if (!question) return reply.code(400).send({ error: "Invalid request" });
    // Offline fallback cards live under their own key and slug so they never shadow real answers.
    // Two people can share a name: a picked one has a card of its own.
    const hash = answerKey(req.body.pick ? `${question}#${req.body.pick}` : question, asOf);
    let offline = isOffline();
    const keyFor = (off: boolean) => (off ? "offline:" : "") + hash;
    const slugFor = (off: boolean) => (off ? "offline-" : "") + answerSlug(question, hash);

    const neutral = (c: Omit<AnswerCard, "slug">) => isNeutral(req, c, question);

    const mayRead = await canSeeCoverage(req);

    // Not Ask's to judge or forecast (Story 12.6): decided before the cache, so an older stored card is not served either.
    const decline = declineOf(question);
    if (decline) {
      const cases = decline.name && mayRead ? await declaredCases(question, decline.name, req.body.pick) : null;
      return cases ?? { status: "declined", question, reason: decline.reason, related: RELATED[decline.reason] };
    }

    /** "No sourced answer found", logged as a Gap; a failed write does not fail the answer. */
    const gap = async (nearest: NearestLink[], routed?: RoutedIntent, known?: Missing): Promise<AskResult> => {
      const missing = known ?? { office: null, layer: layerOf(question) };
      await writeGap({ question, intent: routed?.intent ?? null, slots: routed?.slots ?? {}, ...missing })
        .catch((e: Error) => req.log.error({ error: e.message }, "ask: gap not written"));
      return { status: "no_sourced_answer", question, nearest, missing };
    };

    // Structured first (Story 12.2, D23): people and offices from stored Facts, for callers who may see coverage.
    // Rebuilt on every ask, never served from the store, so a change or a hidden Fact shows at once. The text is all
    // template, so the output checker below (for generated text) does not apply.
    const factKey = `fact:${hash}`;
    const structured = asOf <= today && !Number.isNaN(Date.parse(asOf)) && mayRead;
    const answerFrom = async (routed: RoutedIntent | Choices | null): Promise<AskResult | null> => {
      if (!routed) return null;
      if ("choices" in routed) return { status: "choices", question, options: routed.choices };
      const built = await answerIntent(routed, question, asOf, today);
      if (!built) return null;
      if ("nearest" in built) return gap(built.nearest, routed, built.missing);
      if (!(await neutral(built.card))) return { status: "no_sourced_answer", question, nearest: [] };
      const card = { ...built.card, slug: `fact-${answerSlug(question, hash)}` };
      return { status: "answered", card: await replaceCard(factKey, card, built.entityRefs, built.builtAt) };
    };
    if (structured) {
      const res = await answerFrom((await routeByPattern(question, req.body.pick)) ?? routeOfCard(await findByKey(factKey)));
      if (res) return res;
    }

    const cached = await findByKey(keyFor(offline));
    if (cached) return { status: "answered", card: cached };

    if (structured && !offline && (await takeAskLlmCall("intent"))) {
      const res = await answerFrom(await routeByLlm(question));
      if (res) return res;
    }

    const chunks = retrieveRelevantChunks(question, 5).filter((c) => isRelevant(question, c));
    // Story 12.5: past the daily LLM cap (or Redis down) the card is the template one, stored as an offline card.
    if (!offline && chunks.length > 0 && !(await takeAskLlmCall("card"))) {
      offline = true;
      const offlineCached = await findByKey(keyFor(true));
      if (offlineCached) return { status: "answered", card: offlineCached };
    }
    const nearest = chunks.slice(0, 3).map((c): NearestLink => {
      const art = c.articleRefs[0];
      return { ref: art ? `Art. ${art}` : c.title, label: c.title, href: art && /^\d{1,3}[A-Z]{0,2}$/.test(art) ? `/constitution?article=${art}` : "/power-explorer" };
    });

    let generated = await generateAnswerCard(question, asOf, chunks, { offline });
    if (!generated) return gap(nearest);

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

    if (!(await neutral(generated))) return { status: "no_sourced_answer", question, nearest };

    const card = await saveCard(keyFor(offline), { ...generated, slug: slugFor(offline) });
    return { status: "answered", card };
  });

  app.get("/answers/:slug", { schema: { params: z.object({ slug: z.string().regex(/^[a-z0-9-]{3,80}$/) }) } },
    async (req, reply) => {
      const stored = await findBySlug(req.params.slug);
      // A structured card holds coverage Facts: it stays behind COVERAGE_PUBLIC as the pages do.
      const visible = stored && (!isFactCard(stored.card) || (await canSeeCoverage(req)));
      const card = !visible ? null : (await isStale(stored)) ? await rebuildCard(req, stored) : stored.card;
      return card ?? reply.code(404).send({ error: "Not found" });
    });
};
