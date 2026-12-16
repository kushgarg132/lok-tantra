import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getElectionsViewData } from "@/lib/data/elections";
import type { ElectionsView, PartyYearRow, StateResult } from "@/types/views/elections";

/** GET /views/elections: the props of frontend/src/app/elections/page.tsx. */
export const electionsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/elections", { schema: { querystring: z.object({}).strict() } }, async () => {
    const { partyResults, history, stateResults, assemblyElections } = await getElectionsViewData();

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
