import { describe, expect, it } from "vitest";
import { LOK_SABHA_RESULTS } from "@shared/data/lok-sabha-results";
import { correctOthers } from "../../../../scripts/fix-others-seats";

const ofYear = (year: number) => LOK_SABHA_RESULTS.filter((r) => r.year === year);
/** The rows as they were stored before the fix. */
const STORED = LOK_SABHA_RESULTS.map((r) => (r.party === "Others" ? { ...r, seats: { 2014: 137, 2019: 74, 2024: 88 }[r.year] } : r));

describe("LOK_SABHA_RESULTS", () => {
  it.each([[2014, 126], [2019, 63], [2024, 83]])("%i: 543 seats, Others %i", (year, others) => {
    expect(ofYear(year).reduce((s, r) => s + r.seats, 0)).toBe(543);
    expect(ofYear(year).find((r) => r.party === "Others")?.seats).toBe(others);
    expect(new Set(ofYear(year).map((r) => r.party)).size).toBe(ofYear(year).length);
  });
});

describe("correctOthers", () => {
  it("lowers Others in the three years", () =>
    expect(correctOthers(STORED)).toEqual([
      { year: 2014, from: 137, to: 126 }, { year: 2019, from: 74, to: 63 }, { year: 2024, from: 88, to: 83 },
    ]));

  it("has nothing to do on its own output", () => expect(correctOthers(LOK_SABHA_RESULTS)).toEqual([]));

  it("stops when a year would not total 543", () => {
    const changed = STORED.map((r) => (r.year === 2019 && r.party === "Left" ? { ...r, seats: 5 } : r));
    expect(() => correctOthers(changed)).toThrow("2019");
  });

  it("stops when Others is neither the old nor the new value", () => {
    const changed = STORED.map((r) => (r.year === 2024 && r.party === "Others" ? { ...r, seats: 90 } : r));
    expect(() => correctOthers(changed)).toThrow("2024");
  });
});
