import { describe, it, expect } from "vitest";
import type { GraphEdgeData, GraphNodeData, TemporalGraph } from "@/types/power-explorer";
import {
  GRAPH_SOURCE, assignPartySlots, canvasTheme, cardLabel, collapseNeighborhood, freeSlot, mergeNeighborhood, chipSvg, depthLayers, tapThresholdZoom, toElements,
} from "@/components/power-explorer/graph-model";

const base: GraphNodeData = {
  id: "", type: "office", label: "", state: "vacant",
  personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
  positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
  tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null, establishedOn: null, abolishedOn: null,
};
const office = (id: string, party: string | null, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({
  ...base, id, label: `Office ${id}`, positionId: id,
  ...(party ? { state: "occupied", personId: `p-${id}`, occupantName: `Person ${id}`, partyAbbreviation: party } : {}),
  ...extra,
});
const edge = (source: string, target: string, citationArticle: string | null = null): GraphEdgeData => ({
  id: `reports_to:${source}:${target}`, source, target, type: "reports_to", label: "reports to", citationArticle, citationArticles: citationArticle ? [citationArticle] : [], citationText: citationArticle && `Art. ${citationArticle}`, citationId: null,
});

describe("assignPartySlots", () => {
  it("assigns slots 1-6 alphabetically by abbreviation, whatever the input order", () => {
    const a = assignPartySlots([office("1", "INC"), office("2", "BJP"), office("3", "AAP"), office("4", "BJP")]);
    const b = assignPartySlots([office("4", "AAP"), office("3", "INC"), office("2", "BJP")]);
    expect(Array.from(a)).toEqual([["AAP", 1], ["BJP", 2], ["INC", 3]]);
    expect(Array.from(b)).toEqual(Array.from(a));
  });
  it("puts the 7th party and later on the overflow slot 0", () => {
    const slots = assignPartySlots(["A", "B", "C", "D", "E", "F", "G", "H"].map((p, i) => office(String(i), p)));
    expect(slots.get("F")).toBe(6);
    expect(slots.get("G")).toBe(0);
    expect(slots.get("H")).toBe(0);
  });
  it("ignores nodes with no party", () => {
    expect(assignPartySlots([office("1", null)]).size).toBe(0);
  });
});

describe("depthLayers", () => {
  const ids = ["root", "a", "b", "far"];
  const edges = [edge("a", "root"), edge("root", "b"), edge("far", "a")];
  it("focused, connected (either edge direction), field", () => {
    const layers = depthLayers("root", ids, edges);
    expect(Object.fromEntries(layers)).toEqual({ root: "focused", a: "connected", b: "connected", far: "field" });
  });
  it("no focus: every node is connected (nothing dimmed)", () => {
    expect(Array.from(depthLayers(null, ids, edges).values()).every((l) => l === "connected")).toBe(true);
  });
});

describe("tapThresholdZoom", () => {
  it("is the zoom at which the smaller side reaches 44px", () => {
    expect(tapThresholdZoom(220, 110)).toBeCloseTo(0.4);
  });
});

describe("cardLabel", () => {
  const prov = `Power Graph · 2026-12-15 · Source: ${GRAPH_SOURCE}`;
  it("occupied office: title, occupant, provenance", () => {
    expect(cardLabel(office("pm", "BJP"), "2026-12-15")).toBe(`Office pm\nPerson pm\n${prov}`);
  });
  it("the occupant line carries the tenure year, with ≈ when only the year is recorded (Story 3.5)", () => {
    expect(cardLabel(office("pm", "BJP", { tenureStartDate: "2014-05-26" }), "1990-01-01"))
      .toBe(`Office pm\nPerson pm · since 2014\nPower Graph · 1990-01-01 · Source: ${GRAPH_SOURCE}`);
    expect(cardLabel(office("pm", "INC", { tenureStartDate: "1950-01-01", startDateApproximate: true }), "2026-12-15")).toContain("\nPerson pm · since ≈ 1950\n");
    expect(cardLabel(office("x", null, { tenureStartDate: "1950-01-01" }), "2026-12-15")).toBe(`Office x\nVacant\n${prov}`);
  });
  it("vacant and not-established offices carry a text state, never colour alone", () => {
    expect(cardLabel(office("x", null), "2026-12-15")).toBe(`Office x\nVacant\n${prov}`);
    expect(cardLabel(office("x", null, { state: "not-established" }), "2026-12-15")).toContain("\nNot yet established\n");
    expect(cardLabel(office("x", null, { state: "discontinued" }), "2026-12-15")).toContain("\nDiscontinued\n");
  });
  it("an existing institution has no state line", () => {
    expect(cardLabel({ ...base, id: "i", type: "institution", label: "Prime Minister", state: "occupied" }, "2026-12-15"))
      .toBe(`Prime Minister\n${prov}`);
  });
});

describe("chipSvg", () => {
  it("draws the party colour only as the dot; the abbreviation is in normal ink", () => {
    const svg = decodeURIComponent(chipSvg("BJP", 1, "light").replace("data:image/svg+xml;utf8,", ""));
    expect(svg).toContain('fill="#62569F"');
    expect(svg).toMatch(/<text[^>]*fill="#0f172a"[^>]*>BJP<\/text>/);
  });
  it("overflow slot is neutral gray and escapes the abbreviation", () => {
    const svg = decodeURIComponent(chipSvg("A&B<", 0, "dark").replace("data:image/svg+xml;utf8,", ""));
    expect(svg).toContain('fill="#6b7280"');
    expect(svg).toContain("A&amp;B&lt;");
  });
});

describe("toElements", () => {
  const graph: TemporalGraph = {
    nodes: [office("pm", "INC"), office("dpm", "BJP"), office("x", null)],
    edges: [edge("dpm", "pm", "75"), edge("x", "pm")],
    resolvedDate: "2026-12-15", tenures: [], rootId: "pm",
  };
  const els = toElements(graph, "2026-12-15", "dark");
  const nodes = els.filter((e) => e.group === "nodes");
  const edges = els.filter((e) => e.group === "edges");

  it("maps every node and edge 1:1, keeping the contract fields unchanged", () => {
    expect(nodes.map((n) => n.data.id)).toEqual(["pm", "dpm", "x"]);
    expect(edges.map((e) => e.data.id)).toEqual(graph.edges.map((e) => e.id));
    expect(nodes[0].data).toMatchObject({ ...graph.nodes[0], partyTagSlot: 2 });
    expect(edges[0].data).toEqual(graph.edges[0]);
  });
  it("gives every office the same data keys whatever the party or state", () => {
    const keys = Object.keys(nodes[0].data).sort();
    for (const n of nodes) expect(Object.keys(n.data).sort()).toEqual(keys);
  });
  it("classes: type, state, depth layer; cited edges", () => {
    expect(nodes[0].classes).toBe("office occupied focused");
    expect(nodes[2].classes).toBe("office vacant connected");
    expect(edges.map((e) => e.classes)).toEqual(["cited", ""]);
  });
  it("chip only on occupied nodes with a party", () => {
    expect(nodes[0].data.chip).toMatch(/^data:image\/svg\+xml/);
    expect(nodes[2].data.chip).toBeNull();
  });
});

describe("canvasTheme", () => {
  it("is dark unless the user picked light", () => {
    expect(canvasTheme("system")).toBe("dark");
    expect(canvasTheme("dark")).toBe("dark");
    expect(canvasTheme("light")).toBe("light");
  });
});

describe("tap threshold covers the smaller connected size", () => {
  it("defaults to the 228×114 connected card", () => {
    expect(tapThresholdZoom()).toBeCloseTo(44 / 114);
    expect(tapThresholdZoom()).toBeGreaterThan(tapThresholdZoom(240, 120));
  });
});

describe("mergeNeighborhood", () => {
  const current = { nodes: [office("a", null), office("b", null)], edges: [edge("a", "b")] };
  it("adds only new ids and reports them", () => {
    const m = mergeNeighborhood(current, { nodes: [office("b", null), office("c", null)], edges: [edge("a", "b"), edge("c", "b")] });
    expect(m.nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(m.edges.map((e) => e.id)).toEqual(["reports_to:a:b", "reports_to:c:b"]);
    expect(m.newNodeIds).toEqual(["c"]);
    expect(m.newEdgeIds).toEqual(["reports_to:c:b"]);
  });
  it("keeps the existing object for an id already present", () => {
    const m = mergeNeighborhood(current, { nodes: [{ ...office("a", null), label: "changed" }], edges: [] });
    expect(m.nodes[0]).toBe(current.nodes[0]);
    expect(m.newNodeIds).toEqual([]);
  });
});

describe("collapseNeighborhood", () => {
  // base: root - a ; a's expansion added x, y ; x's expansion returned x, a, y (already there) and added z
  const nodes = ["root", "a", "x", "y", "z"].map((id) => office(id, null));
  const edges = [edge("a", "root"), edge("x", "a"), edge("y", "a"), edge("y", "x"), edge("z", "x"), edge("x", "root")];
  const exp = (nodeIds: string[], seenIds: string[] = nodeIds) => ({ nodeIds, edgeIds: [], seenIds });
  const state = (over: Partial<Parameters<typeof collapseNeighborhood>[0]> = {}) => ({
    nodes, edges, baseNodeIds: ["root", "a"], focusedNodeId: "a",
    expansions: { a: exp(["x", "y"], ["a", "x", "y"]), x: exp(["z"], ["x", "a", "y", "z"]) },
    ...over,
  });

  it("removes what the expansion added and every edge touching a removed node", () => {
    const r = collapseNeighborhood(state({ expansions: { a: exp(["x", "y"]) } }), "a");
    expect(r.removeNodeIds.sort()).toEqual(["x", "y"]);
    expect(r.removeEdgeIds.sort()).toEqual(["reports_to:x:a", "reports_to:x:root", "reports_to:y:a", "reports_to:y:x", "reports_to:z:x"].sort());
  });
  it("spares base nodes, the focused node and the expanded node", () => {
    const r = collapseNeighborhood(state({ focusedNodeId: "y", expansions: { a: exp(["root", "a", "x", "y"]) } }), "a");
    expect(r.removeNodeIds).toEqual(["x"]);
  });
  it("keeps another open expansion's anchor and every node its response returned, even ones it didn't add", () => {
    expect(collapseNeighborhood(state(), "a")).toEqual({ removeNodeIds: [], removeEdgeIds: [] });
  });
  it("is empty for a node that has no expansion", () => {
    expect(collapseNeighborhood(state(), "root")).toEqual({ removeNodeIds: [], removeEdgeIds: [] });
  });
});

describe("freeSlot", () => {
  it("takes the slot straight below when it is free", () => {
    const p = freeSlot({ x: 0, y: 0 }, [{ x: 0, y: 0 }]);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeGreaterThan(0);
  });
  it("never overlaps a taken card", () => {
    const taken = [{ x: 0, y: 0 }];
    for (let i = 0; i < 12; i++) {
      const p = freeSlot({ x: 0, y: 0 }, taken);
      for (const q of taken) expect(Math.abs(q.x - p.x) >= 264 || Math.abs(q.y - p.y) >= 144).toBe(true);
      taken.push(p);
    }
  });
});

describe("side-panel inset (Story 4.3)", () => {
  it("only at md and only while a panel is open", async () => {
    const { panelInset } = await import("../graph-model");
    expect(panelInset(false, true)).toBe(0);
    expect(panelInset(true, false)).toBe(0);
    expect(panelInset(true, true)).toBe(400);
  });

  it("centres a node in the canvas left of the panel", async () => {
    const { centredPan } = await import("../graph-model");
    // 1280 × 600 canvas, panel 400: the node lands at x = 440 (centre of the free 880 px), y = 300.
    const pan = centredPan({ x: 100, y: 50 }, 2, 1280, 600, 400);
    expect({ x: 100 * 2 + pan.x, y: 50 * 2 + pan.y }).toEqual({ x: 440, y: 300 });
    expect(centredPan({ x: 0, y: 0 }, 1, 1280, 600)).toEqual({ x: 640, y: 300 }); // no panel: the plain centre
  });
});
