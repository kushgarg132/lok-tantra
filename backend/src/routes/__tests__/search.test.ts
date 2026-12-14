import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  search: vi.fn(), searchAndAnswer: vi.fn(), getESClient: vi.fn(),
  ensureIndices: vi.fn(), dropAndRecreate: vi.fn(),
  indexConstitution: vi.fn(), indexInstitutions: vi.fn(), indexRepresentatives: vi.fn(), indexElections: vi.fn(),
}));
vi.mock("@/lib/search/retriever", () => ({ search: m.search }));
vi.mock("@/lib/search/rag-pipeline", () => ({ searchAndAnswer: m.searchAndAnswer }));
vi.mock("@/lib/search/client", () => ({ getESClient: m.getESClient }));
vi.mock("@/lib/search/indices", () => ({ ensureIndices: m.ensureIndices, dropAndRecreate: m.dropAndRecreate }));
vi.mock("@/lib/search/indexers/constitution.indexer", () => ({ indexConstitution: m.indexConstitution }));
vi.mock("@/lib/search/indexers/institutions.indexer", () => ({ indexInstitutions: m.indexInstitutions }));
vi.mock("@/lib/search/indexers/representatives.indexer", () => ({ indexRepresentatives: m.indexRepresentatives }));
vi.mock("@/lib/search/indexers/elections.indexer", () => ({ indexElections: m.indexElections }));

import { testApp } from "@/routes/__tests__/helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const ALL = ["constitution", "representative", "institution", "election"];

