import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";

const data = vi.hoisted(() => ({ getActsView: vi.fn() }));
vi.mock("@/lib/data/acts", () => data);

import { testApp } from "./helpers";

describe("GET /api/views/acts (Story 5.9)", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await testApp(); });
  afterAll(async () => { await app.close(); });

  it("pages the Acts with their source link and last-updated date", async () => {
    const act = { id: "a1", title: "The X Act, 2023", year: 2023, enactedOn: "2023-08-11", summary: null,
      source: { url: "https://indiacode.gov.in/handle/123456789/1", publisher: "India Code", lastUpdated: "2026-12-18T00:00:00.000Z" } };
    data.getActsView.mockResolvedValue({ acts: [act], total: 1 });
    const res = await app.inject({ method: "GET", url: "/api/views/acts?limit=10&offset=5" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ acts: [act], total: 1, limit: 10, offset: 5 });
    expect(data.getActsView).toHaveBeenCalledWith(10, 5);
  });

  it("rejects a limit over 100", async () => {
    expect((await app.inject({ method: "GET", url: "/api/views/acts?limit=101" })).statusCode).toBe(400);
  });
});
