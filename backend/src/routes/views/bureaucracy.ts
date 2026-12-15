import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { BureaucracyView } from "@/types/views/bureaucracy";

/** GET /views/bureaucracy: the props of frontend/src/app/bureaucracy/page.tsx. */
export const bureaucracyView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/bureaucracy", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [levels, services, ministryCount] = await Promise.all([
      prisma.bureaucraticLevel.findMany({
        select: { id: true, hierarchy: true, level: true, title: true, description: true },
        orderBy: [{ hierarchy: "asc" }, { level: "asc" }],
      }),
      prisma.civilService.findMany({
        select: { id: true, name: true, description: true, exam: true, cadre: true },
        orderBy: { name: "asc" },
      }),
      prisma.ministry.count(),
    ]);
    return { levels, services, ministryCount } satisfies BureaucracyView;
  });
};
