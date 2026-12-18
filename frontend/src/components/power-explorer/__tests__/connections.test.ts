import { describe, it, expect } from "vitest";
import type { GraphEdgeData, GraphNodeData } from "@/types/power-explorer";
import { connectionsOf, connectionText, focusAnnouncement, stateText } from "@/components/power-explorer/connections";

const node = (id: string, label: string, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({
  id, type: "office", label, state: "vacant",
  personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
  positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
  tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null, establishedOn: null, abolishedOn: null,
  ...extra,
});
const edge = (type: GraphEdgeData["type"], source: string, target: string): GraphEdgeData => ({
  id: `${type}:${source}:${target}`, source, target, type, label: type.replace("_", " "),
  citationArticle: null, citationArticles: [], citationText: null, citationId: null,
});

const nodes = [
  node("pm", "Prime Minister", { type: "institution", state: "occupied" }),
  node("pres", "President of India", { type: "institution", state: "occupied" }),
  node("com", "Council of Ministers", { type: "institution", state: "occupied" }),
  node("cs", "Cabinet Secretary", { type: "institution", state: "occupied" }),
  node("pos-pm", "Prime Minister (office)", { state: "occupied", occupantName: "Person A" }),
  node("pos-dpm", "Deputy Prime Minister"),
  node("pmo", "PMO", { type: "institution", state: "occupied" }),
  node("x", "Seat X", { state: "not-established" }),
];

describe("connectionsOf (Story 1.7)", () => {
  it("ranks by edge type and direction, phrased from the focused node's side, superior -> peer -> subordinate, then by name", () => {
    const edges = [
      edge("appoints", "pres", "pm"), // pm appointed by pres: superior
      edge("appoints", "pm", "com"), // subordinate
      edge("supervises", "pm", "cs"), // subordinate
      edge("part_of", "pos-pm", "pm"), // pm includes pos-pm: subordinate
      edge("part_of", "pos-dpm", "pm"),
      edge("reports_to", "pmo", "pm"), // pmo reports to pm: subordinate ("receives reports from")
      edge("elected_from", "pm", "x"), // peer
      edge("appoints", "com", "cs"), // not touching pm: ignored
    ];
    const c = connectionsOf("pm", nodes, edges);
    expect(c.map((x) => [x.rank, x.relation, x.name])).toEqual([
      ["superior", "appointed by", "President of India"],
      ["peer", "elected from", "Seat X"],
      ["subordinate", "supervises", "Cabinet Secretary"],
      ["subordinate", "appoints", "Council of Ministers"],
      ["subordinate", "includes", "Deputy Prime Minister"],
      ["subordinate", "receives reports from", "PMO"],
      ["subordinate", "includes", "Prime Minister (office)"],
    ]);
  });

  it("the other direction of each type", () => {
    const c = (edges: GraphEdgeData[]) => connectionsOf("pos-pm", nodes, edges).map((x) => [x.rank, x.relation]);
    expect(c([edge("part_of", "pos-pm", "pm")])).toEqual([["superior", "part of"]]);
    expect(c([edge("reports_to", "pos-pm", "pm")])).toEqual([["superior", "reports to"]]);
    expect(c([edge("supervises", "pm", "pos-pm")])).toEqual([["superior", "supervised by"]]);
    expect(c([edge("elected_from", "pm", "pos-pm")])).toEqual([["peer", "elects"]]);
  });

  it("joins two edges between the same pair into one item, first edge's rank", () => {
    const c = connectionsOf("pm", nodes, [edge("appoints", "pm", "com"), edge("supervises", "pm", "com")]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ rank: "subordinate", relation: "appoints; supervises" });
  });

  it("state and type text: labels only, never colour", () => {
    const c = connectionsOf("pm", nodes, [
      edge("part_of", "pos-pm", "pm"), edge("part_of", "pos-dpm", "pm"), edge("elected_from", "pm", "x"), edge("appoints", "pres", "pm"),
    ]);
    const by = Object.fromEntries(c.map((x) => [x.nodeId, [x.typeText, x.stateText]]));
    expect(by).toEqual({
      "pos-pm": ["Office", "held by Person A"],
      "pos-dpm": ["Office", "vacant"],
      x: ["Office", "not yet established"],
      pres: ["Institution", "in existence"],
    });
    const d = connectionsOf("pm", [...nodes, node("old", "Old Office", { state: "discontinued" }), node("anon", "Anon", { state: "occupied" })],
      [edge("part_of", "old", "pm"), edge("part_of", "anon", "pm")]);
    expect(d.map((x) => x.stateText).sort()).toEqual(["discontinued", "occupied"]);
  });

  it("no focus, no connections, or an edge to a node not loaded", () => {
    expect(connectionsOf(null, nodes, [edge("appoints", "pres", "pm")])).toEqual([]);
    expect(connectionsOf("x", nodes, [])).toEqual([]);
    expect(connectionsOf("pm", nodes, [edge("appoints", "pm", "ghost")])).toEqual([]);
  });

  it("button text and focus announcement", () => {
    const [c] = connectionsOf("pm", nodes, [edge("appoints", "pres", "pm")]);
    expect(connectionText(c)).toBe("Superior: appointed by President of India, Institution, in existence");
    expect(focusAnnouncement(nodes[4], 3)).toBe("Prime Minister (office), Office, held by Person A. 3 connections.");
  });

  it("says the tenure year, and in words when only the year is recorded (Story 3.5)", () => {
    expect(stateText({ ...nodes[4], tenureStartDate: "2014-05-26", startDateApproximate: false })).toBe("held by Person A since 2014");
    expect(stateText({ ...nodes[4], tenureStartDate: "1950-01-01", startDateApproximate: true }))
      .toBe("held by Person A since about 1950. Date is approximate — only the year is recorded.");
    expect(focusAnnouncement(nodes[0], 1)).toBe("Prime Minister, Institution, in existence. 1 connection.");
  });
});

describe("review fixes (Story 1.7 code review)", () => {
  it("says 'Loading connections.' instead of a count while the expand is in flight", () => {
    expect(focusAnnouncement(nodes[0], null)).toBe("Prime Minister, Institution, in existence. Loading connections.");
  });
  it("never reads 'undefined' or 'null' for unknown type, state or edge type", () => {
    const odd = node("odd", "Odd", { type: "tribunal" as GraphNodeData["type"], state: "suspended" as GraphNodeData["state"] });
    const e = { ...edge("appoints", "pm", "odd"), type: "nominates" as GraphEdgeData["type"], label: "" };
    const [c] = connectionsOf("pm", [nodes[0], odd], [e]);
    expect(connectionText(c)).toBe("Peer: nominates Odd, tribunal, suspended");
    expect(focusAnnouncement(odd, 0)).toBe("Odd, tribunal, suspended. 0 connections.");
  });
});
