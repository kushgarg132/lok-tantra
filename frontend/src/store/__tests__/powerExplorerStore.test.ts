import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TemporalGraph } from "@/types/power-explorer";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));

import { usePowerExplorerStore, todayInIndia } from "@/store/powerExplorerStore";

const graph: TemporalGraph = {
  nodes: [{
    id: "pm", type: "institution", label: "Prime Minister", state: "occupied",
    personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
    positionId: null, constitutionalBasis: null,
    tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
  }],
  edges: [],
  resolvedDate: "2026-12-15",
  tenures: [{ positionId: "x", personId: "y", startDate: "2014-05-26", endDate: null, startDateApproximate: false }],
  rootId: "pm",
};
const initial = usePowerExplorerStore.getState();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  usePowerExplorerStore.setState(initial, true);
});

describe("usePowerExplorerStore", () => {
  it("starts empty, not loading, on today's date in India", () => {
    const s = usePowerExplorerStore.getState();
    expect(s).toMatchObject({ nodes: [], edges: [], tenureCache: [], focusedNodeId: null, isLoading: false, error: null });
    expect(s.activeDate).toBe(todayInIndia());
    expect(s.activeDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("loadGraph fetches the depth-2 temporal graph for the active date and focuses the root", async () => {
    apiFetch.mockResolvedValue({ data: graph });
    usePowerExplorerStore.setState({ activeDate: "2026-12-15" });
    await usePowerExplorerStore.getState().loadGraph();
    expect(apiFetch).toHaveBeenCalledWith("/api/graph/temporal?date=2026-12-15&depth=2");
    expect(usePowerExplorerStore.getState()).toMatchObject({
      nodes: graph.nodes, edges: [], tenureCache: graph.tenures, rootId: "pm", focusedNodeId: "pm", isLoading: false, error: null,
    });
  });

  it("is loading while the fetch is pending", async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValue(new Promise((r) => { resolve = r; }));
    const p = usePowerExplorerStore.getState().loadGraph();
    expect(usePowerExplorerStore.getState().isLoading).toBe(true);
    resolve({ data: graph });
    await p;
    expect(usePowerExplorerStore.getState().isLoading).toBe(false);
  });

  it("a failure after a success keeps the last graph and sets the error", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph }).mockRejectedValueOnce(new Error("GET answered 500"));
    await usePowerExplorerStore.getState().loadGraph();
    await usePowerExplorerStore.getState().loadGraph();
    expect(usePowerExplorerStore.getState()).toMatchObject({ nodes: graph.nodes, focusedNodeId: "pm", isLoading: false });
    expect(usePowerExplorerStore.getState().error).toBeTruthy();
  });

  it("a failure with no graph leaves it empty with the error; a retry clears it", async () => {
    apiFetch.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: graph });
    await usePowerExplorerStore.getState().loadGraph();
    expect(usePowerExplorerStore.getState()).toMatchObject({ nodes: [], isLoading: false });
    expect(usePowerExplorerStore.getState().error).toBeTruthy();
    await usePowerExplorerStore.getState().loadGraph();
    expect(usePowerExplorerStore.getState()).toMatchObject({ nodes: graph.nodes, error: null });
  });

  it("keeps the error while a retry is in flight", async () => {
    apiFetch.mockRejectedValueOnce(new Error("offline"));
    await usePowerExplorerStore.getState().loadGraph();
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const p = usePowerExplorerStore.getState().loadGraph();
    expect(usePowerExplorerStore.getState()).toMatchObject({ isLoading: true, error: "Could not load the latest graph." });
    resolve({ data: graph });
    await p;
    expect(usePowerExplorerStore.getState()).toMatchObject({ isLoading: false, error: null });
  });

  it("drops a slower older response", async () => {
    const newer = { ...graph, rootId: null, nodes: [] };
    let resolveOld!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolveOld = r; })).mockResolvedValueOnce({ data: newer });
    const first = usePowerExplorerStore.getState().loadGraph();
    await usePowerExplorerStore.getState().loadGraph();
    resolveOld({ data: graph });
    await first;
    expect(usePowerExplorerStore.getState()).toMatchObject({ nodes: [], rootId: null, isLoading: false });
  });

});

