import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  retrieveRelevantChunks: vi.fn(), generateAnswerCard: vi.fn(), templateCard: vi.fn(), enforceRateLimit: vi.fn(),
  autoCheckResponse: vi.fn(), auditEvent: vi.fn(), findByKey: vi.fn(), findBySlug: vi.fn(), saveCard: vi.fn(),
  takeAskLlmCall: vi.fn(),
}));
vi.mock("@/lib/answer/cap", () => ({ takeAskLlmCall: m.takeAskLlmCall }));
vi.mock("@/lib/rag/knowledge", () => ({ retrieveRelevantChunks: m.retrieveRelevantChunks }));
vi.mock("@/lib/answer/generate", () => ({ generateAnswerCard: m.generateAnswerCard, templateCard: m.templateCard, isOffline: () => !process.env.ANTHROPIC_API_KEY }));
vi.mock("@/lib/answer/store", () => ({ findByKey: m.findByKey, findBySlug: m.findBySlug, saveCard: m.saveCard, isStale: async () => false }));
// Story 12.6 parts have their own tests (ask-office-holder, classify, relevance).
vi.mock("@/lib/data/gap", () => ({ writeGap: async () => ({ id: "g" }) }));
vi.mock("@/lib/answer/relevance", () => ({ isRelevant: () => true }));
vi.mock("@/lib/security/rate-limiter", () => ({ enforceRateLimit: m.enforceRateLimit }));
vi.mock("@/lib/moderation/service", () => ({ autoCheckResponse: m.autoCheckResponse }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent }));

import { afterEach } from "vitest";
import { testApp } from "@/routes/__tests__/helpers";
import { answerKey, answerSlug } from "@/lib/answer/key";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const chunks = [
  { id: "c75", title: "Article 75", articleRefs: ["75"] },
  { id: "c2", title: "Basic structure", articleRefs: [] },
];
const gen = {
  question: "who appoints the pm", shortAnswer: "The President.", why: "Art 75.",
  block: { type: "article", ref: "Art. 75", quote: "The PM is appointed by the President.", highlight: "appointed" },
  citations: [], followUps: ["a", "b", "c"], provenance: { asOf: "2026-12-15", sources: [], neutralityChecked: true },
};
const today = new Date().toISOString().slice(0, 10);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ANTHROPIC_API_KEY = "k";
  m.enforceRateLimit.mockResolvedValue({ blocked: false, headers: {} });
  m.retrieveRelevantChunks.mockReturnValue(chunks);
  m.generateAnswerCard.mockResolvedValue(gen);
  m.autoCheckResponse.mockReturnValue({ safe: true, issues: [], neutralityScore: 1 });
  m.findByKey.mockResolvedValue(null);
  m.findBySlug.mockResolvedValue(null);
  m.saveCard.mockImplementation(async (_k: string, c: unknown) => c);
  m.takeAskLlmCall.mockResolvedValue(true);
});

afterEach(() => { delete process.env.ANTHROPIC_API_KEY; });
const ask = (payload: unknown) => app.inject({ method: "POST", url: "/api/ask", payload: payload as object });

