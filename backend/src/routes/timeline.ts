import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { listTimelineEvents } from "@/lib/data/timeline";

const VALID_CATEGORIES = [
  "constitution", "elections", "legislation", "judiciary",
  "foreign_policy", "emergency", "governance", "independence",
] as const;

export const timelineRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/timeline", {
    schema: {
      querystring: z.object({
        category: z.enum(VALID_CATEGORIES).optional(),
        limit:    z.coerce.number().int().min(1).max(100).default(100),
        offset:   z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { category, limit, offset } = req.query;
    const { rows, total } = await listTimelineEvents(category, limit, offset);
    return { data: rows, total, limit, offset };
  });
};
