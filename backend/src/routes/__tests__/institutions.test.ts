import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  institution:  { findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
const { getInstitutionBySlug } = vi.hoisted(() => ({ getInstitutionBySlug: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/data/institutions", async (orig) => ({ ...(await orig<object>()), getInstitutionBySlug }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/institutions", () => {
  it("lists institutions filtered by level and branch", async () => {
    prisma.institution.findMany.mockResolvedValue([{ slug: "parliament" }]);
    prisma.institution.count.mockResolvedValue(9);
    const res = await get("/api/institutions?level=union&branch=legislative&limit=5&offset=1");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [{ slug: "parliament" }], total: 9, limit: 5, offset: 1 });
    expect(prisma.institution.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { level: "union", branch: "legislative" }, orderBy: { name: "asc" }, take: 5, skip: 1,
    }));
    expect(prisma.institution.count).toHaveBeenCalledWith({ where: { level: "union", branch: "legislative" } });
  });

  it("q searches name and description, case-insensitively", async () => {
    prisma.institution.findMany.mockResolvedValue([]);
    prisma.institution.count.mockResolvedValue(0);
    expect((await get("/api/institutions?q=court")).json()).toEqual({ data: [], total: 0, limit: 50, offset: 0 });
    const where = {
      OR: [
        { name:        { contains: "court", mode: "insensitive" } },
        { description: { contains: "court", mode: "insensitive" } },
      ],
    };
    expect(prisma.institution.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(prisma.institution.count).toHaveBeenCalledWith({ where });
  });

  it("slug returns the single institution", async () => {
    getInstitutionBySlug.mockResolvedValue({ slug: "parliament", children: [] });
    const res = await get("/api/institutions?slug=parliament");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { slug: "parliament", children: [] } });
    expect(getInstitutionBySlug).toHaveBeenCalledWith("parliament");
    expect(prisma.institution.findMany).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown slug", async () => {
    getInstitutionBySlug.mockResolvedValue(null);
    const res = await get("/api/institutions?slug=nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });

  it.each(["branch=x", "limit=101", "offset=-1", `q=${"q".repeat(201)}`, `slug=${"s".repeat(101)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/institutions?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});
