import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => {
  const fn = () => vi.fn();
  const auditSample = { findMany: fn(), findUnique: fn(), update: fn(), createMany: fn(), count: fn(), groupBy: fn() };
  return { auditSample, suppressions: fn(), tenures: fn(), persons: fn(), positions: fn(), raw: fn() };
});
vi.mock("@/lib/db", () => {
  const prisma = {
    auditSample: m.auditSample, suppression: { findMany: m.suppressions }, tenure: { findMany: m.tenures },
    person: { findMany: m.persons }, position: { findMany: m.positions }, $executeRaw: m.raw,
    $transaction: (f: (tx: unknown) => unknown) => f(prisma),
  };
  return { prisma };
});

import { drawAuditSamples, getAccuracy, listAuditSamples, setAuditVerdict, wilson } from "../audit-sample";

const NOW = new Date("2026-12-31T19:00:00Z"); // 00:30 on 1 January 2027 in India
const hide = (entityType: string, entityId: string, field = "*") => ({ entityType, entityId, field });
const holder = (id: string, layer = "UNION", o: object = {}) => ({
  id: `t-${id}`, startDate: new Date("2024-06-09"), startDateApproximate: false, sourceId: "src", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-30"), sourceUrl: null,
  source: { id: "src", name: "s", publisher: "P", url: "https://src.in", licence: null, permissionStatus: "open" }, person: { id: `p-${id}`, name: `Name ${id}` },
  position: { id: `o-${id}`, title: `Office ${id} (seat 2)`, layer, tier: "A", institutionId: `i-${id}`, jurisdictionId: `j-${id}` }, ...o,
});
const inState = (id: string, o: object = {}) => { const h = holder(id, "DISTRICT", o); return { ...h, position: { ...h.position, jurisdiction: { parentId: "open" } } }; };
const drawn = () => m.auditSample.createMany.mock.calls[0][0].data as { tenureId: string; layer: string; month: string }[];

beforeEach(() => {
  vi.clearAllMocks();
  m.suppressions.mockResolvedValue([]);
  m.auditSample.findMany.mockResolvedValue([]); m.auditSample.groupBy.mockResolvedValue([]);
});

describe("drawAuditSamples", () => {
  it("draws 30 different holders per Layer, all of a smaller one, none of an empty one, for the Indian month", async () => {
    m.tenures.mockResolvedValue([...Array.from({ length: 80 }, (_, i) => holder(`u${i}`)), holder("s1", "STATE"), holder("s2", "STATE")]);
    expect(await drawAuditSamples(NOW)).toEqual([{ layer: "UNION", drawn: 30 }, { layer: "STATE", drawn: 2 }]);
    expect(new Set(drawn().map((d) => d.tenureId)).size).toBe(32);
    expect(new Set(drawn().map((d) => d.month))).toEqual(new Set(["2027-01"]));
  });

  it("stores the claim as the Office page shows it", async () => {
    m.tenures.mockResolvedValue([holder("a", "UNION", { sourceUrl: "https://doc.in/1" })]);
    await drawAuditSamples(NOW);
    expect(drawn()[0]).toMatchObject({ holderName: "Name a", office: "Office a", startDate: new Date("2024-06-09"), sourceUrl: "https://doc.in/1", tenureId: "t-a", personId: "p-a", positionId: "o-a", drawnAt: NOW });
  });

  it("a Layer already drawn this month is not drawn again; the check is made under the lock, for monthly draws only", async () => {
    m.tenures.mockResolvedValue([holder("u"), holder("s", "STATE")]);
    m.auditSample.findMany.mockResolvedValue([{ layer: "UNION" }]);
    expect(await drawAuditSamples(NOW)).toEqual([{ layer: "STATE", drawn: 1 }]);
    expect(m.auditSample.findMany.mock.calls[0][0].where).toEqual({ month: "2027-01", jurisdictionId: null });
    expect(m.raw.mock.invocationCallOrder[0]).toBeLessThan(m.auditSample.findMany.mock.invocationCallOrder[0]);
  });

  it("leaves out holders that are not shown: hidden, without a Source or a check, or an expired District check", async () => {
    m.tenures.mockResolvedValue([
      ...["person", "tenure", "office", "inst", "place", "source"].map((x) => holder(x)),
      holder("nosource", "UNION", { source: null }), holder("nocheck", "UNION", { lastCheckedAt: null }),
      inState("old", { lastCheckedAt: new Date("2026-01-01") }), inState("district"), { ...inState("closed"), position: { ...inState("closed").position, jurisdiction: { parentId: "other" } } }, holder("ok"),
    ]);
    m.suppressions.mockResolvedValue([
      hide("Person", "p-person", "name"), hide("Tenure", "t-tenure"), hide("Position", "o-office"), hide("Institution", "i-inst"), hide("Jurisdiction", "j-place"), hide("Tenure", "t-source", "sourceId"),
    ]);
    m.auditSample.groupBy.mockResolvedValue([{ jurisdictionId: "open", drawnAt: NOW, verdict: "CORRECT", _count: { _all: 9 } }, { jurisdictionId: "open", drawnAt: NOW, verdict: "WRONG", _count: { _all: 1 } }]);
    await drawAuditSamples(NOW);
    expect(drawn().map((d) => d.tenureId).sort()).toEqual(["t-district", "t-ok"]); // of a State whose gate is open (Story 11.3)
    expect(drawn()[0]).not.toHaveProperty("state");
  });
});

