import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  politicalParty:   { findMany: vi.fn() },
  ideologyPosition: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/parties" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  prisma.politicalParty.findMany.mockResolvedValue([]);
  prisma.ideologyPosition.findMany.mockResolvedValue([]);
});

const party = {
  id: "p1", name: "Indian National Congress", abbreviation: "INC", color: "#00f", type: "National",
  history: "Founded in 1885.", founded: 1885, president: "M. Kharge", ideology: ["Centre"],
  currentSeats: { ls: 99, rs: 27 },
};
const position = { id: "i1", position: "Centre", parties: ["INC"], description: "Middle ground" };

describe("GET /api/views/parties", () => {
  it("returns the parties and the ideology spectrum", async () => {
    prisma.politicalParty.findMany.mockResolvedValue([party, { ...party, id: "p2", currentSeats: null, history: null }]);
    prisma.ideologyPosition.findMany.mockResolvedValue([position]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      parties: [party, { ...party, id: "p2", currentSeats: null, history: null }],
      ideologySpectrum: [position],
    });
  });

  it("selects only the rendered fields", async () => {
    await get();
    expect(prisma.politicalParty.findMany).toHaveBeenCalledWith({
      select: Object.fromEntries(Object.keys(party).map((k) => [k, true])),
      orderBy: { name: "asc" },
    });
    expect(prisma.ideologyPosition.findMany).toHaveBeenCalledWith({
      select: Object.fromEntries(Object.keys(position).map((k) => [k, true])),
      orderBy: { order: "asc" },
    });
  });

  it("answers empty lists for an empty DB", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ parties: [], ideologySpectrum: [] });
  });

  it("answers the 500 envelope when the DB fails", async () => {
    prisma.politicalParty.findMany.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
