import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  retrieveRelevantChunks: vi.fn(), generateResponse: vi.fn(), enforceRateLimit: vi.fn(),
  autoCheckResponse: vi.fn(), auditEvent: vi.fn(),
}));
vi.mock("@/lib/rag/knowledge", () => ({ retrieveRelevantChunks: m.retrieveRelevantChunks }));
vi.mock("@/lib/rag/generator", () => ({ generateResponse: m.generateResponse }));
vi.mock("@/lib/security/rate-limiter", () => ({ enforceRateLimit: m.enforceRateLimit }));
vi.mock("@/lib/moderation/service", () => ({ autoCheckResponse: m.autoCheckResponse }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent }));

import { sessionCookie, testApp } from "@/routes/__tests__/helpers";
import { getRateMultiplier } from "@/lib/auth/permissions";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const response = { answer: "Article 21 protects life and liberty.", citations: [{ article: "21" }], confidence: 0.9 };
beforeEach(() => {
  vi.clearAllMocks();
  m.enforceRateLimit.mockResolvedValue({ blocked: false, headers: {} });
  m.retrieveRelevantChunks.mockReturnValue([{ id: "c1" }]);
  m.generateResponse.mockResolvedValue(response);
  m.autoCheckResponse.mockReturnValue({ safe: true, issues: [], neutralityScore: 1 });
});

const ask = (payload: unknown, headers: Record<string, string> = {}) => app.inject({
  method: "POST", url: "/api/assistant", headers: { "content-type": "application/json", ...headers },
  payload: typeof payload === "string" ? payload : JSON.stringify(payload),
});

describe("POST /api/assistant", () => {
  it("answers with the generator's response, rate-limited per IP when anonymous", async () => {
    const res = await ask({ message: "  What is Article 21?  " });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(response);
    expect(m.enforceRateLimit).toHaveBeenCalledWith("127.0.0.1", "ai", getRateMultiplier(undefined));
    expect(m.retrieveRelevantChunks).toHaveBeenCalledWith("What is Article 21?", 5);
    expect(m.generateResponse).toHaveBeenCalledWith("What is Article 21?", [], [{ id: "c1" }]);
  });

  it("uses the session user id and role multiplier for the AI limit", async () => {
    await ask({ message: "hi", history: [{ role: "user", content: "x" }] }, { cookie: await sessionCookie("MODERATOR", "u-9") });
    expect(m.enforceRateLimit).toHaveBeenCalledWith("u-9", "ai", getRateMultiplier("MODERATOR"));
    expect(m.generateResponse).toHaveBeenCalledWith("hi", [{ role: "user", content: "x" }], [{ id: "c1" }]);
  });

  it("adds the scanner disclaimer when the check is safe but has one", async () => {
    m.autoCheckResponse.mockReturnValue({ safe: true, issues: [], neutralityScore: 0.8, disclaimer: "Note." });
    expect((await ask({ message: "hi" })).json()).toEqual({ ...response, disclaimer: "Note." });
  });

  it("replaces an unsafe answer and audits the block", async () => {
    m.autoCheckResponse.mockReturnValue({ safe: false, issues: ["a", "b", "c", "d"], neutralityScore: 0.2 });
    const res = await ask({ message: "hi" }, { cookie: await sessionCookie("USER", "u-1") });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ...response,
      answer: "I can provide factual constitutional information on this topic. Please ask about a specific constitutional article, law, or official government process.",
      disclaimer: "LokTantra only provides constitutionally grounded, politically neutral civic information.",
    });
    expect(m.auditEvent).toHaveBeenCalledWith({
      action: "assistant.neutrality_block", userId: "u-1", ipAddress: "127.0.0.1",
      payload: { issues: ["a", "b", "c"], score: 0.2 }, result: "blocked", reason: "Neutrality scanner flagged response",
    });
  });

  it("429 with the limiter headers when blocked", async () => {
    m.enforceRateLimit.mockResolvedValue({ blocked: true, headers: { "X-RateLimit-Limit": "10", "X-RateLimit-Remaining": "0" } });
    const res = await ask({ message: "hi" });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "AI assistant rate limit reached. Please wait a moment." });
    expect(res.headers["x-ratelimit-limit"]).toBe("10");
    expect(m.generateResponse).not.toHaveBeenCalled();
  });

  it.each(["{not json", ""])("400 Invalid JSON for body %j", async (payload) => {
    const res = await ask(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid JSON" });
  });

  it.each([{}, { message: "" }, { message: "x".repeat(2001) }, { message: "hi", history: [{ role: "system", content: "x" }] }, { message: "hi", history: [{ role: "user", content: "x".repeat(4001) }] }])(
    "400 Invalid request for %j", async (body) => {
      const res = await ask(body);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "Invalid request", details: expect.any(Array) });
      expect(m.generateResponse).not.toHaveBeenCalled();
    });
});