const sample = (o: object = {}) => ({
  id: "a1", month: "2026-12", layer: "UNION", tier: "A", jurisdictionId: null, tenureId: "t1", personId: "p1", positionId: "o1", holderName: "SECRET", office: "SECRET office",
  startDate: new Date("2024-06-09"), startDateApproximate: false, sourceUrl: "https://src.in/SECRET", drawnAt: NOW, verdict: null, secondSourceUrl: "https://b.in/SECRET", note: "SECRET", checkedBy: null, checkedAt: null, ...o,
});
const stored = () => {
  m.persons.mockResolvedValue([{ id: "p1" }]);
  m.positions.mockResolvedValue([{ id: "o1", institutionId: "i1", jurisdictionId: "j1" }]);
};

describe("a holder hidden or deleted after the draw", () => {
  const list = async () => { m.auditSample.findMany.mockResolvedValue([sample()]); m.auditSample.count.mockResolvedValue(1); return listAuditSamples({ limit: 30, offset: 0 }); };

  it("shows the claim while nothing is hidden", async () => {
    stored();
    expect(await list()).toMatchObject({ total: 1, open: 1, data: [{ id: "a1", claim: { holderName: "SECRET", office: "SECRET office", officeId: "o1", startDate: "2024-06-09" } }] });
  });

  it.each([["Person", "p1"], ["Tenure", "t1"], ["Position", "o1"], ["Institution", "i1"], ["Jurisdiction", "j1"]])("hidden %s: no part of the claim is sent", async (entity, id) => {
    stored(); m.suppressions.mockResolvedValue([hide(entity, id)]);
    const r = await list();
    expect(r.data[0].claim).toBeNull();
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });

  it("a deleted Person or Office counts as hidden; a hidden Source link is left out", async () => {
    stored(); m.persons.mockResolvedValue([]);
    expect((await list()).data[0].claim).toBeNull();
    stored(); m.positions.mockResolvedValue([]);
    expect((await list()).data[0].claim).toBeNull();
    stored(); m.suppressions.mockResolvedValue([hide("Tenure", "t1", "sourceUrl")]);
    expect((await list()).data[0].claim).toMatchObject({ holderName: "SECRET", sourceUrl: null });
  });

  it("can only be marked UNVERIFIED, and the answer names no one", async () => {
    stored(); m.suppressions.mockResolvedValue([hide("Person", "p1")]);
    m.auditSample.findUnique.mockResolvedValue(sample());
    expect(await setAuditVerdict("a1", { verdict: "CORRECT", secondSourceUrl: "https://b.in" }, "u1", NOW)).toBe("hidden");
    expect(m.auditSample.update).not.toHaveBeenCalled();
    m.auditSample.update.mockResolvedValue(sample({ verdict: "UNVERIFIED", checkedAt: NOW }));
    const r = await setAuditVerdict("a1", { verdict: "UNVERIFIED" }, "u1", NOW);
    expect(r).toMatchObject({ from: null, sample: { verdict: "UNVERIFIED", claim: null } });
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });
});

