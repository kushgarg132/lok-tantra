import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  learningPath: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/learn", () => {
  it("lists learning paths with total, limit and offset", async () => {
    prisma.learningPath.findMany.mockResolvedValue([{ slug: "basics" }]);
    prisma.learningPath.count.mockResolvedValue(3);
    const res = await get("/api/learn?limit=2");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [{ slug: "basics" }], total: 3, limit: 2, offset: 0 });
    expect(prisma.learningPath.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 2, skip: 0, orderBy: { estimatedHours: "asc" } }));
  });

  it("slug returns one path with its modules, or data null (200) when unknown", async () => {
    prisma.learningPath.findUnique.mockResolvedValueOnce({ slug: "basics", modules: [{ order: 1 }] });
    expect((await get("/api/learn?slug=basics")).json()).toEqual({ data: { slug: "basics", modules: [{ order: 1 }] } });
    expect(prisma.learningPath.findUnique).toHaveBeenCalledWith({ where: { slug: "basics" }, include: { modules: { orderBy: { order: "asc" } } } });
    prisma.learningPath.findUnique.mockResolvedValueOnce(null);
    const res = await get("/api/learn?slug=nope");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: null });
  });

  it.each(["limit=101", "offset=-1", `slug=${"s".repeat(101)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/learn?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
