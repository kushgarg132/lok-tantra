import { describe, expect, it } from "vitest";
import { BONDS } from "@/data/electoral-bonds";
import { LS_HISTORY } from "@/data/ls-history";

const OFFICIAL = /^https:\/\/([\w-]+\.)*(eci|sansad|pib)\.gov\.in\/|^https:\/\/eparlib\.sansad\.in\//;

describe("figures typed from official papers", () => {
  it("lists every general election once, oldest first, each with an official source", () => {
    const years = LS_HISTORY.map((r) => r.year);
    expect(years).toEqual(Array.from(new Set(years)).sort((a, b) => a - b));
    expect([years.length, years[0], years.at(-1)]).toEqual([18, 1951, 2024]);
    for (const r of LS_HISTORY) {
      expect(r.source, `${r.year}`).toMatch(OFFICIAL);
      expect(r.turnout).toBeGreaterThan(40);
      expect(r.turnout).toBeLessThan(75);
      if (r.largest) {
        expect(r.largest.source, `${r.year}`).toMatch(OFFICIAL);
        expect(r.largest.seats).toBeLessThan(r.seats);
      }
    }
  });

  it("knows the results we hold ourselves", () => {
    expect(LS_HISTORY.at(-1)).toMatchObject({ seats: 543, turnout: 66.1, largest: { party: "Bharatiya Janata Party", seats: 240 } });
  });

  it("adds the bonds up to the bank's own total", () => {
    const sum = BONDS.parties.reduce((n, r) => n + r.crore, 0);
    expect(sum).toBeCloseTo(BONDS.encashedCrore, 3);
    expect(BONDS.source).toMatch(/^https:\/\/www\.eci\.gov\.in\//);
    for (const rows of [BONDS.parties, BONDS.buyers]) {
      expect(rows.map((r) => r.crore)).toEqual(rows.map((r) => r.crore).sort((a, b) => b - a));
      expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
    }
    expect(BONDS.buyers.reduce((n, r) => n + r.crore, 0)).toBeLessThan(BONDS.boughtCrore);
  });
});
