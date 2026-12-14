import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ verifySource: vi.fn(), getAllSources: vi.fn() }));
vi.mock("@/lib/integrity/source-registry", () => ({ verifySource: m.verifySource, getAllSources: m.getAllSources }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/sources/verify", () => {
  it("returns the verification result as the body", async () => {
    const result = { approved: true, source: { domain: "eci.gov.in" }, credibility: 1, tier: "official", warnings: [] };
    m.verifySource.mockReturnValue(result);
    const res = await get(`/api/sources/verify?url=${encodeURIComponent("https://eci.gov.in/x")}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(result);
    expect(m.verifySource).toHaveBeenCalledWith("https://eci.gov.in/x");
  });

  it("lists every source with list=all", async () => {
    m.getAllSources.mockReturnValue([{ domain: "eci.gov.in" }]);
    const res = await get("/api/sources/verify?list=all");
    expect(res.json()).toEqual({ sources: [{ domain: "eci.gov.in" }] });
  });

  it("400s without url, with the old message", async () => {
    const res = await get("/api/sources/verify");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "url parameter required." });
  });

  it("400s when the registry cannot parse the url", async () => {
    m.verifySource.mockImplementation(() => { throw new TypeError("Invalid URL"); });
    const res = await get("/api/sources/verify?url=not%20a%20url");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid URL." });
  });

  it("rejects an overlong url with 400", async () => {
    const res = await get(`/api/sources/verify?url=https://x.in/${"a".repeat(2100)}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters" });
    expect(m.verifySource).not.toHaveBeenCalled();
  });
});
