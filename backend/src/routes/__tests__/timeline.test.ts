import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  timelineEvent: { findMany: vi.fn(), count: vi.fn() },
  $transaction:  vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
// No relatedData or createdAt in the list.
const select = { id: true, date: true, displayDate: true, title: true, description: true, category: true, significance: true };
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/timeline", () => {
  it("lists event summaries with the default limit 100", async () => {
    prisma.timelineEvent.findMany.mockResolvedValue([{ id: "e1" }]);
    prisma.timelineEvent.count.mockResolvedValue(1);
    const res = await get("/api/timeline");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [{ id: "e1" }], total: 1, limit: 100, offset: 0 });
    expect(prisma.timelineEvent.findMany).toHaveBeenCalledWith({ where: undefined, select, orderBy: { date: "asc" }, take: 100, skip: 0 });
  });

  it("filters by category", async () => {
    prisma.timelineEvent.findMany.mockResolvedValue([]);
    prisma.timelineEvent.count.mockResolvedValue(0);
    await get("/api/timeline?category=emergency&limit=100&offset=3");
    expect(prisma.timelineEvent.findMany).toHaveBeenCalledWith({ where: { category: "emergency" }, select, orderBy: { date: "asc" }, take: 100, skip: 3 });
    expect(prisma.timelineEvent.count).toHaveBeenCalledWith({ where: { category: "emergency" } });
  });

  it.each(["category=sports", "limit=101", "limit=0", "offset=x"])("rejects %s with 400", async (q) => {
    const res = await get(`/api/timeline?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
