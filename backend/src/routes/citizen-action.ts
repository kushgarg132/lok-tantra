import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

const Query = z.object({
  slug:   z.string().max(100).optional(),
  limit:  z.coerce.number().int().min(1).max(100).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const citizenActionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/citizen-action", { schema: { querystring: Query } }, async (req) => {
    const { slug, limit, offset } = req.query;

    // As before: an unknown slug answers 200 { data: null }, and an empty slug lists.
    if (slug) {
      return { data: await prisma.citizenAction.findUnique({ where: { slug } }) };
    }

    const [data, total] = await prisma.$transaction([
      prisma.citizenAction.findMany({ orderBy: { title: "asc" }, take: limit, skip: offset }),
      prisma.citizenAction.count(),
    ]);
    return { data, total, limit, offset };
  });
};
