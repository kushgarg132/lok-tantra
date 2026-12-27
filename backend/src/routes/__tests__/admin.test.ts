import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, onTestFinished } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => {
  const fakeQueue = (name: string) => ({ name, metaValues: { version: "bullmq:5.78.0" }, add: vi.fn() });
  return {
    queueModuleLoads:  0,
    queryAuditLog:     vi.fn(),
    getAuditStats:     vi.fn(),
    getScraperHealth:  vi.fn(),
    getDataFreshness:  vi.fn(),
    getCoverage:       vi.fn(),
    evaluateAlerts:    vi.fn(),
    getRecentAlerts:   vi.fn(),
    getMultiCounters:  vi.fn(),
    getQueueDepths:    vi.fn(),
    requeueFailed:     vi.fn(),
    requeueAllFailed:  vi.fn(),
    drainQueue:        vi.fn(),
    runDiagnostics:    vi.fn(),
    lrange:            vi.fn(),
    disconnect:        vi.fn(),
    on:                vi.fn(),
    apiFetchQueue:     fakeQueue("api-fetch"),
    sourceSyncQueue:   fakeQueue("source-sync"),
  };
});

vi.mock("@/lib/audit/service", () => ({ queryAuditLog: m.queryAuditLog, getAuditStats: m.getAuditStats, auditEvent: vi.fn() }));
// admin.ts registers the review routes (Story 5.3); their service is tested in admin-updates.test.ts.
vi.mock("@/lib/updater/review", () => ({
  listProposals: vi.fn(), listHeldRuns: vi.fn(), approve: vi.fn(), reject: vi.fn(), pickCandidate: vi.fn(),
  undoProposal: vi.fn(), approveRun: vi.fn(), rejectRun: vi.fn(),
}));
vi.mock("@/lib/observability/scraper-run", () => ({ getScraperHealth: m.getScraperHealth }));
vi.mock("@/lib/observability/freshness", () => ({ getDataFreshness: m.getDataFreshness }));
vi.mock("@/lib/updater/merge", () => ({ duplicateReport: async () => ({ people: 4, duplicates: 1, rate: 0.25, groups: [{}] }) }));
vi.mock("@/lib/data/coverage", () => ({ getCoverage: m.getCoverage }));
const getGapReport = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data/gap", () => ({ getGapReport }));
vi.mock("@/lib/observability/alert-engine", () => ({
  evaluateAlerts: m.evaluateAlerts,
  getRecentAlerts: m.getRecentAlerts,
  ALERT_RULES: [{ id: "r1", name: "Rule one", severity: "critical", extra: "dropped" }],
}));
vi.mock("@/lib/observability/metrics", () => ({ getMultiCounters: m.getMultiCounters }));
vi.mock("@/lib/observability/recovery", () => ({
  getQueueDepths: m.getQueueDepths, requeueFailed: m.requeueFailed,
  requeueAllFailed: m.requeueAllFailed, drainQueue: m.drainQueue,
}));
vi.mock("@/lib/observability/diagnostics", () => ({ runDiagnostics: m.runDiagnostics }));
vi.mock("@/lib/etl/queue", () => {
  m.queueModuleLoads++;
  return { apiFetchQueue: m.apiFetchQueue, sourceSyncQueue: m.sourceSyncQueue };
});
vi.mock("ioredis", () => ({
  default: vi.fn().mockImplementation(() => ({ lrange: m.lrange, disconnect: m.disconnect, on: m.on })),
}));

import { testApp, sessionCookie } from "./helpers";

let app: FastifyInstance;
let admin: string;
let moderator: string;
let queueLoadsAfterBuild = -1;

beforeAll(async () => {
  app = await testApp();
  // Captured before any test runs, so the check below does not depend on test order.
  queueLoadsAfterBuild = m.queueModuleLoads;
  admin = await sessionCookie("ADMIN");
  moderator = await sessionCookie("MODERATOR");
});
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

