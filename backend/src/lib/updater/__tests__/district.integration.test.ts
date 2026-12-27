import { describe, it, expect, beforeAll, afterAll } from "vitest";

// The District imports against a real Postgres. Runs only against a throwaway, migrated database:
// UPDATER_TEST_DATABASE_URL=postgresql://…/x_test npx vitest run src/lib/updater/__tests__/district.integration.test.ts
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

const csv = (rows: string[]) => ({ key: "districts", url: "https://lgdirectory.gov.in/", contentType: "text/csv", body: `State Code,District Code,District Name (In English)\n${rows.join("\n")}\n` });

describe.skipIf(!url)("District imports against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, lgd: typeof import("../adapters/lgd").lgd, runAdapter: typeof import("../run").runAdapter, undo: typeof import("../apply/undo").undo, review: typeof import("../review");
  const place = (code: string) => prisma.jurisdiction.findUnique({ where: { code }, include: { aliases: true, positions: true, parent: true, district: true } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    ({ lgd } = await import("../adapters/lgd")); // after DATABASE_URL is set: it opens the client
    ({ runAdapter } = await import("../run"));
    ({ undo } = await import("../apply/undo"));
    review = await import("../review");
    const inst = { type: "body", branch: "executive", level: "district", description: "x" };
    for (const slug of ["district-collector", "state-police", "district-courts"]) await prisma.institution.upsert({ where: { slug }, update: {}, create: { slug, name: slug, ...inst } });
    const india = await prisma.jurisdiction.upsert({ where: { code: "IN" }, update: {}, create: { kind: "INDIA", code: "IN", name: "India" } });
    const state = await prisma.jurisdiction.upsert({ where: { code: "IN-RJ" }, update: {}, create: { kind: "STATE", code: "IN-RJ", name: "Rajasthan", parentId: india.id } });
    const ut = await prisma.stateUT.upsert({ where: { code: "RJ" }, update: { jurisdictionId: state.id }, create: { code: "RJ", name: "Rajasthan", type: "state", capital: "Jaipur", lsSeats: 25, rsSeats: 10, assemblySeats: 200, jurisdictionId: state.id } });
    const legacy = await prisma.district.create({ data: { name: "EXAMPLE PUR", stateId: ut.id } });
    await prisma.pinCode.create({ data: { code: "999991", districtId: legacy.id } });
  }, 60_000);
  afterAll(async () => { await prisma?.$disconnect(); });

  it("a State's first list applies: Jurisdiction, aliases, three Tier B Offices, and the legacy row with its PIN code", async () => {
    const r = await runAdapter(lgd, { docs: [csv(["8,9001,Examplepur", "8,9002,Oldpur"])], trigger: "import" });
    expect(r).toMatchObject({ status: "applied", counts: { applied: 2, review: 0, failed: 0 } });
    const d = await place("LGD-9001");
    expect(d).toMatchObject({ kind: "DISTRICT", name: "Examplepur", validFrom: null, validTo: null, parent: { code: "IN-RJ" }, aliases: [{ name: "Examplepur" }] });
    expect(d.positions.map((p: { layer: string; tier: string; catalogueKey: string }) => [p.layer, p.tier, p.catalogueKey]).sort()).toEqual([
      ["DISTRICT", "B", "district.LGD-9001.collector"], ["DISTRICT", "B", "district.LGD-9001.police-head"], ["DISTRICT", "B", "district.LGD-9001.principal-judge"]]);
    expect((await prisma.pinCode.findUnique({ where: { code: "999991" }, include: { district: true } })).district.jurisdictionId).toBe(d.id);
    expect((await prisma.source.findUnique({ where: { name: "lgd" } })).lastFetchedAt).toBeInstanceOf(Date);
  });

  it("a District has its page and search hit (Story 11.6); no list or graph has its Offices, and nobody is named (Story 11.3)", async () => {
    // One after the other: vitest never settles when these modules, which share imports, are loaded at once.
    const { getJurisdictionView } = await import("@/lib/data/jurisdiction");
    const { getOfficeView, findOffice } = await import("@/lib/data/office");
    const { lookupPlaces } = await import("@/lib/data/name-search");
    const { getInstitutionBySlug } = await import("@/lib/data/institutions");
    const d = await place("LGD-9001");
    const page = (await getJurisdictionView("LGD-9001"))!;
    expect(page.leadership.map((o) => [o.role, o.holders, o.vacancy])).toEqual([["collector", [], null], ["district-police", [], null], ["principal-judge", [], null]]);
    expect(page).toMatchObject({ parent: { code: "IN-RJ" }, assembly: [], lokSabha: [], constituenciesProvenance: null });
    expect((await getJurisdictionView("IN-RJ"))!.children.filter((c) => c.kind === "DISTRICT").map((c) => c.code)).toEqual(["LGD-9001", "LGD-9002"]);
    expect(await getOfficeView(d.positions[0].id)).toMatchObject({ layer: "DISTRICT", current: [], past: [], vacancy: null });
    expect(await findOffice("District Magistrate Examplepur")).toEqual({ office: null, choices: [] });
    expect((await lookupPlaces("Examplepur", 10, 0)).results.map((p) => [p.code, p.kind])).toEqual([["LGD-9001", "DISTRICT"]]);
    expect((await getInstitutionBySlug("district-collector"))!.positions).toEqual([]);

    // The graph sync leaves a District term out.
    const { SYNCED_TENURE } = await import("@/lib/neo4j/tenure-sync");
    const person = await prisma.person.create({ data: { name: "IT District Officer", level: "district", designation: "x" } });
    await prisma.tenure.create({ data: { personId: person.id, positionId: d.positions[0].id, startDate: new Date("2026-01-01") } });
    expect(await prisma.tenure.count({ where: { personId: person.id } })).toBe(1);
    expect(await prisma.tenure.count({ where: { personId: person.id, ...SYNCED_TENURE } })).toBe(0);
  }, 30_000); // the first import of the readers is slow on a busy machine

  it("a split waits for its dates, then closes the old District and opens the new one", async () => {
    const r = await runAdapter(lgd, { docs: [csv(["8,9001,Examplepur", "8,9003,Newpur"])], trigger: "import" });
    expect(r.counts).toMatchObject({ applied: 0, review: 2 });
    const open = await prisma.changeProposal.findMany({ where: { runId: r.runId }, orderBy: { op: "asc" } });
    await review.approve(open[0].id, "t", { validTo: "2026-01-31" });
    await review.approve(open[1].id, "t", { validFrom: "2026-02-01" });
    expect((await place("LGD-9002")).validTo).toEqual(new Date("2026-01-31"));
    expect(await place("LGD-9003")).toMatchObject({ validFrom: new Date("2026-02-01"), validTo: null });
  });

  it("a rename keeps the old name as an alias and retitles the Offices; it can be undone, a create cannot", async () => {
    const r = await runAdapter(lgd, { docs: [csv(["8,9001,Renamedpur", "8,9003,Newpur", "8,9004,Mistake", "8,9005,A", "8,9006,B", "8,9007,C", "8,9008,D"])], trigger: "import" });
    const rows = await prisma.changeProposal.findMany({ where: { runId: r.runId } });
    const rename = rows.find((p: { op: string }) => p.op === "update"), mistake = rows.find((p: { matchKey: string }) => p.matchKey === "lgd:LGD-9004");
    if (rename.status === "NEEDS_REVIEW") await review.approve(rename.id, "t"); // half of a two-District register is over the update limit
    const d = await place("LGD-9001");
    expect(d.aliases.map((a: { name: string }) => a.name).sort()).toEqual(["Examplepur", "Renamedpur"]);
    expect(d.positions.every((p: { title: string }) => p.title.endsWith("Renamedpur (Rajasthan)"))).toBe(true);
    await undo(rename.id, "t");
    expect((await place("LGD-9001")).name).toBe("Examplepur");
    await review.approve(mistake.id, "t");
    await expect(undo(mistake.id, "t")).rejects.toThrow(/not deleted/);
    expect(await place("LGD-9004")).not.toBeNull();
  });

  it("Story 11.2: a mapping applies, a later list replaces it, and both can be undone back to nothing", async () => {
    const { districtConstituencies } = await import("../adapters/district-constituencies");
    const rj = await prisma.jurisdiction.findUnique({ where: { code: "IN-RJ" } });
    const ac = await prisma.jurisdiction.create({ data: { kind: "AC", code: "AC-IN-RJ-1", name: "Example AC", parentId: rj.id } });
    const run = (rows: string) => runAdapter(districtConstituencies, { docs: [{ ...csv([]), key: "mapping", body: `constituency,district\n${rows}` }], trigger: "import" });
    const districts = async () => (await prisma.districtConstituency.findMany({ where: { constituencyId: ac.id }, include: { district: true, source: true } }))
      .map((r: { district: { code: string }; source: { name: string } }) => `${r.district.code} ${r.source.name}`).sort();
    const one = ["LGD-9001 district-constituencies"], two = [...one, "LGD-9003 district-constituencies"];

    const first = await run("AC-IN-RJ-1,9001\n");
    expect(first).toMatchObject({ status: "applied", counts: { applied: 1 } });
    expect(await districts()).toEqual(one);
    // Story 11.6: the District's page lists the seat of that constituency.
    const { getJurisdictionView } = await import("@/lib/data/jurisdiction");
    const house = await prisma.institution.upsert({ where: { slug: "state-legislative-assembly" }, update: {}, create: { slug: "state-legislative-assembly", name: "Assembly", type: "body", branch: "legislative", level: "state", description: "x" } });
    await prisma.position.create({ data: { title: "MLA, Example AC", institutionId: house.id, jurisdictionId: ac.id, layer: "STATE", tier: "A", seatNo: 1 } });
    const page = (await getJurisdictionView("LGD-9001"))!;
    expect(page.assembly.map((x) => [x.constituency!.code, x.state])).toEqual([["AC-IN-RJ-1", "unknown"]]);
    expect(page.constituenciesProvenance).not.toBeNull();
    expect((await getJurisdictionView("LGD-9003"))!.assembly).toEqual([]);
    const second = await run("AC-IN-RJ-1,9001\nAC-IN-RJ-1,LGD-9003\n");
    const id = async (runId: string) => (await prisma.changeProposal.findFirst({ where: { runId } })).id;
    if (second.status === "held") await review.approve(await id(second.runId), "t"); // one of one stored is over the update limit
    expect(await districts()).toEqual(two);
    await undo(await id(second.runId), "t");
    expect(await districts()).toEqual(one);
    const back = await undo(await id(first.runId), "t");
    expect(await districts()).toEqual([]);
    await undo(back, "t"); // undo of the undo
    expect(await districts()).toEqual(one);
  });

  it("780 Districts apply in one run", async () => {
    const t0 = Date.now();
    await prisma.jurisdiction.create({ data: { kind: "STATE", code: "IN-UP", name: "Uttar Pradesh" } });
    const r = await runAdapter(lgd, { docs: [{ ...csv(Array.from({ length: 780 }, (_, i) => `9,${5000 + i},Bulk ${i}`)), key: "bulk" }], trigger: "import" });
    expect(r.counts).toMatchObject({ applied: 780, failed: 0 });
    expect(await prisma.position.count({ where: { layer: "DISTRICT", tier: "B", jurisdiction: { parent: { code: "IN-UP" } } } })).toBe(780 * 3);
    console.info(`780 Districts: ${Date.now() - t0} ms`);
  }, 120_000);

  it("Story 11.2: 500 Constituencies apply in one run", async () => {
    const { districtConstituencies } = await import("../adapters/district-constituencies");
    const up = await prisma.jurisdiction.findUnique({ where: { code: "IN-UP" } });
    await prisma.jurisdiction.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ kind: "AC", code: `AC-IN-UP-${i + 1}`, name: `Bulk AC ${i}`, parentId: up.id })) });
    const t0 = Date.now();
    const r = await runAdapter(districtConstituencies, { docs: [{ ...csv([]), key: "bulk", body: `constituency,district\n${Array.from({ length: 500 }, (_, i) => `AC-IN-UP-${i + 1},${5000 + (i % 780)}`).join("\n")}` }], trigger: "import" });
    console.info(`500 Constituencies: ${Date.now() - t0} ms`);
    expect(r.counts).toMatchObject({ applied: 500, failed: 0 });
  }, 120_000);
});
