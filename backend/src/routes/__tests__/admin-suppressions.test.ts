import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ create: vi.fn(), remove: vi.fn(), list: vi.fn(), auditEvent: vi.fn() }));
vi.mock("@/lib/data/suppression-admin", async (orig) => ({
  ...(await orig<typeof import("@/lib/data/suppression-admin")>()),
  createSuppression: m.create, deleteSuppression: m.remove, listSuppressions: m.list,
}));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent, queryAuditLog: vi.fn(), getAuditStats: vi.fn() }));

import { testApp, sessionCookie } from "./helpers";
import { SuppressionConflict, SuppressionInvalid, SuppressionNotFound } from "@/lib/data/suppression-admin";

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

const URL = "/api/admin/suppressions";
const post = (body: unknown, cookie = admin) => app.inject({ method: "POST", url: URL, headers: { cookie }, payload: body as object });
const good = { ref: "Person.photoUrl#c1", reason: "legal notice", noticeRef: "LN-7" };
const stored = { id: "s1", ref: good.ref, field: "photoUrl", reason: good.reason, noticeRef: "LN-7" };

describe("guard", () => {
  it.each([["GET", URL], ["POST", URL], ["DELETE", `${URL}/s1`]] as const)("%s %s needs ADMIN", async (method, url) => {
    expect((await app.inject({ method, url })).statusCode).toBe(401);
    expect((await app.inject({ method, url, headers: { cookie: moderator } })).statusCode).toBe(403);
    expect(Object.values(m).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it("refuses a POST that is not JSON, after the guard", async () => {
    expect((await app.inject({ method: "POST", url: URL, headers: { cookie: admin, "content-type": "text/plain" }, payload: "x" })).statusCode).toBe(415);
    expect((await app.inject({ method: "POST", url: URL, headers: { "content-type": "text/plain" }, payload: "x" })).statusCode).toBe(401);
    expect(m.create).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  it("lists 50 per page by default, filters by a Fact entity, refuses others", async () => {
    m.list.mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });
    expect((await app.inject({ method: "GET", url: URL, headers: { cookie: admin } })).statusCode).toBe(200);
    expect(m.list).toHaveBeenCalledWith({ limit: 50, offset: 0 });
    await app.inject({ method: "GET", url: `${URL}?entityType=Tenure&limit=100&offset=5`, headers: { cookie: admin } });
    expect(m.list).toHaveBeenLastCalledWith({ entityType: "Tenure", limit: 100, offset: 5 });
    for (const q of ["entityType=Constitution", "limit=101", "offset=-1"]) {
      expect((await app.inject({ method: "GET", url: `${URL}?${q}`, headers: { cookie: admin } })).statusCode).toBe(400);
    }
  });
});

describe("POST", () => {
  it("creates as the session user (never from the body), 201, audited with the Suppression id", async () => {
    m.create.mockResolvedValue({ ...stored, entityFound: true });
    const res = await post({ ...good, ref: `  ${good.ref} `, createdBy: "someone-else", userId: "x" });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ id: "s1", entityFound: true });
    expect(m.create).toHaveBeenCalledWith({ ...good, userId: "user-admin" });
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "suppression.create", resource: "Suppression", resourceId: "s1", userId: "user-admin", result: "success",
      payload: { ref: good.ref, field: "photoUrl", reason: good.reason, noticeRef: "LN-7" },
    }));
  });

  it.each([
    [{ ...good, ref: "" }], [{ ...good, ref: "x".repeat(201) }], [{ ref: good.ref }], [{ ...good, reason: "   " }],
    [{ ...good, reason: "r".repeat(501) }], [{ ...good, noticeRef: "n".repeat(201) }],
  ])("400 on a bad body %#", async (body) => {
    expect((await post(body)).statusCode).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
  });

  it.each([
    [new SuppressionInvalid("Constitution is not a Fact entity"), 400, { error: "Invalid request", reason: "Constitution is not a Fact entity" }],
    [new SuppressionConflict("Person.photoUrl#c1 is already hidden"), 409, { error: "Already hidden", reason: "Person.photoUrl#c1 is already hidden" }],
  ])("maps %s and audits the failure", async (err, code, body) => {
    m.create.mockRejectedValue(err);
    const res = await post(good);
    expect(res.statusCode).toBe(code);
    expect(res.json()).toEqual(body);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "suppression.create", result: "failure", reason: body.reason }));
  });

  it("an unexpected error is a plain 500, still audited", async () => {
    m.create.mockRejectedValue(new Error("db exploded: secret detail"));
    const res = await post(good);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("secret");
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ result: "failure", reason: "Internal server error" }));
  });
});

describe("DELETE", () => {
  it("removes, audited", async () => {
    m.remove.mockResolvedValue(stored);
    const res = await app.inject({ method: "DELETE", url: `${URL}/s1`, headers: { cookie: admin } });
    expect(res.statusCode).toBe(200);
    expect(m.remove).toHaveBeenCalledWith("s1", "user-admin");
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "suppression.delete", resourceId: "s1", result: "success", payload: { ref: good.ref, field: "photoUrl", reason: good.reason, noticeRef: "LN-7" },
    }));
  });

  it("404 when missing, audited as a failure; 400 on an over-long id", async () => {
    m.remove.mockRejectedValue(new SuppressionNotFound());
    const res = await app.inject({ method: "DELETE", url: `${URL}/nope`, headers: { cookie: admin } });
    expect(res.statusCode).toBe(404);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "suppression.delete", resourceId: "nope", result: "failure" }));
    expect((await app.inject({ method: "DELETE", url: `${URL}/${"x".repeat(65)}`, headers: { cookie: admin } })).statusCode).toBe(400);
  });
});
