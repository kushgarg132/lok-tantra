import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getPartiesForView } from "@/lib/data/parties";
import type { PartiesView, PartyCard } from "@/types/views/parties";

/** GET /views/parties: the props of frontend/src/app/parties/page.tsx. */
export const partiesView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/parties", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [parties, ideologySpectrum] = await Promise.all([
      getPartiesForView(),
      prisma.ideologyPosition.findMany({
        select: { id: true, position: true, parties: true, description: true },
        orderBy: { order: "asc" },
      }),
    ]);

    return {
      parties: parties.map((p) => ({ ...p, currentSeats: p.currentSeats as PartyCard["currentSeats"] })),
      ideologySpectrum,
    } satisfies PartiesView;
  });
};
