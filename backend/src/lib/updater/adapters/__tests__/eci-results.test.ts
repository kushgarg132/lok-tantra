import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { applyProposals } from "../../apply/apply";
import { undo } from "../../apply/undo";
import { clock, resetFetchState } from "../../fetch";
import { runAdapter } from "../../run";
import { cleanName, eciResults, ID, pageOf, refOf, type Seat } from "../eci-results";

const html = (f: string) => readFileSync(join(__dirname, "../__fixtures__/eci-results", f), "utf8");
type Row = Record<string, unknown> & { id: string };
const rows = (n: string) => fake.current.rows(n);
const T = (d: number, h = 0) => new Date(Date.UTC(2026, 9, d, h));

// Three fictional seats of one State, an Election of it and a sitting member in the first two.
const STATE = { name: "Bihar", stateUT: { code: "BR" } };
const person = (id: string, name: string, constituency: string | null = null): Row => ({ id, name, dateOfBirth: null, photoUrl: null, stateCode: "BR", constituency, lokSabhaTerms: [], aliases: [] });
const election = (status = "counting", over = {}): Row => ({ id: "e1", type: "assembly", year: 2026, kind: "general", status, totalSeats: 3, code: "IN-BR", jurisdiction: { code: "IN-BR" }, ...over });
function seed(e: Row[] = [election()], extra: Record<string, Row[]> = {}) {
  const seat = (n: number, name: string) => ({ id: `pos${n}`, seatNo: 1, code: `AC-IN-BR-${n}`, jurisdictionId: `j${n}`, multiHolder: false, jurisdiction: { code: `AC-IN-BR-${n}`, name, parent: STATE } });
  const term = (n: number, personId: string): Row => ({ id: `t${n}`, personId, positionId: `pos${n}`, startDate: new Date("2020-11-10T00:00:00Z"), endDate: null, startDateApproximate: false, mechanism: "elected", partyName: null, termNo: null, sourceId: null, lastCheckedAt: null });
  fake.current = fakePrisma({
    election: e, position: [seat(1, "Alphapur"), seat(2, "Betaganj"), seat(3, "Gammanagar")],
    jurisdiction: [1, 2, 3].map((n) => ({ id: `j${n}`, code: `AC-IN-BR-${n}`, validTo: null })),
    person: [person("p1", "Asha Verma", "Alphapur"), person("p2", "Old Member", "Betaganj")], tenure: [term(1, "p1"), term(2, "p2")], ...extra,
  } as never);
}
/** The fake has no relations: puts the ones the adapter selects on the rows, as a query would. */
function link() {
  for (const t of rows("tenure")) t.person = rows("person").find((p) => p.id === t.personId);
  for (const c of rows("candidateRecord")) { c.source = rows("source").find((s) => s.id === c.sourceId) ?? null; c.jurisdiction = { code: `AC-IN-BR-${String(c.jurisdictionId).slice(1)}` }; }
}

const c = (name: string, votes: number | null, status: Seat["candidates"][number]["status"] = "lost", party: string | null = "Example Party") => ({ name, party, votes, status });
const nota = (votes: number) => c("NOTA", votes, "nota", null);
const seatDoc = (n: number, candidates: Seat["candidates"], declaredOn: string | null = "2026-10-09") => ({
  key: `IN-BR:assembly:2026:general:AC-IN-BR-${n}`, url: `https://results.eci.gov.in/x/candidateswise-S04${n}.htm`, contentType: "application/json", body: JSON.stringify({ seats: [{ seat: `AC-IN-BR-${n}`, declaredOn, candidates }] }),
});
const run = (docs: ReturnType<typeof seatDoc>[], now = T(9)) => { link(); return runAdapter(eciResults, { docs, now }); };
const open = (type: string, op = "create") => rows("changeProposal").filter((p) => p.status === "NEEDS_REVIEW" && p.entityType === type && p.op === op);
const approve = (ps: Row[]) => applyProposals(ps.map((p) => p.id), { status: "APPROVED", reviewedBy: "admin" });
const record = (personId: string | null) => rows("candidateRecord").find((r) => r.personId === personId);
const tenures = () => rows("tenure").map((t) => [t.personId, t.positionId, (t.startDate as Date).toISOString().slice(0, 10), t.endDate ? (t.endDate as Date).toISOString().slice(0, 10) : null]);