describe("setAuditVerdict", () => {
  it("stores the verdict with who and when; a correction clears an old note; null when unknown", async () => {
    stored();
    m.auditSample.findUnique.mockResolvedValue(sample({ verdict: "WRONG" }));
    m.auditSample.update.mockResolvedValue(sample({ verdict: "CORRECT" }));
    expect(await setAuditVerdict("a1", { verdict: "CORRECT", secondSourceUrl: "https://b.in" }, "u1", NOW)).toMatchObject({ from: "WRONG", sample: { verdict: "CORRECT" } });
    expect(m.auditSample.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { verdict: "CORRECT", secondSourceUrl: "https://b.in", note: null, checkedBy: "u1", checkedAt: NOW } });
    m.auditSample.findUnique.mockResolvedValue(null);
    expect(await setAuditVerdict("x", { verdict: "UNVERIFIED" }, "u1")).toBeNull();
  });
});

describe("wilson", () => {
  // Published values: 81 of 263 is Newcombe (1998), Table I, method 3; the others are the closed forms at p = 1 and p = 0.
  it.each([[81, 263, 0.2553, 0.3662], [30, 30, 0.8865, 1], [0, 30, 0, 0.1135], [29, 30, 0.8333, 0.9941]])("%i of %i", (c, n, low, high) => {
    const [l, h] = wilson(c, n)!;
    expect(l).toBeCloseTo(low, 4);
    expect(h).toBeCloseTo(high, 4);
    expect(l >= 0 && h <= 1).toBe(true);
  });
  it("nothing checked: no interval", () => { expect(wilson(0, 0)).toBeNull(); });
});

describe("getAccuracy", () => {
  const g = (layer: string, month: string, tier: string, verdict: string | null, n: number) => ({ layer, month, tier, verdict, _count: { _all: n } });
  it("per Layer, the latest month with every verdict in; UNVERIFIED is reported, not counted", async () => {
    m.auditSample.groupBy.mockResolvedValue([
      g("UNION", "2026-11", "A", "CORRECT", 30), g("UNION", "2026-12", "A", "CORRECT", 18), g("UNION", "2026-12", "B", "WRONG", 1), g("UNION", "2026-12", "A", "WRONG", 1), g("UNION", "2026-12", "B", "CORRECT", 8), g("UNION", "2026-12", "A", "UNVERIFIED", 2),
      g("STATE", "2026-11", "A", "CORRECT", 30), g("STATE", "2026-12", "A", "CORRECT", 29), g("STATE", "2026-12", "B", null, 1), // December still open
      g("PARLIAMENT", "2026-12", "A", null, 30), // never completed: no row
      g("DISTRICT", "2026-12", "A", "UNVERIFIED", 3),
    ]);
    expect(await getAccuracy()).toEqual([
      { layer: "UNION", month: "2026-12", correct: 26, checked: 28, unverified: 2, interval: wilson(26, 28), tierA: { correct: 18, checked: 19 } },
      { layer: "STATE", month: "2026-11", correct: 30, checked: 30, unverified: 0, interval: wilson(30, 30), tierA: { correct: 30, checked: 30 } },
      { layer: "DISTRICT", month: "2026-12", correct: 0, checked: 0, unverified: 3, interval: null, tierA: { correct: 0, checked: 0 } },
    ]);
    expect(m.auditSample.groupBy.mock.calls[0][0].where).toEqual({ jurisdictionId: null }); // a State's gate sample (11.3) is not the Layer's
  });
});
