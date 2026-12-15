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
