import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const { getTemporalSubgraph, expandNode, searchGraph } = vi.hoisted(() => ({
  getTemporalSubgraph: vi.fn(), expandNode: vi.fn(), searchGraph: vi.fn(),
}));
vi.mock("@/lib/services/graph.service", () => ({
  GraphService: { getTemporalSubgraph, expandNode, searchGraph },
  MAX_TEMPORAL_DEPTH: 3,
}));

import { buildApp } from "@/app";

let app: FastifyInstance;
const graph = { nodes: [], edges: [], resolvedDate: "2014-05-26", tenures: [], rootId: null };
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await buildApp({ rateLimit: false }); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/graph/search (Story 4.1)", () => {
  const hit = { nodeId: "pm", type: "office", label: "Prime Minister", state: "occupied", occupantName: "Person B", partyAbbreviation: "BJP",
    matchField: "title", tenureStartDate: "2014-05-26", tenureEndDate: null, startDateApproximate: false };

  it("returns results with meta, passing the trimmed query, date and page", async () => {
    searchGraph.mockResolvedValue({ data: [hit], total: 7 });
    const res = await get("/api/graph/search?q=%20prime%20&date=2014-05-26&limit=5&offset=5");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [hit], meta: { total: 7, limit: 5, offset: 5 } });
    expect(searchGraph).toHaveBeenCalledWith("prime", "2014-05-26", { limit: 5, offset: 5 });
  });

  it("defaults: limit 20, offset 0, today in India; no match is an empty list", async () => {
    searchGraph.mockResolvedValue({ data: [], total: 0 });
    const res = await get("/api/graph/search?q=zz");
    expect(res.json()).toEqual({ data: [], meta: { total: 0, limit: 20, offset: 0 } });
    expect(searchGraph).toHaveBeenCalledWith("zz", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), { limit: 20, offset: 0 });
  });

  it.each([
    ["no q", "/api/graph/search"], ["empty q", "/api/graph/search?q="], ["1 character", "/api/graph/search?q=a"],
    ["blank after trim", "/api/graph/search?q=%20a%20"], ["q over 100", `/api/graph/search?q=${"x".repeat(101)}`],
    ["limit 51", "/api/graph/search?q=pm&limit=51"], ["limit 0", "/api/graph/search?q=pm&limit=0"],
    ["negative offset", "/api/graph/search?q=pm&offset=-1"], ["impossible date", "/api/graph/search?q=pm&date=2026-02-30"],
  ])("400 for %s, never an empty 200", async (_, url) => {
    const res = await get(url);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("Invalid query parameters");
    expect(searchGraph).not.toHaveBeenCalled();
  });
});

describe("GET /api/graph/temporal", () => {
  it("returns the graph in the data envelope", async () => {
    getTemporalSubgraph.mockResolvedValue(graph);
    const res = await get("/api/graph/temporal?date=2014-05-26&depth=3");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: graph });
    expect(getTemporalSubgraph).toHaveBeenCalledWith("2014-05-26", 3);
  });

  it("defaults depth to 2 and date to today", async () => {
    getTemporalSubgraph.mockResolvedValue(graph);
    await get("/api/graph/temporal");
    expect(getTemporalSubgraph).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 2);
  });

  it.each(["date=2023-02-29", "date=2024-13-45", "date=26-05-2014", "depth=4", "depth=0", "depth=abc"])("rejects %s with 400", async (q) => {
    const res = await get(`/api/graph/temporal?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters", details: expect.any(Array) });
    expect(getTemporalSubgraph).not.toHaveBeenCalled();
  });

  it("hides driver errors behind a 500", async () => {
    getTemporalSubgraph.mockRejectedValue(new Error("Neo4j: auth failed for neo4j/secret"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/graph/temporal");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/graph/expand", () => {
  it("returns nodes, edges and their tenures for a known node", async () => {
    expandNode.mockResolvedValue(graph);
    const res = await get("/api/graph/expand?nodeId=pos-pm&date=2014-05-26");
    // Tenures: Time Travel resolves the Offices an expansion adds from them (4.2 review).
    expect(res.json()).toEqual({ data: { nodes: [], edges: [], tenures: [] } });
    expect(expandNode).toHaveBeenCalledWith("pos-pm", "2014-05-26");
  });

  it("returns 404 for an unknown nodeId", async () => {
    expandNode.mockResolvedValue(null);
    const res = await get("/api/graph/expand?nodeId=nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });

  it("puts the Zod issues in details, like the Next routes did", async () => {
    const res = await get("/api/graph/expand?nodeId=x&date=2024-13-45");
    expect(res.json()).toEqual({
      error: "Invalid query parameters",
      details: [expect.objectContaining({ code: "custom", path: ["date"], message: "date must be a real YYYY-MM-DD date" })],
    });
  });

  it("requires nodeId", async () => {
    expect((await get("/api/graph/expand")).statusCode).toBe(400);
  });

  it.each(["nodeId=x&date=2024-13-45", `nodeId=${"x".repeat(65)}`])("rejects %s with 400", async (q) => {
    expect((await get(`/api/graph/expand?${q}`)).statusCode).toBe(400);
    expect(expandNode).not.toHaveBeenCalled();
  });
});

describe("app basics", () => {
  it("GET /api/health is ok", async () => {
    const res = await get("/api/health");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("unknown routes return the 404 envelope", async () => {
    const res = await get("/api/nope");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
  });
});
