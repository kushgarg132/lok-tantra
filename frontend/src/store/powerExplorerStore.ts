import { create } from "zustand";
import { apiFetch } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { collapseNeighborhood, mergeNeighborhood, type Expansions } from "@/components/power-explorer/graph-model";
import { keepProfile, type ProfileRef } from "@/components/power-explorer/profile-model";
import { mergeTenures } from "@/lib/power-explorer/tenure-resolver";
import { canvasDate, corrections, resolveGraphAt, rewindFocus, rewindNodes, sameIds } from "@/components/power-explorer/scrub-model";
import type { GraphEdgeData, GraphNodeData, TemporalGraph, TenureSummary } from "@/types/power-explorer";

/** Today's date in India, YYYY-MM-DD (the backend defaults to the same). */
export const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

/** An open citation (Story 1.6): the articles it cites and the basis as written. */
export interface Citation {
  articles: string[];
  text: string | null;
  /** What it grounds, e.g. "Prime Minister" or "Prime Minister appoints Council of Ministers". */
  label: string;
  from: "edge" | "office";
  /** The button that opened it: focus returns there on close. */
  opener: HTMLElement | null;
  /** Graph date when it opened (the provenance line), and a per-open id that remounts the sheet. */
  date: string;
  seq: number;
}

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
  /** What each expansion added and returned, by expanded node id. */
  expansions: Expansions;
  /** Nodes whose connections are loading (each shows the halo). */
  expandingNodeIds: string[];
  expandError: string | null;
  /** Fetch the depth-2 graph at activeDate. A failure keeps the last loaded graph. */
  loadGraph: () => Promise<void>;
  /** Make a node the Focused one, expanding it if its connections are not loaded yet. */
  focusNode: (id: string) => Promise<void>;
  /** Fetch and merge a node's one-hop neighbourhood (once per node; no-op while in flight). */
  expandNode: (id: string) => Promise<void>;
  /** Remove what a node's expansion added (never base nodes, other expansions' nodes or the focus). */
  collapse: (id: string) => void;
  citation: Citation | null;
  /** Open the citation panel; never changes focus, expansions or the camera. */
  openCitation: (c: Omit<Citation, "date" | "seq">) => void;
  /** Date of the graph currently loaded (null before the first load): Back to the page keeps it (Kush, 2026-12-15). */
  loadedDate: string | null;
  closeCitation: () => void;
  /** The open profile sheet (Story 2.1); `opener` gets focus on close (canvas taps leave it unset). */
  profile: (ProfileRef & { opener?: HTMLElement | null }) | null;
  /** Open a profile, replacing any open one (no stacking, AC 7). */
  openProfile: (p: ProfileRef & { opener?: HTMLElement | null }) => void;
  closeProfile: () => void;
  /** Set the Time Travel date and load the graph at it (Story 2.2; the Epic 3 scrubber calls this too). */
  setActiveDate: (date: string) => Promise<void>;
  /**
   * Search (Story 4.2): focus a result. One not in the graph is fetched first (its one-hop neighbourhood at activeDate)
   * and joins as its own expansion; a failure sets `notice` and leaves focus alone.
   */
  focusSearchResult: (id: string, label: string) => Promise<void>;
  /** Bumped by each search choice: the canvas recentres even on the node that already has focus. */
  centreSeq: number;
  /** Load the graph at `date`, then focus the Office node, or keep the root and set `notice` when it is not in the view. */
  focusOffice: (date: string, positionId: string, title: string) => Promise<void>;
  /** Time Travel (Story 3.3): the date the scrubber shows while it is dragged (client-resolved), null otherwise. */
  scrubDate: string | null;
  /** While dragging (no 150 ms pause yet): the graph draws lite cards (decision-3-1-scrub-performance.md). */
  scrubLite: boolean;
  setScrub: (date: string, lite: boolean) => void;
  /** Release: load the graph at `date` from the server (validated), then leave scrub mode, also when the load fails. */
  commitScrub: (date: string) => Promise<void>;
  /**
   * time-rewind (Story 3.4): load the graph at `date` and update it in place. Positions, focus, expansions, citation and
   * profile stay (Focused-anchor rule). A changed structure falls back to a full load.
   */
  rewindTo: (date: string) => Promise<void>;
  /**
   * Story 3.5: the date the canvas shows from the client only (a scrub, or a release the server has not confirmed yet or
   * could not confirm). Nodes show the unverified treatment while it is set. Null once the server graph is applied.
   */
  unverifiedDate: string | null;
  /** The server could not confirm `unverifiedDate` (AC 5): the canvas keeps the client graph, the notice offers Retry. */
  verifyError: string | null;
  /** Load `unverifiedDate` again (the notice's Retry). */
  retryVerify: () => Promise<void>;
  /** Nodes the server corrected at the last release (AC 3); a new `seq` flashes the same ids again. */
  corrected: { ids: string[]; seq: number } | null;
  /** The canvas has drawn its first layout (AC 7): the scrubber is enabled from then on. */
  graphReady: boolean;
  /** Message for the live region and date bar (e.g. an Office not in the national view); cleared by the next load. `seq` re-announces the same text. */
  notice: { text: string; seq: number } | null;
}

