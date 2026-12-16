import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { doc, testAdapter } from "./test-adapter";

// Runs only against a throwaway Postgres with the schema pushed:
// UPDATER_TEST_DATABASE_URL=postgresql://…/loktantra_updater_test npm test -w backend
const url = process.env.UPDATER_TEST_DATABASE_URL;
const ASSETS = { total: 950000, affidavitYear: 2024, sourceUrl: "https://myneta.info/x", fetchedAt: "2026-12-01" };
const SRC = "https://example.org/it";

// Wipes updater, provenance and event tables: refuse anything but a database named *_test.
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

describe.skipIf(!url)("updater against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, runAdapter: typeof import("../run").runAdapter, undo: typeof import("../apply/undo").undo;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    ({ runAdapter } = await import("../run"));
    ({ undo } = await import("../apply/undo"));
    for (const m of ["changeProposal", "updateRun", "sourceSnapshot", "externalId", "dataProvenance", "entityEvent", "personAlias", "source"]) await prisma[m].deleteMany();
    await prisma.person.deleteMany({ where: { name: { startsWith: "IT " } } });
  });

  it("Story 8.4: a create writes its aliases, and deleting the person removes them (cascade)", async () => {
    const hint = { system: "it", value: "alias", name: "IT Alias Person" };
    const aliases = [{ name: "आईटी", lang: "hi", script: "Deva" }];
    await runAdapter(testAdapter([doc("al", [{ entityType: "person", op: "create", matchKey: "it:alias", person: hint, after: { name: "IT Alias Person", aliases }, sourceUrl: SRC }])]));
    const person = await prisma.person.findFirstOrThrow({ where: { name: "IT Alias Person" } });
    expect(await prisma.personAlias.findMany({ where: { personId: person.id }, select: { name: true, lang: true, script: true } })).toEqual(aliases);
    await prisma.externalId.deleteMany({ where: { entityId: person.id } });
    await prisma.person.delete({ where: { id: person.id } });
    expect(await prisma.personAlias.count({ where: { personId: person.id } })).toBe(0);
  });
  afterAll(async () => { await prisma?.$disconnect(); });

  it("create, update, partial failure, undo of update and undo of create round-trip", async () => {
    const hint = { system: "it", value: "1", name: "IT Person" };
    await runAdapter(testAdapter([doc("c", [{ entityType: "person", op: "create", matchKey: "it:1", person: hint, after: { name: "IT Person", dateOfBirth: "1970-01-02" }, sourceUrl: SRC }])]));
    const person = await prisma.person.findFirstOrThrow({ where: { name: "IT Person" } });
    expect(person.dateOfBirth.toISOString().slice(0, 10)).toBe("1970-01-02");
    expect(await prisma.externalId.findUnique({ where: { system_value: { system: "it", value: "1" } } })).toMatchObject({ entityId: person.id });

    // One good update (matched by ExternalId) and one that throws in the same run.
    const r = await runAdapter(testAdapter([doc("u", [
      { entityType: "person", op: "update", matchKey: "it:1", person: hint, after: { assets: ASSETS }, sourceUrl: SRC },
      { entityType: "person", op: "update", matchKey: "it:x", entityId: "no-such-person", after: { photoUrl: "https://img" }, sourceUrl: SRC },
    ])], { active: 0, total: 100 }));
    expect(r.counts).toMatchObject({ applied: 1, failed: 1 });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).assets).toEqual(ASSETS);

    const upd = await prisma.changeProposal.findFirstOrThrow({ where: { matchKey: "it:1", op: "update" } });
    expect(upd).toMatchObject({ status: "AUTO_APPLIED", before: expect.objectContaining({ assets: null }) });
    expect(await prisma.dataProvenance.count({ where: { entityId: person.id } })).toBe(2);
    expect(await prisma.entityEvent.findMany({ where: { entityId: person.id }, orderBy: { timestamp: "asc" } }))
      .toEqual([expect.objectContaining({ eventType: "updater.create" }), expect.objectContaining({ eventType: "updater.update" })]);

    await undo(upd.id, "it-admin");
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).assets).toBeNull();

    const created = await prisma.changeProposal.findFirstOrThrow({ where: { matchKey: "it:1", op: "create" } });
    await undo(created.id, "it-admin");
    expect(await prisma.person.findUnique({ where: { id: person.id } })).toBeNull();
    expect(await prisma.externalId.count({ where: { entityId: person.id } })).toBe(0);
  });
});
