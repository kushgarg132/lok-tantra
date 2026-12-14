import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ queryRaw: vi.fn(), ping: vi.fn(), disconnect: vi.fn(), ctor: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: m.queryRaw } }));
vi.mock("ioredis", () => ({
  default: class {
    constructor(...args: unknown[]) { m.ctor(...args); }
    ping = m.ping;
    disconnect = m.disconnect;
    on() { return this; }
  },
}));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  m.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  m.ping.mockResolvedValue("PONG");
});

describe("GET /api/health (liveness, unchanged)", () => {
  it("is ok without touching Postgres or Redis", async () => {
    const res = await get("/api/health");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    expect(m.queryRaw).not.toHaveBeenCalled();
    expect(m.ctor).not.toHaveBeenCalled();
  });
});

describe("GET /api/health/ready (the old Next readiness check)", () => {
  it("is healthy when Postgres and Redis answer", async () => {
    const res = await get("/api/health/ready");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-health-check"]).toBe("true");
    expect(res.json()).toEqual({
      status: "healthy", version: expect.any(String), checks: { postgres: "ok", redis: "ok" }, ts: expect.any(Number),
    });
    expect(Object.keys(res.json())).toEqual(["status", "version", "checks", "ts"]);
    expect(m.disconnect).toHaveBeenCalledTimes(1);
  });

  it("is degraded (200) when only Redis fails, and still closes the client", async () => {
    m.ping.mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await get("/api/health/ready");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "degraded", checks: { postgres: "ok", redis: "error" } });
    expect(m.disconnect).toHaveBeenCalledTimes(1);
  });

  it("is unhealthy (503) when Postgres fails", async () => {
    m.queryRaw.mockRejectedValue(new Error("db down"));
    const res = await get("/api/health/ready");
    expect(res.statusCode).toBe(503);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toMatchObject({ status: "unhealthy", checks: { postgres: "error", redis: "ok" } });
  });

  it("stays unhealthy (503) when both fail", async () => {
    m.queryRaw.mockRejectedValue(new Error("db down"));
    m.ping.mockRejectedValue(new Error("redis down"));
    const res = await get("/api/health/ready");
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: "unhealthy", checks: { postgres: "error", redis: "error" } });
  });

  it("uses a short-lived Redis client with the old options", async () => {
    await get("/api/health/ready");
    expect(m.ctor).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ connectTimeout: 2000, maxRetriesPerRequest: 1 }));
  });
});
