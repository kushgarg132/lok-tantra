import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  partyElectionResult: { findMany: vi.fn() },
  electionSummary:     { findFirst: vi.fn(), findMany: vi.fn() },
  stateUT:             { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/elections", () => {
  it("returns history, party results and states by default", async () => {
    prisma.electionSummary.findMany.mockResolvedValue([{ year: 2019 }]);
    prisma.partyElectionResult.findMany.mockResolvedValue([{ party: "BJP", seats: 303 }]);
    prisma.stateUT.findMany.mockResolvedValue([{ name: "UP" }]);
    const res = await get("/api/elections");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      data: { history: [{ year: 2019 }], partyResults: [{ party: "BJP", seats: 303 }], states: [{ name: "UP" }] },
    });
    expect(prisma.partyElectionResult.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500 }));
  });

  it("type=current uses the latest Lok Sabha year", async () => {
    prisma.electionSummary.findFirst.mockResolvedValue({ year: 2024 });
    prisma.partyElectionResult.findMany.mockResolvedValue([{ seats: 240 }]);
    const res = await get("/api/elections?type=current");
    expect(res.json()).toEqual({ data: [{ seats: 240 }] });
    expect(prisma.partyElectionResult.findMany).toHaveBeenCalledWith({
      where: { year: 2024, type: "lok_sabha" }, orderBy: { seats: "desc" },
    });
  });

  it("type=party-results with year queries that year; no elections gives []", async () => {
    prisma.partyElectionResult.findMany.mockResolvedValue([]);
    await get("/api/elections?type=party-results&year=2014");
    expect(prisma.partyElectionResult.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { year: 2014, type: "lok_sabha" } }));
    prisma.electionSummary.findFirst.mockResolvedValue(null);
    expect((await get("/api/elections?type=current")).json()).toEqual({ data: [] });
  });

  it("type=history and type=states return a data list", async () => {
    prisma.electionSummary.findMany.mockResolvedValue([{ year: 1952 }]);
    prisma.stateUT.findMany.mockResolvedValue([{ name: "Goa" }]);
    expect((await get("/api/elections?type=history")).json()).toEqual({ data: [{ year: 1952 }] });
    expect((await get("/api/elections?type=states")).json()).toEqual({ data: [{ name: "Goa" }] });
  });

  it.each(["type=nope", "year=1900", "year=abc"])("rejects %s with 400", async (q) => {
    const res = await get(`/api/elections?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });

  it("hides DB errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.electionSummary.findMany.mockRejectedValue(new Error("db down"));
    const res = await get("/api/elections?type=history");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
