import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  bureaucraticLevel: { findMany: vi.fn() },
  civilService:      { findMany: vi.fn() },
  ministry:          { count: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/bureaucracy" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/views/bureaucracy", () => {
  it("answers levels, services and the ministry count", async () => {
    const level = { id: "l1", hierarchy: "central_secretariat", level: 1, title: "Cabinet Secretary", description: "Top civil servant" };
    const service = { id: "s1", name: "IAS", description: "Administration", exam: "UPSC Civil Services", cadre: "State cadre allotted" };
    prisma.bureaucraticLevel.findMany.mockResolvedValue([level]);
    prisma.civilService.findMany.mockResolvedValue([service]);
    prisma.ministry.count.mockResolvedValue(54);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ levels: [level], services: [service], ministryCount: 54 });
    expect(prisma.bureaucraticLevel.findMany).toHaveBeenCalledWith({
      select: { id: true, hierarchy: true, level: true, title: true, description: true },
      orderBy: [{ hierarchy: "asc" }, { level: "asc" }],
    });
    expect(prisma.civilService.findMany).toHaveBeenCalledWith({
      select: { id: true, name: true, description: true, exam: true, cadre: true },
      orderBy: { name: "asc" },
    });
  });

  it("answers empty values for an empty DB", async () => {
    prisma.bureaucraticLevel.findMany.mockResolvedValue([]);
    prisma.civilService.findMany.mockResolvedValue([]);
    prisma.ministry.count.mockResolvedValue(0);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ levels: [], services: [], ministryCount: 0 });
  });

  it("answers the 500 envelope on a DB error", async () => {
    prisma.bureaucraticLevel.findMany.mockRejectedValue(new Error("connection refused"));
    prisma.civilService.findMany.mockResolvedValue([]);
    prisma.ministry.count.mockResolvedValue(0);
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
