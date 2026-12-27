import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HEADINGS, xlsx, type Cell } from "./eci-report";

vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() })); // no Redis needed

// Stories 10.8 and 10.9 on a throwaway Postgres with the migrations applied, as updater.integration.test.ts:
// UPDATER_TEST_DATABASE_URL=postgresql://…/loktantra_updater_test npm test -w backend
const url = process.env.UPDATER_TEST_DATABASE_URL;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("UPDATER_TEST_DATABASE_URL must name a database ending in _test");

describe.skipIf(!url)("eci-stats against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any, load: (key: string, rows: Cell[][]) => Promise<{ status: string; counts: Record<string, number> }>;
  let ids: { place: string; member: string; other: string };
  const row = (seat: string, no: number, name: string, votes: number, won = "", seats = 1): Cell[] => ["Sikkim", no, seat, name, "Example Party", votes, seats, won];
  const head = [...HEADINGS.slice(0, 4), "PARTY", "TOTAL", "SEATS", "RESULT"];
  const report = [
    row("It Alphapur", 1, "It Old Member", 700, "won"), row("It Alphapur", 1, "It Loser", 200),
    row("It Gone Seat", 7, "It Waiting Member", 900, "won", 2), row("It Gone Seat", 7, "It Second Winner", 800, "won", 2), row("It Gone Seat", 7, "It Third", 10, "", 2),
  ];
  const creates = (entityType: string) => prisma.changeProposal.findMany({ where: { source: "eci-stats", entityType, op: "create" }, orderBy: { matchKey: "asc" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    const { runAdapter } = await import("../../run"), { eciStats } = await import("../eci-stats");
    for (const m of ["changeProposal", "updateRun", "sourceSnapshot", "externalId", "affidavit", "candidateRecord", "election", "tenure"]) await prisma[m].deleteMany();
    await prisma.person.deleteMany({ where: { name: { startsWith: "It " } } });
    const place = async (code: string, kind: string, name: string, parentId?: string) => (await prisma.jurisdiction.upsert({ where: { code }, create: { code, kind, name, parentId }, update: {} })).id;
    const india = await place("IN", "INDIA", "India"), state = await place("IN-SK", "STATE", "Sikkim", india), pc = await place("PC-IN-SK-1", "PC", "It Alphapur", state);
    await prisma.position.deleteMany({ where: { jurisdiction: { code: { startsWith: "PC-IN-SK-X-" } } } });
    await prisma.jurisdiction.deleteMany({ where: { code: { startsWith: "PC-IN-SK-X-" } } });
    const house = await prisma.institution.upsert({ where: { slug: "lok-sabha" }, create: { slug: "lok-sabha", name: "Lok Sabha", type: "institution", branch: "legislature", level: "central", description: "" }, update: {} });
    if (!(await prisma.position.findFirst({ where: { jurisdictionId: pc, seatNo: 1 } }))) await prisma.position.create({ data: { title: "Member, It Alphapur", institutionId: house.id, jurisdictionId: pc, seatNo: 1, layer: "PARLIAMENT", tier: "A", powers: [] } });
    await prisma.position.updateMany({ where: { jurisdictionId: pc }, data: { historyFrom: null } });
    const person = async (name: string, lokSabhaTerms: number[]) => (await prisma.person.create({ data: { name, lokSabhaTerms } })).id;
    ids = { place: pc, member: await person("It Old Member", [17]), other: await person("It Loser", [12]) };
    await prisma.election.create({ data: { jurisdictionId: india, type: "lok_sabha", year: 2019, kind: "general", status: "declared", totalSeats: 543 } });
    // A former member sansad-ls-history proposed and nobody has decided on (Story 8.12).
    const run0 = await prisma.updateRun.create({ data: { source: "sansad-ls-history", status: "held", startedAt: new Date(), trigger: "manual" } });
    await prisma.changeProposal.create({ data: { runId: run0.id, source: "sansad-ls-history", entityType: "person", op: "create", matchKey: "person:sansad-ls:99", status: "NEEDS_REVIEW", failedChecks: [],
      after: { name: "It Waiting Member", lokSabhaTerms: [17] }, person: { system: "sansad-ls", value: "99", name: "It Waiting Member" }, sourceUrl: "https://sansad.in/x" } });
    load = (key, rows) => runAdapter(eciStats, { docs: [{ key, url: "https://www.eci.gov.in/report.xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: "", bytes: xlsx([head, ...rows]) }] });
  });
  afterAll(async () => { await prisma?.$disconnect(); });

  it("first load: proposes the former constituency, and no second person for a member who waits", async () => {
    expect(await load("IN:lok_sabha:2019:general:IN-SK", report)).toMatchObject({ counts: { failed: 0 } });
    const gone = await prisma.jurisdiction.findUniqueOrThrow({ where: { code: "PC-IN-SK-X-IT-GONE-SEAT" }, include: { positions: { orderBy: { seatNo: "asc" } } } });
    expect([gone.validFrom.toISOString().slice(0, 10), gone.validTo.toISOString().slice(0, 10), gone.positions.map((p: { seatNo: number }) => p.seatNo)]).toEqual(["2019-05-30", "2024-06-05", [1, 2]]);
    expect((await prisma.position.findFirstOrThrow({ where: { jurisdictionId: ids.place } })).historyFrom).toBe(2019);
    expect((await creates("person")).map((p: { after: { name: string } }) => p.after.name).sort()).toEqual(["It Loser", "It Second Winner", "It Third"]);
    // A loser with the name of a stored person, nothing else to go by: held for the reviewer, never merged or applied unseen.
    expect((await creates("person")).find((p: { after: { name: string } }) => p.after.name === "It Loser")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"] });
    const [term] = await prisma.tenure.findMany({ where: { personId: ids.member } });
    expect([term.startDate.toISOString().slice(0, 10), term.endDate.toISOString().slice(0, 10), term.termNo, term.partyName, term.startDateApproximate]).toEqual(["2019-05-30", "2024-06-05", 17, "Example Party", true]);
  });

  it("second load: the former seat's rows and terms, one seat Position per winner, held until the people are approved", async () => {
    await load("IN:lok_sabha:2019:general:IN-SK:r2", report);
    const gone = await prisma.jurisdiction.findUniqueOrThrow({ where: { code: "PC-IN-SK-X-IT-GONE-SEAT" }, include: { positions: { orderBy: { seatNo: "asc" } } } });
    const terms = (await creates("tenure")).filter((p: { status: string }) => p.status === "NEEDS_REVIEW");
    expect(terms.map((p: { after: { positionId: string } }) => p.after.positionId).sort()).toEqual(gone.positions.map((p: { id: string }) => p.id).sort());
    expect(terms.every((p: { failedChecks: string[] }) => p.failedChecks.join() === "person_pending")).toBe(true);
    expect(await prisma.person.count({ where: { name: "It Waiting Member" } })).toBe(0);
  });

  it("after approval everything applies once; a third load adds nothing", async () => {
    const { approve, pickCandidate } = await import("../../review");
    const waiting = await prisma.person.create({ data: { name: "It Waiting Member", lokSabhaTerms: [17] } });
    await prisma.externalId.create({ data: { entityType: "person", entityId: waiting.id, system: "sansad-ls", value: "99" } });
    for (const p of await creates("person")) if (p.status === "NEEDS_REVIEW") await (p.after.name === "It Loser" ? pickCandidate(p.id, ids.other, "admin") : approve(p.id, "admin"));
    for (const type of ["candidateRecord", "tenure"]) for (const p of await creates(type)) if (p.status === "NEEDS_REVIEW") await approve(p.id, "admin");
    const counts = async () => [await prisma.person.count({ where: { name: { startsWith: "It " } } }), await prisma.tenure.count(), await prisma.candidateRecord.count()];
    expect(await counts()).toEqual([5, 3, 5]);
    await load("IN:lok_sabha:2019:general:IN-SK:r3", report).catch((e: Error) => expect(e.message).toBe(""));
    expect(await counts()).toEqual([5, 3, 5]);
    expect(await prisma.changeProposal.count({ where: { source: "eci-stats", status: "NEEDS_REVIEW" } })).toBe(0);
  });

  it("the report's figures replace the results feed's, and the feed leaves them", async () => {
    const feed = await prisma.source.upsert({ where: { name: "eci-results" }, create: { name: "eci-results", url: "https://results.eci.gov.in" }, update: {} });
    const loser = await prisma.candidateRecord.findFirstOrThrow({ where: { personId: ids.other } });
    await prisma.candidateRecord.update({ where: { id: loser.id }, data: { votes: 199, sourceId: feed.id } });
    await load("IN:lok_sabha:2019:general:IN-SK:r4", report);
    const after = await prisma.candidateRecord.findUniqueOrThrow({ where: { id: loser.id }, include: { source: true } });
    expect([after.votes, after.source.name]).toEqual([200, "eci-stats"]);
    const { runAdapter } = await import("../../run"), { eciResults } = await import("../eci-results");
    await runAdapter(eciResults, { docs: [{ key: "IN:lok_sabha:2019:general", url: "https://results.eci.gov.in/x.htm", contentType: "application/json",
      body: JSON.stringify({ seats: [{ seat: "PC-IN-SK-1", declaredOn: "2019-05-23", candidates: [{ name: "It Old Member", party: "Example Party", votes: 700, status: "won" }, { name: "It Loser", party: "Example Party", votes: 1, status: "lost" }] }] }) }] });
    expect((await prisma.candidateRecord.findUniqueOrThrow({ where: { id: loser.id } })).votes).toBe(200);
  });

  it("holds a winner for a House sansad.in does not list, and a member who won two seats", async () => {
    const india = await prisma.jurisdiction.findUniqueOrThrow({ where: { code: "IN" } });
    await prisma.election.create({ data: { jurisdictionId: india.id, type: "lok_sabha", year: 2014, kind: "general", status: "declared", totalSeats: 543 } });
    const election = await prisma.election.findFirstOrThrow({ where: { year: 2014, type: "lok_sabha" } });
    await prisma.candidateRecord.create({ data: { electionId: election.id, jurisdictionId: ids.place, personId: ids.member, status: "contested", votes: 700 } }); // as a reviewer matched it
    await load("IN:lok_sabha:2014:general:IN-SK", [row("It Alphapur", 1, "It Old Member", 700, "won")]);
    const held = await prisma.changeProposal.findMany({ where: { entityType: "tenure", status: "NEEDS_REVIEW", source: "eci-stats" } });
    expect(held.map((p: { failedChecks: string[] }) => p.failedChecks)).toEqual([["term_not_listed"]]);
    const { tenureRules, prepareTenureRules } = await import("../../rules/tenure");
    const two = ["a", "b"].map((positionId) => ({ entityType: "tenure" as const, op: "create" as const, matchKey: positionId, sourceUrl: "https://example.org", after: { personId: ids.member, positionId, termNo: 17, startDate: "2019-05-30", endDate: "2024-06-05" } }));
    const ctx = { now: new Date(), extra: {} as Record<string, unknown> };
    ctx.extra.tenure = await prepareTenureRules(two, ctx);
    expect(tenureRules.map((r) => r(two[0], ctx))).toContain("two_seats");
  });
});
