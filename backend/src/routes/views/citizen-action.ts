import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { CitizenActionView } from "@/types/views/citizen-action";

/** GET /views/citizen-action: the props of frontend/src/app/citizen-action/page.tsx (the page shows steps and template). */
export const citizenActionView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/citizen-action", { schema: { querystring: z.object({}).strict() } }, async () => {
    const actions = await prisma.citizenAction.findMany({
      select: {
        id: true, slug: true, title: true, description: true, icon: true, difficulty: true,
        cost: true, timeline: true, legalBasis: true, template: true, steps: true,
      },
      orderBy: { title: "asc" },
    });
    return { actions } satisfies CitizenActionView;
  });
};
