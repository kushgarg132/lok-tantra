import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  listProposals: vi.fn(), listHeldRuns: vi.fn(), approve: vi.fn(), reject: vi.fn(), pickCandidate: vi.fn(),
  undoProposal: vi.fn(), approveRun: vi.fn(), rejectRun: vi.fn(), auditEvent: vi.fn(),
  drawSpotCheck: vi.fn(), approveBatch: vi.fn(), undoBatch: vi.fn(), listBatches: vi.fn(), reportCountsByParty: vi.fn(),
}));
vi.mock("@/lib/updater/report", () => ({ reportCountsByParty: m.reportCountsByParty }));
vi.mock("@/lib/updater/spot-check", () => ({ drawSpotCheck: m.drawSpotCheck }));
vi.mock("@/lib/updater/bulk", () => ({ approveBatch: m.approveBatch, undoBatch: m.undoBatch, listBatches: m.listBatches }));
vi.mock("@/lib/updater/review", () => ({
  listProposals: m.listProposals, listHeldRuns: m.listHeldRuns, approve: m.approve, reject: m.reject, pickCandidate: m.pickCandidate,
  undoProposal: m.undoProposal, approveRun: m.approveRun, rejectRun: m.rejectRun,
}));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent, queryAuditLog: vi.fn(), getAuditStats: vi.fn() }));

import { testApp, sessionCookie } from "./helpers";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected, ReviewStale } from "@/lib/updater/review-errors";

let app: FastifyInstance;
let admin: string;
let moderator: string;
beforeAll(async () => {
  app = await testApp();
  admin = await sessionCookie("ADMIN");
  moderator = await sessionCookie("MODERATOR");
});
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); m.auditEvent.mockResolvedValue(undefined); });

const get = (url: string, cookie = admin) => app.inject({ method: "GET", url, headers: { cookie } });
const post = (url: string, body: unknown = {}, cookie = admin) => app.inject({ method: "POST", url, headers: { cookie }, payload: body as object });

describe("guard", () => {
  it.each([
    ["GET", "/api/admin/updates"], ["GET", "/api/admin/updates/runs"], ["POST", "/api/admin/updates/c1/approve"],
    ["POST", "/api/admin/updates/c1/reject"], ["POST", "/api/admin/updates/c1/candidate"], ["POST", "/api/admin/updates/c1/undo"],
    ["POST", "/api/admin/updates/runs/r1/approve"], ["POST", "/api/admin/updates/runs/r1/reject"],
    ["POST", "/api/admin/updates/runs/r1/spot-check"], ["GET", "/api/admin/updates/batches"], ["GET", "/api/admin/updates/report-counts"],
    ["POST", "/api/admin/updates/batches/b1/approve"], ["POST", "/api/admin/updates/batches/b1/undo"],
  ] as const)("%s %s needs ADMIN", async (method, url) => {
    expect((await app.inject({ method, url })).statusCode).toBe(401);
    expect((await app.inject({ method, url, headers: { cookie: moderator } })).statusCode).toBe(403);
    expect(Object.values(m).every((f) => f.mock.calls.length === 0)).toBe(true);
  });
});

describe("content type", () => {
  it("refuses a POST that is not JSON (cross-site form defence), after the guard", async () => {
    const res = await app.inject({ method: "POST", url: "/api/admin/updates/c1/undo", headers: { cookie: admin, "content-type": "text/plain" }, payload: "x" });
    expect(res.statusCode).toBe(415);
    expect((await app.inject({ method: "POST", url: "/api/admin/updates/runs/r1/approve", headers: { cookie: admin } })).statusCode).toBe(415);
    expect(m.undoProposal).not.toHaveBeenCalled();
    expect(m.approveRun).not.toHaveBeenCalled();
    expect((await app.inject({ method: "POST", url: "/api/admin/updates/c1/undo", headers: { "content-type": "text/plain" }, payload: "x" })).statusCode).toBe(401);
  });
});