describe("POST /api/ask", () => {
  it("returns a cached card without generating", async () => {
    const card = { ...gen, slug: "s-1" };
    m.findByKey.mockResolvedValue(card);
    const res = await ask({ question: "who appoints the pm" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "answered", card });
    expect(m.generateAnswerCard).not.toHaveBeenCalled();
  });

  it("generates, checks neutrality on the card text, saves with slug", async () => {
    const res = await ask({ question: "who appoints the pm" });
    const key = answerKey("who appoints the pm", today);
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("answered");
    expect(m.findByKey).toHaveBeenCalledWith(key);
    expect(m.retrieveRelevantChunks).toHaveBeenCalledWith("who appoints the pm", 5);
    expect(m.autoCheckResponse).toHaveBeenCalledWith("who appoints the pm\nThe President.\nArt 75.\nArt. 75 The PM is appointed by the President.\na\nb\nc");
    expect(m.saveCard).toHaveBeenCalledWith(key, { ...gen, slug: answerSlug("who appoints the pm", key) });
  });

  it("no_sourced_answer with nearest links when the generator returns null", async () => {
    m.generateAnswerCard.mockResolvedValue(null);
    const res = await ask({ question: "who appoints the pm" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: "no_sourced_answer", question: "who appoints the pm",
      nearest: [
        { ref: "Art. 75", label: "Article 75", href: "/constitution?article=75" },
        { ref: "Basic structure", label: "Basic structure", href: "/power-explorer" },
      ],
      missing: { office: null, layer: "UNION" }, // Story 12.6
    });
    expect(m.saveCard).not.toHaveBeenCalled();
  });

  it("neutrality block gives no_sourced_answer, audits, saves nothing", async () => {
    m.autoCheckResponse.mockReturnValue({ safe: false, issues: ["x"], neutralityScore: 0.1 });
    const res = await ask({ question: "who appoints the pm" });
    expect(res.json().status).toBe("no_sourced_answer");
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "ask.neutrality_block" }));
    expect(m.saveCard).not.toHaveBeenCalled();
  });

  it("output check: an unsourced name ships the template card and is audited (Story 12.4)", async () => {
    const template = { ...gen, shortAnswer: "Article 75", why: "", followUps: ["x", "y", "z"] };
    m.templateCard.mockReturnValue(template);
    m.generateAnswerCard.mockResolvedValue({ ...gen, shortAnswer: "Jawaharlal Nehru appoints the PM." });
    const res = await ask({ question: "who appoints the pm" });
    expect(res.json()).toEqual({ status: "answered", card: expect.objectContaining({ shortAnswer: "Article 75" }) });
    expect(m.templateCard).toHaveBeenCalledWith("who appoints the pm", today, chunks[0]);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({
      action: "ask.output_check_fail", result: "blocked", payload: { question: "who appoints the pm", unsourced: ["Jawaharlal Nehru"] } }));
    expect(m.saveCard).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ shortAnswer: "Article 75" }));
  });

  it("output check passes a sourced card unchanged and skips offline template cards", async () => {
    await ask({ question: "who appoints the pm" });
    expect(m.templateCard).not.toHaveBeenCalled();
    delete process.env.ANTHROPIC_API_KEY;
    m.generateAnswerCard.mockResolvedValue({ ...gen, shortAnswer: "Jawaharlal Nehru." });
    await ask({ question: "who appoints the pm" });
    expect(m.templateCard).not.toHaveBeenCalled();
    expect(m.auditEvent).not.toHaveBeenCalled();
  });

  it("neutrality scan also covers the question and follow-ups", async () => {
    m.generateAnswerCard.mockResolvedValue({ ...gen, followUps: ["vote for party X", "b", "c"] });
    await ask({ question: "who appoints the pm" });
    expect(m.autoCheckResponse.mock.calls[0][0]).toContain("vote for party X");
    expect(m.autoCheckResponse.mock.calls[0][0]).toContain("who appoints the pm");
  });

  it("keeps a Tamil question; emoji-only is 400", async () => {
    const q = "பிரதமரை யார் நியமிக்கிறார்?";
    expect((await ask({ question: q })).statusCode).toBe(200);
    expect(m.retrieveRelevantChunks).toHaveBeenCalledWith("பிரதமரை யார் நியமிக்கிறார்?", 5);
    const res = await ask({ question: "🙂🙂" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid request" });
  });

  it("stores offline cards under an offline: key and offline- slug", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await ask({ question: "who appoints the pm" });
    const hash = answerKey("who appoints the pm", today);
    expect(m.findByKey).toHaveBeenCalledWith(`offline:${hash}`);
    expect(m.saveCard).toHaveBeenCalledWith(`offline:${hash}`, expect.objectContaining({ slug: `offline-${answerSlug("who appoints the pm", hash)}` }));
  });

  it("counts one LLM call on a cache miss, none on a hit or without a key", async () => {
    await ask({ question: "who appoints the pm" });
    expect(m.takeAskLlmCall).toHaveBeenCalledTimes(1);
    expect(m.takeAskLlmCall).toHaveBeenCalledWith("card");
    expect(m.generateAnswerCard).toHaveBeenCalledWith("who appoints the pm", today, chunks, { offline: false });
    m.findByKey.mockResolvedValueOnce({ ...gen, slug: "s-1" });
    await ask({ question: "who appoints the pm" });
    delete process.env.ANTHROPIC_API_KEY;
    await ask({ question: "who appoints the pm" });
    expect(m.takeAskLlmCall).toHaveBeenCalledTimes(1);
  });

  it("past the LLM cap or with Redis down (cap says no): template card under the offline key, still answered", async () => {
    m.takeAskLlmCall.mockResolvedValue(false);
    const res = await ask({ question: "who appoints the pm" });
    const hash = answerKey("who appoints the pm", today);
    expect(res.json().status).toBe("answered");
    expect(m.findByKey).toHaveBeenNthCalledWith(1, hash);
    expect(m.findByKey).toHaveBeenNthCalledWith(2, `offline:${hash}`);
    expect(m.generateAnswerCard).toHaveBeenCalledWith("who appoints the pm", today, chunks, { offline: true });
    expect(m.saveCard).toHaveBeenCalledWith(`offline:${hash}`, expect.objectContaining({ slug: `offline-${answerSlug("who appoints the pm", hash)}` }));
  });

  it("past the LLM cap: a stored offline card is served without generating", async () => {
    m.takeAskLlmCall.mockResolvedValue(false);
    const card = { ...gen, slug: "offline-s-1" };
    m.findByKey.mockResolvedValueOnce(null).mockResolvedValueOnce(card);
    const res = await ask({ question: "who appoints the pm" });
    expect(res.json()).toEqual({ status: "answered", card });
    expect(m.generateAnswerCard).not.toHaveBeenCalled();
  });

  it("accepts 500 Devanagari characters with emoji, rejects 501", async () => {
    const q = ("भारत🙂" as string).repeat(100).slice(0, 500);
    expect(q.length).toBe(500);
    expect((await ask({ question: q })).statusCode).toBe(200);
    expect((await ask({ question: "a".repeat(501) })).statusCode).toBe(400);
  });

  it("keys on today's UTC date by default and on `on` when given", async () => {
    await ask({ question: "q one" });
    expect(m.findByKey).toHaveBeenLastCalledWith(answerKey("q one", today));
    await ask({ question: "q one", on: "1977-03-24" });
    expect(m.findByKey).toHaveBeenLastCalledWith(answerKey("q one", "1977-03-24"));
    expect((await ask({ question: "q one", on: "1977-3-24" })).statusCode).toBe(400);
  });

  it("429 when rate limited", async () => {
    m.enforceRateLimit.mockResolvedValue({ blocked: true, headers: {} });
    const res = await ask({ question: "q one" });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "AI assistant rate limit reached. Please wait a moment." });
  });

  it("500 envelope when the generator throws, nothing saved", async () => {
    m.generateAnswerCard.mockRejectedValue(new Error("api down"));
    const res = await ask({ question: "q one" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
    expect(m.saveCard).not.toHaveBeenCalled();
  });
});

describe("GET /api/answers/:slug", () => {
  it("200 with the card", async () => {
    m.findBySlug.mockResolvedValue({ card: { ...gen, slug: "abc-123" } });
    const res = await app.inject({ method: "GET", url: "/api/answers/abc-123" });
    expect(res.statusCode).toBe(200);
    expect(res.json().slug).toBe("abc-123");
  });
  it("404 for an unknown slug", async () => {
    const res = await app.inject({ method: "GET", url: "/api/answers/unknown-slug-1" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });
  it("400 for a malformed slug", async () => {
    expect((await app.inject({ method: "GET", url: "/api/answers/BAD_SLUG!" })).statusCode).toBe(400);
  });
});
