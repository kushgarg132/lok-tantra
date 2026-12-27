import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Story 11.3, the District Audit Gate against a real Postgres. Runs only against a throwaway, migrated database:
// UPDATER_TEST_DATABASE_URL=postgresql://…/x_test npx vitest run src/lib/data/__tests__/district-gate.integration.test.ts
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

const NOW = new Date("2026-12-27T06:00:00Z");
const P = "gate-";

describe.skipIf(!url)("District Audit Gate against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, audit: typeof import("../audit-sample"), gate: typeof import("../district-gate"), readers: { person: typeof import("../person"); office: typeof import("../office"); search: typeof import("../name-search"); reps: typeof import("../representatives"); tenure: typeof import("../tenure"); profiles: typeof import("../profiles") };

  const clean = async () => {
    await prisma.auditSample.deleteMany({ where: { tenureId: { startsWith: P } } });
    await prisma.suppression.deleteMany({ where: { entityId: { startsWith: P } } });
    await prisma.person.deleteMany({ where: { id: { startsWith: P } } }); // with their Tenures
    await prisma.position.deleteMany({ where: { id: { startsWith: P } } });
    for (const kind of ["DISTRICT", "STATE"]) await prisma.jurisdiction.deleteMany({ where: { id: { startsWith: P }, kind } });
    await prisma.institution.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.source.deleteMany({ where: { id: { startsWith: P } } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    audit = await import("../audit-sample");
    gate = await import("../district-gate");
    readers = { person: await import("../person"), office: await import("../office"), search: await import("../name-search"), reps: await import("../representatives"), tenure: await import("../tenure"), profiles: await import("../profiles") };
    await clean();
    await prisma.source.create({ data: { id: `${P}src`, name: `${P}src`, url: "https://example.org" } });
    await prisma.institution.create({ data: { id: `${P}inst`, slug: `${P}inst`, name: "Gate Institution", type: "body", branch: "executive", level: "district", description: "x" } });
    // State A: 40 holders. State B: 3, one of them also a holder in the Union.
    for (const [state, n] of [["a", 40], ["b", 3]] as const) {
      await prisma.jurisdiction.create({ data: { id: `${P}${state}`, kind: "STATE", code: state === "a" ? "IN-QA" : "IN-QB", name: `Gate State ${state}` } });
      for (let i = 0; i < n; i++) {
        const id = `${P}${state}${i}`;
        await prisma.jurisdiction.create({ data: { id, kind: "DISTRICT", code: `LGD-99${state === "a" ? 1 : 2}${i}`, name: `Gatepur ${state}${i}`, parentId: `${P}${state}` } });
        await prisma.position.create({ data: { id, title: `District Magistrate, Gatepur ${state}${i}`, institutionId: `${P}inst`, jurisdictionId: id, layer: "DISTRICT", tier: "B" } });
        await prisma.person.create({ data: { id, name: `Gated Officer ${state}${i}` } });
        await prisma.tenure.create({ data: { id, personId: id, positionId: id, startDate: new Date("2026-01-01"), sourceId: `${P}src`, lastCheckedAt: new Date("2026-12-20") } });
      }
    }
    await prisma.position.create({ data: { id: `${P}union`, title: "Gate Secretary", institutionId: `${P}inst`, layer: "UNION", tier: "B" } });
    await prisma.tenure.create({ data: { id: `${P}union`, personId: `${P}b0`, positionId: `${P}union`, startDate: new Date("2020-01-01"), endDate: new Date("2021-01-01"), sourceId: `${P}src`, lastCheckedAt: new Date("2026-12-20") } });
  }, 60_000);
  afterAll(async () => { if (prisma) { await clean(); await prisma.$disconnect(); } });

  const found = async () => (await readers.search.searchPeople("Gated Officer", 100, 0)).total;
  const listed = async () => (await readers.reps.listRepresentatives({ name: { startsWith: "Gated Officer" } }, 100, 0)).total;
  const mine = async () => (await audit.listDistrictGates(NOW)).filter((g) => g.state.code.startsWith("IN-Q"));
  const verdicts = async (code: string, wrong: number, unverified = 0) => {
    const { data } = await audit.listAuditSamples({ state: code, limit: 100, offset: 0 });
    const open = data.filter((r) => !r.verdict);
    for (let i = 0; i < open.length; i++) {
      const verdict = i < wrong ? "WRONG" : i < wrong + unverified ? "UNVERIFIED" : "CORRECT";
      await audit.setAuditVerdict(open[i].id, { verdict, secondSourceUrl: "https://example.org/2" }, "u1", NOW);
    }
  };

  it("before a sample: no reader names a District holder; one known for another Office keeps a page without the District term", async () => {
    expect(await gate.gatedPeople(`${P}a1`)).toEqual([`${P}a1`]);
    expect([await found(), await listed()]).toEqual([1, 1]);
    expect(await readers.person.getPersonView(`${P}a1`, NOW)).toBeNull();
    expect((await readers.person.getPersonView(`${P}b0`, NOW))!.tenures.map((t) => t.id)).toEqual([`${P}union`]);
    for (const read of [readers.reps.getRepresentativeById, (id: string) => readers.profiles.getPersonProfile(id, "2026-12-27")]) {
      expect(await read(`${P}a1`)).toBeNull();
      expect(await read(`${P}b0`)).toMatchObject({ name: "Gated Officer b0" });
    }
    expect(await readers.office.getOfficeView(`${P}a1`, NOW)).toMatchObject({ current: [], vacancy: null });
    expect((await readers.tenure.getTenuresForPerson(`${P}b0`)).map((t) => t.id)).toEqual([`${P}union`]);
    expect((await mine()).map((g) => [g.state.code, g.holders, g.open, g.result])).toEqual([["IN-QA", 40, null, null], ["IN-QB", 3, null, null]]);
  }, 30_000);

  it("draws 30 of a State's holders, all if fewer; once at a time, also for two at once; hidden ones never", async () => {
    await prisma.suppression.create({ data: { entityType: "Person", entityId: `${P}b2`, field: "*", reason: "test", createdBy: "t" } });
    expect(await audit.drawDistrictSample("IN-QB", NOW)).toEqual({ drawn: 2 });
    const two = await Promise.all([audit.drawDistrictSample("IN-QA", NOW), audit.drawDistrictSample("IN-QA", new Date(+NOW + 1))]);
    expect(two.map((r) => (typeof r === "string" ? r : r.drawn)).sort()).toEqual([30, "unfinished"]);
    expect(await audit.drawDistrictSample("IN-QZ", NOW)).toBe("unknown");
    expect(await audit.drawDistrictSample("IN", NOW)).toBe("unknown");
    const list = await audit.listAuditSamples({ state: "IN-QA", limit: 100, offset: 0 });
    expect([list.total, list.open, new Set(list.data.map((r) => r.claim!.holderName)).size]).toEqual([30, 30, 30]);
    expect((await audit.listAuditSamples({ limit: 100, offset: 0 })).data.filter((r) => r.claim?.holderName.startsWith("Gated"))).toEqual([]); // not a monthly draw
    expect(await found()).toBe(1);
  }, 30_000);

  it("89% correct stays closed, 90% opens that State only, a later WRONG closes it again", async () => {
    await verdicts("IN-QA", 2, 2); // 26 of 30
    expect((await mine())[0].result).toMatchObject({ total: 30, correct: 26, wrong: 2, unverified: 2, passed: false });
    expect(await readers.office.getOfficeView(`${P}a1`, NOW)).toMatchObject({ current: [] });

    expect(await audit.drawDistrictSample("IN-QA", new Date(+NOW + 1000))).toEqual({ drawn: 30 });
    expect((await mine())[0]).toMatchObject({ open: { total: 30, unchecked: 30 }, result: { correct: 26 } });
    await verdicts("IN-QA", 3); // 27 of 30
    const [a, b] = await mine();
    expect(a.result).toMatchObject({ correct: 27, passed: true });
    expect(a.result!.interval[0]).toBeCloseTo(0.7438, 3); expect(a.result!.interval[1]).toBeCloseTo(0.9654, 3);
    expect(b.result).toBeNull();
    expect((await readers.office.getOfficeView(`${P}a1`, NOW))!.current.map((h) => h.person.name)).toEqual(["Gated Officer a1"]);
    expect((await readers.person.getPersonView(`${P}a1`, NOW))!.tenures).toHaveLength(1);
    expect(await readers.reps.getRepresentativeById(`${P}a1`)).not.toBeNull();
    expect((await readers.office.getOfficeView(`${P}b1`, NOW))!.current).toEqual([]);
    expect([await found(), await listed()]).toEqual([41, 41]);

    // The monthly draw of the District Layer takes from open States only.
    const month = new Date("2031-01-15T06:00:00Z");
    await prisma.tenure.updateMany({ where: { id: { startsWith: P } }, data: { lastCheckedAt: month } });
    await audit.drawAuditSamples(month);
    const monthly = await prisma.auditSample.findMany({ where: { month: "2031-01", layer: "DISTRICT", jurisdictionId: null } });
    expect(monthly).toHaveLength(30);
    expect(monthly.every((r: { tenureId: string }) => r.tenureId.startsWith(`${P}a`))).toBe(true);
    await prisma.auditSample.deleteMany({ where: { month: "2031-01" } });

    const right = (await audit.listAuditSamples({ state: "IN-QA", limit: 1, offset: 0 })).data[0]; // newest sample first
    const other = (await audit.listAuditSamples({ state: "IN-QA", limit: 30, offset: 0 })).data.find((r) => r.verdict === "CORRECT")!;
    expect(right.drawnAt).toBe(other.drawnAt);
    await audit.setAuditVerdict(other.id, { verdict: "WRONG", secondSourceUrl: "https://example.org/2" }, "u1", NOW);
    expect((await readers.office.getOfficeView(`${P}a1`, NOW))!.current).toEqual([]);
    expect(await readers.person.getPersonView(`${P}a1`, NOW)).toBeNull();
  }, 60_000);
});
