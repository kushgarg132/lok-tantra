import { describe, it, expect } from "vitest";
import { buildTemporalGraph, emptyNode, basisLabel, articlesOf, isRealIsoDate, CONVENTION, type RawSubgraph } from "@/lib/services/temporal-graph";

const raw: RawSubgraph = {
  nodes: [
    { id: "inst-pmo", kind: "institution", label: "Prime Minister's Office", basis: null, establishedOn: "1947-08-15", abolishedOn: null },
    { id: "inst-pres", kind: "institution", label: "President of India", basis: "Art. 52", establishedOn: null, abolishedOn: null },
    { id: "pos-pm", kind: "office", label: "Prime Minister", basis: "Art. 75(1)", establishedOn: "1947-08-15", abolishedOn: null },
    { id: "pos-dpm", kind: "office", label: "Deputy Prime Minister", basis: null, establishedOn: "1947-08-15", abolishedOn: null },
    { id: "pos-pm", kind: "office", label: "Prime Minister", basis: "Art. 75(1)", establishedOn: "1947-08-15", abolishedOn: null },
  ],
  edges: [
    { source: "inst-pres", rel: "APPOINTS", target: "inst-pmo", basis: "Art. 75(1)" },
    { source: "pos-pm", rel: "PART_OF", target: "inst-pmo", basis: null },
    { source: "pos-pm", rel: "PART_OF", target: "inst-pmo", basis: null },
    { source: "pos-pm", rel: "HOLDS_POSITION", target: "x", basis: null },
  ],
  tenures: [
    { positionId: "pos-pm", personId: "p-a", personName: "Person A", photoUrl: null, partyAbbreviation: "INC", startDate: "2004-05-22", endDate: "2014-05-25", startDateApproximate: false, mechanism: "appointed" },
    { positionId: "pos-pm", personId: "p-b", personName: "Person B", photoUrl: "https://x/b.jpg", partyAbbreviation: "BJP", startDate: "2014-05-26", endDate: null, startDateApproximate: false, mechanism: "appointed" },
    { positionId: "pos-dpm", personId: "p-c", personName: "Person C", photoUrl: null, partyAbbreviation: "BJP", startDate: "2002-06-29", endDate: "2004-05-22", startDateApproximate: true, mechanism: null },
  ],
};
const node = (g: ReturnType<typeof buildTemporalGraph>, id: string) => g.nodes.find((n) => n.id === id)!;

describe("buildTemporalGraph", () => {
  it("rootId: the start node when it is in the graph, else null", () => {
    expect(buildTemporalGraph(raw, "2025-01-01", "inst-pmo").rootId).toBe("inst-pmo");
    expect(buildTemporalGraph(raw, "2025-01-01", "missing").rootId).toBeNull();
    expect(buildTemporalGraph(raw, "2025-01-01").rootId).toBeNull();
  });

  it("current date: PM occupied with occupant fields, DPM vacant", () => {
    const g = buildTemporalGraph(raw, "2025-01-01");
    expect(node(g, "pos-pm")).toMatchObject({
      type: "office", label: "Prime Minister", state: "occupied", positionId: "pos-pm", constitutionalBasis: "75",
      personId: "p-b", occupantName: "Person B", photoUrl: "https://x/b.jpg", partyAbbreviation: "BJP", partyTagSlot: null,
      tenureStartDate: "2014-05-26", tenureEndDate: null, tenureMechanism: "appointed", startDateApproximate: false,
    });
    expect(node(g, "pos-dpm")).toMatchObject({ state: "vacant", personId: null, constitutionalBasis: null });
    expect(g.resolvedDate).toBe("2025-01-01");
    expect(g.tenures).toHaveLength(3);
  });

  it("historical date: earlier occupant, then not-established before the Office existed", () => {
    expect(node(buildTemporalGraph(raw, "2010-01-01"), "pos-pm")).toMatchObject({ state: "occupied", personId: "p-a", partyAbbreviation: "INC" });
    expect(node(buildTemporalGraph(raw, "2003-01-01"), "pos-dpm")).toMatchObject({ state: "occupied", personId: "p-c", startDateApproximate: true });
    const before = buildTemporalGraph(raw, "1940-01-01");
    expect(node(before, "pos-pm")).toMatchObject({ state: "not-established", personId: null });
    expect(node(before, "inst-pmo").state).toBe("not-established");
    expect(node(before, "inst-pres").state).toBe("occupied");
  });

  it("every node has exactly the same keys (no conditional fields)", () => {
    const keys = Object.keys(emptyNode("x", "office", "x")).sort();
    for (const n of buildTemporalGraph(raw, "2025-01-01").nodes) expect(Object.keys(n).sort()).toEqual(keys);
  });

  it("edges: typed, labelled, deduplicated, non-structural dropped, citation article parsed", () => {
    const g = buildTemporalGraph(raw, "2025-01-01");
    expect(g.edges).toEqual([
      { id: "appoints:inst-pres:inst-pmo", source: "inst-pres", target: "inst-pmo", type: "appoints", label: "appoints", citationArticle: "75", citationArticles: ["75"], citationText: "Art. 75(1)", citationId: null },
      { id: "part_of:pos-pm:inst-pmo", source: "pos-pm", target: "inst-pmo", type: "part_of", label: "part of", citationArticle: null, citationArticles: [], citationText: null, citationId: null },
    ]);
  });

  it("returns one node per id even when Cypher repeats a node", () => {
    expect(buildTemporalGraph(raw, "2025-01-01").nodes.filter((n) => n.id === "pos-pm")).toHaveLength(1);
  });

  it("orders institutions before offices, then alphabetically", () => {
    expect(buildTemporalGraph(raw, "2025-01-01").nodes.map((n) => n.id)).toEqual(["inst-pres", "inst-pmo", "pos-dpm", "pos-pm"]);
  });
});

