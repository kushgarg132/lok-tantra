import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getCourtsForView } from "@/lib/data/judiciary";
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

    return { courts, cases, writs } satisfies JudiciaryView;
  });
};
