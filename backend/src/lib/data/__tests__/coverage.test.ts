import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  suppressions: vi.fn(), positions: vi.fn(), institution: vi.fn(), jurisdictions: vi.fn(), snapCreate: vi.fn(), snapFind: vi.fn(), accuracy: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: {
  suppression: { findMany: m.suppressions }, position: { findMany: m.positions }, institution: { findUnique: m.institution },
  jurisdiction: { findMany: m.jurisdictions }, coverageSnapshot: { create: m.snapCreate, findFirst: m.snapFind },
} }));

vi.mock("../audit-sample", () => ({ getAccuracy: m.accuracy })); // Story 13.2

import { getCoverage, getCoverageSnapshot, saveCoverageSnapshot } from "../coverage";

const NOW = new Date("2026-12-17T10:00:00Z");
const TODAY = new Date("2026-12-17T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const area = (kind: string, code: string, parent: unknown = null, o = {}) => ({ id: `j-${code}`, kind, code, name: `Name ${code}`, validFrom: null, validTo: null, parent, ...o });
const IN = area("INDIA", "IN"), RJ = area("STATE", "IN-RJ", IN), BR = area("STATE", "IN-BR", IN);
let n = 0;
const ten = (o = {}) => ({ id: `t${++n}`, personId: `p${n}`, startDate: daysAgo(900), endDate: null, sourceId: "src", lastCheckedAt: daysAgo(1), ...o });
const vac = (o = {}) => ({ sourceId: "src", lastCheckedAt: daysAgo(1), ...o });
const pos = (o = {}) => ({
  id: `o${++n}`, layer: "PARLIAMENT", tier: "A", institution: { id: "ls", establishedOn: null, abolishedOn: null },
  jurisdiction: area("PC", `PC-${n}`, RJ), tenures: [] as unknown[], vacancies: [] as unknown[], ...o,
});
const run = async (rows: unknown[], hidden: unknown[] = []) => {
  m.positions.mockResolvedValue(rows); m.suppressions.mockResolvedValue(hidden);
  return (await getCoverage({}, NOW))!;
};
/** The only Layer row, without the ratio noise. */
const one = async (rows: unknown[], hidden: unknown[] = []) => {
  const { layers } = await run(rows, hidden);
  expect(layers).toHaveLength(1);
  return [layers[0].positions, layers[0].vacant, layers[0].covered, layers[0].coverage];
};

beforeEach(() => { vi.clearAllMocks(); m.accuracy.mockResolvedValue([]); });

describe("getCoverage", () => {
  it("a sourced Vacancy leaves both sides, even with a Tenure still open; an unsourced one is a shortfall", async () => {
    expect(await one([pos({ tenures: [ten()] }), pos({ vacancies: [vac()] })])).toEqual([2, 1, 1, 1]);
    expect(await one([pos({ tenures: [ten()] }), pos({ tenures: [ten()], vacancies: [vac()] })])).toEqual([2, 1, 1, 1]);
    expect(await one([pos({ tenures: [ten()] }), pos({ vacancies: [vac({ sourceId: null })] })])).toEqual([2, 0, 1, 0.5]);
    expect(await one([pos({ vacancies: [vac({ lastCheckedAt: null })] })])).toEqual([1, 0, 0, 0]);
    expect(await one([pos({ vacancies: [vac()] })])).toEqual([1, 1, 0, null]);
  });

  it("closed and future Tenures do not cover an Office", async () => {
    expect(await one([pos({ tenures: [ten({ endDate: daysAgo(1) })] }), pos({ tenures: [ten({ startDate: daysAgo(-1) })] }), pos({ tenures: [ten({ endDate: daysAgo(-30) })] })]))
      .toEqual([3, 0, 1, 1 / 3]);
  });

  it("counts a holder for the whole of the first and last day, Indian time", async () => {
    const day = new Date("2026-12-17T00:00:00Z");
    expect(await one([pos({ tenures: [ten({ endDate: day })] }), pos({ tenures: [ten({ startDate: day })] })])).toEqual([2, 0, 2, 1]);
    m.positions.mockResolvedValue([pos({ tenures: [ten({ startDate: day })] })]);
    const r = await getCoverage({}, new Date("2026-12-16T19:00:00Z")); // 00:30 on the 17th in India
    expect(r!.layers[0].covered).toBe(1);
  });

  it("a Tenure without a Source or a check does not cover it, also when an older sourced one is still open", async () => {
    expect(await one([
      pos({ tenures: [ten({ sourceId: null })] }), pos({ tenures: [ten({ lastCheckedAt: null })] }),
      pos({ tenures: [ten(), ten({ startDate: daysAgo(10), sourceId: null })] }), pos({ tenures: [ten()] }),
    ])).toEqual([4, 0, 1, 0.25]);
  });

  it("Story 9.1: a multi-holder Office counts once, covered by its sourced holders; a catalogue Office with none is a shortfall", async () => {
    const office = (o = {}) => pos({ layer: "UNION", jurisdiction: IN, ...o });
    expect(await one([office({ tenures: [ten(), ten({ startDate: daysAgo(30) })] }), office()])).toEqual([2, 0, 1, 0.5]);
  });

  it("asks the database only for open Tenures and Vacancies (a Vacancy ends the day it is filled)", async () => {
    await run([]);
    const { tenures, vacancies } = m.positions.mock.calls[0][0].select;
    expect(tenures.where).toEqual({ startDate: { lte: TODAY }, OR: [{ endDate: null }, { endDate: { gte: TODAY } }] });
    expect(vacancies.where).toEqual({ startsOn: { lte: TODAY }, OR: [{ endsOn: null }, { endsOn: { gt: TODAY } }] });
  });

  it("groups by Layer, Tier and State; seats roll up to their State, India-wide Offices have none", async () => {
    const r = await run([
      pos({ tenures: [ten({ lastCheckedAt: daysAgo(9) })] }), pos(),
      pos({ jurisdiction: area("AC", "AC-1", area("DISTRICT", "D-1", BR)), tenures: [ten({ lastCheckedAt: daysAgo(5) })] }),
      pos({ jurisdiction: IN }), pos({ layer: "UNION", jurisdiction: null }),
      pos({ layer: "STATE", tier: "B", jurisdiction: RJ }), pos({ layer: "STATE", jurisdiction: RJ, tenures: [ten()] }),
    ]);
    expect(r.generatedAt).toBe(NOW.toISOString());
    expect(r.layers.map((l) => [l.layer, l.positions, l.covered, l.oldestLastChecked])).toEqual([
      ["UNION", 1, 0, null], ["PARLIAMENT", 4, 2, daysAgo(9).toISOString()], ["STATE", 2, 1, daysAgo(1).toISOString()],
    ]);
    expect(r.tiers.map((t) => [t.layer, t.tier, t.coverage])).toEqual([["UNION", "A", 0], ["PARLIAMENT", "A", 0.5], ["STATE", "A", 1], ["STATE", "B", 0]]);
    expect(r.states.map((x) => [x.state?.code ?? null, x.layer, x.tier, x.positions, x.covered])).toEqual([
      [null, "UNION", "A", 1, 0], [null, "PARLIAMENT", "A", 1, 0], ["IN-BR", "PARLIAMENT", "A", 1, 1],
      ["IN-RJ", "PARLIAMENT", "A", 2, 1], ["IN-RJ", "STATE", "A", 1, 1], ["IN-RJ", "STATE", "B", 1, 0],
    ]);
  });

  it("leaves out Offices that do not exist today", async () => {
    expect(await one([
      pos(), pos({ institution: { id: "x", establishedOn: null, abolishedOn: daysAgo(1) } }),
      pos({ jurisdiction: area("PC", "PC-OLD", RJ, { validTo: daysAgo(1) }) }), pos({ jurisdiction: area("PC", "PC-NEW", RJ, { validFrom: daysAgo(-1) }) }),
    ])).toEqual([1, 0, 0, 0]);
  });

  it("leaves out hidden Facts: an Office, its State, and a holder", async () => {
    const hide = (entityType: string, entityId: string) => ({ entityType, entityId, field: "*" });
    const rows = [pos({ id: "o-hidden" }), pos({ institution: { id: "i-hidden", establishedOn: null, abolishedOn: null } }), pos({ jurisdiction: area("PC", "PC-HIDDEN", RJ) }), pos({ jurisdiction: area("PC", "PC-B", BR) }), pos({ tenures: [ten({ personId: "p-hidden" })] }), pos({ tenures: [ten({ id: "t-hidden" })] }), pos({ tenures: [ten()] })];
    expect(await one(rows, [hide("Position", "o-hidden"), hide("Institution", "i-hidden"), hide("Jurisdiction", "j-PC-HIDDEN"), hide("Jurisdiction", "j-IN-BR"), hide("Person", "p-hidden"), hide("Tenure", "t-hidden")])).toEqual([3, 0, 1, 1 / 3]);
  });

  it("a hidden field never breaks the report, and a hidden State code is not shown", async () => {
    const hide = (entityType: string, entityId: string, field: string) => ({ entityType, entityId, field });
    const r = await run([pos({ id: "o1", tenures: [ten()] })], [
      hide("Position", "o1", "institutionId"), hide("Position", "o1", "jurisdictionId"), hide("Position", "o1", "layer"), hide("Position", "o1", "tier"), hide("Jurisdiction", "j-IN-RJ", "code"),
    ]);
    expect(r.states).toEqual([{ layer: "PARLIAMENT", tier: "A", state: { code: null, name: "Name IN-RJ" }, positions: 1, vacant: 0, covered: 1, coverage: 1 }]);
  });

  it("Story 9.6 AC 3: State Minister Coverage per State, Tier B, scoped to the State councils of ministers", async () => {
    m.institution.mockResolvedValue({ id: "scm" });
    const council = { id: "scm", establishedOn: null, abolishedOn: null };
    m.positions.mockResolvedValue([
      pos({ layer: "STATE", tier: "B", institution: council, jurisdiction: RJ, tenures: [ten(), ten()] }),
      pos({ layer: "STATE", tier: "B", institution: council, jurisdiction: BR }),
    ]);
    m.suppressions.mockResolvedValue([]);
    const r = (await getCoverage({ institution: "state-council-of-ministers" }, NOW))!;
    expect(m.positions.mock.calls[0][0].where).toEqual({ institutionId: "scm" });
    expect(r.states.map((x) => [x.state?.code, x.tier, x.positions, x.covered])).toEqual([["IN-BR", "B", 1, 0], ["IN-RJ", "B", 1, 1]]);
  });

  it("Story 9.10 AC 2: a State Office with neither holder nor Vacancy is a shortfall; a vacant one is not", async () => {
    const office = (o = {}) => pos({ layer: "STATE", tier: "B", ...o });
    const r = await run([office({ tenures: [ten()] }), office(), office({ vacancies: [{ sourceId: "s", lastCheckedAt: daysAgo(1) }] })]);
    expect(r.states).toEqual([expect.objectContaining({ tier: "B", positions: 3, vacant: 1, covered: 1, coverage: 0.5 })]);
  });

  it("Story 10.12 AC 2: MLC Coverage per State with a Council, counted by seat", async () => {
    m.institution.mockResolvedValue({ id: "slc" });
    const council = { id: "slc", establishedOn: null, abolishedOn: null };
    const seat = (o = {}) => pos({ layer: "STATE", institution: council, jurisdiction: BR, ...o });
    m.positions.mockResolvedValue([seat({ tenures: [ten()] }), seat({ tenures: [ten()] }), seat(), seat({ jurisdiction: RJ })]);
    m.suppressions.mockResolvedValue([]);
    const r = (await getCoverage({ institution: "state-legislative-council", seatsOnly: true }, NOW))!;
    expect(r.states.map((x) => [x.state?.code, x.tier, x.positions, x.covered])).toEqual([["IN-BR", "A", 3, 2], ["IN-RJ", "A", 1, 0]]);
  });

  it("narrows to one Institution and its seats; null when it is unknown", async () => {
    m.positions.mockResolvedValue([]); m.suppressions.mockResolvedValue([]);
    m.institution.mockResolvedValue({ id: "ls" });
    expect(await getCoverage({ institution: "lok-sabha", seatsOnly: true }, NOW)).toMatchObject({ layers: [], tiers: [], states: [] });
    expect(m.positions.mock.calls[0][0].where).toEqual({ institutionId: "ls", seatNo: { not: null } });
    m.institution.mockResolvedValue(null);
    expect(await getCoverage({ institution: "nope" }, NOW)).toBeNull();
    expect(m.positions).toHaveBeenCalledTimes(1);
  });
});

describe("coverage snapshots (Story 13.1)", () => {
  it("saveCoverageSnapshot writes the whole-country report taken at `now`", async () => {
    m.positions.mockResolvedValue([pos({ tenures: [ten()] })]); m.suppressions.mockResolvedValue([]);
    const r = await saveCoverageSnapshot(NOW);
    expect(m.positions.mock.calls[0][0].where).toEqual({ institutionId: undefined });
    expect(m.snapCreate).toHaveBeenCalledWith({ data: { takenAt: NOW, report: r } });
    expect(r).toMatchObject({ generatedAt: NOW.toISOString(), layers: [{ layer: "PARLIAMENT", covered: 1 }] });
  });

  it("getCoverageSnapshot: the latest row; empty with a null time before the first one; both with the audit results", async () => {
    const accuracy = [{ layer: "UNION" }];
    m.accuracy.mockResolvedValue(accuracy);
    m.snapFind.mockResolvedValue(null);
    expect(await getCoverageSnapshot()).toEqual({ generatedAt: null, layers: [], tiers: [], states: [], accuracy });
    const report = { generatedAt: NOW.toISOString(), layers: [], tiers: [], states: [] };
    m.snapFind.mockResolvedValue({ report }); m.suppressions.mockResolvedValue([]);
    expect(await getCoverageSnapshot()).toEqual({ ...report, accuracy });
    expect(m.snapFind).toHaveBeenCalledWith({ orderBy: { takenAt: "desc" }, select: { report: true } });
    expect(m.jurisdictions).not.toHaveBeenCalled();
  });

  it("drops a State hidden after the snapshot was taken; a field hide or another entity does not", async () => {
    const row = (code: string | null) => ({ layer: "PARLIAMENT", tier: "A", state: code ? { code, name: `Name ${code}` } : null, positions: 1, vacant: 0, covered: 0, coverage: 0 });
    m.snapFind.mockResolvedValue({ report: { generatedAt: NOW.toISOString(), layers: [], tiers: [], states: [row(null), row("IN-RJ"), row("IN-BR")] } });
    m.suppressions.mockResolvedValue([
      { entityType: "Jurisdiction", entityId: "j-IN-RJ", field: "*" }, { entityType: "Jurisdiction", entityId: "j-IN-BR", field: "validFrom" },
    ]);
    m.jurisdictions.mockResolvedValue([{ code: "IN-RJ" }]);
    const r = await getCoverageSnapshot();
    expect(m.jurisdictions).toHaveBeenCalledWith({ where: { id: { in: ["j-IN-RJ"] } }, select: { code: true } });
    expect(r.states.map((s) => s.state?.code ?? null)).toEqual([null, "IN-BR"]);
  });
});
