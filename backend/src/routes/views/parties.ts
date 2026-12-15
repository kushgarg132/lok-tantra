import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { PartiesView, PartyCard } from "@/types/views/parties";

/** GET /views/parties: the props of frontend/src/app/parties/page.tsx. */
export const partiesView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/parties", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [parties, ideologySpectrum] = await Promise.all([
      prisma.politicalParty.findMany({
        select: {
          id: true, name: true, abbreviation: true, color: true, type: true, history: true,
          founded: true, president: true, ideology: true, currentSeats: true,
        },
        orderBy: { name: "asc" },
      }),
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
