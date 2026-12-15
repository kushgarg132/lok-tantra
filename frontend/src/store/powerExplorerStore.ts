import { create } from "zustand";
import { apiFetch } from "@/lib/api/client";
import { collapseNeighborhood, mergeNeighborhood, type Expansions } from "@/components/power-explorer/graph-model";
import type { GraphEdgeData, GraphNodeData, TemporalGraph, TenureSummary } from "@/types/power-explorer";

/** Today's date in India, YYYY-MM-DD (the backend defaults to the same). */
export const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

interface PowerExplorerState {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  rootId: string | null;
  focusedNodeId: string | null;
  activeDate: string;
  tenureCache: TenureSummary[];
  isLoading: boolean;
  error: string | null;
  /** Node ids of the last loadGraph result: the "prior subgraph" a collapse never removes. */
  baseNodeIds: string[];
  /** What each expansion added, by expanded node id. */
  expansions: Expansions;
  expandingNodeId: string | null;
  expandError: string | null;
  /** Fetch the depth-2 graph at activeDate. A failure keeps the last loaded graph. */
  loadGraph: () => Promise<void>;
  /** Make a node the Focused one, expanding it if its connections are not loaded yet. */
  focusNode: (id: string) => Promise<void>;
  /** Fetch and merge a node's one-hop neighbourhood (once per node; no-op while in flight). */
  expandNode: (id: string) => Promise<void>;
  /** Remove what a node's expansion added (never base nodes, other expansions' nodes or the focus). */
  collapse: (id: string) => void;
}

// Each load gets a number; only the latest one may write (a slower older response is dropped).
let loadSeq = 0;
// Expansions in flight, by node id: the debounce (AC 8), even with several nodes expanding at once.
const inFlight = new Set<string>();

/** Graph state, Tenure cache, active date and focused Node for Power Explorer (Architecture §5.6). */
export const usePowerExplorerStore = create<PowerExplorerState>((set, get) => ({
  nodes: [],
  edges: [],
  rootId: null,
  focusedNodeId: null,
  activeDate: todayInIndia(),
  tenureCache: [],
  isLoading: false,
  error: null,
  baseNodeIds: [],
  expansions: {},
  expandingNodeId: null,
  expandError: null,

  loadGraph: async () => {
    const seq = ++loadSeq;
    inFlight.clear(); // expansions in flight belong to the old graph; their results are dropped
    // The error stays until a load succeeds, so the notice can show "Retrying…".
    set({ isLoading: true });
    try {
      const { data } = await apiFetch<{ data: TemporalGraph }>(`/api/graph/temporal?date=${get().activeDate}&depth=2`);
      if (seq !== loadSeq) return;
      set({
        nodes: data.nodes, edges: data.edges, tenureCache: data.tenures,
        rootId: data.rootId, focusedNodeId: data.rootId, isLoading: false, error: null,
        baseNodeIds: data.nodes.map((n) => n.id), expansions: {}, expandingNodeId: null, expandError: null,
      });
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      set({ isLoading: false, error: "Could not load the latest graph." });
    }
  },

  focusNode: async (id) => {
    set({ focusedNodeId: id, expandError: null });
    // The root's neighbourhood is already in the depth-2 base graph.
    if (id !== get().rootId) await get().expandNode(id);
  },

  expandNode: async (id) => {
    const { expansions, activeDate } = get();
    if (inFlight.has(id) || expansions[id]) return;
    const seq = loadSeq; // a loadGraph meanwhile makes this result stale
    inFlight.add(id);
    set({ expandingNodeId: id, expandError: null });
    // Clear the indicator only if it still points at this node (another expand may have started since).
    const done = (s: PowerExplorerState) => (s.expandingNodeId === id ? null : s.expandingNodeId);
    try {
      const { data } = await apiFetch<{ data: { nodes: GraphNodeData[]; edges: GraphEdgeData[] } }>(
        `/api/graph/expand?nodeId=${encodeURIComponent(id)}&date=${activeDate}`,
      );
      if (seq !== loadSeq) return;
      const m = mergeNeighborhood(get(), data);
      set((s) => ({
        nodes: m.nodes, edges: m.edges, expandingNodeId: done(s),
        expansions: { ...s.expansions, [id]: { nodeIds: m.newNodeIds, edgeIds: m.newEdgeIds } },
      }));
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      set((s) => ({ expandingNodeId: done(s), expandError: "Could not load connections." }));
    } finally {
      inFlight.delete(id);
    }
  },

  collapse: (id) => {
    const s = get();
    const { removeNodeIds, removeEdgeIds } = collapseNeighborhood(s, id);
    const nodes = new Set(removeNodeIds), edges = new Set(removeEdgeIds);
    const { [id]: _removed, ...expansions } = s.expansions;
    set({ nodes: s.nodes.filter((n) => !nodes.has(n.id)), edges: s.edges.filter((e) => !edges.has(e.id)), expansions });
  },
}));
