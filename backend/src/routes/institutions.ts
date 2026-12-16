import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getInstitutionBySlug, listInstitutions } from "@/lib/data/institutions";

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

    const { rows, total } = await listInstitutions(where, limit, offset);
    return { data: rows, total, limit, offset };
  });
};
