import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() })); // no Redis needed

// Story 10.7 on a throwaway Postgres with the migrations applied, as updater.integration.test.ts:
// UPDATER_TEST_DATABASE_URL=postgresql://…/loktantra_updater_test npm test -w backend
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

describe.skipIf(!url)("eci-results against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, run: (candidates: object[], day: string) => Promise<{ status: string; counts: Record<string, number> }>;
  let ids: { election: string; place: string; seat: string; member: string };
  const c = (name: string, votes: number | null, status = "lost") => ({ name, party: status === "nota" ? null : "Example Party", votes, status });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    const { runAdapter } = await import("../../run"), { eciResults } = await import("../eci-results");
    for (const m of ["changeProposal", "updateRun", "sourceSnapshot", "externalId", "affidavit", "candidateRecord", "election", "tenure"]) await prisma[m].deleteMany();
    await prisma.person.deleteMany({ where: { name: { startsWith: "It " } } });
    const place = async (code: string, kind: string, name: string, parentId?: string) => (await prisma.jurisdiction.upsert({ where: { code }, create: { code, kind, name, parentId }, update: {} })).id;
    const state = await place("IN-BR", "STATE", "Bihar", await place("IN", "INDIA", "India")), ac = await place("AC-IN-BR-1", "AC", "Alphapur", state);
    const house = await prisma.institution.upsert({ where: { slug: "it-assembly" }, create: { slug: "it-assembly", name: "It Assembly", type: "LEGISLATIVE", branch: "LEGISLATIVE", level: "STATE", description: "" }, update: {} });
    const seat = await prisma.position.findFirst({ where: { jurisdictionId: ac, seatNo: 1 } }) ?? await prisma.position.create({ data: { title: "Member, Alphapur", institutionId: house.id, jurisdictionId: ac, seatNo: 1, layer: "STATE", tier: "A", powers: [] } });
    const member = await prisma.person.create({ data: { name: "It Sitting Member", stateCode: "BR", constituency: "Alphapur" } });
    await prisma.tenure.create({ data: { personId: member.id, positionId: seat.id, startDate: new Date("2020-11-10") } });
    const election = await prisma.election.create({ data: { jurisdictionId: state, type: "assembly", year: 2026, kind: "general", status: "counting", totalSeats: 1 } });
    ids = { election: election.id, place: ac, seat: seat.id, member: member.id };
    run = (candidates, day) => runAdapter(eciResults, { now: new Date(`${day}T12:00:00Z`), docs: [{ key: "IN-BR:assembly:2026:general:AC-IN-BR-1", url: "https://results.eci.gov.in/x.htm", contentType: "application/json", body: JSON.stringify({ seats: [{ seat: "AC-IN-BR-1", declaredOn: "2026-10-09", candidates }] }) }] });
  });
  afterAll(async () => { await prisma?.$disconnect(); });

  it("a new winner goes through the group review, then the seat changes hands", async () => {
    const list = [c("IT NEW WINNER", 700, "won"), c("IT SITTING MEMBER", 200), c("It Refused", null, "rejected"), c("NOTA", 100, "nota")];
    expect(await run(list, "2026-10-09")).toMatchObject({ status: "held", counts: { failed: 0 } });
    const { drawSpotCheck } = await import("../../spot-check"), { approve } = await import("../../review"), { approveBatch } = await import("../../bulk");
    const people = await prisma.changeProposal.findMany({ where: { entityType: "person", op: "create", status: "NEEDS_REVIEW" } });
    expect(people.map((p: { failedChecks: string[]; reviewGroup: string }) => [p.failedChecks, p.reviewGroup])).toEqual([[[], "Alphapur (Bihar), 2026"], [[], "Alphapur (Bihar), 2026"]]);
    const { batchId } = await drawSpotCheck({ runId: people[0].runId, entityType: "person", op: "create", reviewGroup: "Alphapur (Bihar), 2026" }, "admin");
    for (const p of people) await approve(p.id, "admin");
    await approveBatch(batchId, "admin").catch((e: Error) => expect(e.message).toMatch(/is applied/)); // the sample was the whole group
    expect(await run(list, "2026-10-10")).toMatchObject({ status: "applied", counts: { failed: 0, review: 0 } });

    const winner = await prisma.person.findFirstOrThrow({ where: { name: "It New Winner" } });
    expect((await prisma.tenure.findMany({ where: { positionId: ids.seat }, orderBy: { startDate: "asc" } })).map((t: { personId: string; startDate: Date; endDate: Date | null }) => [t.personId, t.startDate.toISOString().slice(0, 10), t.endDate?.toISOString().slice(0, 10) ?? null]))
      .toEqual([[ids.member, "2020-11-10", "2026-10-09"], [winner.id, "2026-10-09", null]]);
    const rows = await prisma.candidateRecord.findMany({ where: { electionId: ids.election }, orderBy: { votes: { sort: "desc", nulls: "last" } } });
    expect(rows.map((r: { status: string; result: string | null; voteShare: unknown }) => [r.status, r.result, r.voteShare === null ? null : Number(r.voteShare)])).toEqual([["contested", "won", 70], ["contested", "lost", 20], ["nota", null, 10], ["rejected", null, null]]);
  });

  it("only contested rows are candidates in the group view and make a Person listed or not", async () => {
    const view = await prisma.$queryRaw`SELECT "personName" FROM "GroupCandidate" WHERE "electionId" = ${ids.election} ORDER BY 1`;
    expect(view).toEqual([{ personName: "It New Winner" }, { personName: "It Sitting Member" }]);
    const { LISTED } = await import("@/lib/data/representatives");
    const listed = await prisma.person.findMany({ where: { AND: [{ name: { startsWith: "It " } }, LISTED] }, select: { name: true }, orderBy: { name: "asc" } });
    expect(listed.map((p: { name: string }) => p.name)).toEqual(["It New Winner", "It Sitting Member"]); // not "It Refused", who holds no Office
  });

  it("the place page lists the candidates only: no NOTA, no rejected nomination", async () => {
    const { latestCandidates } = await import("@/lib/data/candidates"), { loadSuppressions } = await import("@/lib/data/suppression");
    const list = await latestCandidates(await loadSuppressions(["CandidateRecord", "Person"]), ids.place, new Date("2026-12-01"));
    expect(list!.candidates.map((x) => [x.person?.name, x.votes])).toEqual([["It New Winner", 700], ["It Sitting Member", 200]]);
  });

  it("the database refuses NOTA with a person, a person's row without one, and a second NOTA", async () => {
    const at = { electionId: ids.election, jurisdictionId: ids.place };
    for (const data of [{ ...at, status: "nota", personId: ids.member }, { ...at, status: "contested" }, { ...at, status: "nota" }]) await expect(prisma.candidateRecord.create({ data })).rejects.toThrow();
  });

  it("createElection: once per Jurisdiction, year, type and kind, and only where it fits", async () => {
    const { createElection } = await import("@/lib/data/elections");
    const bye = { jurisdiction: "AC-IN-BR-1", type: "assembly", year: 2026, kind: "bye", totalSeats: 9 } as const;
    expect(await createElection(bye)).toMatchObject({ status: "scheduled", totalSeats: 1, jurisdiction: { code: "AC-IN-BR-1" } });
    expect(await createElection(bye)).toBe("exists");
    for (const x of [{ ...bye, jurisdiction: "IN-BR" }, { ...bye, kind: "general" as const }, { ...bye, jurisdiction: "AC-IN-BR-999" }, { ...bye, type: "lok_sabha" as const }]) expect(await createElection(x)).toBe("unfit");
  });
});
