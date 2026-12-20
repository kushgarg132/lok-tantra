import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import { searchAndAnswer } from "@/lib/search/rag-pipeline";
import { search } from "@/lib/search/retriever";
import { getESClient } from "@/lib/search/client";
import { ensureIndices, dropAndRecreate } from "@/lib/search/indices";
import { indexConstitution } from "@/lib/search/indexers/constitution.indexer";
import { indexInstitutions } from "@/lib/search/indexers/institutions.indexer";
import { indexRepresentatives } from "@/lib/search/indexers/representatives.indexer";
import { indexElections } from "@/lib/search/indexers/elections.indexer";
import { lenientJson, INVALID_JSON } from "@/lib/http/lenient-json";
import type { SearchDomain, SearchMode } from "@/lib/search/types";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { searchPeople } from "@/lib/data/name-search";
import { NameQuery } from "@/routes/places";
import type { PeopleSearchResult } from "@/types/people-search";

const ALL_DOMAINS: SearchDomain[] = ["constitution", "representative", "institution", "election"];
const VALID_DOMAINS = new Set<SearchDomain>(ALL_DOMAINS);
const VALID_MODES   = new Set<SearchMode>(["hybrid", "semantic", "lexical"]);

// Lenient like the Next route: an unknown mode falls back to hybrid, unknown domains are dropped,
// and limit is capped at 30 rather than rejected. Only non-numeric numbers are a 400 now.
const SearchQuery = z.object({
  q:        z.string().max(500).optional(),
  limit:    z.coerce.number().int().min(1).default(10),
  answer:   z.string().max(100).optional(),
  mode:     z.string().max(100).optional(),
  domains:  z.string().max(100).optional(),
  state:    z.string().max(100).optional(),
  party:    z.string().max(100).optional(),
  chamber:  z.string().max(100).optional(),
  category: z.string().max(100).optional(),
  branch:   z.string().max(100).optional(),
  year:     z.coerce.number().int().optional(),
  // Story 12.1: type=people searches Persons in Postgres (no Elasticsearch), with the strict D26 rules.
  type:     z.enum(["people"]).optional(),
  offset:   z.coerce.number().int().min(0).optional(),
}).superRefine((v, ctx) => {
  if (v.type !== "people") return;
  for (const [key, rule] of Object.entries(NameQuery)) {
    const r = rule.safeParse(v[key as keyof typeof NameQuery]);
    if (!r.success) r.error.issues.forEach((i) => ctx.addIssue({ ...i, path: [key, ...i.path] }));
  }
});

/**
 * Bearer-token guard (SEARCH_INDEX_SECRET), run before the body is parsed. Open when unset only
 * outside production; in production a missing secret closes the route.
 */
async function indexAuth(req: FastifyRequest, reply: FastifyReply) {
  const secret = process.env.SEARCH_INDEX_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return reply.code(503).send({ error: "Search indexing is not configured" });
    }
    return;
  }
  const given = Buffer.from(req.headers.authorization ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return reply.code(401).send({ error: "Unauthorized" });
  }
}

export const searchRoutes: FastifyPluginAsyncZod = async (app) => {
  // The index route read its body with `request.json().catch(() => ({}))`: a bad body means no reset.
  lenientJson(app);

  app.get("/search", { schema: { querystring: SearchQuery } }, async (req, reply) => {
    const sp = req.query;
    if (sp.type === "people") {
      // People are coverage data: hidden from non-ADMINs while COVERAGE_PUBLIC is off (Story 8.14).
      await requireCoveragePublic(req, reply);
      if (reply.sent) return reply;
      const { q, limit, offset } = z.object(NameQuery).parse({ q: sp.q, limit: sp.limit, offset: sp.offset });
      return { type: "people", ...(await searchPeople(q, limit, offset)) } satisfies PeopleSearchResult;
    }
    const q  = (sp.q ?? "").trim();
    if (!q) return { hits: [], total: 0, took: 0, query: "" };

    const limit   = Math.min(sp.limit, 30);
    const answer  = sp.answer === "true";
    const rawMode = sp.mode ?? "hybrid";
    const mode    = VALID_MODES.has(rawMode as SearchMode) ? (rawMode as SearchMode) : "hybrid";

    const rawDomains = sp.domains ?? "all";
    const domains: SearchDomain[] =
      rawDomains === "all"
        ? [...ALL_DOMAINS]
        : rawDomains
            .split(",")
            .map((d) => d.trim())
            .filter((d): d is SearchDomain => VALID_DOMAINS.has(d as SearchDomain));

    const filters = {
      state:    sp.state,
      party:    sp.party,
      chamber:  sp.chamber,
      category: sp.category,
      branch:   sp.branch,
      year:     sp.year || undefined,
    };

    try {
      if (answer) {
        const result = await searchAndAnswer(q, domains, [], limit);
        return {
          hits:   result.hits,
          total:  result.hits.length,
          took:   result.took,
          query:  q,
          domains,
          intent: result.intent,
          answer: result.answer,
        };
      }
      return await search({ q, domains, limit, mode, filters });
    } catch (err) {
      console.error("[/api/search] error:", err);
      return reply.code(500).send({ error: "Search failed", hits: [], total: 0, took: 0, query: q });
    }
  });

  app.post("/search/index", { onRequest: indexAuth }, async (req, reply) => {
    const client = getESClient();
    if (!client) {
      return reply.code(503).send({ error: "Elasticsearch not configured. Set ELASTICSEARCH_URL in environment." });
    }

    const body  = req.body === INVALID_JSON ? {} : (req.body as { reset?: unknown } | null | undefined);
    const reset = body?.reset === true;

    const t0 = Date.now();
    try {
      if (reset) await dropAndRecreate(client);
      else await ensureIndices(client);

      // Failures are isolated so one domain error doesn't kill the rest
      const [constitution, institutions, representatives, elections] = await Promise.allSettled([
        indexConstitution(client),
        indexInstitutions(client),
        indexRepresentatives(client),
        indexElections(client),
      ]);
      const settled = <T>(r: PromiseSettledResult<T>) =>
        r.status === "fulfilled" ? r.value : { indexed: 0, error: String(r.reason) };

      const summary = {
        constitution:    settled(constitution),
        institutions:    settled(institutions),
        representatives: settled(representatives),
        elections:       settled(elections),
      };
      const total = Object.values(summary).reduce(
        (sum, v) => sum + (("indexed" in v) ? (v as { indexed: number }).indexed : 0),
        0,
      );

      return { ok: true, took: Date.now() - t0, total, reset, summary };
    } catch (err) {
      console.error("[/api/search/index] fatal error:", err);
      return reply.code(500).send({ error: String(err), took: Date.now() - t0 });
    }
  });

  app.get("/search/index", async () => {
    const client = getESClient();
    if (!client) return { status: "unconfigured", elasticsearch: false };
    try {
      const health = await client.cluster.health();
      return {
        status:           "ok",
        elasticsearch:    true,
        clusterStatus:    health.status,
        voyageEmbeddings: !!process.env.VOYAGE_API_KEY,
      };
    } catch {
      return { status: "error", elasticsearch: false };
    }
  });
};
