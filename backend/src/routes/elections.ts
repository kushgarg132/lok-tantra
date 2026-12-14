import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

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
      let results;
      if (targetYear) {
        results = await prisma.partyElectionResult.findMany({
          where: { year: targetYear, type: "lok_sabha" },
          orderBy: { seats: "desc" },
        });
      } else {
        const latest = await prisma.electionSummary.findFirst({
          where: { type: "lok_sabha" },
          orderBy: { year: "desc" },
        });
        results = latest
          ? await prisma.partyElectionResult.findMany({
              where: { year: latest.year, type: "lok_sabha" },
              orderBy: { seats: "desc" },
            })
          : [];
      }
      return { data: results };
    }

    if (type === "history") {
      const history = await prisma.electionSummary.findMany({
        where: { type: "lok_sabha" },
        orderBy: { year: "asc" },
      });
      return { data: history };
    }

    if (type === "states") {
      const states = await prisma.stateUT.findMany({ orderBy: { lsSeats: "desc" } });
      return { data: states };
    }

    const [history, partyResults, states] = await Promise.all([
      prisma.electionSummary.findMany({ where: { type: "lok_sabha" }, orderBy: { year: "asc" } }),
      prisma.partyElectionResult.findMany({
        orderBy: [{ year: "desc" }, { seats: "desc" }],
        take: 500, // cap to prevent unbounded result
      }),
      prisma.stateUT.findMany({ orderBy: { lsSeats: "desc" } }),
    ]);

    return { data: { history, partyResults, states } };
  });
};
