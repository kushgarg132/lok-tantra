import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  createFlag: vi.fn(), hasDuplicateFlag: vi.fn(), getPendingFlags: vi.fn(), resolveFlag: vi.fn(), getFlagStats: vi.fn(),
  enforceRateLimit: vi.fn(), auditEvent: vi.fn(),
}));
vi.mock("@/lib/moderation/service", () => ({
  createFlag: m.createFlag, hasDuplicateFlag: m.hasDuplicateFlag,
  getPendingFlags: m.getPendingFlags, resolveFlag: m.resolveFlag, getFlagStats: m.getFlagStats,
}));
vi.mock("@/lib/security/rate-limiter", () => ({ enforceRateLimit: m.enforceRateLimit }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent }));

import { sessionCookie, testApp } from "@/routes/__tests__/helpers";

let app: FastifyInstance;
let mod: string;
let admin: string;
let user: string;
beforeAll(async () => {
  app = await testApp();
  mod = await sessionCookie("MODERATOR", "mod-1");
  admin = await sessionCookie("ADMIN", "adm-1");
  user = await sessionCookie("USER", "usr-1");
});
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  m.enforceRateLimit.mockResolvedValue({ blocked: false, headers: {} });
  m.hasDuplicateFlag.mockResolvedValue(false);
  m.createFlag.mockResolvedValue({ id: "f1" });
});

const json = (method: "POST" | "PATCH", url: string, payload: unknown, cookie?: string) => app.inject({
  method, url, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  payload: typeof payload === "string" ? payload : JSON.stringify(payload),
});

describe("POST /api/moderation/flag", () => {
  const flag = { contentType: "article", contentId: "21", reason: "INACCURATE", details: "<b>wrong</b>", contentSnippet: "text" };

  it("creates the flag (201), anonymous, keyed on the client IP", async () => {
    const res = await json("POST", "/api/moderation/flag", flag);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: "f1", message: "Thank you for your report. Our team will review it." });
    expect(m.enforceRateLimit).toHaveBeenCalledWith("127.0.0.1", "write");
    expect(m.hasDuplicateFlag).toHaveBeenCalledWith("article", "21", "127.0.0.1");
    expect(m.createFlag).toHaveBeenCalledWith(expect.objectContaining({
      contentType: "article", contentId: "21", reason: "INACCURATE", userId: undefined, ipAddress: "127.0.0.1",
    }));
    expect(m.auditEvent).toHaveBeenCalledWith({
      action: "flag.create", userId: undefined, resource: "ContentFlag", resourceId: "f1", ipAddress: "127.0.0.1",
      payload: { contentType: "article", contentId: "21", reason: "INACCURATE" }, result: "success",
    });
  });

  it("records the session user when signed in", async () => {
    await json("POST", "/api/moderation/flag", flag, user);
    expect(m.createFlag).toHaveBeenCalledWith(expect.objectContaining({ userId: "usr-1" }));
  });

  it("409 on a duplicate", async () => {
    m.hasDuplicateFlag.mockResolvedValue(true);
    const res = await json("POST", "/api/moderation/flag", flag);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "You have already flagged this content recently." });
    expect(m.createFlag).not.toHaveBeenCalled();
  });

  it("429 with the limiter headers", async () => {
    m.enforceRateLimit.mockResolvedValue({ blocked: true, headers: { "X-RateLimit-Remaining": "0" } });
    const res = await json("POST", "/api/moderation/flag", flag);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "Too many requests." });
    expect(res.headers["x-ratelimit-remaining"]).toBe("0");
  });

  it("400 for a malformed body and for invalid flag data (flatten details)", async () => {
    const bad = await json("POST", "/api/moderation/flag", "{x");
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: "Invalid request body." });
    const invalid = await json("POST", "/api/moderation/flag", { ...flag, reason: "NOPE" });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: "Invalid flag data.", details: { formErrors: [], fieldErrors: { reason: expect.any(Array) } },
    });
  });
});

describe("GET /api/moderation/queue", () => {
  const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });

  it("lists pending flags with count", async () => {
    m.getPendingFlags.mockResolvedValue([{ id: "f1" }, { id: "f2" }]);
    const res = await get("/api/moderation/queue?limit=100&offset=5", mod);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ flags: [{ id: "f1" }, { id: "f2" }], count: 2 });
    expect(m.getPendingFlags).toHaveBeenCalledWith(100, 5);
  });

  it("defaults to 50/0, caps limit at 100 and treats an unknown view as the queue", async () => {
    m.getPendingFlags.mockResolvedValue([]);
    await get("/api/moderation/queue?view=other", admin);
    expect(m.getPendingFlags).toHaveBeenCalledWith(50, 0);
    await get("/api/moderation/queue?limit=500", admin);
    expect(m.getPendingFlags).toHaveBeenLastCalledWith(100, 0);
  });

  it("view=stats returns the stats", async () => {
    m.getFlagStats.mockResolvedValue({ pending: 3, resolved: 1 });
    expect((await get("/api/moderation/queue?view=stats", mod)).json()).toEqual({ pending: 3, resolved: 1 });
  });

  it.each(["limit=abc", "limit=0", "offset=-1"])("400 for %s", async (q) => {
    const res = await get(`/api/moderation/queue?${q}`, mod);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters" });
  });

  it("401 without a session, 403 for a USER", async () => {
    expect((await get("/api/moderation/queue")).json()).toEqual({ error: "Authentication required." });
    const res = await get("/api/moderation/queue", user);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Moderator access required." });
    expect(m.getPendingFlags).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/moderation/queue", () => {
  it("resolves the flag as the session user and audits it", async () => {
    const res = await json("PATCH", "/api/moderation/queue", { flagId: "f1", status: "RESOLVED_VALID", note: "ok" }, mod);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(m.resolveFlag).toHaveBeenCalledWith("f1", "mod-1", "RESOLVED_VALID", "ok");
    expect(m.auditEvent).toHaveBeenCalledWith({
      action: "moderation.resolve_flag", userId: "mod-1", resource: "ContentFlag", resourceId: "f1",
      ipAddress: "127.0.0.1", payload: { status: "RESOLVED_VALID", note: "ok" }, result: "success",
    });
  });

  it.each([
    ["{bad", "Invalid body."],
    [{ flagId: "f1" }, "flagId and status required."],
    [{ status: "ESCALATED" }, "flagId and status required."],
    [{ flagId: "f1", status: "PENDING" }, "Invalid status."],
  ])("400 for %j", async (payload, error) => {
    const res = await json("PATCH", "/api/moderation/queue", payload, admin);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error });
    expect(m.resolveFlag).not.toHaveBeenCalled();
  });

  it.each([
    [{ flagId: { a: 1 }, status: "ESCALATED" }],
    [{ flagId: 123, status: "ESCALATED" }],
    [{ flagId: "f1", status: "ESCALATED", note: "x".repeat(2001) }],
    [{ flagId: "f1", status: "ESCALATED", note: { a: 1 } }],
  ])("400 Invalid body. for a wrongly typed or over-long field (%j)", async (payload) => {
    const res = await json("PATCH", "/api/moderation/queue", payload, admin);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid body." });
    expect(m.resolveFlag).not.toHaveBeenCalled();
  });

  it("401 without a session, 403 for a USER", async () => {
    const body = { flagId: "f1", status: "ESCALATED" };
    expect((await json("PATCH", "/api/moderation/queue", body)).statusCode).toBe(401);
    expect((await json("PATCH", "/api/moderation/queue", body, user)).statusCode).toBe(403);
    expect(m.resolveFlag).not.toHaveBeenCalled();
  });
});
