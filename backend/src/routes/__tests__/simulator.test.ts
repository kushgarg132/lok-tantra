import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    governanceProcess: { findUnique: m.findUnique, findMany: m.findMany, count: m.count },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  },
}));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });
const steps = { include: { steps: { orderBy: { order: "asc" } } } };

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/simulator", () => {
  it("lists process summaries with step titles only, paginated", async () => {
    const rows = [{ slug: "bill-passing", steps: [{ order: 1, title: "Drafting" }] }];
    m.findMany.mockResolvedValue(rows);
    m.count.mockResolvedValue(3);
    const res = await get("/api/simulator");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: rows, total: 3, limit: 100, offset: 0 });
    expect(m.findMany).toHaveBeenCalledWith({ select: expect.any(Object), orderBy: { name: "asc" }, take: 100, skip: 0 });
    const { select } = m.findMany.mock.calls[0][0];
    expect(select.steps).toEqual({ select: { order: true, title: true }, orderBy: { order: "asc" } });
    expect(Object.keys(select).sort()).toEqual(
      ["category", "constitutionalBasis", "description", "difficulty", "estimatedTime", "id", "name", "slug", "steps"],
    );
  });

  it("honours limit and offset", async () => {
    m.findMany.mockResolvedValue([]);
    m.count.mockResolvedValue(3);
    const res = await get("/api/simulator?limit=2&offset=2");
    expect(res.json()).toEqual({ data: [], total: 3, limit: 2, offset: 2 });
    expect(m.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 2, skip: 2 }));
  });

  it("returns one process by slug", async () => {
    m.findUnique.mockResolvedValue({ slug: "no-confidence", steps: [] });
    const res = await get("/api/simulator?slug=no-confidence");
    expect(res.json()).toEqual({ data: { slug: "no-confidence", steps: [] } });
    expect(m.findUnique).toHaveBeenCalledWith({ where: { slug: "no-confidence" }, ...steps });
  });

  it("keeps { data: null } with 200 for an unknown slug, as before", async () => {
    m.findUnique.mockResolvedValue(null);
    const res = await get("/api/simulator?slug=nope");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: null });
  });

  it("treats an empty slug as the list, as before", async () => {
    m.findMany.mockResolvedValue([]);
    m.count.mockResolvedValue(0);
    await get("/api/simulator?slug=");
    expect(m.findUnique).not.toHaveBeenCalled();
    expect(m.findMany).toHaveBeenCalled();
  });

  it.each(["limit=101", "limit=0", "offset=-1", "limit=abc", `slug=${"x".repeat(101)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/simulator?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
