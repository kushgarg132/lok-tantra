import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TemporalGraph } from "@/types/power-explorer";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));

import { usePowerExplorerStore, todayInIndia } from "@/store/powerExplorerStore";

const graph: TemporalGraph = {
  nodes: [{
    id: "pm", type: "institution", label: "Prime Minister", state: "occupied",
    personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
    positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
    tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null, establishedOn: null, abolishedOn: null,
  }],
  edges: [],
  resolvedDate: "2026-12-15",
  tenures: [{ positionId: "x", personId: "y", personName: "Y", photoUrl: null, partyAbbreviation: null, startDate: "2014-05-26", endDate: null, startDateApproximate: false, mechanism: null }],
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

  it("commitScrub loads the released date (validated) and leaves scrub mode", async () => {
    apiFetch.mockResolvedValue({ data: graph });
    const s = usePowerExplorerStore.getState();
    s.setScrub("1990-01-01", true);
    expect(usePowerExplorerStore.getState()).toMatchObject({ scrubDate: "1990-01-01", scrubLite: true });
    await s.commitScrub("1990-01-01");
    expect(apiFetch).toHaveBeenCalledWith("/api/graph/temporal?date=1990-01-01&depth=2");
    expect(usePowerExplorerStore.getState()).toMatchObject({ activeDate: "1990-01-01", loadedDate: "1990-01-01", scrubDate: null, scrubLite: false });
  });

  it("a failed commit still leaves scrub mode, keeping the client graph at that date; a newer drag keeps its date", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph });
    usePowerExplorerStore.setState({ activeDate: "2026-12-15" });
    await usePowerExplorerStore.getState().loadGraph();
    apiFetch.mockRejectedValueOnce(new Error("GET answered 500"));
    const s = usePowerExplorerStore.getState();
    s.setScrub("1990-01-01", false);
    await s.commitScrub("1990-01-01");
    expect(usePowerExplorerStore.getState()).toMatchObject({
      scrubDate: null, error: null, verifyError: "Unable to verify — showing approximate data",
      unverifiedDate: "1990-01-01", activeDate: "1990-01-01", loadedDate: "2026-12-15", isLoading: false,
    });

    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    s.setScrub("1980-01-01", false);
    const p = s.commitScrub("1980-01-01");
    s.setScrub("1970-01-01", true); // the user grabbed the thumb again
    resolve({ data: graph });
    await p;
    expect(usePowerExplorerStore.getState().scrubDate).toBe("1970-01-01");
  });

  describe("unverified state (Story 3.5)", () => {
    const office = (id: string, personId: string | null, party: string | null = null) =>
      ({ ...graph.nodes[0], id, type: "office" as const, positionId: id, personId, occupantName: personId, partyAbbreviation: party,
        tenureStartDate: personId ? "1980-01-01" : null, startDateApproximate: personId ? false : null });
    const tenure = (positionId: string, personId: string, party: string | null = null) =>
      ({ positionId, personId, personName: personId, photoUrl: null, partyAbbreviation: party, startDate: "1980-01-01", endDate: null, startDateApproximate: false, mechanism: null });
    async function loaded(tenures = [tenure("pm", "a"), tenure("hm", "b")]) {
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "b")], tenures } });
      usePowerExplorerStore.setState({ activeDate: "2026-12-15" });
      await usePowerExplorerStore.getState().loadGraph();
    }

    it("a scrub marks its date unverified until the server graph is applied", async () => {
      await loaded();
      const s = usePowerExplorerStore.getState();
      s.setScrub("1990-01-01", true);
      expect(usePowerExplorerStore.getState().unverifiedDate).toBe("1990-01-01");
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "b")], tenures: [] } });
      await s.commitScrub("1990-01-01");
      expect(usePowerExplorerStore.getState()).toMatchObject({ unverifiedDate: null, verifyError: null, loadedDate: "1990-01-01" });
    });

    it("a changed structure (fresh graph) clears it too, and drops an earlier flash", async () => {
      await loaded();
      usePowerExplorerStore.setState({ corrected: { ids: ["hm"], seq: 7 } });
      usePowerExplorerStore.getState().setScrub("1990-01-01", false);
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "z")], tenures: [] } });
      await usePowerExplorerStore.getState().commitScrub("1990-01-01");
      expect(usePowerExplorerStore.getState()).toMatchObject({ unverifiedDate: null, corrected: null });
    });

    it("nodes the server shows differently from the client flash; a second release flashes again", async () => {
      await loaded();
      const s = usePowerExplorerStore.getState();
      s.setScrub("1990-01-01", false);
      // The client resolves pm -> a, hm -> b at 1990; the server says hm was held by c.
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "c")], tenures: [] } });
      await s.commitScrub("1990-01-01");
      const first = usePowerExplorerStore.getState().corrected!;
      expect(first.ids).toEqual(["hm"]);
      s.setScrub("1991-01-01", false);
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "d")], tenures: [] } });
      await s.commitScrub("1991-01-01");
      expect(usePowerExplorerStore.getState().corrected!.seq).toBe(first.seq + 1);
    });

    it("Retry loads the unverified date again; a full load clears it", async () => {
      await loaded();
      apiFetch.mockRejectedValueOnce(new Error("offline"));
      const s = usePowerExplorerStore.getState();
      s.setScrub("1990-01-01", false);
      await s.commitScrub("1990-01-01");
      apiFetch.mockResolvedValueOnce({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "b")], tenures: [] } });
      await usePowerExplorerStore.getState().retryVerify();
      expect(apiFetch).toHaveBeenLastCalledWith("/api/graph/temporal?date=1990-01-01&depth=2");
      expect(usePowerExplorerStore.getState()).toMatchObject({ unverifiedDate: null, verifyError: null, loadedDate: "1990-01-01" });

      apiFetch.mockRejectedValueOnce(new Error("offline"));
      s.setScrub("1970-01-01", false);
      await s.commitScrub("1970-01-01");
      apiFetch.mockResolvedValueOnce({ data: graph });
      await usePowerExplorerStore.getState().setActiveDate("2026-12-15");
      expect(usePowerExplorerStore.getState()).toMatchObject({ unverifiedDate: null, verifyError: null, loadedDate: "2026-12-15" });
    });

    it("going back to the loaded date while unverified reloads it instead of keeping the client graph", async () => {
      await loaded();
      apiFetch.mockRejectedValueOnce(new Error("offline"));
      usePowerExplorerStore.getState().setScrub("1990-01-01", false);
      await usePowerExplorerStore.getState().commitScrub("1990-01-01");
      apiFetch.mockResolvedValueOnce({ data: graph });
      await usePowerExplorerStore.getState().setActiveDate("2026-12-15"); // loadedDate is still 2026-12-15
      expect(apiFetch).toHaveBeenLastCalledWith("/api/graph/temporal?date=2026-12-15&depth=2");
      expect(usePowerExplorerStore.getState().unverifiedDate).toBeNull();
    });

    it("a failed release replaces an older load error, so its notice shows; a new drag clears the notice", async () => {
      await loaded();
      usePowerExplorerStore.setState({ error: "Could not load the latest graph." });
      apiFetch.mockRejectedValueOnce(new Error("offline"));
      const s = usePowerExplorerStore.getState();
      s.setScrub("1990-01-01", false);
      await s.commitScrub("1990-01-01");
      expect(usePowerExplorerStore.getState()).toMatchObject({ error: null, verifyError: expect.any(String) });
      s.setScrub("1980-01-01", true);
      expect(usePowerExplorerStore.getState()).toMatchObject({ verifyError: null, unverifiedDate: "1980-01-01" });
    });

    it("a failed full load while unverified keeps activeDate on the date the canvas shows", async () => {
      await loaded();
      apiFetch.mockRejectedValueOnce(new Error("offline"));
      usePowerExplorerStore.getState().setScrub("1990-01-01", false);
      await usePowerExplorerStore.getState().commitScrub("1990-01-01");
      apiFetch.mockRejectedValueOnce(new Error("offline"));
      usePowerExplorerStore.setState({ activeDate: "2000-01-01" });
      await usePowerExplorerStore.getState().loadGraph();
      expect(usePowerExplorerStore.getState()).toMatchObject({ activeDate: "1990-01-01", unverifiedDate: "1990-01-01", error: expect.any(String) });
    });

    it("a release landing during a newer drag keeps the drag unverified and flashes nothing", async () => {
      await loaded();
      const s = usePowerExplorerStore.getState();
      s.setScrub("1990-01-01", false);
      let resolve!: (v: unknown) => void;
      apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      const p = s.commitScrub("1990-01-01");
      s.setScrub("1970-01-01", true);
      resolve({ data: { ...graph, nodes: [office("pm", "a"), office("hm", "c")], tenures: [] } });
      await p;
      expect(usePowerExplorerStore.getState()).toMatchObject({ unverifiedDate: "1970-01-01", scrubDate: "1970-01-01", corrected: null });
    });

    it("a stale failed release never raises the verify notice", async () => {
      await loaded();
      const s = usePowerExplorerStore.getState();
      let reject!: (e: unknown) => void;
      apiFetch.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
      s.setScrub("1990-01-01", false);
      const p = s.commitScrub("1990-01-01");
      apiFetch.mockResolvedValueOnce({ data: graph });
      await s.setActiveDate("2000-01-01"); // a later load wins
      reject(new Error("offline"));
      await p;
      expect(usePowerExplorerStore.getState()).toMatchObject({ verifyError: null, loadedDate: "2000-01-01" });
    });

    it("setActiveDate to the loaded date during a drag keeps the graph (no full reload)", async () => {
      await loaded();
      usePowerExplorerStore.getState().setScrub("1990-01-01", true);
      apiFetch.mockClear();
      await usePowerExplorerStore.getState().setActiveDate("2026-12-15");
      expect(apiFetch).not.toHaveBeenCalled();
    });

    it("retryVerify does nothing without an unverified date", async () => {
      await usePowerExplorerStore.getState().retryVerify();
      expect(apiFetch).not.toHaveBeenCalled();
    });
  });

  describe("rewindTo (Story 3.4, Focused-anchor rule)", () => {
    const node = (id: string, personId: string | null) => ({ ...graph.nodes[0], id, type: "office" as const, personId });
    const base = { ...graph, nodes: [node("pm", "x"), node("hm", "y")], rootId: "pm" };
    async function loaded() {
      apiFetch.mockResolvedValueOnce({ data: base });
      usePowerExplorerStore.setState({ activeDate: "2026-12-15" });
      await usePowerExplorerStore.getState().loadGraph();
      usePowerExplorerStore.setState({ focusedNodeId: "hm", expansions: { hm: { nodeIds: [], edgeIds: [], seenIds: [] } } });
      return usePowerExplorerStore.getState();
    }

    it("same structure: node data updates in place; focus, base ids (same array) and expansions stay", async () => {
      const before = await loaded();
      apiFetch.mockResolvedValueOnce({ data: { ...base, nodes: [node("pm", "old"), node("hm", "older")] } });
      await before.rewindTo("1970-01-01");
      const s = usePowerExplorerStore.getState();
      expect(apiFetch).toHaveBeenLastCalledWith("/api/graph/temporal?date=1970-01-01&depth=2");
      expect(s.baseNodeIds).toBe(before.baseNodeIds);
      expect(s).toMatchObject({ focusedNodeId: "hm", expansions: before.expansions, activeDate: "1970-01-01", loadedDate: "1970-01-01", isLoading: false, error: null });
      expect(s.nodes.map((n) => n.personId)).toEqual(["old", "older"]);
    });

    it("changed structure: a full load (new base, focus on the root)", async () => {
      const before = await loaded();
      apiFetch.mockResolvedValueOnce({ data: { ...base, nodes: [node("pm", "old")] } });
      await before.rewindTo("1970-01-01");
      const s = usePowerExplorerStore.getState();
      expect(s.baseNodeIds).not.toBe(before.baseNodeIds);
      expect(s).toMatchObject({ focusedNodeId: "pm", expansions: {}, loadedDate: "1970-01-01" });
    });

    it.each([
      ["a new root", { rootId: "hm" }],
      ["a base edge the canvas lacks", { edges: [{ id: "e-new", source: "pm", target: "hm", type: "reports_to" as const, label: "", citationArticle: null }] }],
    ])("%s: a full load", async (_, change) => {
      const before = await loaded();
      apiFetch.mockResolvedValueOnce({ data: { ...base, ...change } });
      await before.rewindTo("1970-01-01");
      expect(usePowerExplorerStore.getState().baseNodeIds).not.toBe(before.baseNodeIds);
    });

    it("a failed rewind keeps the loaded graph data and confirmed date; the canvas shows the requested date unverified (Story 3.5)", async () => {
      const before = await loaded();
      apiFetch.mockRejectedValueOnce(new Error("GET answered 500"));
      await before.rewindTo("1970-01-01");
      expect(usePowerExplorerStore.getState()).toMatchObject({
        nodes: before.nodes, loadedDate: "2026-12-15", activeDate: "1970-01-01", unverifiedDate: "1970-01-01", focusedNodeId: "hm",
        isLoading: false, error: null, verifyError: expect.any(String),
      });
    });

    it("a later load drops a slower rewind", async () => {
      const before = await loaded();
      let resolve!: (v: unknown) => void;
      apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; })).mockResolvedValueOnce({ data: base });
      const p = before.rewindTo("1970-01-01");
      await usePowerExplorerStore.getState().rewindTo("1980-01-01");
      resolve({ data: { ...base, nodes: [node("pm", "stale"), node("hm", "stale")] } });
      await p;
      expect(usePowerExplorerStore.getState()).toMatchObject({ loadedDate: "1980-01-01" });
      expect(usePowerExplorerStore.getState().nodes.map((n) => n.personId)).toEqual(["x", "y"]);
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
  const e = (s: string, t: string) => ({ id: `reports_to:${s}:${t}`, source: s, target: t, type: "reports_to" as const, label: "reports to", citationArticle: null, citationArticles: [], citationText: null, citationId: null });
  const base: TemporalGraph = { ...graph, nodes: [node("pm"), node("a")], edges: [e("a", "pm")], rootId: "pm" };
  const st = () => usePowerExplorerStore.getState();

  beforeEach(async () => {
    apiFetch.mockResolvedValueOnce({ data: base });
    await st().loadGraph();
    apiFetch.mockReset();
  });

  it("loadGraph records the base node ids and clears expansions", () => {
    expect(st()).toMatchObject({ baseNodeIds: ["pm", "a"], expansions: {}, expandingNodeIds: [], expandError: null });
  });

  it("focusing a node expands it once: merges new nodes and records what was added", async () => {
    apiFetch.mockResolvedValue({ data: { nodes: [node("a"), node("pm"), node("x")], edges: [e("a", "pm"), e("x", "a")] } });
    await st().focusNode("a");
    expect(apiFetch).toHaveBeenCalledWith(`/api/graph/expand?nodeId=a&date=${st().activeDate}`);
    expect(st().focusedNodeId).toBe("a");
    expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a", "x"]);
    expect(st().expansions).toEqual({ a: { nodeIds: ["x"], edgeIds: ["reports_to:x:a"], seenIds: ["a", "pm", "x"] } });
    await st().focusNode("pm");
    await st().focusNode("a");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  describe("focusSearchResult (Story 4.2)", () => {
    it("a node already in the graph is focused like a tap (its expansion fetch only)", async () => {
      apiFetch.mockResolvedValue({ data: { nodes: [node("a")], edges: [] } });
      await st().focusSearchResult("a", "A");
      expect(st().focusedNodeId).toBe("a");
      expect(apiFetch).toHaveBeenCalledTimes(1);
      expect(apiFetch).toHaveBeenCalledWith(`/api/graph/expand?nodeId=a&date=${st().activeDate}`);
    });

    it("a node not in the graph is fetched, joins as its own expansion with its tenures, and is focused", async () => {
      const tenure = { ...graph.tenures[0], positionId: "far" };
      apiFetch.mockResolvedValue({ data: { nodes: [node("far"), node("a")], edges: [e("far", "a")], tenures: [tenure] } });
      await st().focusSearchResult("far", "Far Office");
      expect(apiFetch).toHaveBeenCalledWith(`/api/graph/expand?nodeId=far&date=${st().activeDate}`);
      expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a", "far"]);
      expect(st().expansions).toEqual({ far: { nodeIds: ["far"], edgeIds: ["reports_to:far:a"], seenIds: ["far", "a"] } });
      expect(st().tenureCache).toContainEqual(tenure);
      expect(st().focusedNodeId).toBe("far");
      st().collapse("far"); // collapsing it keeps the node itself, as for any expansion
      expect(st().nodes.map((n) => n.id)).toContain("far");
    });

    it("a failed or 404 fetch sets the notice and leaves focus and the graph alone", async () => {
      apiFetch.mockRejectedValue(new Error("404"));
      await st().focusSearchResult("gone", "Gone Office");
      expect(st()).toMatchObject({ focusedNodeId: "pm", expansions: {}, notice: { text: "Gone Office could not be loaded." } });
      expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a"]);
    });

    it("every choice recentres, also on the node that already has focus", async () => {
      const before = st().centreSeq;
      await st().focusSearchResult("pm", "PM");
      expect(st()).toMatchObject({ focusedNodeId: "pm", centreSeq: before + 1 });
    });

    it("fetches at the date the canvas shows (an unconfirmed release included)", async () => {
      usePowerExplorerStore.setState({ unverifiedDate: "1990-01-01", verifyError: "x" });
      apiFetch.mockResolvedValue({ data: { nodes: [node("far")], edges: [] } });
      await st().focusSearchResult("far", "Far");
      expect(apiFetch).toHaveBeenCalledWith("/api/graph/expand?nodeId=far&date=1990-01-01");
    });

    it("a late answer does not take focus from a node chosen meanwhile", async () => {
      let resolve!: (v: unknown) => void;
      apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      const pending = st().focusSearchResult("far", "Far");
      usePowerExplorerStore.setState({ focusedNodeId: "a" });
      resolve({ data: { nodes: [node("far")], edges: [] } });
      await pending;
      expect(st().focusedNodeId).toBe("a");
      expect(st().nodes.map((n) => n.id)).not.toContain("far");
    });

    it("an answer without the searched node is not loaded: notice, nothing merged", async () => {
      apiFetch.mockResolvedValue({ data: { nodes: [node("other")], edges: [] } });
      await st().focusSearchResult("far", "Far Office");
      expect(st()).toMatchObject({ focusedNodeId: "pm", expansions: {}, notice: { text: "Far Office could not be loaded." } });
    });

    it("an answer arriving after a new graph load is dropped", async () => {
      let resolve!: (v: unknown) => void;
      apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      const pending = st().focusSearchResult("far", "Far");
      apiFetch.mockResolvedValueOnce({ data: base });
      await st().loadGraph();
      resolve({ data: { nodes: [node("far")], edges: [] } });
      await pending;
      expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a"]);
      expect(st().focusedNodeId).toBe("pm");
    });
  });

  it("the root never fetches", async () => {
    await st().focusNode("pm");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("a second expand while one is in flight does not refetch", async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const first = st().focusNode("a");
    expect(st().expandingNodeIds).toEqual(["a"]);
    await st().expandNode("a");
    resolve({ data: { nodes: [node("a")], edges: [] } });
    await first;
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(st()).toMatchObject({ expandingNodeIds: [], expansions: { a: { nodeIds: [], edgeIds: [], seenIds: ["a"] } } });
  });

  it("a failed expand sets expandError, records nothing, and a retry works", async () => {
    apiFetch.mockRejectedValueOnce(new Error("GET answered 500")).mockResolvedValueOnce({ data: { nodes: [node("x")], edges: [] } });
    await st().focusNode("a");
    expect(st()).toMatchObject({ focusedNodeId: "a", expandingNodeIds: [], expandError: "Could not load connections.", expansions: {} });
    await st().expandNode("a");
    expect(st()).toMatchObject({ expandError: null, expansions: { a: { nodeIds: ["x"], edgeIds: [], seenIds: ["x"] } } });
  });

  it("an expansion adds its Offices' tenures to the cache, without duplicates", async () => {
    const tx = { ...graph.tenures[0], positionId: "x", personId: "z" };
    apiFetch.mockResolvedValueOnce({ data: { nodes: [node("x")], edges: [], tenures: [graph.tenures[0], tx] } });
    await st().focusNode("a");
    expect(st().tenureCache).toEqual([graph.tenures[0], tx]);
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
    expect(st()).toMatchObject({ expansions: {}, expandingNodeIds: [] });
  });

  it("two nodes expanding at once: each fetched once, each shows the halo until its own fetch ends", async () => {
    let resolveA!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolveA = r; })).mockReturnValueOnce(new Promise(() => {}));
    const a = st().expandNode("a");
    void st().expandNode("pm");
    expect(st().expandingNodeIds).toEqual(["a", "pm"]);
    await st().expandNode("a"); // still in flight: no second request
    resolveA({ data: { nodes: [node("a"), node("z")], edges: [] } });
    await a;
    expect(st().expandingNodeIds).toEqual(["pm"]);
    expect(st().expansions.a).toEqual({ nodeIds: ["z"], edgeIds: [], seenIds: ["a", "z"] });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("a reload that fails during an expand clears the halo", async () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce(new Error("offline"));
    void st().focusNode("a");
    await st().loadGraph();
    expect(st()).toMatchObject({ expandingNodeIds: [], error: "Could not load the latest graph." });
  });

  it("a failed expand of a node no longer focused shows no error", async () => {
    let reject!: (e: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
    const pending = st().focusNode("a");
    await st().focusNode("pm");
    reject(new Error("GET answered 500"));
    await pending;
    expect(st()).toMatchObject({ focusedNodeId: "pm", expandError: null, expandingNodeIds: [] });
  });

  it("a stale request finishing after a reload keeps the debounce of a new request for the same node", async () => {
    let resolveOld!: (v: unknown) => void;
    apiFetch
      .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
      .mockResolvedValueOnce({ data: base })
      .mockReturnValueOnce(new Promise(() => {}));
    const old = st().expandNode("a");
    await st().loadGraph();
    void st().expandNode("a"); // new request after the reload
    resolveOld({ data: { nodes: [node("x")], edges: [] } });
    await old;
    await st().expandNode("a"); // still in flight: must not fetch again
    expect(apiFetch).toHaveBeenCalledTimes(3);
  });

  it("drops an expand result whose node was collapsed away meanwhile", async () => {
    apiFetch.mockResolvedValueOnce({ data: { nodes: [node("a"), node("x")], edges: [e("x", "a")] } });
    await st().focusNode("a");
    let resolveX!: (v: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((r) => { resolveX = r; }));
    const pending = st().focusNode("x");
    await st().focusNode("pm");
    st().collapse("a"); // removes x
    resolveX({ data: { nodes: [node("x"), node("q")], edges: [e("q", "x")] } });
    await pending;
    expect(st().nodes.map((n) => n.id)).toEqual(["pm", "a"]);
    expect(st().expansions).toEqual({});
    expect(st().expandingNodeIds).toEqual([]);
  });
});

describe("citation (Story 1.6)", () => {
  const st = () => usePowerExplorerStore.getState();
  const c = { articles: ["75"], text: "Art. 75(1)", label: "Prime Minister", from: "office" as const, opener: null };

  it("opening records the graph date and a new seq, and never touches focus or expansions", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph });
    await st().loadGraph();
    const before = { focusedNodeId: st().focusedNodeId, expansions: st().expansions, nodes: st().nodes };
    st().openCitation(c);
    const first = st().citation!;
    expect(first).toMatchObject({ ...c, date: st().activeDate });
    st().openCitation({ ...c, articles: ["74"] });
    expect(st().citation!.seq).toBe(first.seq + 1);
    expect({ focusedNodeId: st().focusedNodeId, expansions: st().expansions, nodes: st().nodes }).toEqual(before);
    st().closeCitation();
    expect(st().citation).toBeNull();
  });

  it("a new graph closes an open citation and records the loaded date", async () => {
    st().openCitation(c);
    apiFetch.mockResolvedValueOnce({ data: graph });
    await st().loadGraph();
    expect(st()).toMatchObject({ citation: null, loadedDate: st().activeDate });
  });
});