// Each load gets a number; only the latest one may write (a slower older response is dropped).
let loadSeq = 0;
// Expansions in flight, node id -> request token: the debounce (AC 8), even with several nodes expanding at once.
// The token lets a stale request's cleanup leave a newer request for the same node alone.
const inFlight = new Map<string, number>();
let requestSeq = 0;
// Every notice gets a new number, so the same text twice is still announced twice.
let noticeSeq = 0;
// Every correction flash gets a new number, also across full loads (which reset `corrected`).
let correctionSeq = 0;

/** State for a newly loaded graph: full layout, focus on the root, expansions and the citation dropped. */
function freshGraph(data: TemporalGraph, s: PowerExplorerState): Partial<PowerExplorerState> {
  return {
    nodes: data.nodes, edges: data.edges, tenureCache: data.tenures,
    rootId: data.rootId, focusedNodeId: data.rootId, isLoading: false, error: null,
    baseNodeIds: data.nodes.map((n) => n.id), expansions: {}, expandingNodeIds: [], expandError: null,
    loadedDate: s.activeDate, citation: null, // a new graph: an open citation belongs to the old one
    corrected: null, // a new layout is not a correction (Story 3.5)
    // The profile stays open and refetches for the new date (an Office one only while its node is still there).
    profile: s.profile && keepProfile(s.profile, data.nodes) ? s.profile : null,
  };
}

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
  expandingNodeIds: [],
  expandError: null,
  citation: null,
  loadedDate: null,
  profile: null,
  notice: null,
  centreSeq: 0,
  scrubDate: null,
  scrubLite: false,
  unverifiedDate: null,
  verifyError: null,
  corrected: null,
  graphReady: false,

  // A new drag replaces a failed verify: its notice goes, its Retry would load the drag date mid-drag (3.5 review).
  setScrub: (date, lite) => set({ scrubDate: date, scrubLite: lite, unverifiedDate: date, verifyError: null }),
  retryVerify: async () => {
    const date = get().unverifiedDate;
    if (date) await get().rewindTo(date);
  },
  commitScrub: async (date) => {
    set({ scrubLite: false });
    try {
      await get().rewindTo(date);
    } finally {
      // A newer drag started meanwhile keeps its own date.
      if (get().scrubDate === date) set({ scrubDate: null });
    }
  },

  openCitation: (c) => set((s) => ({ citation: { ...c, date: s.activeDate, seq: (s.citation?.seq ?? 0) + 1 } })),
  closeCitation: () => set({ citation: null }),
  openProfile: (p) => set({ profile: p }),
  closeProfile: () => set({ profile: null }),

  setActiveDate: async (date) => {
    const s = get();
    // Already drawn for this date: keep the graph (expansions, open citation) instead of reloading it. Not when the
    // canvas shows an unconfirmed date: going back to the loaded date must redraw it (Story 3.5).
    if (s.loadedDate === date && !s.error && !s.isLoading && !(s.unverifiedDate && !s.scrubDate)) {
      set({ activeDate: date, notice: null });
      return;
    }
    set({ activeDate: date });
    await get().loadGraph();
  },

  focusOffice: async (date, positionId, title) => {
    await get().setActiveDate(date);
    const s = get();
    if (s.loadedDate !== date || s.activeDate !== date) return; // load failed or superseded: the error notice shows
    const node = s.nodes.find((n) => n.type !== "person" && (n.positionId ?? n.id) === positionId);
    if (node) await s.focusNode(node.id);
    else set({ notice: { text: t("explorer.notInView", { office: title, date }), seq: ++noticeSeq } });
  },

  loadGraph: async () => {
    const seq = ++loadSeq;
    inFlight.clear(); // expansions in flight belong to the old graph; their results are dropped
    // The error stays until a load succeeds, so the notice can show "Retrying…". Expands in flight are now stale.
    set({ isLoading: true, expandingNodeIds: [], notice: null });
    try {
      const { data } = await apiFetch<{ data: TemporalGraph }>(`/api/graph/temporal?date=${get().activeDate}&depth=2`);
      if (seq !== loadSeq) return;
      set({ ...freshGraph(data, get()), unverifiedDate: null, verifyError: null });
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      // Back to the date the canvas shows (an unverified one too, Story 3.5), so expands, citations and "Return to today"
      // never use the failed one.
      set((s) => ({ isLoading: false, error: "Could not load the latest graph.", activeDate: s.unverifiedDate ?? s.loadedDate ?? s.activeDate }));
    }
  },

  rewindTo: async (date) => {
    const seq = ++loadSeq;
    inFlight.clear(); // expansions in flight were asked at the old date; their results are dropped
    set({ isLoading: true, expandingNodeIds: [], notice: null });
    try {
      const { data } = await apiFetch<{ data: TemporalGraph }>(`/api/graph/temporal?date=${date}&depth=2`);
      if (seq !== loadSeq) return;
      const s = get();
      // A newer drag is on (released date A, now dragging B): the canvas shows B, so B stays unverified and A's
      // corrections do not flash on B's cards (3.5 review).
      const drag = s.scrubDate && s.scrubDate !== date ? s.scrubDate : null;
      // The updater added or removed an Office or Institution: old positions do not fit, so lay out afresh.
      // Same for a new root or a base edge the canvas lacks (expansion edges may add more, never fewer).
      const have = new Set(s.edges.map((e) => e.id));
      if (!sameIds(s.baseNodeIds, data.nodes.map((n) => n.id)) || data.rootId !== s.rootId || !data.edges.every((e) => have.has(e.id))) {
        set({ ...freshGraph(data, s), activeDate: date, loadedDate: date, unverifiedDate: drag, verifyError: null });
        return;
      }
      // What the canvas showed for this date, before the server answer is merged in (Story 3.5, AC 3).
      const shown = resolveGraphAt(s.nodes, s.tenureCache, date);
      const tenureCache = mergeTenures(s.tenureCache, data.tenures);
      const nodes = rewindNodes(s.nodes, data.nodes, tenureCache, date);
      // baseNodeIds keeps its reference, so the canvas patches in place: nothing moves, the camera stays.
      set({
        nodes, tenureCache, activeDate: date, loadedDate: date, isLoading: false, error: null,
        focusedNodeId: rewindFocus(s.focusedNodeId, s.rootId, nodes, s.nodes),
        unverifiedDate: drag, verifyError: null,
        ...(drag ? {} : { corrected: { ids: corrections(shown, nodes), seq: ++correctionSeq } }),
      });
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      // Story 3.5 (AC 5): the canvas keeps the client graph at `date` (3.4 snapped back to the loaded date). activeDate
      // follows it, so expands and citations ask for what the user sees; loadedDate stays the last confirmed date.
      // An older full-load error would hide this notice: this failure is the current state. A newer drag owns the canvas.
      if (get().scrubDate && get().scrubDate !== date) set({ isLoading: false });
      else set({ isLoading: false, error: null, unverifiedDate: date, activeDate: date, verifyError: t("explorer.unverified") });
    }
  },

  focusSearchResult: async (id, label) => {
    const recentre = () => set((s) => ({ centreSeq: s.centreSeq + 1 }));
    if (get().nodes.some((n) => n.id === id)) {
      recentre(); // also when it already has focus (the camera may have been panned away)
      return get().focusNode(id);
    }
    if (inFlight.has(id)) return;
    const seq = loadSeq; // a loadGraph meanwhile makes this result stale
    const focusAtStart = get().focusedNodeId;
    const token = ++requestSeq;
    inFlight.set(id, token);
    const notLoaded = () => set({ notice: { text: t("explorer.search.notLoaded", { label }), seq: ++noticeSeq } });
    try {
      // The date the canvas shows, which is the date the search ran at (an unconfirmed release included).
      const { data } = await apiFetch<{ data: { nodes: GraphNodeData[]; edges: GraphEdgeData[]; tenures?: TenureSummary[] } }>(
        `/api/graph/expand?nodeId=${encodeURIComponent(id)}&date=${canvasDate(get()).date}`,
      );
      if (seq !== loadSeq) return;
      const cur = get();
      if (cur.focusedNodeId !== focusAtStart) return; // the user moved on meanwhile: don't take focus back
      if (cur.nodes.some((n) => n.id === id)) { recentre(); return cur.focusNode(id); } // arrived meanwhile (another expansion)
      if (!data.nodes.some((n) => n.id === id)) return notLoaded();
      const m = mergeNeighborhood(cur, data);
      set((s) => ({
        nodes: m.nodes, edges: m.edges, focusedNodeId: id, expandError: null, centreSeq: s.centreSeq + 1,
        tenureCache: mergeTenures(s.tenureCache, data.tenures ?? []),
        // Its own expansion: collapses like any other and is kept by a rewind (Story 3.4).
        expansions: { ...s.expansions, [id]: { nodeIds: m.newNodeIds, edgeIds: m.newEdgeIds, seenIds: data.nodes.map((n) => n.id) } },
      }));
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      notLoaded();
    } finally {
      if (inFlight.get(id) === token) inFlight.delete(id);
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
    const token = ++requestSeq;
    inFlight.set(id, token);
    set((s) => ({ expandingNodeIds: [...s.expandingNodeIds, id], expandError: null }));
    const done = (s: PowerExplorerState) => s.expandingNodeIds.filter((x) => x !== id);
    try {
      const { data } = await apiFetch<{ data: { nodes: GraphNodeData[]; edges: GraphEdgeData[]; tenures?: TenureSummary[] } }>(
        `/api/graph/expand?nodeId=${encodeURIComponent(id)}&date=${activeDate}`,
      );
      if (seq !== loadSeq) return;
      const cur = get();
      // Collapsed away (a parent's ×) while loading: don't bring it back detached.
      if (cur.expansions[id] || !cur.nodes.some((n) => n.id === id)) {
        set((s) => ({ expandingNodeIds: done(s) }));
        return;
      }
      const m = mergeNeighborhood(cur, data);
      set((s) => ({
        nodes: m.nodes, edges: m.edges, expandingNodeIds: done(s),
        // Offices the expansion adds need their tenures in the cache, or Time Travel would draw them vacant (Story 3.2).
        tenureCache: mergeTenures(s.tenureCache, data.tenures ?? []),
        expansions: { ...s.expansions, [id]: { nodeIds: m.newNodeIds, edgeIds: m.newEdgeIds, seenIds: data.nodes.map((n) => n.id) } },
      }));
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("[power-explorer]", err);
      // Report only for the node the user is on: the banner's Retry targets the focused node.
      set((s) => ({ expandingNodeIds: done(s), ...(s.focusedNodeId === id ? { expandError: "Could not load connections." } : {}) }));
    } finally {
      if (inFlight.get(id) === token) inFlight.delete(id);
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
