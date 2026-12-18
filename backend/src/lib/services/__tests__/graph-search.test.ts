import { describe, it, expect } from "vitest";
import { emptyNode } from "../temporal-graph";
import { matchScore, searchResults, type SearchMatch } from "../graph-search";
import type { GraphNodeData } from "@/types/power-explorer";

const office = (id: string, label: string, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({ ...emptyNode(id, "office", label), positionId: id, ...extra });
const held = (id: string, label: string, personId: string, name: string, party: string | null = null) =>
  office(id, label, { state: "occupied", personId, occupantName: name, partyAbbreviation: party, tenureStartDate: "2014-05-26", tenureEndDate: null, startDateApproximate: false });
const m = (id: string, matchField: SearchMatch["matchField"], matched: string, personId: string | null = null, partyId: string | null = null): SearchMatch => ({ id, matchField, matched, personId, partyId });
const partyOf = new Map([["b", "bjp"], ["c", "inc"]]);

describe("matchScore", () => {
  it("exact, prefix, word start, substring, none; case-insensitive", () => {
    expect(matchScore("Prime Minister", "prime minister")).toBe(0);
    expect(matchScore("Prime Minister", "PRI")).toBe(1);
    expect(matchScore("Deputy Prime Minister", "prime")).toBe(2);
    expect(matchScore("Deputy Prime Minister", "prime minister")).toBe(2); // several words, at a word start
    expect(matchScore("Prime Minister's Office", "office")).toBe(2);
    expect(matchScore("Lok Sabha Secretariat", "abha")).toBe(3);
    expect(matchScore("Prime Minister", "zz")).toBe(4);
  });
});

describe("searchResults (Story 4.1)", () => {
  const nodes = [
    held("pm", "Prime Minister", "b", "Person B", "BJP"),
    office("dpm", "Deputy Prime Minister"), // vacant at the date
    { ...emptyNode("pmo", "institution", "Prime Minister's Office"), state: "occupied" as const },
    held("hm", "Home Minister", "c", "Person C", "INC"),
  ];

  it("ranks exact > prefix > word start > substring, then label; vacant Offices stay with their state", () => {
    const r = searchResults([m("dpm", "title", "Deputy Prime Minister"), m("pmo", "name", "Prime Minister's Office"), m("pm", "title", "Prime Minister")], nodes, "prime minister");
    expect(r.map((x) => x.nodeId)).toEqual(["pm", "pmo", "dpm"]);
    expect(r[2]).toMatchObject({ state: "vacant", occupantName: null, matchField: "title", type: "office" });
    expect(r[1].type).toBe("institution");
  });

  it("a person or party match counts only when that person holds the Office at the date", () => {
    expect(searchResults([m("pm", "person", "Person B", "b")], nodes, "person b")).toMatchObject([{ nodeId: "pm", matchField: "person", occupantName: "Person B", partyAbbreviation: "BJP", tenureStartDate: "2014-05-26" }]);
    expect(searchResults([m("pm", "person", "Person A", "a")], nodes, "person a")).toEqual([]); // held it before the date
    expect(searchResults([m("hm", "party", "INC", "c", "inc"), m("pm", "party", "INC", "x", "inc")], nodes, "inc", partyOf).map((x) => x.nodeId)).toEqual(["hm"]);
  });

  it("a party match counts only for the party the result shows", () => {
    // Person B also BELONGS_TO INC, but the card shows BJP: "inc" must not return it.
    expect(searchResults([m("pm", "party", "INC", "b", "inc")], nodes, "inc", partyOf)).toEqual([]);
    expect(searchResults([m("pm", "party", "BJP", "b", "bjp")], nodes, "bjp", partyOf)).toHaveLength(1);
    // The abbreviation is hidden: the card shows no party, so no party match.
    const hidden = [held("pm", "Prime Minister", "b", "Person B", null)];
    expect(searchResults([m("pm", "party", "BJP", "b", "bjp")], hidden, "bjp", partyOf)).toEqual([]);
  });

  it("the best match is picked in ranking order: an exact holder name beats a title substring", () => {
    const r = searchResults([m("pm", "title", "Prime Minister", null), m("pm", "person", "Ime", "b")], nodes, "ime");
    expect(r).toMatchObject([{ nodeId: "pm", matchField: "person" }]);
  });

  it("equal labels keep a stable order by id, whatever order Neo4j returns", () => {
    const twins = [office("z", "Minister of State"), office("a", "Minister of State")];
    const rows = [m("z", "title", "Minister of State"), m("a", "title", "Minister of State")];
    expect(searchResults(rows, twins, "state").map((x) => x.nodeId)).toEqual(["a", "z"]);
    expect(searchResults(rows.slice().reverse(), twins, "state").map((x) => x.nodeId)).toEqual(["a", "z"]);
  });

  it("a row Neo4j matched is never dropped by a JavaScript lowercase difference", () => {
    expect(searchResults([m("pm", "title", "Prime Minister")], nodes, "zz")).toHaveLength(1);
  });

  it("one result per Node, its best match; a Node missing from the graph (hidden) is dropped", () => {
    const r = searchResults([m("pm", "party", "BJP", "b", "bjp"), m("pm", "person", "Person B", "b"), m("gone", "title", "Prime Gone")], nodes, "b", partyOf);
    expect(r).toHaveLength(1);
    expect(r[0].matchField).toBe("party"); // "BJP" is a prefix (1), "Person B" a word start (2)
  });

  it("no match is an empty list", () => {
    expect(searchResults([], nodes, "zz")).toEqual([]);
  });
});
