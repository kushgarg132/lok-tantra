import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { normalizeName, trigramSimilarity, type PersonRow } from "../match";

// Story 10.6 on a real Postgres (pg_trgm, raw SQL): UPDATER_TEST_DATABASE_URL as in updater.integration.test.ts.
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

describe.skipIf(!url)("Story 10.6 against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, m: typeof import("../merge"), nameIndex: typeof import("../similar").nameIndex;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    m = await import("../merge");
    ({ nameIndex } = await import("../similar"));
  });
  const wipe = async () => {
    const ids = ["mk", "md", "mx"];
    await prisma.mergeLog.deleteMany({ where: { keptId: { in: ids } } });
    await prisma.candidateRecord.deleteMany({ where: { personId: { in: ids } } });
    await prisma.activityRecord.deleteMany({ where: { personId: { in: ids } } });
    await prisma.suppression.deleteMany({ where: { createdBy: "it-merge" } });
    await prisma.externalId.deleteMany({ where: { system: { startsWith: "it-merge" } } });
    await prisma.changeProposal.deleteMany({ where: { source: "it-merge" } });
    await prisma.updateRun.deleteMany({ where: { source: "it-merge" } });
    await prisma.person.deleteMany({ where: { id: { in: ids } } });
    await prisma.position.deleteMany({ where: { id: { startsWith: "it-merge" } } });
    await prisma.institution.deleteMany({ where: { slug: "it-merge" } });
  };
  afterAll(async () => { if (prisma) { await wipe(); await prisma.$disconnect(); } });

  const D = new Date("2020-01-01T00:00:00Z");
  beforeEach(async () => {
    await wipe();
    const inst = await prisma.institution.create({ data: { slug: "it-merge", name: "IT Merge", type: "x", branch: "x", level: "central", description: "x" } });
    for (const n of [1, 2]) await prisma.position.create({ data: { id: `it-merge-${n}`, title: `IT Merge ${n}`, institutionId: inst.id, layer: "UNION", tier: "B" } });
    await prisma.person.create({ data: { id: "mk", name: "Itmerge Kavya Rao", lokSabhaTerms: [17] } });
    await prisma.person.create({ data: { id: "md", name: "Itmerge K. Rao", dateOfBirth: new Date("1960-05-04"), stateCode: "KA", constituency: "Hampi", lokSabhaTerms: [16, 17],
      fieldProvenance: { dateOfBirth: { sourceId: "s", sourceUpdated: null, lastChecked: "2026-01-01T00:00:00.000Z" } } } });
    await prisma.tenure.createMany({ data: [
      { id: "mt1", personId: "mk", positionId: "it-merge-1", startDate: D }, { id: "mt2", personId: "md", positionId: "it-merge-1", startDate: D, partyName: "X" },
      { id: "mt3", personId: "md", positionId: "it-merge-2", startDate: D }] });
    for (const p of ["mk", "md"]) await prisma.personAlias.create({ data: { personId: p, name: "Itmerge Rao", lang: "en", script: "Latn" } });
    await prisma.activityRecord.create({ data: { personId: "md", legislature: "LS-18", session: "term", kind: "ATTENDANCE_PCT", value: "91.25" } });
    await prisma.suppression.create({ data: { entityType: "Person", entityId: "md", field: "photoUrl", reason: "x", createdBy: "it-merge" } });
    await prisma.externalId.create({ data: { entityType: "person", entityId: "md", system: "it-merge", value: "7" } });
    const run = await prisma.updateRun.create({ data: { source: "it-merge", status: "applied", startedAt: D } });
    for (const op of ["create", "update"]) await prisma.changeProposal.create({ data: { runId: run.id, source: "it-merge", entityType: "person", op, matchKey: op, entityId: "md", after: {}, status: "APPROVED", failedChecks: [], sourceUrl: "x", appliedAt: D } });
  });

  /** Every row of every table that names a Person, and the people. */
  const dump = async () => {
    const out: Record<string, unknown> = {};
    for (const t of ["Person", ...m.PERSON_REFS.map((r) => r.table)]) {
      out[t] = await prisma.$queryRawUnsafe(`SELECT to_jsonb(t) ${t === "Person" ? "- 'updatedAt'" : ""} AS r FROM "${t}" t ORDER BY id`);
    }
    return out;
  };

  it("moves everything, keeps shared rows once, and the undo restores every row exactly", async () => {
    const before = await dump();
    const { mergeId } = await m.mergePeople("mk", "md", "it-admin");
    expect(await prisma.person.findUnique({ where: { id: "md" } })).toBeNull();
    expect(await prisma.person.findUnique({ where: { id: "mk" } })).toMatchObject({ name: "Itmerge Kavya Rao", dateOfBirth: new Date("1960-05-04"), stateCode: "KA", constituency: "Hampi", lokSabhaTerms: [16, 17] });
    expect((await prisma.tenure.findMany({ where: { personId: "mk" }, orderBy: { id: "asc" } })).map((t: { id: string }) => t.id)).toEqual(["mt1", "mt3"]);
    expect((await prisma.personAlias.findMany({ where: { personId: "mk" }, orderBy: { name: "asc" } })).map((a: { name: string }) => a.name)).toEqual(["Itmerge K. Rao", "Itmerge Rao"]);
    expect(await prisma.suppression.count({ where: { entityId: "mk", field: "photoUrl" } })).toBe(1); // a hide follows the person
    expect(await prisma.externalId.findFirst({ where: { system: "it-merge" } })).toMatchObject({ entityId: "mk" });
    expect((await prisma.changeProposal.findMany({ where: { source: "it-merge" }, orderBy: { op: "asc" } })).map((p: { entityId: string }) => p.entityId)).toEqual(["md", "mk"]); // the create stays
    expect(await m.listMerges({ limit: 1, offset: 0 })).toMatchObject({ data: [{ id: mergeId, droppedName: "Itmerge K. Rao", undoneAt: null }] });

    await m.undoMerge(mergeId, "it-admin");
    expect(await dump()).toEqual(before);
    await expect(m.undoMerge(mergeId, "it-admin")).rejects.toThrow("already undone");
  });

  it("the undo keeps what was written to the kept person after the merge", async () => {
    const { mergeId } = await m.mergePeople("mk", "md", "it-admin");
    await prisma.person.update({ where: { id: "mk" }, data: { dateOfBirth: new Date("1961-01-01") } });
    await prisma.tenure.create({ data: { id: "mt4", personId: "mk", positionId: "it-merge-2", startDate: new Date("2024-01-01") } });
    await m.undoMerge(mergeId, "it-admin");
    expect(await prisma.person.findUnique({ where: { id: "mk" } })).toMatchObject({ dateOfBirth: new Date("1961-01-01"), stateCode: null });
    expect(await prisma.tenure.findUnique({ where: { id: "mt4" } })).toMatchObject({ personId: "mk" });
  });

  it("refuses two ids of one Source and a hidden shared term, and changes nothing", async () => {
    await prisma.externalId.create({ data: { entityType: "person", entityId: "mk", system: "it-merge", value: "8" } });
    await prisma.suppression.create({ data: { entityType: "Tenure", entityId: "mt2", field: "*", reason: "x", createdBy: "it-merge" } });
    const before = await dump();
    expect((await m.previewMerge("mk", "md")).blockers).toHaveLength(2);
    await expect(m.mergePeople("mk", "md", "it-admin")).rejects.toThrow("it-merge lists them as two people (8 and 7); a term both have is hidden");
    await expect(m.mergePeople("mk", "mk", "it-admin")).rejects.toThrow("two different people");
    await expect(m.mergePeople("mk", "nobody", "it-admin")).rejects.toThrow("not found");
    expect(await dump()).toEqual(before);
  });

  it("chained merges are undone last first", async () => {
    await prisma.person.create({ data: { id: "mx", name: "Itmerge Third" } });
    const first = await m.mergePeople("mk", "md", "a"), second = await m.mergePeople("mx", "mk", "a");
    await expect(m.undoMerge(first.mergeId, "a")).rejects.toThrow("merged into another person since");
    await m.undoMerge(second.mergeId, "a");
    await m.undoMerge(first.mergeId, "a");
    expect(await prisma.person.count({ where: { id: { in: ["mk", "md", "mx"] } } })).toBe(3);
  });

  it("Postgres scores names as match.ts does, by name and by alias", async () => {
    const names = ["Itmerge Kavya Rao", "Dr. ITMERGE K Rao", "Smt. Itmerge-Rao", "José Itmerge", "श्री नरेन्द्र मोदी।", "Late Shri A.B. Vajpayee", "It’s \u200dMr. X Ms", "..."];
    for (const a of names) {
      const [r] = await prisma.$queryRaw`SELECT name_key(${a}) AS key`;
      expect(r.key, a).toBe(normalizeName(a));
      for (const b of names) {
        const [s] = await prisma.$queryRaw`SELECT similarity(name_key(${a}), name_key(${b}))::float8 AS s`;
        expect(s.s, `${a} / ${b}`).toBeCloseTo(trigramSimilarity(a, b), 5);
      }
    }
    const people: PersonRow[] = await prisma.person.findMany({ where: { id: { in: ["mk", "md"] } } });
    const index = await nameIndex(["Itmerge Rao"], people);
    expect(people.map((p) => index.score("Itmerge Rao", p))).toEqual([1, 1]);
  });

  it("reports people with one name and birth year, and apart from them those without a birth date", async () => {
    const at = await m.duplicateReport();
    await prisma.person.create({ data: { id: "mx", name: "Smt. Itmerge K Rao", dateOfBirth: new Date("1960-12-31") } });
    const r = await m.duplicateReport();
    expect([r.people, r.duplicates]).toEqual([at.people + 1, at.duplicates + 1]);
    expect(r.rate).toBeCloseTo(r.duplicates / r.people);
    expect(r.groups.find((g) => g.people.some((p) => p.id === "mx"))).toMatchObject({ sameYear: true, people: [{ id: "md", dateOfBirth: "1960-05-04" }, { id: "mx" }] });
    await prisma.person.update({ where: { id: "mx" }, data: { dateOfBirth: null } });
    expect((await m.duplicateReport()).groups.find((g) => g.people.some((p) => p.id === "mx"))).toMatchObject({ sameYear: false });
  });
});
