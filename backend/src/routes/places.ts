import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { lookupPlaces } from "@/lib/data/name-search";
import type { PlaceLookupResult } from "@/types/people-search";

/** `q`, `limit`, `offset` of the Story 12.1 name searches (D26: q 2–100 chars, limit ≤ 100). */
export const NameQuery = {
  q: z.string().trim().min(2).max(100),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
};

/** GET /places/lookup?q=: places by name, alias (any script) or P7 code (Story 12.1). `pin=` comes with Story 12.10. */
export const placesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/places/lookup", {
    onRequest: requireCoveragePublic,
    schema: { querystring: z.object(NameQuery).strict() },
  }, async (req) => {
    const { q, limit, offset } = req.query;
    return (await lookupPlaces(q, limit, offset)) satisfies PlaceLookupResult;
  });
};
