import { describe, it, expect } from "vitest";
import type { GraphNodeData, TenureSummary } from "@/types/power-explorer";
import { SCRUB_START, anchorIndexAt, canvasDate, corrections, nextDay, occupantChanged, resolveGraphAt, rewindFocus, rewindNodes, sameIds, scrubAnchors, scrubLabel } from "@/components/power-explorer/scrub-model";
import { assignPartySlots } from "@/components/power-explorer/graph-model";

const office = (id: string, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({
  id, type: "office", label: id, state: "occupied",
  personId: "now", occupantName: "Now", photoUrl: null, partyAbbreviation: "NOW", partyTagSlot: null,
  positionId: id, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
  tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
  establishedOn: null, abolishedOn: null, ...extra,
});
const t = (positionId: string, personId: string, startDate: string, endDate: string | null, party: string | null = null, approx = false): TenureSummary => ({
  positionId, personId, personName: `P ${personId}`, photoUrl: null, partyAbbreviation: party,
  startDate, endDate, startDateApproximate: approx, mechanism: null,
});

const tenures = [
  t("pm", "a", "1947-08-15", "1964-05-27", "INC"),
  t("pm", "b", "1964-06-09", null, "BJP"),
  t("vp", "c", "1952-01-01", null, "INC", true),
  t("old", "z", "1900-01-01", "1940-01-01"), // before the track: ignored
];
const nodes = [office("pm"), office("vp"), office("cec", { establishedOn: "1950-01-25", abolishedOn: "1999-12-31" })];

describe("scrubAnchors", () => {
  const anchors = scrubAnchors(nodes, tenures, "2026-12-16");
  it("collects transitions in range, sorted and unique, with the ≈ flag", () => {
    expect(anchors.map((a) => a.date)).toEqual([
      SCRUB_START, "1950-01-25", "1952-01-01", "1964-05-28", "1964-06-09", "2000-01-01", "2026-12-16",
    ]);
    expect(anchors.find((a) => a.date === "1952-01-01")!.approximate).toBe(true);
    expect(anchors[0].approximate).toBe(false);
  });
  it("snaps a date between transitions to the prior one", () => {
    expect(anchors[anchorIndexAt(anchors, "1964-06-01")].date).toBe("1964-05-28");
    expect(anchorIndexAt(anchors, "2026-12-16")).toBe(anchors.length - 1);
    expect(anchorIndexAt(anchors, "1900-01-01")).toBe(0);
  });
  it("labels approximate dates with ≈ and the year", () => {
    expect(scrubLabel({ date: "1952-01-01", approximate: true })).toBe("≈ 1952");
    expect(scrubLabel({ date: "1964-06-09", approximate: false })).toBe("1964-06-09");
  });
  it("nextDay crosses month and leap-year ends", () => {
    expect(nextDay("1964-05-31")).toBe("1964-06-01");
    expect(nextDay("2000-02-28")).toBe("2000-02-29");
  });
});

describe("resolveGraphAt", () => {
  it("replaces holders and states, and party slots follow the visible parties (AC 9)", () => {
    const at1950 = resolveGraphAt(nodes, tenures, "1950-06-01");
    expect(at1950.map((n) => [n.id, n.state, n.occupantName])).toEqual([
      ["pm", "occupied", "P a"], ["vp", "not-established", null], ["cec", "vacant", null],
    ]);
    expect(Array.from(assignPartySlots(at1950).keys())).toEqual(["INC"]);
    const at1964gap = resolveGraphAt(nodes, tenures, "1964-06-01");
    expect(at1964gap[0]).toMatchObject({ state: "vacant", personId: null, partyAbbreviation: null });
    expect(Array.from(assignPartySlots(resolveGraphAt(nodes, tenures, "2000-06-01")).keys())).toEqual(["BJP", "INC"]);
    expect(resolveGraphAt(nodes, tenures, "2000-06-01")[2].state).toBe("discontinued");
  });
});

describe("corrections (Story 3.5)", () => {
  it("lists nodes whose holder, state or party the server shows differently; ignores unchanged and one-sided nodes", () => {
    const shown = [office("a"), office("b"), office("c"), office("d"), office("only-shown")];
    const server = [office("a"), office("b", { personId: "other" }), office("c", { state: "vacant" }), office("d", { partyAbbreviation: "NEW" }), office("only-server")];
    expect(corrections(shown, server)).toEqual(["b", "c", "d"]);
  });

  it("a corrected term of the same holder (its since year) is a correction too", () => {
    expect(corrections([office("a", { tenureStartDate: "2014-05-26" })], [office("a", { tenureStartDate: "2019-05-30" })])).toEqual(["a"]);
    expect(corrections([office("a", { tenureStartDate: "1950-01-01", startDateApproximate: true })], [office("a", { tenureStartDate: "1950-01-01", startDateApproximate: false })])).toEqual(["a"]);
  });
});

describe("canvasDate (Story 3.5, AC 6)", () => {
  const s = { scrubDate: null, unverifiedDate: null, loadedDate: "2026-12-15", activeDate: "2026-12-15" };
  it("draws the scrub date, then an unverified one, from the client; else the loaded graph", () => {
    expect(canvasDate({ ...s, scrubDate: "1960-01-01", unverifiedDate: "1960-01-01" })).toEqual({ date: "1960-01-01", client: true });
    expect(canvasDate({ ...s, unverifiedDate: "1947-08-15", activeDate: "1947-08-15" })).toEqual({ date: "1947-08-15", client: true });
    expect(canvasDate(s)).toEqual({ date: "2026-12-15", client: false });
    expect(canvasDate({ ...s, loadedDate: null })).toEqual({ date: "2026-12-15", client: false });
  });
});

describe("time-rewind helpers (Story 3.4)", () => {
  it("sameIds ignores order and catches any added or removed id", () => {
    expect(sameIds(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameIds(["a", "b"], ["a", "c"])).toBe(false);
    expect(sameIds(["a"], ["a", "b"])).toBe(false);
  });

  it("rewindNodes takes server data for base nodes and resolves expansion nodes on the client, keeping order", () => {
    const current = [office("vp"), office("pm")]; // vp came from an expansion: not in the depth-2 response
    const server = [office("pm", { personId: "a", occupantName: "P a" })];
    const out = rewindNodes(current, server, tenures, "1960-01-01");
    expect(out.map((n) => n.id)).toEqual(["vp", "pm"]);
    expect(out[1]).toBe(server[0]);
    expect(out[0]).toMatchObject({ state: "occupied", personId: "c" });
  });

  it("rewindFocus keeps the focused Office, hands a Person's focus to their Office, falls back to the root", () => {
    const person: GraphNodeData = { ...office("p-a"), type: "person", personId: "a" };
    const graph = [office("pm", { personId: "a" }), office("vp", { personId: "c" }), person];
    expect(rewindFocus("vp", "pm", graph)).toBe("vp");
    expect(rewindFocus("p-a", "pm", graph)).toBe("pm");
    expect(rewindFocus("gone", "pm", graph)).toBe("pm");
    expect(rewindFocus(null, "pm", graph)).toBe("pm");
    // The Person node is gone at the new date: focus still goes to the Office they hold, else the root.
    const after = [office("pm", { personId: "c" }), office("vp", { personId: "a" })];
    expect(rewindFocus("p-a", "pm", after, graph)).toBe("vp");
    expect(rewindFocus("p-a", "pm", [office("pm"), office("vp")], graph)).toBe("pm");
  });

  it("occupantChanged only for a new holder, state or party slot", () => {
    const a = { state: "occupied" as const, personId: "a", partyTagSlot: 1 };
    expect(occupantChanged(a, { ...a })).toBe(false);
    expect(occupantChanged(a, { ...a, personId: "b" })).toBe(true);
    expect(occupantChanged(a, { ...a, state: "vacant" })).toBe(true);
    expect(occupantChanged(a, { ...a, partyTagSlot: 2 })).toBe(true);
  });
});
