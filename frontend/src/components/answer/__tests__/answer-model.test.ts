import { describe, expect, it } from "vitest";
import type { AnswerCard } from "@/types/answer-card";
import { articleNumber, compareWidths, exploreHref, highlightParts, provenanceLine } from "../answer-model";

const base = {
  slug: "s", question: "q", shortAnswer: "a", why: "w", citations: [], followUps: [],
  provenance: { asOf: "2026-12-15", sources: ["A", "B"], neutralityChecked: true as const },
};
const rel: AnswerCard = { ...base, block: { type: "relation", nodes: [
  { id: "p1", label: "P", kind: "person" }, { id: "o1", label: "O", kind: "office" }], edges: [] } };

describe("answer-model", () => {
  it("a holder card explores the Office page", () => {
    expect(exploreHref({ ...base, block: { type: "holder", office: { id: "o1", title: "O" }, holders: [], vacant: null, beta: false } })).toBe("/o/o1");
    expect(exploreHref({ ...base, block: { type: "record", kind: "person", id: "p1", title: "P", href: "/p/p1-x", rows: [], more: 0 } })).toBe("/p/p1-x");
  });
  it("a relation card opens its office on the board, with the card's date", () =>
    expect(exploreHref({ ...base, block: { type: "relation", edges: [], nodes: [{ id: "inst-eci", label: "Election Commission of India", kind: "institution" }] } })).toBe("/power?focus=inst-eci&on=2026-12-15"));
  it("a holder card for a board office opens the board; any other keeps its own page", () => {
    const holder = (title: string): AnswerCard => ({ ...base, block: { type: "holder", office: { id: "o1", title }, holders: [], vacant: null, beta: false } });
    expect(exploreHref(holder("Chief Election Commissioner of India"))).toBe("/power?office=eci&on=2026-12-15");
    expect(exploreHref(holder("Governor of Bihar"))).toBe("/o/o1");
  });
  it("provenanceLine", () => {
    expect(provenanceLine(rel)).toBe("LokTantra · as of 2026-12-15 · Sources: A, B · Neutrality checked");
  });
  it("highlightParts finds case-insensitively, else leaves quote unmarked", () => {
    expect(highlightParts("The President shall", "president")).toEqual([
      { text: "The ", marked: false }, { text: "President", marked: true }, { text: " shall", marked: false }]);
    expect(highlightParts("abc", "zzz")).toEqual([{ text: "abc", marked: false }]);
  });
  it("compareWidths is relative to the max, with a zero value", () => {
    expect(compareWidths([{ label: "a", value: 200 }, { label: "b", value: 50 }, { label: "c", value: 0 }]).map((x) => x.pct)).toEqual([100, 25, 0]);
    expect(compareWidths([{ label: "a", value: 0 }])[0].pct).toBe(0);
  });
  it("articleNumber strips the Art. prefix", () => {
    expect(articleNumber("Art. 75")).toBe("75");
    expect(articleNumber("Article 21 A")).toBe("21A");
    expect(articleNumber("74")).toBe("74");
  });

  it("exploreHref per block kind", () => {
    expect(exploreHref(rel)).toBe("/power?focus=o1&on=2026-12-15");
    expect(exploreHref({ ...base, block: { type: "article", ref: "74", quote: "q", highlight: "q" } })).toBe("/constitution?article=74");
    expect(exploreHref({ ...base, block: { type: "article", ref: "Art. 75", quote: "q", highlight: "q" } })).toBe("/constitution?article=75");
    expect(exploreHref({ ...base, block: { type: "stat", value: "1", unit: "u", label: "l" } })).toBe("/power?on=2026-12-15");
  });
});
