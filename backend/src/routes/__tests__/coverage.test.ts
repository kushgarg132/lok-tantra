import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ snapshot: vi.fn() }));
vi.mock("@/lib/data/coverage", () => ({ getCoverageSnapshot: m.snapshot, getCoverage: vi.fn() }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (q = "") => app.inject({ method: "GET", url: `/api/coverage${q}` });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/coverage (Story 13.1)", () => {
  it("answers the latest snapshot to anyone, no session needed", async () => {
    const view = { generatedAt: "2026-12-21T22:00:00.000Z", layers: [
      { layer: "DISTRICT", positions: 0, vacant: 0, covered: 0, coverage: null, oldestLastChecked: null },
    ], tiers: [], states: [] };
    m.snapshot.mockResolvedValue(view);
    const res = await get();
    expect([res.statusCode, res.json()]).toEqual([200, view]);
  });

  it("answers an empty view before the first snapshot", async () => {
    m.snapshot.mockResolvedValue({ generatedAt: null, layers: [], tiers: [], states: [] });
    expect((await get()).json()).toEqual({ generatedAt: null, layers: [], tiers: [], states: [] });
  });

  it("400 on an unknown query parameter; 500 envelope when the read fails", async () => {
    expect((await get("?x=1")).statusCode).toBe(400);
    m.snapshot.mockRejectedValue(new Error("db down: secret detail"));
    const res = await get();
    expect([res.statusCode, res.json()]).toEqual([500, { error: "Internal server error" }]);
  });
});