describe("GET /api/search", () => {
  it("returns the empty result for a blank query without searching", async () => {
    const res = await app.inject({ url: "/api/search?q=%20%20" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ hits: [], total: 0, took: 0, query: "" });
    expect(m.search).not.toHaveBeenCalled();
  });

  it("passes the parsed options to search() and returns its result as is", async () => {
    const result = { hits: [{ id: "a" }], total: 1, took: 5, query: "article 21" };
    m.search.mockResolvedValue(result);
    const res = await app.inject({
      url: "/api/search?q=%20article%2021%20&limit=99&mode=semantic&domains=constitution,bogus,election&state=MH&year=2019",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(result);
    expect(m.search).toHaveBeenCalledWith({
      q: "article 21", domains: ["constitution", "election"], limit: 30, mode: "semantic",
      filters: { state: "MH", party: undefined, chamber: undefined, category: undefined, branch: undefined, year: 2019 },
    });
  });

  it("defaults: limit 10, hybrid mode (also for an unknown mode), all domains", async () => {
    m.search.mockResolvedValue({ hits: [], total: 0, took: 1, query: "x" });
    await app.inject({ url: "/api/search?q=x&mode=weird" });
    expect(m.search).toHaveBeenCalledWith(expect.objectContaining({ limit: 10, mode: "hybrid", domains: ALL }));
  });

  it("answer=true returns the answer envelope from searchAndAnswer", async () => {
    m.searchAndAnswer.mockResolvedValue({ hits: [{ id: "h" }], took: 7, intent: "constitution", answer: { text: "A" } });
    const res = await app.inject({ url: "/api/search?q=rights&answer=true&limit=5" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      hits: [{ id: "h" }], total: 1, took: 7, query: "rights", domains: ALL, intent: "constitution", answer: { text: "A" },
    });
    expect(m.searchAndAnswer).toHaveBeenCalledWith("rights", ALL, [], 5);
  });

  it.each(["limit=abc", "limit=0", "year=19x"])("rejects %s with 400", async (q) => {
    const res = await app.inject({ url: `/api/search?q=x&${q}` });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
    expect(m.search).not.toHaveBeenCalled();
  });

  it("keeps the 500 body with empty hits when search fails", async () => {
    m.search.mockRejectedValue(new Error("ES down"));
    const res = await app.inject({ url: "/api/search?q=budget" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Search failed", hits: [], total: 0, took: 0, query: "budget" });
  });
});

describe("/api/search/index", () => {
  const client = { cluster: { health: vi.fn() } };
  const okIndexers = () => {
    m.indexConstitution.mockResolvedValue({ indexed: 3 });
    m.indexInstitutions.mockResolvedValue({ indexed: 2 });
    m.indexRepresentatives.mockRejectedValue(new Error("boom"));
    m.indexElections.mockResolvedValue({ indexed: 1 });
  };
  const post = (payload?: string, headers: Record<string, string> = {}) => app.inject({
    method: "POST", url: "/api/search/index", payload,
    headers: payload === undefined ? headers : { "content-type": "application/json", ...headers },
  });

  it("POST indexes every domain and isolates a failing indexer", async () => {
    m.getESClient.mockReturnValue(client);
    okIndexers();
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true, took: expect.any(Number), total: 6, reset: false,
      summary: {
        constitution: { indexed: 3 }, institutions: { indexed: 2 },
        representatives: { indexed: 0, error: "Error: boom" }, elections: { indexed: 1 },
      },
    });
    expect(m.ensureIndices).toHaveBeenCalledWith(client);
    expect(m.dropAndRecreate).not.toHaveBeenCalled();
  });

  it("POST {reset:true} drops and recreates; a malformed body counts as no reset", async () => {
    m.getESClient.mockReturnValue(client);
    okIndexers();
    expect((await post(JSON.stringify({ reset: true }))).json()).toMatchObject({ reset: true });
    expect(m.dropAndRecreate).toHaveBeenCalledWith(client);
    const bad = await post("{not json");
    expect(bad.statusCode).toBe(200);
    expect(bad.json()).toMatchObject({ reset: false });
  });

  it("POST 401 with a wrong bearer when SEARCH_INDEX_SECRET is set, even before the body is parsed", async () => {
    vi.stubEnv("SEARCH_INDEX_SECRET", "s3cret");
    for (const auth of [undefined, "Bearer nope", "s3cret"]) {
      const res = await post("{bad", auth ? { authorization: auth } : {});
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: "Unauthorized" });
    }
    m.getESClient.mockReturnValue(client);
    okIndexers();
    expect((await post(undefined, { authorization: "Bearer s3cret" })).statusCode).toBe(200);
  });

  it("POST is closed (503) in production when SEARCH_INDEX_SECRET is unset", async () => {
    vi.stubEnv("SEARCH_INDEX_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    const res = await post(JSON.stringify({ reset: true }));
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: "Search indexing is not configured" });
    expect(m.dropAndRecreate).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("POST reads a JSON body whatever its content type, like req.json() did", async () => {
    m.getESClient.mockReturnValue(client);
    okIndexers();
    for (const ct of ["application/merge-patch+json", "text/plain"]) {
      const res = await app.inject({ method: "POST", url: "/api/search/index", payload: JSON.stringify({ reset: true }), headers: { "content-type": ct } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ reset: true });
    }
  });

  it("GET /api/search rejects an over-long q with 400", async () => {
    const res = await app.inject({ url: `/api/search?q=${"a".repeat(501)}` });
    expect(res.statusCode).toBe(400);
  });

  it("POST 503 when Elasticsearch is not configured", async () => {
    m.getESClient.mockReturnValue(null);
    const res = await post();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: "Elasticsearch not configured. Set ELASTICSEARCH_URL in environment." });
  });

  it("POST 500 keeps the error string and took", async () => {
    m.getESClient.mockReturnValue(client);
    m.ensureIndices.mockRejectedValue(new Error("mapping"));
    const res = await post();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Error: mapping", took: expect.any(Number) });
  });

  it("GET reports the status (unconfigured, ok, error)", async () => {
    m.getESClient.mockReturnValue(null);
    expect((await app.inject({ url: "/api/search/index" })).json()).toEqual({ status: "unconfigured", elasticsearch: false });

    vi.stubEnv("VOYAGE_API_KEY", "k");
    m.getESClient.mockReturnValue(client);
    client.cluster.health.mockResolvedValue({ status: "green" });
    expect((await app.inject({ url: "/api/search/index" })).json()).toEqual({
      status: "ok", elasticsearch: true, clusterStatus: "green", voyageEmbeddings: true,
    });

    client.cluster.health.mockRejectedValue(new Error("down"));
    const res = await app.inject({ url: "/api/search/index" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "error", elasticsearch: false });
  });
});
