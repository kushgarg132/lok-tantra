import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

const VALID_CATEGORIES = [
  "constitution", "elections", "legislation", "judiciary",
  "foreign_policy", "emergency", "governance", "independence",
] as const;

// The event description is one or two sentences, so the list keeps it; it drops relatedData (JSON) and createdAt.
const listSelect = {
  id: true, date: true, displayDate: true, title: true, description: true, category: true, significance: true,
} as const;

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
    const where = category ? { category } : undefined;

    const [events, total] = await prisma.$transaction([
      prisma.timelineEvent.findMany({ where, select: listSelect, orderBy: { date: "asc" }, take: limit, skip: offset }),
      prisma.timelineEvent.count({ where }),
    ]);

    return { data: events, total, limit, offset };
  });
};
