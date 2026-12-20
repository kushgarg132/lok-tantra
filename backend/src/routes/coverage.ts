import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getCoverageSnapshot } from "@/lib/data/coverage";
import type { CoverageView } from "@/types/views/coverage";

/**
 * GET /coverage (Story 13.1, CV-FR-17): the latest daily Coverage snapshot, public. The /coverage page caches it
 * (FACT_REVALIDATE); the CDN may hold it like the other read-only Fact APIs (FACT_CACHE in next.config.mjs).
 */
export const coverageRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/coverage", { schema: { querystring: z.object({}).strict() } }, async () => (await getCoverageSnapshot()) satisfies CoverageView);
};
