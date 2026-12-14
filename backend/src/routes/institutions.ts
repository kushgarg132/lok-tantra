import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getInstitutionBySlug } from "@/lib/data/institutions";

const listSelect = {
  id: true, slug: true, name: true, type: true, branch: true, level: true, description: true,
  _count: { select: { children: true } },
} as const;

export const institutionsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/institutions", {
    schema: {
      querystring: z.object({
        level:  z.string().optional(),
        branch: z.enum(["legislative", "executive", "judicial", "independent"]).optional(),
        q:      z.string().max(200).optional(),
        slug:   z.string().max(100).optional(),
        limit:  z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req, reply) => {
    const { level, branch, q: search, slug, limit, offset } = req.query;

    if (slug) {
      const institution = await getInstitutionBySlug(slug);
      if (!institution) return reply.code(404).send({ error: "Not found" });
      return { data: institution };
    }

    const where: Record<string, unknown> = {};
    if (level)  where.level  = level;
    if (branch) where.branch = branch;
    if (search) {
      where.OR = [
        { name:        { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ];
    }

    const [results, total] = await prisma.$transaction([
      prisma.institution.findMany({ where, select: listSelect, orderBy: { name: "asc" }, take: limit, skip: offset }),
      prisma.institution.count({ where }),
    ]);

    return { data: results, total, limit, offset };
  });
};
