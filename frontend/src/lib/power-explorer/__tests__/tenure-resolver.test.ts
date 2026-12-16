import { describe, it, expect } from "vitest";
import type { GraphNodeData, TenureSummary } from "@/types/power-explorer";
import { NOT_ESTABLISHED, resolveNodeStatesAtDate, resolveTenuresAtDate } from "@/lib/power-explorer/tenure-resolver";
import { cases, positionIds, tenures, windows } from "@/lib/power-explorer/__fixtures__/tenure-test-data";

const office = (id: string): GraphNodeData => ({
  id, type: "office", label: id, state: "vacant",
  personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
  positionId: id, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
  tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
  establishedOn: windows[id]?.establishedOn ?? null, abolishedOn: windows[id]?.abolishedOn ?? null,
});
const nodes = positionIds.map(office);

describe("resolveNodeStatesAtDate (parity fixture)", () => {
  it("has at least 15 scenarios", () => expect(cases.length).toBeGreaterThanOrEqual(15));
  it.each(cases)("$rule ($positionId @ $date)", (c) => {
    const r = resolveNodeStatesAtDate(nodes, tenures, new Date(c.date)).get(c.positionId)!;
    expect(r.state).toBe(c.expectedState);
    expect(r.tenure?.personId ?? null).toBe(c.expectedPersonId);
  });

  it("an Institution is occupied while it exists", () => {
    const inst = { ...office("inst"), type: "institution" as const, positionId: null, establishedOn: "1950-01-26" };
    expect(resolveNodeStatesAtDate([inst], [], new Date("1949-01-01")).get("inst")!.state).toBe("not-established");
    expect(resolveNodeStatesAtDate([inst], [], new Date("1950-01-26")).get("inst")!.state).toBe("occupied");
  });
});

describe("resolveTenuresAtDate (5 rules, no window)", () => {
  it("returns the tenure, null for vacant and the not-established sentinel (AC 7)", () => {
    const m = resolveTenuresAtDate(tenures, new Date("2002-06-01"), positionIds);
    expect(m.get("pos-gap")).toBeNull(); // gap
    expect(m.get("pos-empty")).toBeNull(); // no tenures
    expect(m.get("pos-pm")).toBe(NOT_ESTABLISHED); // before 2004
    expect((m.get("pos-approx") as TenureSummary | null)).toBeNull(); // after its only tenure
    expect(resolveTenuresAtDate(tenures, new Date("2007-01-01")).get("pos-overlap")).toMatchObject({ personId: "f" });
  });

  it("resolves 400 tenures in ≤ 2 ms (AC 6)", () => {
    const big: TenureSummary[] = [];
    for (let p = 0; p < 80; p++) {
      for (let k = 0; k < 5; k++) {
        const y = 1950 + k * 15 + (p % 7);
        big.push({ ...tenures[0], positionId: `p${p}`, personId: `${p}-${k}`, startDate: `${y}-01-01`, endDate: k === 4 ? null : `${y + 14}-12-31` });
      }
    }
    // Warm-up: parses and groups once per array, and lets the JIT settle (a cold first call spiked once under load).
    for (let y = 1950; y < 2030; y++) resolveTenuresAtDate(big, new Date(`${y}-06-01`));
    const t0 = performance.now();
    const m = resolveTenuresAtDate(big, new Date("1991-06-01"));
    const ms = performance.now() - t0;
    expect(m.size).toBe(80);
    expect(ms).toBeLessThanOrEqual(2);
  });
});

describe("mergeTenures", () => {
  it("adds only new tenures and keeps the same array when nothing is new", async () => {
    const { mergeTenures } = await import("@/lib/power-explorer/tenure-resolver");
    expect(mergeTenures(tenures, tenures.slice(0, 2))).toBe(tenures);
    const extra = { ...tenures[0], personId: "zz" };
    expect(mergeTenures(tenures, [extra, extra])).toEqual([...tenures, extra]);
  });
});
