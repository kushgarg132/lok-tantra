import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { PowerStructureView } from "@/types/views/power-structure";

/** GET /views/power-structure — the props of frontend/src/app/power-structure/page.tsx. */
export const powerStructureView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/power-structure", { schema: { querystring: z.object({}).strict() } }, async () => {
    const institutions = await prisma.institution.findMany({
      select: {
        slug: true, name: true, type: true, level: true, branch: true, powers: true,
        constitutionalBasis: true, appointedBy: true, removableBy: true, reportsTo: true,
        parent: { select: { slug: true } },
        children: { select: { slug: true } },
      },
      orderBy: { name: "asc" },
    });
    return {
      nodes: institutions.map((inst) => ({
        id: inst.slug,
        name: inst.name,
        type: inst.type,
        level: inst.level,
        branch: inst.branch,
        parent: inst.parent?.slug ?? null,
        children: inst.children.map((c) => c.slug),
        powers: inst.powers,
        constitutionalArticle: inst.constitutionalBasis,
        appointedBy: inst.appointedBy,
        removableBy: inst.removableBy,
        reportsTo: inst.reportsTo,
      })),
    } satisfies PowerStructureView;
  });
};
