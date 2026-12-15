import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const { getTemporalSubgraph, expandNode, getInstitutionalHierarchy, getPoliticalNetwork, getShortestPath } = vi.hoisted(() => ({
  getTemporalSubgraph: vi.fn(), expandNode: vi.fn(),
  getInstitutionalHierarchy: vi.fn(), getPoliticalNetwork: vi.fn(), getShortestPath: vi.fn(),
}));
vi.mock("@/lib/services/graph.service", () => ({
  GraphService: { getTemporalSubgraph, expandNode, getInstitutionalHierarchy, getPoliticalNetwork, getShortestPath },
  MAX_TEMPORAL_DEPTH: 3,
}));

import { buildApp } from "@/app";

let app: FastifyInstance;
const graph = { nodes: [], edges: [], resolvedDate: "2014-05-26", tenures: [], rootId: null };
const get = (url: string) => app.inject({ method: "GET", url });

beforeAll(async () => { app = await buildApp({ rateLimit: false }); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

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
  it("returns nodes and edges for a known node", async () => {
    expandNode.mockResolvedValue(graph);
    const res = await get("/api/graph/expand?nodeId=pos-pm&date=2014-05-26");
    expect(res.json()).toEqual({ data: { nodes: [], edges: [] } });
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

describe("GET /api/graph/hierarchy", () => {
  it("returns the hierarchy with depth defaulting to 3", async () => {
    getInstitutionalHierarchy.mockResolvedValue({ nodes: [{ id: "parliament" }], edges: [] });
    const res = await get("/api/graph/hierarchy?id=parliament");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { nodes: [{ id: "parliament" }], edges: [] } });
    expect(getInstitutionalHierarchy).toHaveBeenCalledWith("parliament", { depth: 3 });
  });

  it("passes depth through", async () => {
    getInstitutionalHierarchy.mockResolvedValue({ nodes: [], edges: [] });
    await get("/api/graph/hierarchy?id=parliament&depth=2");
    expect(getInstitutionalHierarchy).toHaveBeenCalledWith("parliament", { depth: 2 });
  });

  it("400s without id, with the old message", async () => {
    const res = await get("/api/graph/hierarchy");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Missing required parameter 'id'" });
  });

  it.each(["depth=0", "depth=6", "depth=abc", `id=${"x".repeat(65)}`])("rejects %s with 400", async (q) => {
    const res = await get(`/api/graph/hierarchy?id=parliament&${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Invalid query parameters" });
    expect(getInstitutionalHierarchy).not.toHaveBeenCalled();
  });

  it("keeps the old 500 body", async () => {
    getInstitutionalHierarchy.mockRejectedValue(new Error("neo4j down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/graph/hierarchy?id=parliament");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Failed to fetch institutional hierarchy" });
  });
});

describe("GET /api/graph/network", () => {
  it("returns the network", async () => {
    getPoliticalNetwork.mockResolvedValue({ nodes: [], edges: [] });
    const res = await get("/api/graph/network?id=p1");
    expect(res.json()).toEqual({ data: { nodes: [], edges: [] } });
    expect(getPoliticalNetwork).toHaveBeenCalledWith("p1");
  });

  it("400s without id, with the old message", async () => {
    const res = await get("/api/graph/network?id=");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Missing required parameter 'id'" });
  });

  it("rejects an overlong id with 400", async () => {
    expect((await get(`/api/graph/network?id=${"x".repeat(65)}`)).statusCode).toBe(400);
  });

  it("keeps the old 500 body", async () => {
    getPoliticalNetwork.mockRejectedValue(new Error("neo4j down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/graph/network?id=p1");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Failed to fetch political network" });
  });
});

describe("GET /api/graph/path", () => {
  it("returns the shortest path", async () => {
    getShortestPath.mockResolvedValue({ nodes: [], edges: [] });
    const res = await get("/api/graph/path?from=a&to=b");
    expect(res.json()).toEqual({ data: { nodes: [], edges: [] } });
    expect(getShortestPath).toHaveBeenCalledWith("a", "b");
  });

  it.each(["from=a", "to=b", ""])("400s for '%s' with the old message", async (q) => {
    const res = await get(`/api/graph/path?${q}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Missing required parameters 'from' and 'to'" });
  });

  it("rejects an overlong id with 400", async () => {
    expect((await get(`/api/graph/path?from=a&to=${"x".repeat(65)}`)).statusCode).toBe(400);
  });

  it("keeps the old 500 body", async () => {
    getShortestPath.mockRejectedValue(new Error("neo4j down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("/api/graph/path?from=a&to=b");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Failed to fetch shortest path" });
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
