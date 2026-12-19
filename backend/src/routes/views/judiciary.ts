import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getCaseSources, getCourtsForView } from "@/lib/data/judiciary";
import { getLandmarkCasesForView } from "@/lib/data/constitution";
import type { JudiciaryView } from "@/types/views/judiciary";

/** GET /views/judiciary: the props of frontend/src/app/judiciary/page.tsx. */
export const judiciaryView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/judiciary", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [courts, cases, writs] = await Promise.all([
      getCourtsForView(),
      getLandmarkCasesForView(),
      prisma.writ.findMany({ select: { id: true, name: true, meaning: true, usage: true } }),
    ]);

    const source = await getCaseSources(cases.map((c) => c.id)); // Story 5.11 (AC 6)

    return { courts, cases: cases.map((c) => ({ ...c, source: source.get(c.id) ?? null })), writs } satisfies JudiciaryView;
  });
};
