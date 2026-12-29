import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  constitutionPart:    { findMany: vi.fn() },
  constitutionArticle: { findMany: vi.fn(), count: vi.fn() },
  amendment:           { findMany: vi.fn(), count: vi.fn() },
  landmarkCase:        { findMany: vi.fn(), count: vi.fn() },
  writ:                { findMany: vi.fn() },
  $transaction:        vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
}));
const take = vi.hoisted(() => vi.fn());
vi.mock("@/lib/answer/cap", () => ({ takeAskLlmCall: take }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/constitution", () => {
  it("lists articles (list fields only) with total, limit and offset", async () => {
    prisma.constitutionArticle.findMany.mockResolvedValue([{ number: "14" }]);
    prisma.constitutionArticle.count.mockResolvedValue(395);
    const res = await get("/api/constitution?category=rights&limit=20&offset=40");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [{ number: "14" }], total: 395, limit: 20, offset: 40 });
    const call = prisma.constitutionArticle.findMany.mock.calls[0][0];
    expect(call).toMatchObject({ where: { category: "rights" }, take: 20, skip: 40, orderBy: { number: "asc" } });
    expect(call.select.text).toBeUndefined();
  });

  it("q searches articles and includes amendments and cases", async () => {
    prisma.constitutionArticle.findMany.mockResolvedValue([]);
    prisma.constitutionArticle.count.mockResolvedValue(0);
    expect((await get("/api/constitution?q=equality")).json()).toEqual({ data: [], total: 0, limit: 50, offset: 0 });
    const call = prisma.constitutionArticle.findMany.mock.calls[0][0];
    expect(call.where.OR).toHaveLength(3);
    expect(call.select).toHaveProperty("amendments");
    expect(prisma.constitutionArticle.count).toHaveBeenCalledWith({ where: call.where });
  });

  it("type=parts and type=writs return a data list", async () => {
    prisma.constitutionPart.findMany.mockResolvedValue([{ number: 1 }]);
    prisma.writ.findMany.mockResolvedValue([{ id: "w" }]);
    expect((await get("/api/constitution?type=parts")).json()).toEqual({ data: [{ number: 1 }] });
    expect((await get("/api/constitution?type=writs")).json()).toEqual({ data: [{ id: "w" }] });
  });

  it("type=amendments and type=cases are paginated", async () => {
    prisma.amendment.findMany.mockResolvedValue([{ number: 42 }]);
    prisma.amendment.count.mockResolvedValue(106);
    prisma.landmarkCase.findMany.mockResolvedValue([{ id: "c" }]);
    prisma.landmarkCase.count.mockResolvedValue(30);
    expect((await get("/api/constitution?type=amendments&q=emergency")).json())
      .toEqual({ data: [{ number: 42 }], total: 106, limit: 50, offset: 0 });
    expect(prisma.amendment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ description: { contains: "emergency", mode: "insensitive" } }] },
    }));
    expect((await get("/api/constitution?type=cases")).json()).toEqual({ data: [{ id: "c" }], total: 30, limit: 50, offset: 0 });
    expect(prisma.landmarkCase.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
  });

  it("amendment and case lists leave out the full-text columns", async () => {
    prisma.amendment.findMany.mockResolvedValue([]);
    prisma.amendment.count.mockResolvedValue(0);
    prisma.landmarkCase.findMany.mockResolvedValue([]);
    prisma.landmarkCase.count.mockResolvedValue(0);
    await get("/api/constitution?type=amendments");
    await get("/api/constitution?type=cases");
    const am = prisma.amendment.findMany.mock.calls[0][0].select;
    expect(am).toMatchObject({ id: true, number: true, year: true, description: true, significance: true });
    expect(am).not.toHaveProperty("fullText");
    const cs = prisma.landmarkCase.findMany.mock.calls[0][0];
    expect(cs).not.toHaveProperty("include");
    expect(cs.select).toMatchObject({ id: true, name: true, citation: true, year: true, significance: true });
    for (const body of ["summary", "impact"]) expect(cs.select).not.toHaveProperty(body);
  });

  it.each(["type=x", "limit=101", "offset=-1", `q=${"q".repeat(201)}`, `category=${"c".repeat(101)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/constitution?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });

  it("hides DB errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.constitutionPart.findMany.mockRejectedValue(new Error("db down"));
    const res = await get("/api/constitution?type=parts");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/constitution/search", () => {
  beforeEach(() => {
    prisma.amendment.findMany.mockResolvedValue([]);
    prisma.landmarkCase.findMany.mockResolvedValue([]);
  });

  it("an empty q returns { results: [] } only", async () => {
    for (const url of ["/api/constitution/search", "/api/constitution/search?q=%20%20"]) {
      const res = await get(url);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ results: [] });
    }
  });

  it("puts an exact article number match first", async () => {
    const res = await get("/api/constitution/search?q=Article%2021");
    const body = res.json();
    expect(body.query).toBe("Article 21");
    expect(body.results[0]).toMatchObject({ id: "article-21", type: "article", number: "21", relevanceScore: 1 });
    expect(body.results[0].title).toMatch(/^Article 21 — /);
  });

  it("finds doctrines and adds DB amendments and cases", async () => {
    prisma.amendment.findMany.mockResolvedValue([{ id: "a42", number: 42, year: 1976, description: "Basic structure change", significance: null }]);
    prisma.landmarkCase.findMany.mockResolvedValue([{ id: "kes", name: "Kesavananda Bharati", year: 1973, summary: "s", significance: "basic structure" }]);
    const body = (await get("/api/constitution/search?q=basic%20structure&limit=30")).json();
    const ids = body.results.map((r: { id: string }) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["amendment-a42", "case-kes"]));
    expect(body.results.some((r: { type: string }) => r.type === "doctrine")).toBe(true);
    expect(body.results.find((r: { id: string }) => r.id === "amendment-a42"))
      .toEqual({ id: "amendment-a42", type: "amendment", title: "42th Amendment (1976)", snippet: "Basic structure change", relevanceScore: 0.7 });
    expect(body.results.find((r: { id: string }) => r.id === "case-kes"))
      .toEqual({ id: "case-kes", type: "case", title: "Kesavananda Bharati", snippet: "basic structure", relevanceScore: 0.65, caseYear: 1973 });
  });

  it("still answers from static data when the DB fails", async () => {
    prisma.amendment.findMany.mockRejectedValue(new Error("db down"));
    const res = await get("/api/constitution/search?q=Article%2021");
    expect(res.statusCode).toBe(200);
    expect(res.json().results[0].id).toBe("article-21");
  });

  it("caps limit at 30 and defaults it to 10", async () => {
    expect((await get("/api/constitution/search?q=right&limit=100")).json().results.length).toBeLessThanOrEqual(30);
    expect((await get("/api/constitution/search?q=right")).json().results.length).toBeLessThanOrEqual(10);
    expect((await get("/api/constitution/search?q=right&limit=1")).json().results).toHaveLength(1);
  });

  it.each(["q=x&limit=abc", "q=x&limit=0", `q=${"q".repeat(501)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/constitution/search?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
  });
});

