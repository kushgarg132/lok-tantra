import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

// Story 12.1: the route rules (validation, pagination, COVERAGE_PUBLIC). Ranking runs in SQL:
// lib/data/__tests__/name-search.integration.test.ts checks it against a real Postgres.
const m = vi.hoisted(() => ({ searchPeople: vi.fn(), lookupPlaces: vi.fn(), search: vi.fn(), lookupPin: vi.fn() }));
vi.mock("@/lib/data/name-search", () => ({ searchPeople: m.searchPeople, lookupPlaces: m.lookupPlaces }));
vi.mock("@/lib/data/pin", async (actual) => ({ ...(await actual<typeof import("@/lib/data/pin")>()), lookupPin: m.lookupPin }));
vi.mock("@/lib/search/retriever", () => ({ search: m.search }));

import { sessionCookie, testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("COVERAGE_PUBLIC", "true");
  m.searchPeople.mockImplementation(async (query, limit, offset) => ({ query, results: [{ id: "p1", slug: "p1-narendra-modi", name: "Narendra Modi", matched: null, designation: null, state: null }], total: 1, limit, offset }));
  m.lookupPlaces.mockImplementation(async (query, limit, offset) => ({ query, results: [], total: 0, limit, offset }));
});
afterEach(() => { vi.unstubAllEnvs(); });

const get = (url: string, cookie?: string) => app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
const PEOPLE = "/api/search?type=people&q=";
const PLACES = "/api/places/lookup?q=";

describe.each([["people", PEOPLE, m.searchPeople], ["places", PLACES, m.lookupPlaces]] as const)("%s", (_, base, reader) => {
  it("passes the trimmed query, limit and offset to the reader; the ES search is not used", async () => {
    const r = await get(`${base}%20%20modi%20&limit=5&offset=10`);
    expect(r.statusCode, r.body).toBe(200);
    expect(reader).toHaveBeenCalledWith("modi", 5, 10);
    expect(r.json()).toMatchObject({ query: "modi", limit: 5, offset: 10 });
    expect(m.search).not.toHaveBeenCalled();
  });

  it.each([
    ["no q", base.replace(/[?&]q=$/, "")], ["an empty q", base], ["a blank q", `${base}%20%20`], ["a 1-char q", `${base}a`],
    ["a 101-char q", `${base}${"a".repeat(101)}`], ["limit 101", `${base}modi&limit=101`], ["limit 0", `${base}modi&limit=0`],
    ["a negative offset", `${base}modi&offset=-1`],
  ])("%s is 400 in the error envelope", async (_label, url) => {
    const r = await get(url);
    expect(r.statusCode, r.body).toBe(400);
    expect(r.json()).toMatchObject({ error: "Invalid query parameters" });
    expect(reader).not.toHaveBeenCalled();
  });

  it("accepts a 2-char and a 100-char query and a Hindi query", async () => {
    for (const q of ["ab", "a".repeat(100), encodeURIComponent("नरेन्द्र")]) expect((await get(`${base}${q}`)).statusCode).toBe(200);
  });

  it("COVERAGE_PUBLIC off: 404 and noindex for everyone but an ADMIN", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "false");
    for (const cookie of [undefined, await sessionCookie("USER")]) {
      const r = await get(`${base}modi`, cookie);
      expect([r.statusCode, r.headers["x-robots-tag"]]).toEqual([404, "noindex"]);
    }
    expect((await get(`${base}modi`, await sessionCookie("ADMIN"))).statusCode).toBe(200);
    expect(reader).toHaveBeenCalledTimes(1);
  });
});

it("people results carry type and the person's slug", async () => {
  expect((await get(`${PEOPLE}modi`)).json()).toEqual({
    type: "people", query: "modi", total: 1, limit: 10, offset: 0,
    results: [{ id: "p1", slug: "p1-narendra-modi", name: "Narendra Modi", matched: null, designation: null, state: null }],
  });
});

it("the ES search keeps its lenient rules without type=people", async () => {
  m.search.mockResolvedValue({ hits: [], total: 0, took: 1, query: "a" });
  expect((await get("/api/search?q=a&limit=500")).statusCode).toBe(200);
  expect(m.search).toHaveBeenCalledWith(expect.objectContaining({ q: "a", limit: 30 }));
  expect((await get("/api/search?q=a&type=bogus")).statusCode).toBe(400);
});

describe("places by PIN code (Story 12.10)", () => {
  const PINS = "/api/places/lookup?pin=";
  beforeEach(() => { m.lookupPin.mockImplementation(async (pin: string) => ({ pin, approximate: true, results: [], message: "No constituency on record for this PIN code.", provenance: null })); });
  it("a PIN goes to the PIN reader; an unknown one is 200 with a message", async () => {
    const r = await get(`${PINS}800001`);
    expect([r.statusCode, r.json().approximate, r.json().message]).toEqual([200, true, "No constituency on record for this PIN code."]);
    expect(m.lookupPin).toHaveBeenCalledWith("800001"); expect(m.lookupPlaces).not.toHaveBeenCalled();
  });
  it.each(["", "80000", "8000011", "080001", "80000a", "800%20001", "800001&q=patna", "800001&limit=5"])("malformed: %j is 400", async (pin) => {
    const r = await get(`${PINS}${pin}`);
    expect(r.statusCode, r.body).toBe(400); expect(r.json()).toMatchObject({ error: "Invalid query parameters" }); expect(m.lookupPin).not.toHaveBeenCalled();
  });
  it("COVERAGE_PUBLIC off: 404 except for an ADMIN", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "false");
    expect((await get(`${PINS}800001`)).statusCode).toBe(404); expect((await get(`${PINS}800001`, await sessionCookie("ADMIN"))).statusCode).toBe(200);
  });
});
