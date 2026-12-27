import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn(), gates: vi.fn(), draw: vi.fn(), auditEvent: vi.fn() }));
vi.mock("@/lib/data/audit-sample", () => ({ listAuditSamples: m.list, setAuditVerdict: m.set, listDistrictGates: m.gates, drawDistrictSample: m.draw, getAccuracy: vi.fn() }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent, queryAuditLog: vi.fn(), getAuditStats: vi.fn() }));

import { testApp, sessionCookie } from "./helpers";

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

const URL = "/api/admin/audit-samples";
const patch = (body: unknown, headers: Record<string, string> = { cookie: admin }) => app.inject({ method: "PATCH", url: `${URL}/a1`, headers, payload: body as object });
const ok = { verdict: "CORRECT", secondSourceUrl: "https://b.in/x" };

it("needs ADMIN, and JSON for a write", async () => {
  expect((await app.inject({ method: "GET", url: URL })).statusCode).toBe(401);
  expect((await app.inject({ method: "GET", url: URL, headers: { cookie: moderator } })).statusCode).toBe(403);
  expect((await patch(ok, {})).statusCode).toBe(401);
  expect((await patch(ok, { cookie: moderator })).statusCode).toBe(403);
  expect((await patch("x", { cookie: admin, "content-type": "text/plain" })).statusCode).toBe(415);
  expect(m.list).not.toHaveBeenCalled();
  expect(m.set).not.toHaveBeenCalled();
});

it("GET pages 30 by default, 100 at most", async () => {
  m.list.mockResolvedValue({ data: [], total: 0, open: 0, limit: 30, offset: 0 });
  expect((await app.inject({ method: "GET", url: URL, headers: { cookie: admin } })).statusCode).toBe(200);
  expect(m.list).toHaveBeenCalledWith({ limit: 30, offset: 0 });
  for (const q of ["limit=0", "limit=101", "offset=-1"]) {
    expect((await app.inject({ method: "GET", url: `${URL}?${q}`, headers: { cookie: admin } })).statusCode).toBe(400);
  }
});

it("PATCH records the verdict as the session user; the audit row holds no link or note", async () => {
  const sample = { id: "a1", verdict: "WRONG", claim: null };
  m.set.mockResolvedValue({ from: null, sample });
  const body = { verdict: "WRONG", secondSourceUrl: "https://b.in/name", note: "left in May" };
  const res = await patch(body);
  expect([res.statusCode, res.json()]).toEqual([200, sample]);
  expect(m.set).toHaveBeenCalledWith("a1", body, "user-admin");
  expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "audit-sample.verdict", resourceId: "a1", userId: "user-admin", payload: { from: null, to: "WRONG" }, result: "success" }));
});

it("the second Source may be left out only when the claim could not be verified", async () => {
  m.set.mockResolvedValue({ from: null, sample: {} });
  expect((await patch({ verdict: "UNVERIFIED" })).statusCode).toBe(200);
  for (const bad of [{}, { verdict: "CORRECT" }, { verdict: "WRONG" }, { ...ok, verdict: "correct" }, { ...ok, secondSourceUrl: "javascript:alert(1)" }, { ...ok, note: "x".repeat(1001) }]) {
    expect((await patch(bad)).statusCode, JSON.stringify(bad).slice(0, 80)).toBe(400);
  }
  expect(m.set).toHaveBeenCalledTimes(1);
});

it("404 for an unknown sample, 409 for a hidden one, both audited as failures", async () => {
  for (const [result, code] of [[null, 404], ["hidden", 409]] as const) {
    m.set.mockResolvedValue(result);
    expect((await patch(ok)).statusCode).toBe(code);
    expect(m.auditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ resourceId: "a1", result: "failure", payload: { to: "CORRECT" } }));
  }
});

it("Story 11.3: the gate lists States and draws for one; ADMIN and JSON only; each draw and refusal is in the audit log", async () => {
  const post = (body: unknown, headers: Record<string, string> = { cookie: admin }) => app.inject({ method: "POST", url: `${URL}/districts`, headers, payload: body as object });
  m.gates.mockResolvedValue([{ holders: 3 }]);
  expect((await app.inject({ method: "GET", url: `${URL}/districts`, headers: { cookie: admin } })).json()).toEqual({ data: [{ holders: 3 }] });
  expect((await app.inject({ method: "GET", url: `${URL}/districts`, headers: { cookie: moderator } })).statusCode).toBe(403);
  expect((await post({ state: "IN-RJ" }, { cookie: moderator })).statusCode).toBe(403);
  expect((await post("x", { cookie: admin, "content-type": "text/plain" })).statusCode).toBe(415);
  for (const bad of [{}, { state: "RJ" }, { state: "LGD-1" }, { state: "IN-RJ", n: 5 }]) expect((await post(bad)).statusCode).toBe(400);
  expect(m.draw).not.toHaveBeenCalled();

  m.draw.mockResolvedValue({ drawn: 30 });
  const ok = await post({ state: "IN-RJ" });
  expect([ok.statusCode, ok.json()]).toEqual([201, { drawn: 30 }]);
  expect(m.auditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ action: "audit-sample.draw", resourceId: "IN-RJ", userId: "user-admin", payload: { drawn: 30 }, result: "success" }));
  for (const [r, code] of [["unknown", 404], ["unfinished", 409], ["no-holders", 409]] as const) {
    m.draw.mockResolvedValue(r);
    expect((await post({ state: "IN-RJ" })).statusCode).toBe(code);
    expect(m.auditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ result: "failure" }));
  }
  m.list.mockResolvedValue({});
  await app.inject({ method: "GET", url: `${URL}?state=IN-RJ`, headers: { cookie: admin } });
  expect(m.list).toHaveBeenCalledWith({ state: "IN-RJ", limit: 30, offset: 0 });
});
