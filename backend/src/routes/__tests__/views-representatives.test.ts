import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ suppression: { findMany: async () => [] }, stateUT: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/representatives" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/views/representatives", () => {
  it("returns the names of states with an assembly, selecting only the name", async () => {
    prisma.stateUT.findMany.mockResolvedValue([{ name: "Bihar" }, { name: "Delhi" }]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ states: ["Bihar", "Delhi"] });
    expect(prisma.stateUT.findMany).toHaveBeenCalledWith({
      where: { assemblySeats: { gt: 0 } },
      select: { id: true, name: true }, // id: for suppression (Story 8.5), not sent
      orderBy: { name: "asc" },
    });
  });

  it("answers an empty list for an empty DB", async () => {
    prisma.stateUT.findMany.mockResolvedValue([]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ states: [] });
  });

  it("answers the 500 envelope when the DB fails", async () => {
    prisma.stateUT.findMany.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
