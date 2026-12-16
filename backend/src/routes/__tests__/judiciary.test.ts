import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  court:        { findMany: vi.fn() },
  landmarkCase: { findMany: vi.fn(), count: vi.fn() },
  writ:         { findMany: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/judiciary", () => {
  it("returns courts, cases and writs by default", async () => {
    prisma.court.findMany.mockResolvedValue([{ id: "sc" }]);
    prisma.landmarkCase.findMany.mockResolvedValue([{ id: "c1" }]);
    prisma.writ.findMany.mockResolvedValue([{ id: "w1" }]);
    const res = await get("/api/judiciary");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { courts: [{ id: "sc" }], cases: [{ id: "c1" }], writs: [{ id: "w1" }] } });
    expect(prisma.landmarkCase.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });

  it("type=cases is paginated", async () => {
    prisma.landmarkCase.findMany.mockResolvedValue([{ id: "c1" }]);
    prisma.landmarkCase.count.mockResolvedValue(7);
    const res = await get("/api/judiciary?type=cases&limit=100&offset=5");
    expect(res.json()).toEqual({ data: [{ id: "c1" }], total: 7, limit: 100, offset: 5 });
    const call = prisma.landmarkCase.findMany.mock.calls[0][0];
    expect(call).toMatchObject({ take: 100, skip: 5, orderBy: { year: "asc" } });
    expect(call.select).toMatchObject({ id: true, name: true, year: true, significance: true });
    for (const body of ["summary", "impact"]) expect(call.select).not.toHaveProperty(body);
  });

  it("type=courts and type=writs return a data list", async () => {
    prisma.court.findMany.mockResolvedValue([{ id: "hc" }]);
    prisma.writ.findMany.mockResolvedValue([{ id: "hab" }]);
    expect((await get("/api/judiciary?type=courts")).json()).toEqual({ data: [{ id: "hc" }] });
    expect((await get("/api/judiciary?type=writs")).json()).toEqual({ data: [{ id: "hab" }] });
  });

  it.each(["type=x", "limit=101", "limit=0", "offset=-1"])("rejects %s with 400", async (q) => {
    const res = await get(`/api/judiciary?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
