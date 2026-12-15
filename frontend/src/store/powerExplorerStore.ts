import { create } from "zustand";
import { apiFetch } from "@/lib/api/client";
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
  /** Fetch the depth-2 graph at activeDate. A failure keeps the last loaded graph. */
  loadGraph: () => Promise<void>;
}

// Each load gets a number; only the latest one may write (a slower older response is dropped).
let loadSeq = 0;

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

  loadGraph: async () => {
    const seq = ++loadSeq;
    // The error stays until a load succeeds, so the notice can show "Retrying…".
    set({ isLoading: true });
    try {
      const { data } = await apiFetch<{ data: TemporalGraph }>(`/api/graph/temporal?date=${get().activeDate}&depth=2`);
      if (seq !== loadSeq) return;
      set({
        nodes: data.nodes, edges: data.edges, tenureCache: data.tenures,
        rootId: data.rootId, focusedNodeId: data.rootId, isLoading: false, error: null,
      });
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      set({ isLoading: false, error: "Could not load the latest graph." });
    }
  },
}));