const get = (url: string, cookie = admin) => app.inject({ method: "GET", url, headers: { cookie } });
const post = (url: string, body?: unknown, cookie = admin) =>
  app.inject({ method: "POST", url, headers: { cookie }, ...(body === undefined ? {} : { payload: body as object }) });

const ROUTES: Array<["GET" | "POST", string]> = [
  ["GET",  "/api/admin/audit"],
  ["GET",  "/api/admin/observability"],
  ["GET",  "/api/admin/observability/alerts"],
  ["GET",  "/api/admin/observability/diagnostics"],
  ["GET",  "/api/admin/observability/logs"],
  ["POST", "/api/admin/observability/recovery"],
  ["POST", "/api/admin/scrapers/ECI_PORTAL/run"],
  ["GET",  "/api/admin/queues"],
  ["GET",  "/api/admin/queues/api/queues"],
];

describe("admin guard", () => {
  it.each(ROUTES)("%s %s answers 401 without a session", async (method, url) => {
    const res = await app.inject({ method, url });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Authentication required." });
  });

  it.each(ROUTES)("%s %s answers 403 for a MODERATOR", async (method, url) => {
    const res = await app.inject({ method, url, headers: { cookie: moderator } });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Admin access required." });
  });

  it("does not call any service or load the queues for a rejected request", async () => {
    await app.inject({ method: "POST", url: "/api/admin/scrapers/ECI_PORTAL/run", headers: { cookie: moderator } });
    expect(m.apiFetchQueue.add).not.toHaveBeenCalled();
  });

  it("buildApp does not load lib/etl/queue (and its Redis connection)", () => {
    expect(queueLoadsAfterBuild).toBe(0);
  });
});

