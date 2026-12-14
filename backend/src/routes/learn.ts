import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

export const learnRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/learn", {
    schema: {
      querystring: z.object({
        slug:   z.string().max(100).optional(),
        limit:  z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { slug, limit, offset } = req.query;

    if (slug) {
      // An unknown slug answers { data: null } with 200, as the Next route did.
      const path = await prisma.learningPath.findUnique({
        where:   { slug },
        include: { modules: { orderBy: { order: "asc" } } },
      });
      return { data: path };
    }

    // List view: omit heavy module content, only return metadata for each path
    const [paths, total] = await prisma.$transaction([
      prisma.learningPath.findMany({
        select: {
          id: true, slug: true, title: true, description: true,
          level: true, estimatedHours: true, color: true, prerequisites: true,
          modules: {
            select: { id: true, title: true, type: true, estimatedMinutes: true, order: true },
            orderBy: { order: "asc" },
          },
        },
        orderBy: { estimatedHours: "asc" },
        take:    limit,
        skip:    offset,
      }),
      prisma.learningPath.count(),
    ]);

    return { data: paths, total, limit, offset };
  });
};
