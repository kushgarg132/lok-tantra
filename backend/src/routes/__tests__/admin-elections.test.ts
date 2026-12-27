import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn(), create: vi.fn(), auditEvent: vi.fn() }));
vi.mock("@/lib/data/elections", async (orig) => ({
  ...(await orig<typeof import("@/lib/data/elections")>()),
  listElections: m.list, setElectionStatus: m.set, createElection: m.create,
}));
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

const URL = "/api/admin/elections";
const patch = (id: string, body: unknown, cookie = admin) =>
  app.inject({ method: "PATCH", url: `${URL}/${id}/status`, headers: { cookie }, payload: body as object });
const row = { id: "e1", year: 2026, type: "assembly", kind: "general", status: "counting", totalSeats: 234, jurisdiction: { code: "IN-TN", name: "Tamil Nadu" } };

describe("guard", () => {
  it.each([["GET", URL], ["PATCH", `${URL}/e1/status`]] as const)("%s %s needs ADMIN", async (method, url) => {
    expect((await app.inject({ method, url, payload: method === "PATCH" ? { status: "counting" } : undefined })).statusCode).toBe(401);
    expect((await app.inject({ method, url, headers: { cookie: moderator }, payload: method === "PATCH" ? { status: "counting" } : undefined })).statusCode).toBe(403);
    expect(m.list).not.toHaveBeenCalled();
    expect(m.set).not.toHaveBeenCalled();
    expect(m.auditEvent).not.toHaveBeenCalled();
  });

  it("refuses a PATCH that is not JSON", async () => {
    const res = await app.inject({ method: "PATCH", url: `${URL}/e1/status`, headers: { cookie: admin, "content-type": "text/plain" }, payload: "counting" });
    expect(res.statusCode).toBe(415);
    expect(m.set).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  it("lists 50 per page by default and bounds limit and offset", async () => {
    m.list.mockResolvedValue({ data: [row], total: 1, limit: 50, offset: 0 });
    const res = await app.inject({ method: "GET", url: URL, headers: { cookie: admin } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: 1, data: [{ id: "e1" }] });
    expect(m.list).toHaveBeenCalledWith({ limit: 50, offset: 0 });
    for (const q of ["limit=0", "limit=101", "offset=-1"]) {
      expect((await app.inject({ method: "GET", url: `${URL}?${q}`, headers: { cookie: admin } })).statusCode).toBe(400);
    }
  });
});

describe("PATCH /:id/status", () => {
  it("sets the status and audits from and to as the session user", async () => {
    m.set.mockResolvedValue({ from: "scheduled", election: row });
    const res = await patch("e1", { status: "counting" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(row);
    expect(m.set).toHaveBeenCalledWith("e1", "counting");
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "election.status", resource: "Election", resourceId: "e1", userId: "user-admin",
      payload: { from: "scheduled", to: "counting" }, result: "success",
    }));
  });

  it("404 on an unknown Election, audited as a failure", async () => {
    m.set.mockResolvedValue(null);
    const res = await patch("nope", { status: "declared" });
    expect(res.statusCode).toBe(404);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "election.status", resourceId: "nope", result: "failure", reason: "Not found", payload: { to: "declared" },
    }));
  });

  it.each([[{}], [{ status: "closed" }], [{ status: "DECLARED" }], [{ status: 1 }]])("400 on a bad body %#", async (body) => {
    expect((await patch("e1", body)).statusCode).toBe(400);
    expect(m.set).not.toHaveBeenCalled();
    expect(m.auditEvent).not.toHaveBeenCalled();
  });
});

describe("POST (Story 10.7)", () => {
  const body = { jurisdiction: "IN-TN", type: "assembly", year: 2026, kind: "general", totalSeats: 234 };
  const post = (payload: object, headers: object = { cookie: admin }) => app.inject({ method: "POST", url: URL, headers: headers as Record<string, string>, payload });

  it("adds an Election and audits it; ADMIN and JSON only", async () => {
    expect((await post(body, {})).statusCode).toBe(401);
    expect((await post(body, { cookie: moderator })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: URL, headers: { cookie: admin, "content-type": "text/plain" }, payload: JSON.stringify(body) })).statusCode).toBe(415);
    expect(m.create).not.toHaveBeenCalled();
    m.create.mockResolvedValue(row);
    const res = await post(body);
    expect([res.statusCode, res.json()]).toEqual([201, row]);
    expect(m.create).toHaveBeenCalledWith(body);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "election.create", resourceId: "e1", payload: body, result: "success" }));
  });

  it("400 for a bad body or an unfit Jurisdiction, 409 when it exists", async () => {
    for (const bad of [{ ...body, type: "council" }, { ...body, totalSeats: 0 }, { ...body, year: "2026" }, { ...body, status: "declared" }]) expect((await post(bad)).statusCode).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
    m.create.mockResolvedValueOnce("unfit").mockResolvedValueOnce("exists");
    expect([(await post(body)).statusCode, (await post(body)).statusCode]).toEqual([400, 409]);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "election.create", result: "failure", reason: "exists" }));
  });
});