describe("date setter (Story 2.2)", () => {
  const st = () => usePowerExplorerStore.getState();
  const office = { ...graph.nodes[0], id: "pos-hm", type: "office" as const, label: "Home Minister", positionId: "pos-hm" };
  const withOffice: TemporalGraph = { ...graph, nodes: [graph.nodes[0], office] };

  it("setActiveDate sets the date and loads the graph at it", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph });
    await st().setActiveDate("2019-05-30");
    expect(apiFetch).toHaveBeenCalledWith("/api/graph/temporal?date=2019-05-30&depth=2");
    expect(st()).toMatchObject({ activeDate: "2019-05-30", loadedDate: "2019-05-30" });
  });

  it("focusOffice focuses the office when it is in the graph at that date", async () => {
    apiFetch.mockResolvedValueOnce({ data: withOffice }).mockResolvedValueOnce({ data: { nodes: [office], edges: [] } });
    await st().focusOffice("2019-05-30", "pos-hm", "Home Minister");
    expect(st()).toMatchObject({ focusedNodeId: "pos-hm", notice: null, activeDate: "2019-05-30" });
  });

  it("focusOffice keeps the root and sets a notice when the office is not in the view", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph });
    await st().focusOffice("2019-05-30", "pos-unknown", "Minister of X");
    expect(st()).toMatchObject({ focusedNodeId: "pm", notice: { text: "Minister of X is not in the national view for 2019-05-30." } });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    // Same tap again: no reload, and a new seq so the live region says it again.
    const seq = st().notice!.seq;
    await st().focusOffice("2019-05-30", "pos-unknown", "Minister of X");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(st().notice!.seq).toBe(seq + 1);
  });

  it("setActiveDate for the date already loaded keeps the graph and its expansions", async () => {
    apiFetch.mockResolvedValueOnce({ data: graph });
    await st().setActiveDate("2019-05-30");
    usePowerExplorerStore.setState({ expansions: { pm: { nodeIds: [], edgeIds: [], seenIds: [] } } });
    await st().setActiveDate("2019-05-30");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(st().expansions).toHaveProperty("pm");
  });

  it("a failed load keeps loadedDate and does not focus", async () => {
    apiFetch.mockResolvedValueOnce({ data: withOffice });
    await st().loadGraph();
    const before = st().loadedDate;
    apiFetch.mockRejectedValueOnce(new Error("offline"));
    await st().focusOffice("2019-05-30", "pos-hm", "Home Minister");
    // activeDate goes back to the drawn date, so expands and citations never use the failed one.
    expect(st()).toMatchObject({ loadedDate: before, activeDate: before, focusedNodeId: "pm", notice: null });
    expect(st().error).toBeTruthy();
  });
});
