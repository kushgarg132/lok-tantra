import { describe, it, expect, vi, beforeEach } from "vitest";

const { getTemporalSubgraph, expandNode } = vi.hoisted(() => ({ getTemporalSubgraph: vi.fn(), expandNode: vi.fn() }));
vi.mock("@/lib/services/graph.service", () => ({ GraphService: { getTemporalSubgraph, expandNode }, MAX_TEMPORAL_DEPTH: 3 }));

import { GET as temporal } from "@/app/api/graph/temporal/route";
import { GET as expand } from "@/app/api/graph/expand/route";

const req = (path: string) => new Request(`http://localhost${path}`);
const graph = { nodes: [], edges: [], resolvedDate: "2014-05-26", tenures: [] };

beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/graph/temporal", () => {
  it("returns the graph in the data envelope", async () => {
    getTemporalSubgraph.mockResolvedValue(graph);
    const res = await temporal(req("/api/graph/temporal?date=2014-05-26&depth=3"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: graph });
    expect(getTemporalSubgraph).toHaveBeenCalledWith("2014-05-26", 3);
  });

  it("defaults depth to 2 and date to today", async () => {
    getTemporalSubgraph.mockResolvedValue(graph);
    await temporal(req("/api/graph/temporal"));
    expect(getTemporalSubgraph).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 2);
  });

  it.each(["date=2023-02-29", "date=2024-13-45", "date=26-05-2014", "depth=4", "depth=0", "depth=abc"])("rejects %s with 400", async (q) => {
    const res = await temporal(req(`/api/graph/temporal?${q}`));
    expect(res.status).toBe(400);
    expect(getTemporalSubgraph).not.toHaveBeenCalled();
  });

  it("hides driver errors behind a 500", async () => {
    getTemporalSubgraph.mockRejectedValue(new Error("Neo4j: auth failed for neo4j/secret"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await temporal(req("/api/graph/temporal"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/graph/expand", () => {
  it("returns nodes and edges for a known node", async () => {
    expandNode.mockResolvedValue(graph);
    const res = await expand(req("/api/graph/expand?nodeId=pos-pm&date=2014-05-26"));
    expect(await res.json()).toEqual({ data: { nodes: [], edges: [] } });
    expect(expandNode).toHaveBeenCalledWith("pos-pm", "2014-05-26");
  });

  it("returns 404 for an unknown nodeId", async () => {
    expandNode.mockResolvedValue(null);
    const res = await expand(req("/api/graph/expand?nodeId=nope"));
    expect(res.status).toBe(404);
  });

  it("requires nodeId", async () => {
    expect((await expand(req("/api/graph/expand"))).status).toBe(400);
  });

  it.each(["nodeId=x&date=2024-13-45", `nodeId=${"x".repeat(65)}`])("rejects %s with 400", async (q) => {
    expect((await expand(req(`/api/graph/expand?${q}`))).status).toBe(400);
    expect(expandNode).not.toHaveBeenCalled();
  });
});
