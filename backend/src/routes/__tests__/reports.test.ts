import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ fileReport: vi.fn(), reportStatus: vi.fn() }));
vi.mock("@/lib/updater/report", async (orig) => ({
  ...(await orig<typeof import("@/lib/updater/report")>()), fileReport: m.fileReport, reportStatus: m.reportStatus,
}));

import { buildApp } from "@/app";
import { testApp } from "./helpers";
import { ReportCapReached, ReportFactNotFound, ReportsPaused } from "@/lib/updater/report";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); m.fileReport.mockResolvedValue({ token: "t".repeat(43) }); });

const REF = "Person.constituency#p1";
const post = (body: unknown, a = app, headers: Record<string, string> = { "content-type": "application/json" }) =>
  a.inject({ method: "POST", url: "/api/reports", headers, payload: typeof body === "string" ? body : JSON.stringify(body) });

describe("POST /api/reports", () => {
  it("files a report and returns the token once (201)", async () => {
    const res = await post({ ref: REF, value: "Y", link: "https://eci.gov.in/a", note: "n" });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ token: "t".repeat(43) });
    expect(m.fileReport).toHaveBeenCalledWith(expect.objectContaining({ ref: REF, value: "Y", link: "https://eci.gov.in/a", note: "n" }));
    // Nothing about the reader goes to the service: no IP, no email.
    expect(Object.keys(m.fileReport.mock.calls[0][0]).sort()).toEqual(["link", "note", "ref", "value"]);
  });

  it("accepts JSON only (415)", async () => {
    const res = await post("ref=x", app, { "content-type": "application/x-www-form-urlencoded" });
    expect(res.statusCode).toBe(415);
    expect(m.fileReport).not.toHaveBeenCalled();
  });

  it("drops a filled honeypot with 204, even with an invalid body", async () => {
    for (const body of [{ ref: REF, note: "n", website: "http://spam" }, { website: "x" }]) {
      const res = await post(body);
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe("");
    }
    expect(m.fileReport).not.toHaveBeenCalled();
  });

  it("files when the honeypot is empty", async () => {
    expect((await post({ ref: REF, note: "n", website: "" })).statusCode).toBe(201);
  });

  it.each([
    [{ ref: "Person.constituency", note: "n" }],
    [{ ref: "User.email#u1", note: "n" }],
    [{ ref: "Person.nope#p1", note: "n" }],
    [{ ref: REF }],
    [{ ref: REF, note: "n", link: "javascript:alert(1)" }],
    [{ ref: REF, value: "x".repeat(501) }],
  ])("refuses an invalid body (400) %#", async (body) => {
    const res = await post(body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("Invalid request body");
    expect(m.fileReport).not.toHaveBeenCalled();
  });

  it("is 404 for a Fact that does not exist, 409 for the 21st open report", async () => {
    m.fileReport.mockRejectedValueOnce(new ReportFactNotFound("x"));
    expect((await post({ ref: REF, note: "n" })).statusCode).toBe(404);
    m.fileReport.mockRejectedValueOnce(new ReportCapReached("x"));
    expect((await post({ ref: REF, note: "n" })).statusCode).toBe(409);
    m.fileReport.mockRejectedValueOnce(new ReportsPaused("x"));
    expect((await post({ ref: REF, note: "n" })).statusCode).toBe(503); // the day's flood cap (review)
  });

  it("keeps the envelope on an unexpected error (500)", async () => {
    m.fileReport.mockRejectedValueOnce(new Error("driver detail"));
    const res = await post({ ref: REF, note: "n" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });

  it("is rate-limited at the report class (5/min/IP), the status page is not", async () => {
    const a = await buildApp({ rateLimit: "memory" });
    try {
      for (let i = 0; i < 5; i++) expect((await post({ ref: REF, note: "n" }, a)).statusCode).toBe(201);
      const res = await post({ ref: REF, note: "n" }, a);
      expect(res.statusCode).toBe(429);
      expect(res.headers["x-ratelimit-limit"]).toBe("5");
      m.reportStatus.mockResolvedValue(null);
      const status = await a.inject(`/api/reports/${"a".repeat(43)}`);
      expect(status.statusCode).toBe(404);
      expect(status.headers["x-ratelimit-limit"]).toBe("200");
    } finally { await a.close(); }
  });
});

describe("GET /api/reports/:token", () => {
  it("returns the status", async () => {
    m.reportStatus.mockResolvedValue({ ref: REF, status: "open", createdAt: "2026-12-18T10:00:00.000Z" });
    const res = await app.inject(`/api/reports/${"a".repeat(43)}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ref: REF, status: "open", createdAt: "2026-12-18T10:00:00.000Z" });
  });
  it("is 404 for an unknown token, 400 for a malformed one", async () => {
    m.reportStatus.mockResolvedValue(null);
    expect((await app.inject(`/api/reports/${"a".repeat(43)}`)).statusCode).toBe(404);
    expect((await app.inject("/api/reports/short")).statusCode).toBe(400);
    expect(m.reportStatus).toHaveBeenCalledTimes(1);
  });
});