describe("expansion (Story 1.5)", () => {
  const node = (id: string) => ({ ...graph.nodes[0], id, label: id });
  const e = (s: string, t: string) => ({ id: `reports_to:${s}:${t}`, source: s, target: t, type: "reports_to" as const, label: "reports to", citationArticle: null, citationId: null });
  const base: TemporalGraph = { ...graph, nodes: [node("pm"), node("a")], edges: [e("a", "pm")], rootId: "pm" };
  const st = () => usePowerExplorerStore.getState();

  beforeEach(async () => {
    apiFetch.mockResolvedValueOnce({ data: base });
    await st().loadGraph();
    apiFetch.mockReset();
  });

  it("loadGraph records the base node ids and clears expansions", () => {
    expect(st()).toMatchObject({ baseNodeIds: ["pm", "a"], expansions: {}, expandingNodeId: null, expandError: null });
  });

  it("focusing a node expands it once: merges new nodes and records what was added", async () => {
    apiFetch.mockResolvedValue({ data: { nodes: [node("a"), node("pm"), node("x")], edges: [e("a", "pm"), e("x", "a")] } });
    await st().focusNode("a");
    expect(apiFetch).toHaveBeenCalledWith(`/api/graph/expand?nodeId=a&date=${st().activeDate}`);
    expect(st().focusedNodeId).toBe("a");
    expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a", "x"]);
    expect(st().expansions).toEqual({ a: { nodeIds: ["x"], edgeIds: ["reports_to:x:a"] } });
    await st().focusNode("pm");
    await st().focusNode("a");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("the root never fetches", async () => {
    await st().focusNode("pm");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("a second expand while one is in flight does not refetch", async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const first = st().focusNode("a");
    expect(st().expandingNodeId).toBe("a");
    await st().expandNode("a");
    resolve({ data: { nodes: [node("a")], edges: [] } });
    await first;
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(st()).toMatchObject({ expandingNodeId: null, expansions: { a: { nodeIds: [], edgeIds: [] } } });
  });

  it("a failed expand sets expandError, records nothing, and a retry works", async () => {
    apiFetch.mockRejectedValueOnce(new Error("GET answered 500")).mockResolvedValueOnce({ data: { nodes: [node("x")], edges: [] } });
    await st().focusNode("a");
    expect(st()).toMatchObject({ focusedNodeId: "a", expandingNodeId: null, expandError: "Could not load connections.", expansions: {} });
    await st().expandNode("a");
    expect(st()).toMatchObject({ expandError: null, expansions: { a: { nodeIds: ["x"], edgeIds: [] } } });
  });

  it("collapse removes only what the expansion added", async () => {
    apiFetch.mockResolvedValue({ data: { nodes: [node("a"), node("x")], edges: [e("x", "a")] } });
    await st().focusNode("a");
    st().focusNode("pm");
    st().collapse("a");
    expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a"]);
    expect(st().edges.map((x) => x.id)).toEqual(["reports_to:a:pm"]);
    expect(st().expansions).toEqual({});
  });

  it("a reload during an expand drops the expand result", async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; })).mockResolvedValueOnce({ data: base });
    const pending = st().focusNode("a");
    await st().loadGraph();
    resolve({ data: { nodes: [node("x")], edges: [] } });
    await pending;
    expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a"]);
    expect(st()).toMatchObject({ expansions: {}, expandingNodeId: null });
  });

  it("two nodes expanding at once: each fetched once, the indicator follows the latest", async () => {
    let resolveA!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolveA = r; })).mockReturnValueOnce(new Promise(() => {}));
    const a = st().expandNode("a");
    void st().expandNode("x");
    expect(st().expandingNodeId).toBe("x");
    await st().expandNode("a"); // still in flight: no second request
    resolveA({ data: { nodes: [node("z")], edges: [] } });
    await a;
    expect(st().expandingNodeId).toBe("x");
    expect(st().expansions.a).toEqual({ nodeIds: ["z"], edgeIds: [] });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});
