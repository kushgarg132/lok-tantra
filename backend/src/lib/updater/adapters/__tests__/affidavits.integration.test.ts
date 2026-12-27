import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// The affidavits import against a real Postgres. Runs only against a throwaway, migrated database:
// UPDATER_TEST_DATABASE_URL=postgresql://…/x_test npx vitest run src/lib/updater/adapters/__tests__/affidavits.integration.test.ts
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

describe.skipIf(!url)("affidavits against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, personId = "";
  beforeAll(async () => {
    process.env.DATABASE_URL = url; // before the client is imported
    ({ prisma } = await import("@/lib/db"));
    const state = await prisma.jurisdiction.upsert({ where: { code: "IN-BR" }, update: {}, create: { kind: "STATE", code: "IN-BR", name: "Bihar" } });
    const seat = await prisma.jurisdiction.upsert({ where: { code: "AC-IN-BR-1" }, update: {}, create: { kind: "AC", code: "AC-IN-BR-1", name: "Alphapur", parentId: state.id } });
    const election = await prisma.election.create({ data: { jurisdictionId: state.id, year: 2025, type: "assembly", status: "declared", totalSeats: 243 } });
    personId = (await prisma.person.create({ data: { name: "Asha Verma" } })).id;
    await prisma.candidateRecord.create({ data: { personId, electionId: election.id, jurisdictionId: seat.id, partyName: "Example Party", votes: 10 } });
    await prisma.candidateRecord.create({ data: { electionId: election.id, jurisdictionId: seat.id, status: "nota", votes: 1 } });
  }, 60_000);
  afterAll(async () => { await prisma?.$disconnect(); });

  it("import, approve, import again: masked text is stored, the panel names the Election Commission, nothing is proposed twice", async () => {
    const { affidavits } = await import("../affidavits");
    const { runAdapter } = await import("../../run");
    const { approve } = await import("../../review");
    const { getPersonProfile } = await import("@/lib/data/profiles");
    const body = (await affidavits.importBody!(readFileSync(join(__dirname, "../__fixtures__/affidavits/pii.json"), "utf8"))) as string;
    const docs = [{ key: "IN-BR:assembly:2025:general", url: "https://affidavit.eci.gov.in/", contentType: "application/json", body }];

    const first = await runAdapter(affidavits, { docs });
    expect(first).toMatchObject({ status: "held", counts: { review: 1, applied: 0 } });
    expect(await prisma.affidavit.count()).toBe(0);
    await approve((await prisma.changeProposal.findFirst({ where: { runId: first.runId } })).id, "admin");

    const a = await prisma.affidavit.findFirst({ include: { cases: { orderBy: { position: "asc" } }, source: true } });
    expect(a).toMatchObject({ totalAssets: BigInt(12345678), totalLiabilities: BigInt(250000), caseCount: 3, source: { name: "affidavits" } });
    expect(a.cases.map((c: { sections: string }) => c.sections)).toEqual(["IPC 147, 149", "IPC 420", "BNS 221"]);
    expect(JSON.stringify([a.education, a.cases])).not.toMatch(/Ramlal|Fictional|98765|800001|ABCDE1234F|रामलाल/);

    const day = new Date().toISOString().slice(0, 10);
    expect((await getPersonProfile(personId, day, true))?.accountability).toMatchObject({ source: "Election Commission of India", assets: expect.anything(), criminalCases: { count: 3 } });
    expect((await getPersonProfile(personId, day))?.accountability).toMatchObject({ assets: null, criminalCases: null });

    await prisma.sourceSnapshot.deleteMany({ where: { source: "affidavits" } }); // the same file again, read afresh
    expect(await runAdapter(affidavits, { docs })).toMatchObject({ counts: { review: 0, applied: 0, unchanged: 1, checked: 1 } });
  }, 30_000);
});
