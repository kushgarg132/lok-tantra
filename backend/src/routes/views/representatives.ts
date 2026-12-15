import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { RepresentativesView } from "@/types/views/representatives";

/** GET /views/representatives: the props of frontend/src/app/representatives/page.tsx. */
export const representativesView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/representatives", { schema: { querystring: z.object({}).strict() } }, async () => {
    const states = await prisma.stateUT.findMany({
      where: { assemblySeats: { gt: 0 } },
      select: { name: true },
      orderBy: { name: "asc" },
    });
    return { states: states.map((s) => s.name) } satisfies RepresentativesView;
  });
};