describe("POST /api/constitution/explain", () => {
  const fetchMock = vi.fn();
  const llmOn = () => { vi.stubEnv("OMNIROUTE_URL", "http://omni/v1"); vi.stubEnv("OMNIROUTE_API_KEY", "sk-test"); vi.stubEnv("OMNIROUTE_MODEL", "p/m"); };
  const says = (content: string) => fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ finish_reason: "stop", message: { content } }] }) });
  const post = (payload: string, contentType = "application/json") =>
    app.inject({ method: "POST", url: "/api/constitution/explain", payload, headers: { "content-type": contentType } });

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    take.mockReset().mockResolvedValue(true);
    vi.stubEnv("OMNIROUTE_URL", "");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ["malformed JSON", "{nope"],
    ["an empty body", ""],
    ["a null body", "null"],
    ["a non-string query", JSON.stringify({ query: 42 })],
    ["an over-long query", JSON.stringify({ query: "x".repeat(501) })],
    ["a __proto__ key", '{"query":"art 21","__proto__":{"x":1}}'],
  ])("answers 400 Invalid request body for %s", async (_name, payload) => {
    const res = await post(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid request body" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([JSON.stringify({}), JSON.stringify({ query: "   " }), JSON.stringify({ query: null })])(
    "answers 400 Query is required for %s", async (payload) => {
      const res = await post(payload);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "Query is required" });
    });

  it("without OmniRoute explains from static data, without calling the API", async () => {
    const res = await post(JSON.stringify({ query: " What is Article 21? " }));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toEqual({ explanation: expect.stringMatching(/^\*\*Article 21 — /), source: "local", query: "What is Article 21?" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without a key and no static match returns the not-in-database message", async () => {
    const res = await post(JSON.stringify({ query: "zzqx" }));
    expect(res.json()).toEqual({
      explanation: "This concept isn't in our current database. Please check our article and doctrine explorers for related information.",
      source: "local",
      query: "zzqx",
    });
  });

  it("parses a JSON body sent with another content type, like request.json() did", async () => {
    const res = await post(JSON.stringify({ query: "zzqx" }), "text/plain");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ source: "local", query: "zzqx" });
  });

  it("treats a request with no body as an invalid body", async () => {
    const res = await app.inject({ method: "POST", url: "/api/constitution/explain" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid request body" });
  });

  it("with OmniRoute calls the model and returns its text", async () => {
    llmOn();
    says("Right to life.");
    const res = await post(JSON.stringify({ query: "Explain Article 21" }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ explanation: "Right to life.", source: "ai", query: "Explain Article 21" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://omni/v1/chat/completions");
    expect(init.headers).toMatchObject({ authorization: "Bearer sk-test" });
    const sent = JSON.parse(init.body);
    expect(sent).toMatchObject({ model: "p/m", messages: [{ role: "system", content: expect.stringContaining("Reference material") }, { role: "user", content: "Explain Article 21" }] });
  });

  it("past the Ask LLM cap explains from static data, without calling the model", async () => {
    llmOn();
    take.mockResolvedValue(false);
    expect((await post(JSON.stringify({ query: "Article 21" }))).json()).toMatchObject({ source: "local" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not serve an answer that fails the neutrality check", async () => {
    llmOn();
    says("The BJP is corrupt, criminal, fascist, evil, dangerous, divisive and authoritarian.");
    expect((await post(JSON.stringify({ query: "Article 21" }))).json()).toMatchObject({ source: "local_fallback" });
  });

  it("falls back to static data when the model answers non-2xx", async () => {
    llmOn();
    fetchMock.mockResolvedValue({ ok: false, status: 529, json: async () => ({}) });
    const res = await post(JSON.stringify({ query: "Article 21" }));
    expect(res.json()).toEqual({ explanation: expect.stringMatching(/^\*\*Article 21 — /), source: "local_fallback", query: "Article 21" });
  });

  it("falls back with the unavailable message when the model throws and nothing matches", async () => {
    llmOn();
    fetchMock.mockRejectedValue(new Error("timeout"));
    const res = await post(JSON.stringify({ query: "zzqx" }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      explanation: "Unable to generate an explanation at this time. Please browse our Article and Doctrine explorers.",
      source: "local_fallback",
      query: "zzqx",
    });
  });
});

describe("GET /api/constitution/articles (citation panel, Story 1.6)", () => {
  const row = (number: string) => ({ number, title: `T${number}`, explanation: `E${number}`, isRepealed: false });

  it("returns the requested articles in the requested order, unknown omitted, never the full text", async () => {
    prisma.constitutionArticle.findMany.mockResolvedValue([row("75"), row("74")]);
    const res = await get("/api/constitution/articles?numbers=75,999,74");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [row("75"), row("74")] });
    const call = prisma.constitutionArticle.findMany.mock.calls[0][0];
    expect(call.where).toEqual({ number: { in: ["75", "999", "74"] } });
    expect(call.select).toEqual({ number: true, title: true, explanation: true, isRepealed: true });
  });

  it("dedupes repeated numbers and accepts suffixed articles", async () => {
    prisma.constitutionArticle.findMany.mockResolvedValue([row("239AA")]);
    expect((await get("/api/constitution/articles?numbers=239AA,239AA")).json()).toEqual({ data: [row("239AA")] });
    expect(prisma.constitutionArticle.findMany.mock.calls[0][0].where).toEqual({ number: { in: ["239AA"] } });
  });

  it.each(["", "numbers=", "numbers=75;drop", "numbers=1,2,3,4,5,6,7,8,9,10,11", "numbers=75&x=1", "numbers=1234"])(
    "400 on %j", async (qs) => {
      const res = await get(`/api/constitution/articles?${qs}`);
      expect(res.statusCode).toBe(400);
      expect(prisma.constitutionArticle.findMany).not.toHaveBeenCalled();
    },
  );
});