describe("basisLabel", () => {
  it.each([
    ["Art. 75(1)", "75"],
    ["Article 124A", "124A"],
    ["Arts. 52, 53", "52"],
    ["Part 12 of the Constitution", "Part 12 of the Constitution"],
    ["Reserve Bank of India Act, 1934", "Reserve Bank of India Act, 1934"],
    ["Convention", CONVENTION],
    ["  ", null],
    [null, null],
  ])("%s -> %s", (input, expected) => {
    expect(basisLabel(input)).toBe(expected);
  });
});

describe("isRealIsoDate", () => {
  it("accepts real dates only", () => {
    expect(isRealIsoDate("2024-02-29")).toBe(true);
    expect(isRealIsoDate("2023-02-29")).toBe(false);
    expect(isRealIsoDate("2024-13-45")).toBe(false);
    expect(isRealIsoDate("2024-00-10")).toBe(false);
    expect(isRealIsoDate("2024-2-1")).toBe(false);
    expect(isRealIsoDate("2024-02-01T00:00:00Z")).toBe(false);
  });
});

describe("articlesOf (every article a basis cites, Story 1.6)", () => {
  it.each([
    ["Art. 75(1)", ["75"]],
    ["Art. 52", ["52"]],
    ["Article 239AA", ["239AA"]],
    ["Art. 74-75", ["74", "75"]],
    ["Arts. 74–75", ["74", "75"]],
    ["Art. 74, 75 and 78", ["74", "75", "78"]],
    ["Art. 74 read with Art. 75(1)(a)", ["74", "75"]],
    ["Arts. 1 to 40", ["1", "40"]], // wider than 10: both ends only
    ["Art. 75, 75(2)", ["75"]],
    ["Art. 52-62", ["52", "53", "54", "55", "56", "57", "58", "59", "60", "61", "62"]], // seeded; 11 articles
    ["Art. 102 and 10th Schedule", ["102"]],
    ["Art. 75, 1950", ["75"]],
    ["ARTICLE 75", ["75"]],
    ["article 21", ["21"]],
    ["convention", []],
    ["Part 12 of the CBR Act 1963", []],
    [null, []],
  ])("%s -> %j", (basis, expected) => {
    expect(articlesOf(basis)).toEqual(expected);
  });
});

describe("citation fields in the contract", () => {
  it("Office nodes carry every article and the basis as written; other nodes carry none", () => {
    const g = buildTemporalGraph(raw, "2020-01-01");
    expect(node(g, "pos-pm")).toMatchObject({ constitutionalArticles: ["75"], constitutionalBasisText: "Art. 75(1)" });
    expect(node(g, "pos-dpm")).toMatchObject({ constitutionalArticles: [], constitutionalBasisText: null });
    expect(node(g, "inst-pres")).toMatchObject({ constitutionalArticles: [], constitutionalBasisText: null });
  });
  it("emptyNode has the new keys", () => {
    expect(emptyNode("x", "office", "X")).toMatchObject({ constitutionalArticles: [], constitutionalBasisText: null });
  });
});
