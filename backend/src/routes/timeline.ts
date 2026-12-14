import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

const VALID_CATEGORIES = [
  "constitution", "elections", "legislation", "judiciary",
  "foreign_policy", "emergency", "governance", "independence",
] as const;

export const timelineRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/timeline", {
    schema: {
      querystring: z.object({
        category: z.enum(VALID_CATEGORIES).optional(),
        // default 200, max 500 (not the usual 100): kept from the Next route for contract parity.
        limit:    z.coerce.number().int().min(1).max(500).default(200),
        offset:   z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { category, limit, offset } = req.query;
    const where = category ? { category } : undefined;

    const [events, total] = await prisma.$transaction([
      prisma.timelineEvent.findMany({ where, orderBy: { date: "asc" }, take: limit, skip: offset }),
      prisma.timelineEvent.count({ where }),
    ]);

    return { data: events, total, limit, offset };
  });
};