describe("GET /api/admin/updates", () => {
  it("defaults to the review view, 50 per page", async () => {
    m.listProposals.mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0, sources: [] });
    const res = await get("/api/admin/updates");
    expect(res.statusCode).toBe(200);
    expect(m.listProposals).toHaveBeenCalledWith({ view: "review", limit: 50, offset: 0 });
  });

  it("passes filters and rejects a limit over 100 or an unknown view", async () => {
    m.listProposals.mockResolvedValue({ data: [], total: 0, limit: 10, offset: 20, sources: [] });
    await get("/api/admin/updates?view=applied&source=wikidata-offices&entityType=tenure&limit=10&offset=20");
    expect(m.listProposals).toHaveBeenCalledWith({ view: "applied", source: "wikidata-offices", entityType: "tenure", limit: 10, offset: 20 });
    expect((await get("/api/admin/updates?limit=101")).statusCode).toBe(400);
    expect((await get("/api/admin/updates?view=all")).statusCode).toBe(400);
  });

  it("lists held runs with pagination", async () => {
    m.listHeldRuns.mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });
    expect((await get("/api/admin/updates/runs")).statusCode).toBe(200);
    expect(m.listHeldRuns).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  });
});

describe("actions", () => {
  it("approve calls the service with the reviewer and audits success", async () => {
    m.approve.mockResolvedValue({ edited: null });
    const res = await post("/api/admin/updates/c1/approve");
    expect(res.statusCode).toBe(200);
    expect(m.approve).toHaveBeenCalledWith("c1", "user-admin", {}, undefined, { afterHash: undefined, allowPending: undefined });
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "updates.approve", resource: "ChangeProposal", resourceId: "c1", userId: "user-admin", result: "success",
    }));
  });

  it("edit then approve is audited with the edits", async () => {
    m.approve.mockResolvedValue({ edited: { startDate: null } });
    const res = await post("/api/admin/updates/c1/approve", { after: { startDate: "1999-04-01" }, note: "gazette" });
    expect(res.statusCode).toBe(200);
    expect(m.approve).toHaveBeenCalledWith("c1", "user-admin", { startDate: "1999-04-01" }, "gazette", { afterHash: undefined, allowPending: undefined });
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "updates.edit_approve", payload: expect.objectContaining({ edits: { startDate: "1999-04-01" }, note: "gazette", result: { edited: { startDate: null } } }),
    }));
  });

  it("passes the after hash the reviewer saw and allowPending (Story 5.7)", async () => {
    m.approve.mockResolvedValue({ edited: null });
    expect((await post("/api/admin/updates/c1/approve", { afterHash: "abc123", allowPending: true })).statusCode).toBe(200);
    expect(m.approve).toHaveBeenCalledWith("c1", "user-admin", {}, undefined, { afterHash: "abc123", allowPending: true });
    expect((await post("/api/admin/updates/c1/approve", { allowPending: "yes" })).statusCode).toBe(400);
  });

  it("refuses edit values that are not text, boolean or null", async () => {
    expect((await post("/api/admin/updates/c1/approve", { after: { startDate: { $gt: 1 } } })).statusCode).toBe(400);
    expect((await post("/api/admin/updates/c1/candidate", {})).statusCode).toBe(400);
    expect(m.approve).not.toHaveBeenCalled();
  });

  it.each([
    [new ReviewNotFound("x"), 404, { error: "Not found" }],
    [new ReviewConflict("x"), 409, { error: "Already handled" }],
    [new ReviewStale("changed since it was shown"), 409, { error: "Changed", reason: "changed since it was shown" }],
    [new ReviewRejected("tenure: create needs startDate"), 422, { error: "Not applied", reason: "tenure: create needs startDate" }],
    [new ReviewInvalid("not editable: personQid"), 400, { error: "Invalid request", reason: "not editable: personQid" }],
  ])("maps %s and audits the failure", async (err, code, body) => {
    m.reject.mockRejectedValue(err);
    const res = await post("/api/admin/updates/c1/reject", { note: "n" });
    expect(res.statusCode).toBe(code);
    expect(res.json()).toEqual(body);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "updates.reject", result: "failure", reason: expect.any(String) }));
  });

  it("an unexpected error is a 500 envelope, still audited", async () => {
    m.undoProposal.mockRejectedValue(Object.assign(new Error("connection reset by Prisma"), { code: "P1001" }));
    const res = await post("/api/admin/updates/c1/undo");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "updates.undo", result: "failure", reason: "Internal server error" }));
  });

  it("candidate, undo and run actions reach their service functions", async () => {
    m.pickCandidate.mockResolvedValue({ fromCandidates: true });
    m.undoProposal.mockResolvedValue({ undoneBy: "c9" });
    m.approveRun.mockResolvedValue(undefined);
    m.rejectRun.mockResolvedValue({ rejected: 3 });
    expect((await post("/api/admin/updates/c1/candidate", { personId: "p2" })).json()).toEqual({ fromCandidates: true });
    expect((await post("/api/admin/updates/c1/undo")).json()).toEqual({ undoneBy: "c9" });
    expect((await post("/api/admin/updates/runs/r1/approve")).json()).toEqual({ ok: true });
    expect((await post("/api/admin/updates/runs/r1/reject", { note: "broken page" })).json()).toEqual({ rejected: 3 });
    expect(m.pickCandidate).toHaveBeenCalledWith("c1", "p2", "user-admin");
    expect(m.rejectRun).toHaveBeenCalledWith("r1", "user-admin", "broken page");
    expect(m.auditEvent.mock.calls.map((c) => c[0].action)).toEqual(["updates.pick_candidate", "updates.undo", "updates.run_approve", "updates.run_reject"]);
  });
});

