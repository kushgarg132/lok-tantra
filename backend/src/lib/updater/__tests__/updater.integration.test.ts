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

  it("Story 8.10: a held group is spot-checked, bulk-approved and undone as one batch", async () => {
    const { listHeldRuns, listProposals, approve, reject } = await import("../review");
    const { drawSpotCheck } = await import("../spot-check");
    const { approveBatch, listBatches, undoBatch } = await import("../bulk");
    const people = (g: string, n: number) => Array.from({ length: n }, (_, i) => ({
      entityType: "person", op: "create" as const, matchKey: `it:${g}${i}`, person: { system: "it", value: `${g}${i}`, name: `IT ${g} ${i}` }, after: { name: `IT ${g} ${i}` }, sourceUrl: SRC, group: g,
    }));
    // NaN counts make the run guard hold the run.
    const r = await runAdapter(testAdapter([doc("bulk", [...people("RJ", 25), ...people("BR", 12)])], { active: NaN, total: NaN }));
    expect(r.status).toBe("held");
    const groups = async () => (await listHeldRuns({ limit: 20, offset: 0 })).data.find((x) => x.id === r.runId)?.groups;
    expect((await groups())?.map((g) => [g.reviewGroup, g.open, g.batch])).toEqual([["BR", 12, null], ["RJ", 25, null]]);

    const G = { runId: r.runId, entityType: "person", op: "create" };
    const rj = await drawSpotCheck({ ...G, reviewGroup: "RJ" }, "it");
    await expect(drawSpotCheck({ ...G, reviewGroup: "RJ" }, "it")).rejects.toThrow("already drawn");
    const sample = (await groups())!.find((g) => g.reviewGroup === "RJ")!.batch!;
    expect([sample.state, sample.pending.length]).toEqual(["checking", 10]);
    for (const p of sample.pending) await approve(p.id, "it");
    expect(await approveBatch(rj.batchId, "it")).toEqual({ applied: 15, failed: 0, total: 15 });
    expect(await prisma.person.count({ where: { name: { startsWith: "IT RJ" } } })).toBe(25);

    // A rejected sample: the rest of Bihar moves to the review list, one by one.
    const br = await drawSpotCheck({ ...G, reviewGroup: "BR" }, "it");
    const review = () => listProposals({ view: "review", limit: 100, offset: 0 });
    expect((await review()).total).toBe(0);
    await reject((await groups())!.find((g) => g.reviewGroup === "BR")!.batch!.pending[0].id, "it");
    expect((await groups())!.map((g) => [g.reviewGroup, g.open, g.batch?.state])).toEqual([["BR", 11, "blocked"]]);
    expect((await review()).total).toBe(11);
    await expect(approveBatch(br.batchId, "it")).rejects.toThrow("spot-check failed");

    expect((await listBatches({ limit: 50, offset: 0 })).data).toEqual([expect.objectContaining({ id: rj.batchId, reviewGroup: "RJ", changes: 15, approvedBy: "it" })]);
    expect(await undoBatch(rj.batchId, "it")).toEqual({ undone: 15, failed: 0, reasons: [] });
    expect(await prisma.person.count({ where: { name: { startsWith: "IT RJ" } } })).toBe(10);
    expect((await listBatches({ limit: 50, offset: 0 })).total).toBe(0);
  });
});
