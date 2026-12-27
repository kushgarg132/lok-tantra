import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const { getOfficeProfile, getPersonProfile } = vi.hoisted(() => ({ getOfficeProfile: vi.fn(), getPersonProfile: vi.fn() }));
vi.mock("@/lib/data/profiles", () => ({ getOfficeProfile, getPersonProfile }));
vi.mock("@/lib/services/graph.service", () => ({ GraphService: {}, MAX_TEMPORAL_DEPTH: 3 }));

import { buildApp } from "@/app";
import { todayInIndia } from "@/lib/services/temporal-graph";
import type { OfficeProfile, PersonProfile } from "@/types/power-explorer";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

const office: OfficeProfile = {
  id: "pos-pm", kind: "office", title: "Prime Minister", institutionName: "Union Executive",
  constitutionalBasisText: "Art. 75(1)", constitutionalArticles: ["75"], powers: [{ text: "Heads the Council of Ministers", articles: ["74"], basis: "constitution", source: null }],
  appointedBy: "President", removableBy: null,
  holder: { personId: "p1", name: "A", photoUrl: null, partyAbbreviation: "X", tenureStartDate: "2014-05-26", startDateApproximate: false },
  source: "Constitution of India; LokTantra records",
};
const person: PersonProfile = {
  id: "p1", name: "A", photoUrl: null, partyAbbreviation: "X", tenures: [], currentOffices: [office],
  accountability: { assets: null, criminalCases: null, elections: [], electionsUpdatedAt: null, source: "ADR/MyNeta", electionsSource: "Election Commission of India" },
  source: "LokTantra records",
};

beforeAll(async () => { app = await buildApp({ rateLimit: false }); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/graph/office/:id", () => {
  it("returns the profile in the data envelope", async () => {
    getOfficeProfile.mockResolvedValue(office);
    const res = await get("/api/graph/office/pos-pm?date=2014-05-26");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: office });
    expect(getOfficeProfile).toHaveBeenCalledWith("pos-pm", "2014-05-26");
  });
  it("defaults the date to today in India", async () => {
    getOfficeProfile.mockResolvedValue(office);
    await get("/api/graph/office/pos-pm");
    expect(getOfficeProfile).toHaveBeenCalledWith("pos-pm", todayInIndia());
  });
  it("404s an unknown id", async () => {
    getOfficeProfile.mockResolvedValue(null);
    const res = await get("/api/graph/office/nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });
  it("404s with the reason when the Office does not exist on the date", async () => {
    getOfficeProfile.mockResolvedValue("discontinued");
    const res = await get("/api/graph/office/inst-p?date=2016-01-01");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found", reason: "discontinued" });
  });
  it("400s a 65-char id and a bad date", async () => {
    expect((await get(`/api/graph/office/${"a".repeat(65)}`)).statusCode).toBe(400);
    expect((await get("/api/graph/office/x?date=2024-02-30")).statusCode).toBe(400);
    expect(getOfficeProfile).not.toHaveBeenCalled();
  });
  it("500s with the envelope when the lookup throws", async () => {
    getOfficeProfile.mockRejectedValue(new Error("db down"));
    const res = await get("/api/graph/office/x");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/graph/person/:id", () => {
  it("returns the profile in the data envelope", async () => {
    getPersonProfile.mockResolvedValue(person);
    const res = await get("/api/graph/person/p1?date=2020-01-01");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: person });
    expect(getPersonProfile).toHaveBeenCalledWith("p1", "2020-01-01", false); // affidavit-gate.test.ts has the callers
  });
  it("404s an unknown id", async () => {
    getPersonProfile.mockResolvedValue(null);
    const res = await get("/api/graph/person/nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });
  it("400s a 65-char id and a bad date", async () => {
    expect((await get(`/api/graph/person/${"a".repeat(65)}`)).statusCode).toBe(400);
    expect((await get("/api/graph/person/p1?date=20-01-01")).statusCode).toBe(400);
    expect(getPersonProfile).not.toHaveBeenCalled();
  });
});
