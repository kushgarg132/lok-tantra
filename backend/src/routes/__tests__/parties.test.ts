import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  ideologyPosition: { findMany: vi.fn() },
  politicalParty:   { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  $transaction:     vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/parties", () => {
  it("lists parties with total, limit and offset", async () => {
    prisma.politicalParty.findMany.mockResolvedValue([{ id: "p1", name: "A" }]);
    prisma.politicalParty.count.mockResolvedValue(42);
    const res = await get("/api/parties?limit=10&offset=20");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [{ id: "p1", name: "A" }], total: 42, limit: 10, offset: 20 });
    expect(prisma.politicalParty.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10, skip: 20, orderBy: { name: "asc" } }));
  });

  it("defaults to limit 50, offset 0", async () => {
    prisma.politicalParty.findMany.mockResolvedValue([]);
    prisma.politicalParty.count.mockResolvedValue(0);
    expect((await get("/api/parties")).json()).toEqual({ data: [], total: 0, limit: 50, offset: 0 });
  });

  it("abbr returns one party, or data null (200) when unknown", async () => {
    prisma.politicalParty.findUnique.mockResolvedValueOnce({ id: "p1", abbreviation: "INC", members: [] });
    expect((await get("/api/parties?abbr=INC")).json()).toEqual({ data: { id: "p1", abbreviation: "INC", members: [] } });
    expect(prisma.politicalParty.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { abbreviation: "INC" } }));
    prisma.politicalParty.findUnique.mockResolvedValueOnce(null);
    const res = await get("/api/parties?abbr=XYZ");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: null });
  });

  it("type=ideology returns the spectrum", async () => {
    prisma.ideologyPosition.findMany.mockResolvedValue([{ order: 1 }]);
    expect((await get("/api/parties?type=ideology")).json()).toEqual({ data: [{ order: 1 }] });
  });

  it.each(["limit=0", "limit=101", "offset=-1", "type=x", `abbr=${"x".repeat(21)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/parties?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
