import { describe, it, expect } from "vitest";
import { gapsAndOverlaps } from "../coverage";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const span = (name: string, start: string, end: string | null) => ({ name, start: d(start), end: end ? d(end) : null, approximate: false });

describe("gapsAndOverlaps", () => {
  it("reports gaps over 30 days and overlaps, in start order; an open tenure runs to now", () => {
    const r = gapsAndOverlaps([
      span("C", "2000-03-15", null), span("A", "1990-01-01", "1995-01-01"), span("B", "1995-01-20", "2000-01-01"),
    ], d("2026-12-16"));
    expect(r.gaps).toEqual(["2000-01-01 → 2000-03-15 (74 days)"]);
    expect(r.overlaps).toEqual([]);
    expect(gapsAndOverlaps([span("X", "2022-05-15", null), span("Y", "2025-02-19", null)], d("2026-12-16")).overlaps).toEqual(["X / Y (665 days)"]);
  });
});

describe("gapsAndOverlaps with nested tenures", () => {
  it("measures gaps from the latest end so far, and overlaps against the covering tenure", () => {
    const r = gapsAndOverlaps([span("A", "1990-01-01", "2010-01-01"), span("B", "1995-01-01", "2000-01-01"), span("C", "2001-01-01", "2005-01-01")], d("2026-12-16"));
    expect(r.gaps).toEqual([]);
    expect(r.overlaps).toEqual(["A / B (1826 days)", "A / C (1461 days)"]);
  });
});
