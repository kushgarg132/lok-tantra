import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), partyFindFirst: vi.fn(),
  getActivePositionForPerson: vi.fn(),
  byState: vi.fn(), byConstituency: vi.fn(), byPinCode: vi.fn(), byLocation: vi.fn(), profile: vi.fn(),
}));
vi.mock("@/lib/data/district-gate", () => ({ gatedPeople: async () => ["gated"] })); // Story 11.3
vi.mock("@/lib/db", () => ({
  prisma: {
    suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
    person: { findMany: m.findMany, count: m.count, findUnique: m.findUnique },
    politicalParty: { findFirst: m.partyFindFirst },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  },
}));
vi.mock("@/lib/data/tenure", () => ({ getActivePositionForPerson: m.getActivePositionForPerson }));
vi.mock("@/lib/services/discovery.service", () => ({
  DiscoveryService: {
    findRepresentativesByState: m.byState,
    findRepresentativesByConstituency: m.byConstituency,
    findRepresentativesByPinCode: m.byPinCode,
    findRepresentativesByLocation: m.byLocation,
    getRepresentativeProfile: m.profile,
  },
}));

import { LISTED } from "@/lib/data/representatives";
import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });
const CUID = "ckxyz1234567890abcdefghij";

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/representatives", () => {
  it("lists with the paginated envelope and default limit 50", async () => {
    const rows = [{ id: "p1", name: "A" }];
    m.findMany.mockResolvedValue(rows);
    m.count.mockResolvedValue(7);
    const res = await get("/api/representatives?state=Delhi&chamber=lok_sabha");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: rows, total: 7, limit: 50, offset: 0 });
    expect(m.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ state: "Delhi", chamber: { in: ["lok_sabha"] } }, LISTED, { id: { notIn: ["gated"] } }] }, take: 50, skip: 0, orderBy: { name: "asc" },
    }));
  });

  it("before launch lists only people the first pages show, not the MLAs", async () => {
    m.findMany.mockResolvedValue([]); m.count.mockResolvedValue(0);
    await get("/api/representatives");
    expect(m.findMany.mock.calls[0][0].where.AND[0]).toEqual({ chamber: { in: ["lok_sabha", "rajya_sabha"] } });
    await get("/api/representatives?chamber=state_assembly"); // asking for them changes nothing
    expect(m.findMany.mock.calls[1][0].where.AND[0]).toEqual({ chamber: { in: [] } });
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    await get("/api/representatives");
    vi.unstubAllEnvs();
    expect(m.findMany.mock.calls[2][0].where.AND[0]).toEqual({});
  });

  it("resolves party by abbreviation or name and searches with q", async () => {
    m.partyFindFirst.mockResolvedValue({ id: "party-1" });
    m.findMany.mockResolvedValue([]);
    m.count.mockResolvedValue(0);
    const res = await get("/api/representatives?party=BJP&q=modi&limit=10&offset=20");
    expect(res.json()).toEqual({ data: [], total: 0, limit: 10, offset: 20 });
    const arg = m.findMany.mock.calls[0][0];
    expect(arg.where.AND[0].partyId).toBe("party-1");
    expect(arg.where.AND[0].OR).toHaveLength(4);
    expect(arg.take).toBe(10);
    expect(arg.skip).toBe(20);
  });

  it("returns one person with currentPosition for id", async () => {
    m.findUnique.mockResolvedValue({ id: CUID, name: "A", party: null });
    m.getActivePositionForPerson.mockResolvedValue({ id: "pos-pm" });
    const res = await get(`/api/representatives?id=${CUID}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { id: CUID, name: "A", party: null, currentPosition: { id: "pos-pm" } } });
  });

  it("404s an unknown id", async () => {
    m.findUnique.mockResolvedValue(null);
    const res = await get(`/api/representatives?id=${CUID}`);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });

  it.each(["limit=101", "limit=0", "offset=-1", "chamber=senate", "id=not-a-cuid", `q=${"x".repeat(201)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/representatives?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
    expect(m.findMany).not.toHaveBeenCalled();
  });

  it("hides DB errors behind the 500 envelope", async () => {
    m.findMany.mockRejectedValue(new Error("db down"));
    m.count.mockResolvedValue(0);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/representatives");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/representatives/:id", () => {
  it("returns the profile", async () => {
    m.profile.mockResolvedValue({ id: "p1", name: "A" });
    const res = await get("/api/representatives/p1");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { id: "p1", name: "A" } });
    expect(m.profile).toHaveBeenCalledWith("p1", false); // affidavit-gate.test.ts has the callers
  });

  it("404s an unknown id with the old message", async () => {
    m.profile.mockResolvedValue(null);
    const res = await get("/api/representatives/nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Representative not found" });
  });

  it("rejects an overlong id with 400", async () => {
    const res = await get(`/api/representatives/${"x".repeat(65)}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid path parameters" });
    expect(m.profile).not.toHaveBeenCalled();
  });

  it("keeps the old 500 body", async () => {
    m.profile.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/representatives/p1");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Failed to fetch representative profile" });
  });
});

describe("GET /api/representatives/discover", () => {
  const person = {
    id: "p1", name: "A", designation: null, party: { abbreviation: "BJP", color: "#f90" },
    constituency: "Varanasi", state: null, level: null, chamber: "lok_sabha", profile: { x: 1 },
  };

  it("is not captured by /:id and maps to the DTO", async () => {
    m.byState.mockResolvedValue([person, { id: "p2", name: "B", chamber: "rajya_sabha" }]);
    const res = await get("/api/representatives/discover?state=UP");
    expect(res.statusCode).toBe(200);
    expect(m.profile).not.toHaveBeenCalled();
    expect(res.json().data[0]).not.toHaveProperty("contact");
    expect(res.json()).toEqual({ data: [
      { id: "p1", name: "A", designation: "", party: "BJP", partyColor: "#f90", constituency: "Varanasi", state: "", photo: null, level: "central", chamber: "lok_sabha", profile: { x: 1 } },
      { id: "p2", name: "B", designation: "", party: "Party not recorded", partyColor: "#808080", constituency: "", state: "", photo: null, level: "central", chamber: "rajya_sabha", profile: {} },
    ] });
  });

  it("names no MLA before launch", async () => {
    m.byState.mockResolvedValue([person, { ...person, id: "mla", name: "Hidden MLA", chamber: "state_assembly" }]);
    const names = async () => (await get("/api/representatives/discover?state=UP")).json().data.map((p: { name: string }) => p.name);
    expect(await names()).toEqual(["A"]);
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect(await names()).toEqual(["A", "Hidden MLA"]);
    vi.unstubAllEnvs();
  });

  it.each(["lat=abc&lng=def", "lat=91&lng=10", "lat=10&lng=-181"])("400 for bad coordinates (%s), not NaN downstream", async (q) => {
    const res = await get(`/api/representatives/discover?${q}`);
    expect(res.statusCode).toBe(400);
    expect(m.byLocation).not.toHaveBeenCalled();
  });

  it("prefers lat/lng, then pincode, then constituency", async () => {
    m.byLocation.mockResolvedValue([]);
    m.byPinCode.mockResolvedValue([]);
    m.byConstituency.mockResolvedValue([]);
    await get("/api/representatives/discover?lat=25.3&lng=82.9&pincode=221001");
    expect(m.byLocation).toHaveBeenCalledWith(25.3, 82.9);
    await get("/api/representatives/discover?pincode=221001&constituency=X");
    expect(m.byPinCode).toHaveBeenCalledWith("221001");
    await get("/api/representatives/discover?constituency=Varanasi&state=UP");
    expect(m.byConstituency).toHaveBeenCalledWith("Varanasi");
    expect(m.byState).not.toHaveBeenCalled();
  });

  it("400s with the old message when no parameter is given", async () => {
    const res = await get("/api/representatives/discover?lat=25.3");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "No valid search parameters provided" });
  });

  it("rejects an overlong parameter with 400", async () => {
    const res = await get(`/api/representatives/discover?state=${"x".repeat(101)}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters" });
  });

  it("keeps the old 500 body", async () => {
    m.byState.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/representatives/discover?state=UP");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Failed to discover representatives" });
  });
});
