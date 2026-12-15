import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { ElectionsView, PartyYearRow, StateResult } from "@/types/views/elections";

/** GET /views/elections: the props of frontend/src/app/elections/page.tsx. */
export const electionsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/elections", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [partyResults, history, stateResults, assemblyElections] = await Promise.all([
      prisma.partyElectionResult.findMany({
        where: { type: "lok_sabha" },
        select: { year: true, party: true, color: true, seats: true, voteShare: true },
        orderBy: [{ year: "desc" }, { seats: "desc" }],
      }),
      prisma.electionSummary.findMany({
        where: { type: "lok_sabha" },
        select: { year: true, totalSeats: true, majorWinner: true, majorSeats: true, turnout: true },
        orderBy: { year: "asc" },
      }),
      prisma.stateElectionResult.findMany({
        where: { year: 2024, type: "lok_sabha" },
        select: {
          state: true, code: true, seats: true, dominant: true, dominantColor: true, dominantSeats: true,
          alliance: true, turnout: true, ndaSeats: true, indiaSeats: true, otherSeats: true,
        },
        orderBy: { seats: "desc" },
      }),
      prisma.stateAssemblyElection.findMany({
        select: {
          state: true, year: true, totalSeats: true, winner: true, winnerColor: true,
          winnerSeats: true, runnerUp: true, runnerUpSeats: true, turnout: true,
        },
        orderBy: [{ year: "desc" }, { totalSeats: "desc" }],
      }),
    ]);

    const latestYear = history[history.length - 1]?.year ?? 2024;

    const currentResults = partyResults
      .filter((r) => r.year === latestYear)
      .map((r) => ({ party: r.party, color: r.color, seats: r.seats, voteShare: r.voteShare }));

    const electionHistory = history.map((h) => ({ ...h, turnout: h.turnout ?? 0 }));

    // Historical per-party breakdown for charts
    const partyHistory = (["INC", "BJP", "Left", "SP"] as const).reduce<Record<string, PartyYearRow[]>>((acc, p) => {
      acc[p] = partyResults
        .filter((r) => r.party === p)
        .map((r) => ({ year: r.year, seats: r.seats, voteShare: r.voteShare ?? 0 }))
        .sort((a, b) => a.year - b.year);
      return acc;
    }, {});

    const stateElectionResults = stateResults.map((s) => ({ ...s, alliance: s.alliance as StateResult["alliance"] }));

    return { latestYear, currentResults, electionHistory, partyHistory, stateElectionResults, assemblyElections } satisfies ElectionsView;
  });
};
