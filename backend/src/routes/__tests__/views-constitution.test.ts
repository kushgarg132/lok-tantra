import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const hidden = vi.hoisted(() => ({ rows: [] as unknown[] }));
const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => hidden.rows },
  constitutionPart: { findMany: vi.fn() },
  constitutionArticle: { findMany: vi.fn(), findUnique: vi.fn() },
  amendment: { findMany: vi.fn() },
  landmarkCase: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (path = "/parts") => app.inject({ method: "GET", url: `/api/views/constitution${path}` });
const art = (number: string, isRepealed = false) => ({ number, title: `T${number}`, isRepealed });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  hidden.rows = [];
  prisma.constitutionPart.findMany.mockResolvedValue([]);
  prisma.constitutionArticle.findMany.mockResolvedValue([]);
  prisma.amendment.findMany.mockResolvedValue([]);
  prisma.landmarkCase.findMany.mockResolvedValue([]);
});

describe("GET /api/views/constitution/parts", () => {
  it("lists the Parts and Articles in the order of the Constitution, without any text", async () => {
    prisma.constitutionPart.findMany.mockResolvedValue([
      { number: 3, name: "Fundamental Rights", constitutionArticles: [art("22"), art("21A"), art("31", true), art("21")] },
      { number: 4.1, name: "Fundamental Duties", constitutionArticles: [art("51A")] },
      { number: 8, name: "Union Territories", constitutionArticles: [art("239B"), art("239AA"), art("239"), art("239A")] },
      { number: 9.2, name: "Co-operative Societies", constitutionArticles: [] },
    ]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    const { parts } = res.json();
    expect(parts.map((p: { number: string }) => p.number)).toEqual(["III", "IVA", "VIII"]);
    expect(parts[0].articles.map((a: { number: string }) => a.number)).toEqual(["21", "21A", "22", "31"]);
    expect(parts[2].articles.map((a: { number: string }) => a.number)).toEqual(["239", "239A", "239AA", "239B"]);
    expect(parts[0].articles[3]).toEqual({ number: "31", title: "T31", repealed: true });
    expect(prisma.constitutionPart.findMany.mock.calls[0][0].select.constitutionArticles.select).not.toHaveProperty("text");
  });

  it("gives the notes on amendments and cases with their Articles", async () => {
    prisma.amendment.findMany.mockResolvedValue([{ number: 42, year: 1976, description: "d", articlesAffected: [{ number: "368" }, { number: "51A" }] }]);
    prisma.landmarkCase.findMany.mockResolvedValue([{ id: "k", name: "Kesavananda", citation: "c", year: 1973, summary: "s", significance: "x", impact: null, articlesInterpreted: [{ id: "1", number: "368" }] }]);
    expect((await get()).json()).toEqual({
      parts: [],
      amendments: [{ number: 42, year: 1976, description: "d", articles: ["51A", "368"] }],
      cases: [{ id: "k", name: "Kesavananda", citation: "c", year: 1973, summary: "s", articles: ["368"] }],
    });
  });

  it("hides DB errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.amendment.findMany.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/views/constitution/article/:number", () => {
  const row = {
    number: "21A", title: "Right to education", text: "The State shall", explanation: null, isRepealed: false, relatedArticles: ["45", "21"],
    amendments: [{ number: 86, year: 2002, description: "d" }],
    cases: [{ id: "a", name: "A", year: 1990, citation: null, summary: "s" }, { id: "b", name: "B", year: 1991, citation: null, summary: "s" }],
  };

  it("answers one Article with its text, notes and related Articles; a hidden case is left out", async () => {
    hidden.rows = [{ entityType: "LandmarkCase", entityId: "a", field: "*" }];
    prisma.constitutionArticle.findUnique.mockResolvedValue(row);
    prisma.constitutionArticle.findMany.mockResolvedValue([{ number: "45", title: "T45" }, { number: "21", title: "T21" }]);
    const res = await get("/article/21A");
    expect(res.json()).toEqual({
      number: "21A", title: "Right to education", text: "The State shall", explanation: null, repealed: false,
      amendments: row.amendments, cases: [row.cases[1]], related: [{ number: "21", title: "T21" }, { number: "45", title: "T45" }],
    });
  });

  it("answers 404 for an Article there is not, and 400 for what is no number", async () => {
    prisma.constitutionArticle.findUnique.mockResolvedValue(null);
    expect((await get("/article/999")).statusCode).toBe(404);
    expect((await get("/article/21a")).statusCode).toBe(400);
  });
});
