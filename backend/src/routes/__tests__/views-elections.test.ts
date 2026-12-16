import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: vi.fn(async () => []) }, // Story 8.5: nothing hidden
  partyElectionResult:   { findMany: vi.fn() },
  electionSummary:       { findMany: vi.fn() },
  stateElectionResult:   { findMany: vi.fn() },
  stateAssemblyElection: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/elections" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  for (const m of Object.values(prisma)) m.findMany.mockResolvedValue([]);
});

const assembly = {
  state: "Kerala", year: 2021, totalSeats: 140, winner: "LDF", winnerColor: "#f00",
  winnerSeats: 99, runnerUp: "UDF", runnerUpSeats: 41, turnout: 74.1,
};
const stateRow = {
  state: "Kerala", code: "KL", seats: 20, dominant: "INC", dominantColor: "#00f", dominantSeats: 14,
  alliance: "INDIA", turnout: 71.3, ndaSeats: 1, indiaSeats: 18, otherSeats: 1,
};

describe("GET /api/views/elections", () => {
  it("returns the page props with the derived fields", async () => {
    // Ordered as the queries order them: results by year desc then seats desc, history by year asc.
    prisma.partyElectionResult.findMany.mockResolvedValue([
      { year: 2024, party: "BJP", color: "#f90", seats: 240, voteShare: 36.6 },
      { year: 2024, party: "INC", color: "#00f", seats: 99, voteShare: null },
      { year: 2019, party: "BJP", color: "#f90", seats: 303, voteShare: 37.4 },
    ]);
    prisma.electionSummary.findMany.mockResolvedValue([
      { year: 2019, totalSeats: 543, majorWinner: "BJP", majorSeats: 303, turnout: 67.4 },
      { year: 2024, totalSeats: 543, majorWinner: "BJP", majorSeats: 240, turnout: null },
    ]);
    prisma.stateElectionResult.findMany.mockResolvedValue([stateRow]);
    prisma.stateAssemblyElection.findMany.mockResolvedValue([assembly]);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      latestYear: 2024,
      currentResults: [
        { party: "BJP", color: "#f90", seats: 240, voteShare: 36.6 },
        { party: "INC", color: "#00f", seats: 99, voteShare: null },
      ],
      electionHistory: [
        { year: 2019, totalSeats: 543, majorWinner: "BJP", majorSeats: 303, turnout: 67.4 },
        { year: 2024, totalSeats: 543, majorWinner: "BJP", majorSeats: 240, turnout: 0 },
      ],
      partyHistory: {
        INC: [{ year: 2024, seats: 99, voteShare: 0 }],
        BJP: [{ year: 2019, seats: 303, voteShare: 37.4 }, { year: 2024, seats: 240, voteShare: 36.6 }],
        Left: [],
        SP: [],
      },
      stateElectionResults: [stateRow],
      assemblyElections: [assembly],
    });
  });

  // `id` is selected for suppression (Story 8.5) and stripped from the response.
  it("selects only the rendered fields", async () => {
    await get();
    expect(prisma.partyElectionResult.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: "lok_sabha" },
      select: { id: true, year: true, party: true, color: true, seats: true, voteShare: true },
    }));
    expect(prisma.electionSummary.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: "lok_sabha" },
      select: { id: true, year: true, totalSeats: true, majorWinner: true, majorSeats: true, turnout: true },
    }));
    expect(prisma.stateElectionResult.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { year: 2024, type: "lok_sabha" },
      select: Object.fromEntries(["id", ...Object.keys(stateRow)].map((k) => [k, true])),
    }));
    expect(prisma.stateAssemblyElection.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: Object.fromEntries(["id", ...Object.keys(assembly)].map((k) => [k, true])),
    }));
  });

  it("answers empty values for an empty DB", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      latestYear: 2024, currentResults: [], electionHistory: [],
      partyHistory: { INC: [], BJP: [], Left: [], SP: [] },
      stateElectionResults: [], assemblyElections: [],
    });
  });

  it("answers the 500 envelope when the DB fails", async () => {
    prisma.electionSummary.findMany.mockRejectedValue(new Error("db down: secret detail"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
