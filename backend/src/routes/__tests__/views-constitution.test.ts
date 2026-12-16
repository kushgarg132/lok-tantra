import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  constitutionArticle: { findMany: vi.fn() },
  amendment:           { findMany: vi.fn() },
  landmarkCase:        { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/constitution" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  prisma.constitutionArticle.findMany.mockResolvedValue([]);
  prisma.amendment.findMany.mockResolvedValue([]);
  prisma.landmarkCase.findMany.mockResolvedValue([]);
});

describe("GET /api/views/constitution", () => {
  it("returns the page props, serialized", async () => {
    prisma.constitutionArticle.findMany.mockResolvedValue([{
      number: "21", title: "Protection of life", text: "No person shall...", explanation: null,
      category: "fundamental_rights", relatedArticles: ["14"], part: { number: 3 },
    }]);
    prisma.amendment.findMany.mockResolvedValue([
      { id: "a1", number: 1, year: 1951, description: "d1", significance: "s1", articlesAffected: [{ number: "19" }] },
      { id: "a2", number: 2, year: 1952, description: "d2", significance: "s2", articlesAffected: [] },
      { id: "a3", number: 3, year: 1954, description: "d3", significance: "s3", articlesAffected: [] },
      { id: "a12", number: 12, year: 1962, description: "d12", significance: "s12", articlesAffected: [] },
      { id: "a42", number: 42, year: 1976, description: "d42", significance: "s42", articlesAffected: [{ number: "51A" }, { number: "368" }] },
    ]);
    prisma.landmarkCase.findMany.mockResolvedValue([{
      id: "kes", name: "Kesavananda Bharati", citation: "AIR 1973 SC 1461", year: 1973,
      summary: "sum", significance: "sig", impact: null, articlesInterpreted: [{ number: "368" }],
    }]);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      articles: [{
        number: "21", title: "Protection of life", text: "No person shall...", explanation: null,
        category: "fundamental_rights", relatedArticles: ["14"], partNum: 3,
      }],
      amendments: [
        { id: "a1", number: 1, year: 1951, title: "1st Amendment", description: "d1", significance: "s1", articlesAmended: ["19"] },
        { id: "a2", number: 2, year: 1952, title: "2nd Amendment", description: "d2", significance: "s2", articlesAmended: [] },
        { id: "a3", number: 3, year: 1954, title: "3rd Amendment", description: "d3", significance: "s3", articlesAmended: [] },
        { id: "a12", number: 12, year: 1962, title: "12th Amendment", description: "d12", significance: "s12", articlesAmended: [] },
        { id: "a42", number: 42, year: 1976, title: "42nd Amendment", description: "d42", significance: "s42", articlesAmended: ["51A", "368"] },
      ],
      cases: [{
        id: "kes", name: "Kesavananda Bharati", citation: "AIR 1973 SC 1461", year: 1973,
        summary: "sum", significance: "sig", impact: null, articlesInterpreted: ["368"],
      }],
    });
  });

  it("selects only the rendered fields", async () => {
    await get();
    const art = prisma.constitutionArticle.findMany.mock.calls[0][0];
    expect(art.orderBy).toEqual({ number: "asc" });
    expect(Object.keys(art.select).sort()).toEqual(
      ["category", "explanation", "number", "part", "relatedArticles", "text", "title"]);
    const am = prisma.amendment.findMany.mock.calls[0][0];
    expect(am.select).not.toHaveProperty("fullText");
    expect(am.select.articlesAffected).toEqual({ select: { number: true } });
    const cs = prisma.landmarkCase.findMany.mock.calls[0][0];
    expect(cs.select).not.toHaveProperty("court");
    expect(cs.orderBy).toEqual({ year: "asc" });
  });

  it("an empty DB gives empty lists", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ articles: [], amendments: [], cases: [] });
  });

  it("hides DB errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.amendment.findMany.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
