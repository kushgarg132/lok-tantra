import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ levels: vi.fn(), services: vi.fn(), ministries: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
    bureaucraticLevel: { findMany: m.levels },
    civilService: { findMany: m.services },
    ministry: { findMany: m.ministries },
  },
}));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  m.levels.mockImplementation(async ({ where }: { where: { hierarchy: string } }) => [{ hierarchy: where.hierarchy, level: 1 }]);
  m.services.mockResolvedValue([{ name: "IAS" }]);
  m.ministries.mockResolvedValue([{ name: "Ministry of Defence" }]);
});

describe("GET /api/bureaucracy", () => {
  it("returns all four lists without type", async () => {
    const res = await get("/api/bureaucracy");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: {
      central:    [{ hierarchy: "central_secretariat", level: 1 }],
      district:   [{ hierarchy: "district_administration", level: 1 }],
      services:   [{ name: "IAS" }],
      ministries: [{ name: "Ministry of Defence" }],
    } });
  });

  it.each([
    ["central",  { data: [{ hierarchy: "central_secretariat", level: 1 }] }],
    ["district", { data: [{ hierarchy: "district_administration", level: 1 }] }],
    ["services", { data: [{ name: "IAS" }] }],
    ["ministries", { data: [{ name: "Ministry of Defence" }] }],
  ])("type=%s returns one list", async (type, body) => {
    const res = await get(`/api/bureaucracy?type=${type}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(body);
  });

  it("orders levels by level and the others by name", async () => {
    await get("/api/bureaucracy?type=central");
    expect(m.levels).toHaveBeenCalledWith({ where: { hierarchy: "central_secretariat" }, orderBy: { level: "asc" } });
    await get("/api/bureaucracy?type=services");
    expect(m.services).toHaveBeenCalledWith({ orderBy: { name: "asc" } });
  });

  it("rejects an unknown type with 400", async () => {
    const res = await get("/api/bureaucracy?type=state");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
