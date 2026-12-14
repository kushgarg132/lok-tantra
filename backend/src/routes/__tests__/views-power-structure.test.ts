import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ institution: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/power-structure" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

const row = (slug: string, parent: string | null, children: string[]) => ({
  slug, name: slug.toUpperCase(), type: "constitutional_body", level: "central", branch: "executive",
  powers: ["p1"], constitutionalBasis: "Art. 52", appointedBy: null, removableBy: "Parliament", reportsTo: null,
  parent: parent ? { slug: parent } : null, children: children.map((s) => ({ slug: s })),
});

describe("GET /api/views/power-structure", () => {
  it("maps institutions to nodes with parent and child slugs", async () => {
    prisma.institution.findMany.mockResolvedValue([row("president", null, ["pm"]), row("pm", "president", [])]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      nodes: [
        { id: "president", name: "PRESIDENT", type: "constitutional_body", level: "central", branch: "executive",
          parent: null, children: ["pm"], powers: ["p1"], constitutionalArticle: "Art. 52",
          appointedBy: null, removableBy: "Parliament", reportsTo: null },
        expect.objectContaining({ id: "pm", parent: "president", children: [] }),
      ],
    });
  });

  it("selects only rendered fields, ordered by name", async () => {
    prisma.institution.findMany.mockResolvedValue([]);
    await get();
    const args = prisma.institution.findMany.mock.calls[0][0];
    expect(args.orderBy).toEqual({ name: "asc" });
    expect(Object.keys(args.select).sort()).toEqual([
      "appointedBy", "branch", "children", "constitutionalBasis", "level", "name", "parent",
      "powers", "removableBy", "reportsTo", "slug", "type",
    ]);
    expect(args.select).not.toHaveProperty("description");
    expect(args.select.parent).toEqual({ select: { slug: true } });
    expect(args.select.children).toEqual({ select: { slug: true } });
  });

  it("answers empty nodes for an empty DB", async () => {
    prisma.institution.findMany.mockResolvedValue([]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ nodes: [] });
  });

  it("answers 500 with the error envelope when the DB fails", async () => {
    prisma.institution.findMany.mockRejectedValue(new Error("connection refused"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
