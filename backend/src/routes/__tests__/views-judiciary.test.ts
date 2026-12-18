import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  court:        { findMany: vi.fn() },
  landmarkCase: { findMany: vi.fn() },
  writ:         { findMany: vi.fn() },
  dataProvenance: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/judiciary" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  prisma.court.findMany.mockResolvedValue([]);
  prisma.landmarkCase.findMany.mockResolvedValue([]);
  prisma.writ.findMany.mockResolvedValue([]);
  prisma.dataProvenance.findMany.mockResolvedValue([]);
});

const court = {
  id: "sc", name: "Supreme Court of India", type: "supreme", description: "Apex court", basis: "Art. 124",
  judges: "34", powers: ["Original"], courtCount: "1", jurisdiction: "India",
  city: null, states: [], region: null, benches: [], sanctioned: 34, notable: null,
};
const kase = {
  id: "kes", name: "Kesavananda Bharati", year: 1973, citation: null, summary: "sum", significance: "sig",
  impact: "imp", articlesInterpreted: [{ id: "a368", number: "368" }],
};
const writ = { id: "w1", name: "Habeas Corpus", meaning: "have the body", usage: "illegal detention" };

describe("GET /api/views/judiciary", () => {
  it("returns courts, cases and writs", async () => {
    prisma.court.findMany.mockResolvedValue([court]);
    prisma.landmarkCase.findMany.mockResolvedValue([kase]);
    prisma.writ.findMany.mockResolvedValue([writ]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ courts: [court], cases: [{ ...kase, source: null }], writs: [writ] });
  });

  it("selects only the rendered fields", async () => {
    await get();
    const courtCall = prisma.court.findMany.mock.calls[0][0];
    expect(courtCall.orderBy).toEqual({ type: "asc" });
    for (const unused of ["courtChildren", "logoUrl", "stateCode", "createdAt"]) {
      expect(courtCall.select).not.toHaveProperty(unused);
    }
    const caseCall = prisma.landmarkCase.findMany.mock.calls[0][0];
    expect(caseCall.select).not.toHaveProperty("court");
    expect(caseCall.select.articlesInterpreted).toEqual({ select: { id: true, number: true } });
    expect(prisma.writ.findMany).toHaveBeenCalledWith({ select: { id: true, name: true, meaning: true, usage: true } });
  });

  it("adds each case's source link and last-updated date from its latest DataProvenance row (Story 5.11)", async () => {
    prisma.landmarkCase.findMany.mockResolvedValue([kase, { ...kase, id: "new" }]);
    prisma.dataProvenance.findMany.mockResolvedValue([ // newest first, as ordered
      { entityId: "new", fetchedAt: new Date("2026-12-18T06:20:00Z"), rawData: { sourceUrl: "https://api.sci.gov.in/j.pdf", proposalId: "p2" } },
      { entityId: "new", fetchedAt: new Date("2026-12-01T06:20:00Z"), rawData: { sourceUrl: "https://api.sci.gov.in/old.pdf" } },
      { entityId: "kes", fetchedAt: new Date("2026-12-01T06:20:00Z"), rawData: { sourceUrl: "javascript:alert(1)" } },
    ]);
    const { cases } = (await get()).json();
    expect(cases.map((c: { source: unknown }) => c.source)).toEqual([null, { url: "https://api.sci.gov.in/j.pdf", updatedAt: "2026-12-18T06:20:00.000Z" }]);
    expect(prisma.dataProvenance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { entityType: "case", entityId: { in: ["kes", "new"] } }, orderBy: { fetchedAt: "desc" } }));
  });

  it("an empty DB gives empty lists", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ courts: [], cases: [], writs: [] });
  });

  it("hides DB errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.court.findMany.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
