import { describe, it, expect } from "vitest";
import { emptyNode } from "../temporal-graph";
import { matchScore, searchResults, type SearchMatch } from "../graph-search";
import type { GraphNodeData } from "@/types/power-explorer";

const office = (id: string, label: string, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({ ...emptyNode(id, "office", label), positionId: id, ...extra });
const held = (id: string, label: string, personId: string, name: string, party: string | null = null) =>
  office(id, label, { state: "occupied", personId, occupantName: name, partyAbbreviation: party, tenureStartDate: "2014-05-26", tenureEndDate: null, startDateApproximate: false });
const m = (id: string, matchField: SearchMatch["matchField"], matched: string, personId: string | null = null): SearchMatch => ({ id, matchField, matched, personId });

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
    expect(searchResults([m("hm", "party", "INC", "c"), m("pm", "party", "INC", "x")], nodes, "inc").map((x) => x.nodeId)).toEqual(["hm"]);
  });

  it("one result per Node, its best match; a Node missing from the graph (hidden) is dropped", () => {
    const r = searchResults([m("pm", "party", "BJP", "b"), m("pm", "person", "Person B", "b"), m("gone", "title", "Prime Gone")], nodes, "b");
    expect(r).toHaveLength(1);
    expect(r[0].matchField).toBe("person");
  });

  it("no match is an empty list", () => {
    expect(searchResults([], nodes, "zz")).toEqual([]);
  });
});