describe("GET /api/admin/audit", () => {
  it("returns the audit log page with filters, limit and offset", async () => {
    const page = { logs: [{ id: "a1", action: "login" }], total: 1 };
    m.queryAuditLog.mockResolvedValue(page);
    const res = await get("/api/admin/audit?limit=50&offset=10&action=log&result=failure&userId=u1&resource=r&since=2026-01-01");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(page);
    expect(m.queryAuditLog).toHaveBeenCalledWith({
      userId: "u1", action: "log", resource: "r", result: "failure",
      since: new Date("2026-01-01"), until: undefined, limit: 50, offset: 10,
    });
  });

  it("defaults to limit 100, offset 0", async () => {
    m.queryAuditLog.mockResolvedValue({ logs: [], total: 0 });
    await get("/api/admin/audit");
    expect(m.queryAuditLog).toHaveBeenCalledWith(expect.objectContaining({ limit: 100, offset: 0 }));
  });

  it("returns stats for view=stats", async () => {
    const stats = { total: 3, byAction: { login: 3 }, byResult: { success: 3 } };
    m.getAuditStats.mockResolvedValue(stats);
    const res = await get("/api/admin/audit?view=stats");
    expect(res.json()).toEqual(stats);
    expect(m.getAuditStats).toHaveBeenCalledWith(undefined);
    expect(m.queryAuditLog).not.toHaveBeenCalled();
  });

  it.each(["limit=101", "limit=0", "offset=-1", "limit=abc", "result=bogus", "since=not-a-date"])("rejects %s with 400", async (q) => {
    const res = await get(`/api/admin/audit?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
    expect(m.queryAuditLog).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/observability", () => {
  it("returns the dashboard snapshot", async () => {
    m.getScraperHealth.mockResolvedValue([{ source: "ECI_PORTAL" }]);
    m.getDataFreshness.mockResolvedValue([{ table: "t" }]);
    m.evaluateAlerts.mockResolvedValue([{ id: "r1", fired: false }]);
    m.getQueueDepths.mockResolvedValue({ "api-fetch": { waiting: 1 } });
    m.getMultiCounters.mockResolvedValue({ "scraper.ECI_PORTAL.runs.success": 2 });
    const res = await get("/api/admin/observability");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ts: expect.any(Number),
      scraperHealth: [{ source: "ECI_PORTAL" }],
      freshness: [{ table: "t" }],
      alerts: [{ id: "r1", fired: false }],
      queueDepths: { "api-fetch": { waiting: 1 } },
      counters: { "scraper.ECI_PORTAL.runs.success": 2 },
    });
    expect(m.getMultiCounters).toHaveBeenCalledWith(expect.arrayContaining(["scraper.IMAGE_INGEST.runs.failed"]));
  });

  it("falls back to empty values for failed parts", async () => {
    for (const fn of [m.getScraperHealth, m.getDataFreshness, m.evaluateAlerts, m.getQueueDepths, m.getMultiCounters]) {
      fn.mockRejectedValue(new Error("down"));
    }
    const res = await get("/api/admin/observability");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ts: expect.any(Number), scraperHealth: [], freshness: [], alerts: [], queueDepths: {}, counters: {} });
  });
});

describe("GET /api/admin/observability/alerts", () => {
  it("returns fired alerts, history and the rule list", async () => {
    m.evaluateAlerts.mockResolvedValue([{ id: "r1", fired: true }, { id: "r2", fired: false }]);
    m.getRecentAlerts.mockResolvedValue([{ id: "h1" }]);
    const res = await get("/api/admin/observability/alerts");
    expect(res.json()).toEqual({
      active: [{ id: "r1", fired: true }],
      history: [{ id: "h1" }],
      rules: [{ id: "r1", name: "Rule one", severity: "critical" }],
    });
    expect(m.getRecentAlerts).toHaveBeenCalledWith(50);
  });

  it("falls back to empty lists when Redis fails", async () => {
    m.evaluateAlerts.mockRejectedValue(new Error("down"));
    m.getRecentAlerts.mockRejectedValue(new Error("down"));
    const res = await get("/api/admin/observability/alerts");
    expect(res.json()).toMatchObject({ active: [], history: [] });
  });
});

describe("GET /api/admin/observability/diagnostics", () => {
  it.each([["healthy", 200], ["degraded", 207], ["unhealthy", 503]] as const)("maps %s to %i", async (overall, status) => {
    const result = { overall, checks: [], ts: 1 };
    m.runDiagnostics.mockResolvedValue(result);
    const res = await get("/api/admin/observability/diagnostics");
    expect(res.statusCode).toBe(status);
    expect(res.json()).toEqual(result);
  });
});

describe("GET /api/admin/observability/logs", () => {
  const lines = [
    { level: "info",  source: "etl.eci", msg: "a" },
    { level: "error", source: "etl.eci", msg: "b" },
    { level: "error", source: "api",     msg: "c" },
  ].map((e) => JSON.stringify(e));

  it("filters by level and source and caps at limit", async () => {
    m.lrange.mockResolvedValue([...lines, "not json"]);
    const res = await get("/api/admin/observability/logs?level=error&source=etl&limit=5");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ entries: [{ level: "error", source: "etl.eci", msg: "b" }], total: 1 });
    expect(m.lrange).toHaveBeenCalledWith("obs:logs", 0, 19);
    expect(m.disconnect).toHaveBeenCalled();
    expect(m.on).toHaveBeenCalledWith("error", expect.any(Function));
  });

  it("defaults to 100 entries and no filter", async () => {
    m.lrange.mockResolvedValue(lines);
    const res = await get("/api/admin/observability/logs?level=");
    expect(res.json().total).toBe(3);
    expect(m.lrange).toHaveBeenCalledWith("obs:logs", 0, 399);
  });

  it("answers 200 with the Redis unavailable body when Redis fails", async () => {
    m.lrange.mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await get("/api/admin/observability/logs");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ entries: [], total: 0, error: "Redis unavailable" });
  });

  it.each(["limit=501", "limit=0", "limit=abc", "level=fatal", `source=${"x".repeat(101)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/admin/observability/logs?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
    expect(m.lrange).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/observability/recovery", () => {
  it("requeues all failed jobs", async () => {
    m.requeueAllFailed.mockResolvedValue([{ queue: "api-fetch", requeued: 2 }]);
    const res = await post("/api/admin/observability/recovery", { action: "requeue-all", limit: 10 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ results: [{ queue: "api-fetch", requeued: 2 }] });
    expect(m.requeueAllFailed).toHaveBeenCalledWith(10);
  });

  it("requeues one queue with the default limit", async () => {
    m.requeueFailed.mockResolvedValue({ queue: "source-sync", requeued: 1 });
    const res = await post("/api/admin/observability/recovery", { action: "requeue", queue: "source-sync" });
    expect(res.json()).toEqual({ result: { queue: "source-sync", requeued: 1 } });
    expect(m.requeueFailed).toHaveBeenCalledWith("source-sync", 50);
  });

  it("drains a queue", async () => {
    m.drainQueue.mockResolvedValue({ drained: 4 });
    const res = await post("/api/admin/observability/recovery", { action: "drain", queue: "image-ingest" });
    expect(res.json()).toEqual({ result: { drained: 4 } });
  });

  it.each(["requeue", "drain"])("rejects %s on an unknown queue with the old 400", async (action) => {
    const res = await post("/api/admin/observability/recovery", { action, queue: "nope" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid queue name" });
    expect(m.requeueFailed).not.toHaveBeenCalled();
    expect(m.drainQueue).not.toHaveBeenCalled();
  });

  it.each([[{ action: "explode" }], [undefined]])("rejects an unknown or missing action (%j) with the old 400", async (body) => {
    const res = await post("/api/admin/observability/recovery", body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Unknown action. Use: requeue-all | requeue | drain" });
  });
});

describe("POST /api/admin/observability/recovery: body validation", () => {
  const raw = (payload: string, contentType = "application/json") =>
    app.inject({ method: "POST", url: "/api/admin/observability/recovery", headers: { cookie: admin, "content-type": contentType }, payload });

  it.each(["{bad", ""])("answers the old Unknown action 400 for a malformed or empty body (%j)", async (payload) => {
    const res = await raw(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Unknown action. Use: requeue-all | requeue | drain" });
  });

  it("reads a JSON body sent as text/plain, like req.json() did", async () => {
    m.requeueAllFailed.mockResolvedValue([]);
    const res = await raw(JSON.stringify({ action: "requeue-all" }), "text/plain");
    expect(res.statusCode).toBe(200);
    expect(m.requeueAllFailed).toHaveBeenCalledWith(50);
  });

  it.each([1e9, -5, "Infinity", 2.5])("rejects limit %j with 400 before touching the queues", async (limit) => {
    const res = await post("/api/admin/observability/recovery", { action: "requeue-all", limit });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid request body" });
    expect(m.requeueAllFailed).not.toHaveBeenCalled();
  });

  it.each([0, null, ""])("treats limit %j as the default 50, like Number(limit) || 50", async (limit) => {
    m.requeueAllFailed.mockResolvedValue([]);
    await post("/api/admin/observability/recovery", { action: "requeue-all", limit });
    expect(m.requeueAllFailed).toHaveBeenCalledWith(50);
  });

  it("rejects a __proto__ key (prototype poisoning) as a malformed body", async () => {
    const res = await raw('{"action":"requeue-all","__proto__":{"x":1}}');
    expect(res.statusCode).toBe(400);
    expect(m.requeueAllFailed).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/scrapers/:source/run", () => {
  it("enqueues a manual sync", async () => {
    m.apiFetchQueue.add.mockResolvedValue({ id: "job-1" });
    const res = await post("/api/admin/scrapers/PRS_INDIA/run");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ jobId: "job-1", source: "PRS_INDIA" });
    expect(m.apiFetchQueue.add).toHaveBeenCalledWith(
      "manual-sync", { source: "PRS_INDIA" }, { jobId: expect.stringMatching(/^manual-sync:PRS_INDIA:\d+$/) },
    );
  });

  it("refuses the locked MyNeta source without queueing a probe (Story 5.6)", async () => {
    const res = await post("/api/admin/scrapers/ADR_MYNETA/run");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Source locked: ADR permission not recorded" });
    expect(m.apiFetchQueue.add).not.toHaveBeenCalled();
  });

  it("rejects an unknown source with the flattened Zod error", async () => {
    const res = await post("/api/admin/scrapers/BOGUS/run");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: "Invalid source",
      details: { formErrors: [expect.stringContaining("Invalid enum value")], fieldErrors: {} },
    });
    expect(m.apiFetchQueue.add).not.toHaveBeenCalled();
  });

  it("hides queue errors behind a 500", async () => {
    m.apiFetchQueue.add.mockRejectedValue(new Error("Redis: NOAUTH"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => spy.mockRestore());
    const res = await post("/api/admin/scrapers/ECI_PORTAL/run");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("Bull Board at /api/admin/queues", () => {
  it("serves the UI as HTML to an ADMIN", async () => {
    const res = await get("/api/admin/queues");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.body).toContain("/api/admin/queues");
  });

  it("knows the ETL and source-sync queues and not the image-ingest queue", async () => {
    for (const name of ["api-fetch", "source-sync"]) {
      expect((await get(`/api/admin/queues/api/queues/${name}/job-data-schema`)).statusCode).toBe(200);
    }
    expect((await get("/api/admin/queues/api/queues/image-ingest/job-data-schema")).statusCode).toBe(404);
  });
});

describe("GET /api/admin/gaps (Story 12.6)", () => {
  const get = (q = "", cookie?: string) => app.inject({ method: "GET", url: `/api/admin/gaps${q}`, headers: cookie ? { cookie } : {} });
  it("is for an ADMIN only and pages within 100", async () => {
    getGapReport.mockResolvedValue({ total: 0 });
    expect((await get()).statusCode).toBe(401);
    expect((await get("", await sessionCookie("MODERATOR"))).statusCode).toBe(403);
    const admin = await sessionCookie("ADMIN");
    expect((await get("?limit=101", admin)).statusCode).toBe(400);
    expect((await get("?limit=100&offset=5", admin)).json()).toEqual({ total: 0 });
    expect(getGapReport).toHaveBeenCalledWith(100, 5);
  });
});

describe("GET /api/admin/coverage (Story 8.9)", () => {
  const get = (q = "", cookie?: string) => app.inject({ method: "GET", url: `/api/admin/coverage${q}`, headers: cookie ? { cookie } : {} });

  it("needs ADMIN", async () => {
    expect((await get()).statusCode).toBe(401);
    expect((await get("", moderator)).statusCode).toBe(403);
    expect(m.getCoverage).not.toHaveBeenCalled();
  });

  it("returns the report, narrowed by institution and seats", async () => {
    const report = { generatedAt: "2026-12-17T00:00:00.000Z", layers: [], tiers: [], states: [] };
    m.getCoverage.mockResolvedValue(report);
    const all = await get("", admin);
    expect([all.statusCode, all.json()]).toEqual([200, { ...report, duplicates: { people: 4, duplicates: 1, rate: 0.25 } }]);
    await get("?institution=lok-sabha&seats=true", admin);
    expect(m.getCoverage.mock.calls).toEqual([[{ institution: undefined, seatsOnly: false }], [{ institution: "lok-sabha", seatsOnly: true }]]);
  });

  it("Story 9.6 AC 3: State Minister Coverage per State, scoped to the State councils of ministers", async () => {
    const report = { generatedAt: "2026-12-19T00:00:00.000Z", layers: [], tiers: [], states: [
      { layer: "STATE", tier: "B", state: { code: "IN-TN", name: "Tamil Nadu" }, positions: 1, vacant: 0, covered: 1, coverage: 1, oldestLastChecked: null },
    ] };
    m.getCoverage.mockResolvedValue(report);
    const res = await get("?institution=state-council-of-ministers", admin);
    expect(m.getCoverage).toHaveBeenCalledWith({ institution: "state-council-of-ministers", seatsOnly: false });
    expect(res.json().states).toEqual(report.states);
  });

  it("is 404 for an unknown institution and 400 for a bad query", async () => {
    m.getCoverage.mockResolvedValue(null);
    expect((await get("?institution=nope", admin)).statusCode).toBe(404);
    expect((await get("?seats=maybe", admin)).statusCode).toBe(400);
  });
});