beforeEach(() => seed());

describe("the ECI page", () => {
  it("reads an Assembly and a Lok Sabha seat: names, parties, votes, the declared result, NOTA and the day", () => {
    expect(pageOf(html("seat.html"))).toEqual({ seat: "AC-IN-PY-9", declaredOn: "2026-10-09", candidates: [
      { name: "ASHA VERMA", party: "Example Party", votes: 6000, status: "won" }, { name: "B. FICTIONAL S/O SOMEONE", party: "Sample Dal", votes: 4000, status: "lost" },
      { name: "TEST KUMAR @ TK", party: "Independent", votes: 1000, status: "lost" }, { name: "NOTA", party: null, votes: 225, status: "nota" }] });
    expect(pageOf(html("seat-pc.html"))).toMatchObject({ seat: "PC-IN-AS-9", candidates: [{ votes: 50000, status: "won" }, { votes: 30000, status: "lost" }, { votes: 900, status: "nota" }] });
  });

  it("a tie follows the declared result, whichever row comes first", () => {
    const tie = html("seat.html").replace("<div>4000 ", "<div>6000 ").replace("captli'>won", "captli'>lost").replace(/(captli'>)lost([\s\S]*?B\. FICTIONAL)/, (m) => m.replace(/captli'>lost(?![\s\S]*captli'>)/, "captli'>won"));
    expect(pageOf(tie)!.candidates.slice(0, 2)).toEqual([{ name: "ASHA VERMA", party: "Example Party", votes: 6000, status: "lost" }, { name: "B. FICTIONAL S/O SOMEONE", party: "Sample Dal", votes: 6000, status: "won" }]);
  });

  it("a count in progress is null; another page, a State that does not fit its code, or votes that are no number stop it", () => {
    const page = html("seat.html");
    expect(pageOf(page.replace("captli'>won", "captli'>leading").replace(/captli'>lost/g, "captli'>trailing"))).toBeNull();
    for (const [bad, why] of [["<html><h2>Results</h2></html>", /layout changed/], [page.replace("(Puducherry)", "(Kerala)"), /do not agree/], [page.replace("<span>9 -", "<span>8 -"), /do not agree/],
      [page.replace("<div>4000 ", "<div>n/a "), /not a number/], [page.replace(/cand-box/g, "card"), /no candidates/]] as const) expect(() => pageOf(bad)).toThrow(why);
  });

  it("cleanName: capitals to title case, and never a relative's name", () => {
    expect(["B. FICTIONAL S/O SOMEONE", "ASHA VERMA, W / O X", "Asha McVerma", "S.O. EXAMPLE", "D'SAMPLE"].map(cleanName)).toEqual(["B. Fictional", "Asha Verma", "Asha McVerma", "S.O. Example", "D'Sample"]);
  });

  it("the key names the Election: a State or IN for a general one, the seat for a bye-election", () => {
    expect(refOf("AC-IN-PY-9:assembly:2026:bye")).toEqual({ jurisdiction: "AC-IN-PY-9", type: "assembly", year: 2026, kind: "bye" });
    expect(refOf("IN-BR:assembly:2025:general:AC-IN-BR-1")).toMatchObject({ jurisdiction: "IN-BR", kind: "general" });
    for (const k of ["results", "IN-BR:assembly:2025:bye", "PC-IN-BR-1:assembly:2025:bye", "IN-BR:lok_sabha:2024:general", "IN-BR:assembly:25:general"]) expect(refOf(k)).toBeNull();
  });

  it("a manual import takes the saved page or typed JSON, and says what is wrong with it", async () => {
    const body = eciResults.importBody!;
    expect(JSON.parse(await body(html("seat.html")))).toEqual({ seats: [pageOf(html("seat.html"))] });
    const typed = (candidates: object[], declaredOn: string | null = "2026-10-09") => JSON.stringify({ seats: [{ seat: "AC-IN-BR-1", declaredOn, candidates }] });
    expect(() => body(typed([c("A", 5), c("B", 4)]))).toThrow(/exactly one winner/);
    expect(() => body(typed([c("A", 5, "won")], null))).toThrow(/declaredOn/);
    expect(() => body(typed([{ ...c("A", 5, "won"), father: "X" }]))).toThrow(/Unrecognized key/);
    expect(() => body(html("seat.html").replace("captli'>won", "captli'>leading"))).toThrow(/no declared result yet/);
    await expect(eciResults.parse({ ...seatDoc(1, [c("A", 5, "won")]), key: "AC-IN-BR-1:assembly:2026:bye" })).rejects.toThrow(/no such Election is counting or declared/);
    await expect(eciResults.parse(seatDoc(1, [c("A", 5, "won")], "2025-10-09"))).rejects.toThrow(/not in 2026/);
    await expect(eciResults.parse({ ...seatDoc(1, [c("A", 5, "won")]), body: seatDoc(1, [c("A", 5, "won")]).body.replace("AC-IN-BR-1", "AC-IN-TN-1") })).rejects.toThrow(/unknown constituency|not a seat/);
  });
});

describe("a declared seat", () => {
  const held = [c("ASHA VERMA", 6000, "won"), c("New Person", 3775, "lost", "Sample Dal"), nota(225)];

  it("a sitting member who wins again applies at once: result, old term closed on the day, new term opened", async () => {
    const r = await run([seatDoc(1, held)]);
    expect(r).toMatchObject({ status: "held", heldReason: "first import: 1 to review" });
    expect(record("p1")).toMatchObject({ status: "contested", votes: 6000, voteShare: 60, result: "won", partyName: "Example Party", electionId: "e1", jurisdictionId: "j1" });
    expect(tenures().filter((t) => t[1] === "pos1")).toEqual([["p1", "pos1", "2020-11-10", "2026-10-09"], ["p1", "pos1", "2026-10-09", null]]);
    expect(rows("person")).toHaveLength(2);
  });

  it("NOTA is a result row without a Person", async () => {
    await run([seatDoc(1, held)]);
    expect(record(null)).toMatchObject({ status: "nota", votes: 225, voteShare: 2.25, result: null, partyName: null });
    expect(rows("changeProposal").some((p) => p.entityType === "person" && (p.after as Row).name === "NOTA")).toBe(false);
  });

  it("new people wait without a failed check, grouped by Constituency; approved, the next run stores the rest", async () => {
    const docs = [seatDoc(2, [c("New Winner", 700, "won"), c("OLD MEMBER", 300)]), seatDoc(3, [c("Third Name", 10, "won")])];
    await run(docs);
    expect(open("person").map((p) => [(p.after as Row).name, p.failedChecks, p.reviewGroup])).toEqual([["New Winner", [], "Betaganj (Bihar), 2026"], ["Third Name", [], "Gammanagar (Bihar), 2026"]]);
    expect(open("tenure")[0].failedChecks).toEqual(expect.arrayContaining(["person_pending"]));
    // The seat keeps its member until the winner's own term can be stored; the member's defeat is on record already.
    expect(tenures().find((t) => t[1] === "pos2")).toEqual(["p2", "pos2", "2020-11-10", null]);
    expect(record("p2")).toMatchObject({ result: "lost" });

    expect((await approve(open("person"))).applied).toHaveLength(2);
    rows("sourceSnapshot").forEach((s) => { s.contentHash = ""; }); // what an approval does (refreshSource)
    // The site moved its "Last Updated" on: the term still starts on the day the result was first seen.
    const later = docs.map((d) => ({ ...d, body: d.body.replace("2026-10-09", "2026-10-10") }));
    expect(await run(later, T(10))).toMatchObject({ status: "applied", counts: { review: 0, failed: 0 } });
    const winner = rows("person").find((p) => p.name === "New Winner")!;
    expect(tenures().filter((t) => t[1] === "pos2")).toEqual([["p2", "pos2", "2020-11-10", "2026-10-09"], [winner.id, "pos2", "2026-10-09", null]]);
    expect(winner.constituency).toBe("Betaganj");
    expect(rows("candidateRecord")).toHaveLength(3);
  });

  it("read again without a change: nothing is proposed, only lastCheckedAt moves", async () => {
    await run([seatDoc(1, [c("Asha Verma", 6, "won"), nota(4)])]);
    const n = rows("changeProposal").length, before = structuredClone(rows("candidateRecord").map(({ source: _s, jurisdiction: _j, ...r }) => r));
    rows("sourceSnapshot").forEach((s) => { s.contentHash = ""; });
    expect(await run([seatDoc(1, [c("Asha Verma", 6, "won"), nota(4)])], T(10))).toMatchObject({ counts: { proposals: 0, checked: 2 } });
    expect(rows("changeProposal")).toHaveLength(n);
    expect(rows("candidateRecord").map(({ source: _s, jurisdiction: _j, ...r }) => r)).toEqual(before.map((r) => ({ ...r, lastCheckedAt: T(10) })));
  });

  it("two candidates with the member's name: neither is taken for the member", async () => {
    await run([seatDoc(1, [c("Asha Verma", 60, "won"), c("ASHA VERMA", 5, "lost", "Independent"), c("Asha Verma", 4, "lost", "Independent")])]);
    expect(rows("candidateRecord")).toHaveLength(0);
    expect(new Set(open("person").map((p) => (p.person as Row).value))).toEqual(new Set(["asha verma|example party", "asha verma|independent", "asha verma|independent#2"]));
    expect(open("person").every((p) => (p.failedChecks as string[]).length > 0)).toBe(true); // each needs its own answer
  });

  it("withdrawn and rejected nominations are recorded as such; more papers of a candidate who stood are not", async () => {
    await run([seatDoc(1, [c("Asha Verma", 6, "won"), c("ASHA VERMA", null, "rejected"), c("Gone Early", null, "withdrawn"), c("Papers Refused", null, "rejected"), c("Papers Refused", null, "rejected")])]);
    await approve(open("person")); rows("sourceSnapshot").forEach((s) => { s.contentHash = ""; });
    await run([seatDoc(1, [c("Asha Verma", 6, "won"), c("ASHA VERMA", null, "rejected"), c("Gone Early", null, "withdrawn"), c("Papers Refused", null, "rejected"), c("Papers Refused", null, "rejected")])]);
    expect(rows("candidateRecord").map((r) => [r.status, r.result, r.votes])).toEqual([["contested", "won", 6], ["withdrawn", null, null], ["rejected", null, null]]);
  });

  it("an open Vacancy ends on the result date; a term another feed stored is not repeated", async () => {
    seed([election()], { vacancy: [{ id: "v1", positionId: "pos3", startsOn: new Date("2026-05-01T00:00:00Z"), endsOn: null }], person: [person("p3", "Third Name")] });
    rows("tenure").push({ id: "t3", personId: "p3", positionId: "pos3", startDate: new Date("2026-10-01T00:00:00Z"), endDate: null, startDateApproximate: true } as Row);
    await run([seatDoc(3, [c("Third Name", 10, "won")])]);
    expect(rows("vacancy")[0].endsOn).toEqual(T(9));
    expect(tenures().filter((t) => t[1] === "pos3")).toHaveLength(1);
  });

  it("figures of another Source stand", async () => {
    await run([seatDoc(1, [c("Asha Verma", 6, "won")])]);
    rows("source").push({ id: "stats", name: "eci-stats" }); record("p1")!.sourceId = "stats";
    expect(await run([seatDoc(1, [c("Asha Verma", 7, "won")])])).toMatchObject({ counts: { proposals: 0 } });
    expect(ID).toBe("eci-results");
  });
});

describe("a re-poll", () => {
  const first = [c("Asha Verma", 60, "won"), c("Old Member", 40), nota(0)];
  beforeEach(async () => {
    seed([election()], { person: [person("p1", "Asha Verma"), person("p2", "Old Member")], externalId: [{ id: "x2", entityType: "person", entityId: "p2", system: "eci:AC-IN-BR-1:2026:general", value: "old member" }] });
    await run([seatDoc(1, first)]);
  });

  it("the same winner: the new count replaces the earlier one in place", async () => {
    expect(await run([seatDoc(1, [c("Asha Verma", 70, "won"), c("Old Member", 30), nota(0)], "2026-10-12")], T(12))).toMatchObject({ status: "applied", counts: { applied: 2 } });
    expect(rows("candidateRecord")).toHaveLength(3);
    expect(record("p1")).toMatchObject({ votes: 70, voteShare: 70, result: "won" });
    expect(tenures().filter((t) => t[1] === "pos1")).toHaveLength(2);
  });

  it("another winner: the results change, the new term waits until the first winner's is undone", async () => {
    const again = () => seatDoc(1, [c("Asha Verma", 45), c("Old Member", 55, "won"), nota(0)], "2026-10-12");
    await run([again()], T(12));
    expect([record("p1")!.result, record("p2")!.result]).toEqual(["lost", "won"]);
    // No end date is made up for the first winner, on this run or the next.
    rows("sourceSnapshot").forEach((s) => { s.contentHash = ""; });
    await run([again()], T(13));
    expect(rows("changeProposal").filter((p) => p.op === "close")).toHaveLength(1); // the predecessor's, from the first count
    const [term] = open("tenure");
    expect(term).toMatchObject({ failedChecks: ["overlap"], after: { label: expect.stringContaining("undo the earlier winner's term first"), startDate: "2026-10-12" } });
    await undo(rows("changeProposal").find((p) => p.entityType === "tenure" && p.op === "create" && p.status === "AUTO_APPLIED")!.id, "admin");
    expect((await approve([term])).applied).toHaveLength(1);
    expect(tenures().filter((t) => t[1] === "pos1")).toEqual([["p1", "pos1", "2020-11-10", "2026-10-09"], ["p2", "pos1", "2026-10-12", null]]);
  });
});

describe("applier", () => {
  it("undo of a create removes the row, undo of a change puts the values back", async () => {
    await run([seatDoc(1, [c("Asha Verma", 6, "won"), nota(4)])]);
    await run([seatDoc(1, [c("Asha Verma", 7, "won"), nota(3)])], T(10));
    const of = (op: string) => rows("changeProposal").find((p) => p.entityType === "candidateRecord" && p.op === op && p.entityId === record("p1")?.id)!;
    await expect(undo(of("create").id, "admin")).rejects.toThrow(/changed since/);
    await undo(of("update").id, "admin");
    expect(record("p1")).toMatchObject({ votes: 6, voteShare: 60 });
    const row = record("p1")!, first = of("create").id;
    rows("affidavit").push({ id: "a1", candidateRecordId: row.id });
    await expect(undo(first, "admin")).rejects.toThrow(/it has an affidavit/);
    rows("affidavit").pop();
    const gone = await undo(first, "admin");
    expect(record("p1")).toBeUndefined();
    await undo(gone, "admin");
    expect(record("p1")).toMatchObject({ votes: 6, voteShare: 60, result: "won", status: "contested" });
  });

  it("an approval cannot store a row that contradicts itself, nor a second one of a person in a seat", async () => {
    const p = async (after: object) => {
      const [r] = [await (fake.current.prisma as { changeProposal: { create(a: object): Promise<Row> } }).changeProposal.create({ data: { runId: "r", source: ID, entityType: "candidateRecord", op: "create", matchKey: "m", after: { electionId: "e1", jurisdictionId: "j1", ...after }, status: "NEEDS_REVIEW", failedChecks: [], sourceUrl: "https://e.org/1" } })];
      await applyProposals([r.id], { status: "APPROVED" });
      return rows("changeProposal").find((x) => x.id === r.id)!.reviewNote;
    };
    rows("updateRun").push({ id: "r", startedAt: T(1) });
    expect(await p({ status: "nota", personId: "p1" })).toMatch(/candidate_invalid/);
    expect(await p({ status: "contested" })).toMatch(/candidate_invalid/);
    expect(await p({ status: "rejected", personId: "p1", votes: 5 })).toMatch(/candidate_invalid/);
    expect(await p({ status: "contested", personId: "p1", votes: -1 })).toMatch(/votes_invalid/);
    expect(await p({ status: "contested", personId: "p1", voteShare: 101 })).toMatch(/share_invalid/);
    expect(await p({ status: "contested", personRef: { system: "s", value: "v" } })).toMatch(/person_unresolved/);
    expect(await p({ status: "contested", personId: "p1", votes: 5 })).toBeNull();
    expect(await p({ status: "contested", personId: "p1", votes: 5 })).toMatch(/already has a row/);
    expect(await p({ status: "nota", votes: 5 })).toBeNull();
    expect(await p({ status: "nota", votes: 5 })).toMatch(/NOTA already has a row/);
  });
});

describe("fetch", () => {
  const FOLDER = "ResultAcGenOct2026", page = (n: number, word = "won") => html("seat.html").replace(/U079/g, `S04${n}`).replace("<span>9 -", `<span>${n} -`).replace("(Puducherry)", "(Bihar)").replace("captli'>won", `captli'>${word}`);
  let site: Record<string, string | number>, asked: string[];
  beforeEach(() => {
    resetFetchState(); vi.spyOn(clock, "sleep").mockResolvedValue();
    asked = [];
    site = { "/robots.txt": 404, "/": `<meta http-equiv = "refresh" content = "1; url = https://results.eci.gov.in/${FOLDER}/index.htm"/>`, [`/${FOLDER}/index.htm`]: "<a href='https://results.eci.gov.in/ResultAcByeOct2026/index.htm'>",
      ...Object.fromEntries([1, 2, 3].map((n) => [`/${FOLDER}/candidateswise-S04${n}.htm`, page(n)])) };
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const p = new URL(u).pathname, v = site[p] ?? 404;
      asked.push(p);
      return typeof v === "number" ? new Response("", { status: v }) : new Response(v, { headers: { "content-type": "text/html" } });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("reads every seat of the Election and keeps the declared ones", async () => {
    site[`/${FOLDER}/candidateswise-S042.htm`] = page(2, "leading");
    const docs = await eciResults.fetch();
    expect(docs.map((d) => d.key)).toEqual([1, 3].map((n) => `IN-BR:assembly:2026:general:AC-IN-BR-${n}`));
    expect(docs.map((d) => eciResults.electionOf!(d))).toEqual(docs.map(() => ({ jurisdiction: "IN-BR", type: "assembly", year: 2026, kind: "general" })));
  });

  it("an outage in the middle of the count fails the run and applies nothing", async () => {
    site[`/${FOLDER}/candidateswise-S042.htm`] = 503;
    link();
    await expect(runAdapter(eciResults, { now: T(9) })).rejects.toThrow(/HTTP 503/);
    expect(rows("updateRun")).toEqual([expect.objectContaining({ status: "failed" })]);
    for (const m of ["changeProposal", "candidateRecord", "sourceSnapshot"]) expect(rows(m)).toEqual([]);
    expect(tenures().every((t) => t[3] === null)).toBe(true);
  });

  it("a bye-election is read on its own seat, from the site's other folder", async () => {
    seed([election("counting", { id: "b", kind: "bye", totalSeats: 1, code: "AC-IN-BR-3", jurisdiction: { code: "AC-IN-BR-3" } })]);
    site["/ResultAcByeOct2026/candidateswise-S043.htm"] = page(3);
    expect((await eciResults.fetch()).map((d) => d.key)).toEqual(["AC-IN-BR-3:assembly:2026:bye:AC-IN-BR-3"]);
  });

  it("one seat without a page (its poll was put off) is left out; no page at all for a counting Election fails", async () => {
    site[`/${FOLDER}/candidateswise-S043.htm`] = 404;
    expect(await eciResults.fetch()).toHaveLength(2);
    for (const n of [1, 2]) site[`/${FOLDER}/candidateswise-S04${n}.htm`] = 404;
    await expect(eciResults.fetch()).rejects.toThrow(/no result pages for any Election/);
    seed([election("declared")]);
    expect(await eciResults.fetch()).toEqual([]);
  });

  it("a stored result is read again after an hour, or at once when a review decision cleared its hash", async () => {
    seed([election()], { candidateRecord: [{ id: "c1", electionId: "e1", jurisdictionId: "j1", personId: "p1", result: "won", lastCheckedAt: new Date(), jurisdiction: { code: "AC-IN-BR-1" } }],
      sourceSnapshot: [{ id: "s1", source: ID, key: "IN-BR:assembly:2026:general:AC-IN-BR-1", contentHash: "h" }] });
    await eciResults.fetch();
    expect(asked).not.toContain(`/${FOLDER}/candidateswise-S041.htm`);
    rows("sourceSnapshot")[0].contentHash = "";
    await eciResults.fetch();
    expect(asked).toContain(`/${FOLDER}/candidateswise-S041.htm`);
  });

  it("nothing counting or declared: no request; due() is true only while one is counting", async () => {
    seed([election("scheduled")]);
    expect([await eciResults.fetch(), await eciResults.due!(), asked]).toEqual([[], false, []]);
    seed([election("declared")]);
    expect(await eciResults.due!()).toBe(false);
    seed([election("counting")]);
    expect(await eciResults.due!()).toBe(true);
  });
});
