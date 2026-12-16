import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import {
  getElectionSummaries, getLatestPartyResults, getPartyElectionResults, getRecentPartyResults, getStateUTs,
} from "@/lib/data/elections";

// Not paginated, as before: one row per general election (history), the national party results
// capped at 500, and the 36 states/UTs.
export const electionsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/elections", {
    schema: {
      querystring: z.object({
        type: z.enum(["current", "party-results", "history", "states"]).optional(),
        year: z.coerce.number().int().min(1952).max(2030).optional(),
      }),
    },
  }, async (req) => {
    const { type, year: targetYear } = req.query;

    if (type === "current" || type === "party-results") {
      return { data: targetYear ? await getPartyElectionResults(targetYear, "lok_sabha") : await getLatestPartyResults() };
    }

    if (type === "history") return { data: await getElectionSummaries("lok_sabha") };

    if (type === "states") return { data: await getStateUTs() };

    const [history, partyResults, states] = await Promise.all([
      getElectionSummaries("lok_sabha"),
      getRecentPartyResults(500), // cap to prevent unbounded result
      getStateUTs(),
    ]);

    return { data: { history, partyResults, states } };
  });
};