describe("bulk approval (Story 8.10)", () => {
  it("draws a spot-check for one group", async () => {
    m.drawSpotCheck.mockResolvedValue({ batchId: "b1", sample: 10, total: 400 });
    const res = await post("/api/admin/updates/runs/r1/spot-check", { entityType: "person", op: "create", reviewGroup: "IN-RJ" });
    expect(res.json()).toEqual({ batchId: "b1", sample: 10, total: 400 });
    expect(m.drawSpotCheck).toHaveBeenCalledWith({ runId: "r1", entityType: "person", op: "create", reviewGroup: "IN-RJ" }, "user-admin");
    expect((await post("/api/admin/updates/runs/r1/spot-check", { op: "create" })).statusCode).toBe(400);
  });

  it("a bulk approval writes one audit row with the count; so does the undo", async () => {
    m.approveBatch.mockResolvedValue({ applied: 390, failed: 0 });
    m.undoBatch.mockResolvedValue({ undone: 390, failed: 0, reasons: [] });
    expect((await post("/api/admin/updates/batches/b1/approve")).json()).toEqual({ applied: 390, failed: 0 });
    expect(m.auditEvent).toHaveBeenCalledTimes(1);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "updates.bulk_approve", resource: "ReviewBatch", resourceId: "b1", userId: "user-admin", result: "success", payload: { result: { applied: 390, failed: 0 } },
    }));
    await post("/api/admin/updates/batches/b1/undo");
    expect(m.auditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ action: "updates.bulk_undo", payload: { result: { undone: 390, failed: 0, reasons: [] } } }));
  });

  it("answers 422 with the reason while the spot-check is open or failed", async () => {
    m.approveBatch.mockRejectedValue(new ReviewRejected("3 of 10 spot-check items are still open"));
    const res = await post("/api/admin/updates/batches/b1/approve");
    expect([res.statusCode, res.json().reason]).toEqual([422, "3 of 10 spot-check items are still open"]);
  });

  it("lists batches, at most 100 a page", async () => {
    m.listBatches.mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });
    expect((await get("/api/admin/updates/batches")).statusCode).toBe(200);
    expect(m.listBatches).toHaveBeenCalledWith({ limit: 50, offset: 0 });
    expect((await get("/api/admin/updates/batches?limit=101")).statusCode).toBe(400);
  });
});

describe("GET /api/admin/updates/report-counts (Story 13.6)", () => {
  it("returns the counts by party", async () => {
    const counts = { data: [{ party: "Party One", open: 3 }], notAboutPerson: 1, total: 4 };
    m.reportCountsByParty.mockResolvedValue(counts);
    const res = await get("/api/admin/updates/report-counts");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(counts);
  });
});
