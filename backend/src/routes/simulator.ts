import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

const Query = z.object({
  slug:   z.string().max(100).optional(),
  limit:  z.coerce.number().int().min(1).max(100).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const withSteps = { include: { steps: { orderBy: { order: "asc" as const } } } };

// List rows are summaries: each step only as { order, title } (the count is steps.length);
// step descriptions, outcomes, options and facts stay on the ?slug= detail.
const listSelect = {
  id: true, slug: true, name: true, description: true, category: true, difficulty: true,
  estimatedTime: true, constitutionalBasis: true,
  steps: { select: { order: true, title: true }, orderBy: { order: "asc" as const } },
} as const;

export const simulatorRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/simulator", { schema: { querystring: Query } }, async (req) => {
    const { slug, limit, offset } = req.query;

    // As before: an unknown slug answers 200 { data: null }, and an empty slug lists.
    if (slug) {
      return { data: await prisma.governanceProcess.findUnique({ where: { slug }, ...withSteps }) };
    }

    const [data, total] = await prisma.$transaction([
      prisma.governanceProcess.findMany({ select: listSelect, orderBy: { name: "asc" }, take: limit, skip: offset }),
      prisma.governanceProcess.count(),
    ]);
    return { data, total, limit, offset };
  });
};
