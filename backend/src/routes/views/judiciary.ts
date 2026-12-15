import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { JudiciaryView } from "@/types/views/judiciary";

/** GET /views/judiciary: the props of frontend/src/app/judiciary/page.tsx. */
export const judiciaryView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/judiciary", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [courts, cases, writs] = await Promise.all([
      prisma.court.findMany({
        select: {
          id: true, name: true, type: true, description: true, basis: true, judges: true, powers: true,
          courtCount: true, jurisdiction: true,
          city: true, states: true, region: true, benches: true, sanctioned: true, notable: true,
        },
        orderBy: { type: "asc" },
      }),
      prisma.landmarkCase.findMany({
        select: {
          id: true, name: true, year: true, citation: true, summary: true, significance: true, impact: true,
          articlesInterpreted: { select: { id: true, number: true } },
        },
        orderBy: { year: "asc" },
      }),
      prisma.writ.findMany({ select: { id: true, name: true, meaning: true, usage: true } }),
    ]);

    return { courts, cases, writs } satisfies JudiciaryView;
  });
};
