import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { applyProposals } from "../../apply/apply";
import { undo } from "../../apply/undo";
import { csvRecords, parseCsv, toCsv } from "../../csv";
import { prepareRules, validate } from "../../rules";
import { runAdapter } from "../../run";
import type { Proposal, RawDoc } from "../../types";
import { activity, rowsOf } from "../activity";
import { seatKey } from "../sansad-ls";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-17T00:00:00Z");
const CSV = readFileSync(join(__dirname, "../__fixtures__/activity/mp-track.csv"), "utf8");
const doc = (body = CSV): RawDoc => ({ key: "ls-18", url: "https://prsindia.org/mptrack/18th-lok-sabha", contentType: "text/csv", body });
// The fake models no relation filters: tenure.findMany answers as Prisma would for holders().
const holder = (personId: string, name: string, seat: string) => ({ personId, person: { name }, position: { jurisdiction: { name: seat, parent: { name: "Kerala", stateUT: { code: "KL" } } } } });
const HOLDERS = [holder("p1", "Asha Verma", "Wayanad"), holder("p2", "Ravi Kumar", "Mavelikara"), holder("p3", "Mina Pillai", "Kannur"),
  holder("p5a", "Same Name", "Kozhikode"), holder("p5b", "Same Name", "Kozhikode")];
const seed = (o: Record<string, Row[]> = {}) => {
  fake.current = fakePrisma({ person: ["p1", "p2", "p3", "p5a", "p5b"].map((id) => ({ id, name: id })), ...o } as never);
  (fake.current.prisma as unknown as { tenure: { findMany: unknown } }).tenure.findMany = async () => HOLDERS;
};
const rows = (n: string) => fake.current.rows(n);
beforeEach(() => { seed(); http.get.mockReset(); });

describe("csv", () => {
  it("reads quotes, doubled quotes, line breaks in a cell and a BOM; writes only the kept columns", () => {
    expect(parseCsv('﻿a,b\r\n"x, ""y""","line\nbreak"\n')).toEqual([["a", "b"], ['x, "y"', "line\nbreak"]]);
    const kept = toCsv(csvRecords("a,gender,b\n1,F,2\n"), ["a", "b"]);
    expect(kept).toBe('"a","b"\n"1","2"\n');
  });

  it("a quote inside an unquoted cell is a character; an unclosed quote is an error, not a merged file", () => {
    expect(parseCsv('a,b\n5" tall,x\n')).toEqual([["a", "b"], ['5" tall', "x"]]);
    expect(() => parseCsv('a,b\n"x,y\n1,2\n')).toThrow(/never closed/);
  });
});

it.each([["Andhra Pradesh", "Kurnoolu", "Kurnool"], ["Dadra and Nagar Haveli", "Daman and Diu", "Daman and Diu"], ["Bihar", "Patliputra", "Pataliputra"]])(
  "PRS seat %s / %s is the seeded %s", (state, pc, seeded) => expect(seatKey(state, pc)).toBe(seatKey(state === "Dadra and Nagar Haveli" ? "Dadra Nagar Haveli & Daman Diu" : state, seeded)));

describe("rowsOf", () => {
  it("turns PRS figures into numbers, and a minister's NA into nulls with a note, never 0", () => {
    const [asha, , mina] = rowsOf(doc());
    expect(asha).toMatchObject({ id: "101", attendancePct: 75.4, questions: 12, debates: 5, privateMemberBills: 1, note: null, periodFrom: "2024-06-24", periodTo: "2026-12-03" });
    expect(mina).toMatchObject({ attendancePct: null, questions: null, debates: null, privateMemberBills: null, note: "MINISTER" });
    expect(JSON.stringify(rowsOf(doc()))).not.toMatch(/Female|Graduate|minister, so/); // no gender, education or PRS's own words
  });

  it("refuses a file that is not the MP Track CSV", () => {
    expect(() => rowsOf(doc("name,seat\nx,y\n"))).toThrow(/not the MP Track CSV/);
  });

  it("a figure no member has is a format change, not 545 members not reported", () => {
    const pct = CSV.replace(/,0\.(\d)\d*,"/g, ",$1.0,\""); // attendance as 75.0 instead of 0.75
    expect(() => rowsOf(doc(pct))).toThrow(/attendancePct: the MP Track format changed/);
  });

  it("an impossible date in the note is no period; a Deputy Speaker is not the Speaker", () => {
    const [asha] = rowsOf(doc(CSV.replace("to 03-12-2026", "to 31-02-2026")));
    expect(asha).toMatchObject({ periodFrom: "2024-06-24", periodTo: null });
    const dep = CSV.replace("This MP is a minister, so", "This MP is the Deputy Speaker, so");
    expect(rowsOf(doc(dep))[2].note).toBe("NOT_REPORTED");
  });

  it("fetch() fails when PRS renames a column, instead of writing it back under the old name", async () => {
    http.get.mockResolvedValue({ body: CSV.replace(",attendance,", ",attendance_pct,") });
    await expect(activity.fetch()).rejects.toThrow(/not the MP Track CSV/);
  });

  it("an import is trimmed before it is parsed or stored", () => {
    const body = activity.importBody!(CSV) as string;
    expect(body).not.toMatch(/gender|Graduate|Female/);
    expect(rowsOf(doc(body))).toHaveLength(5);
  });

  it("fetch() keeps only the needed columns", async () => {
    http.get.mockResolvedValue({ body: CSV });
    const [d] = await activity.fetch();
    expect(d.body).not.toMatch(/gender|Graduate/);
    expect(rowsOf(d)).toHaveLength(5);
  });
});

describe("parse and match", () => {
  it("matches name + seat (seat aliases too), leaves the namesake and the unknown to the run, and prefers a saved PRS id", async () => {
    seed({ externalId: [{ id: "x", entityType: "person", entityId: "p9", system: "prs-mptrack", value: "104" }] });
    const ps = await activity.parse(doc());
    expect(ps.map((p) => p.entityId)).toEqual(["p1", "p2", "p3", "p9", undefined]);
    expect(ps[0]).toMatchObject({ entityType: "activity", op: "update", matchKey: "prs-mptrack:101", group: "Kerala", person: { system: "prs-mptrack", value: "101", stateCode: "KL" } });
  });

  it("a first run is held for the spot-check; the unknown name waits for review", async () => {
    const res = await runAdapter(activity, { now: NOW, docs: [doc()] });
    expect(res.status).toBe("held");
    const unknown = rows("changeProposal").find((p) => p.matchKey === "prs-mptrack:104")!;
    expect(unknown.failedChecks).toContain("unmatched");
  });

  it("a row the seat did not match is never matched by name alone (no Lok Sabha number): review with the candidate", async () => {
    seed({ person: [{ id: "old", name: "Unknown Name", constituency: "Kollam", stateCode: "KL" }] as never });
    await runAdapter(activity, { now: NOW, docs: [doc()] });
    const unknown = rows("changeProposal").find((p) => p.matchKey === "prs-mptrack:104")!;
    expect(unknown).toMatchObject({ entityId: null, failedChecks: ["unmatched"], candidates: [{ personId: "old" }] });
  });

  it("a member whose stored figures equal the file's is not proposed again", async () => {
    const rec = (kind: string, value: number) => ({ id: kind, personId: "p1", legislature: "LS-18", session: "term", kind, value, note: null,
      periodFrom: new Date("2024-06-24"), periodTo: new Date("2026-12-03") });
    seed({ activityRecord: [rec("ATTENDANCE_PCT", 75.4), rec("QUESTIONS", 12), rec("DEBATES", 5), rec("PRIVATE_MEMBER_BILLS", 1)] as never });
    const res = await runAdapter(activity, { now: NOW, docs: [doc()] });
    expect(res.counts.unchanged).toBe(1);
    expect(rows("changeProposal").some((p) => p.matchKey === "prs-mptrack:101")).toBe(false);
  });

  it("the next run replaces a held proposal", async () => {
    await runAdapter(activity, { now: NOW, docs: [doc()] });
    const first = rows("changeProposal").filter((p) => p.matchKey === "prs-mptrack:101");
    expect(first).toHaveLength(1);
    await runAdapter(activity, { now: new Date("2026-12-24T00:00:00Z"), docs: [doc(CSV.replace("Wayanad,Kerala,Party A,5,1,12", "Wayanad,Kerala,Party A,6,1,12"))] });
    const asha = rows("changeProposal").filter((p) => p.matchKey === "prs-mptrack:101");
    expect(asha.map((p) => p.status)).toEqual(["FAILED", "NEEDS_REVIEW"]);
    expect(asha[0].reviewNote).toMatch(/^superseded by run/);
  });
});

const p = (after: Row, entityId = "p1"): Proposal => ({ entityType: "activity", op: "update", matchKey: "prs-mptrack:101", entityId, sourceUrl: "https://prsindia.org/mptrack",
  after: { label: "Asha Verma", legislature: "LS-18", session: "term", periodFrom: "2024-06-24", periodTo: "2026-12-03", attendancePct: 75.4, questions: 12, debates: 5, privateMemberBills: 1, note: null, ...after } });
const row = (id: string, x: Proposal) => ({ id, runId: "r", source: "activity", status: "PENDING", failedChecks: [], appliedAt: null, person: null, reviewNote: null, reviewedBy: null, batchId: null, ...x });
const stored = () => Object.fromEntries(rows("activityRecord").map((r) => [r.kind, [r.value, r.note]]));
const check = async (x: Proposal) => validate(x, { now: NOW, extra: await prepareRules([x], { now: NOW }) });

describe("activity applier and rules", () => {
  beforeEach(() => seed({ updateRun: [{ id: "r", startedAt: NOW }] }));

  it("writes four records, updates them, and undo goes back step by step", async () => {
    rows("changeProposal").push(row("c1", p({})) as never);
    expect((await applyProposals(["c1"], { status: "APPROVED" })).applied).toEqual(["c1"]);
    expect(stored()).toEqual({ ATTENDANCE_PCT: [75.4, null], QUESTIONS: [12, null], DEBATES: [5, null], PRIVATE_MEMBER_BILLS: [1, null] });
    rows("changeProposal").push(row("c2", p({ questions: 15, attendancePct: null, note: "MINISTER" })) as never);
    await applyProposals(["c2"], { status: "APPROVED" });
    expect(stored()).toMatchObject({ QUESTIONS: [15, null], ATTENDANCE_PCT: [null, "MINISTER"] });
    await undo("c2", "kush");
    expect(stored()).toMatchObject({ QUESTIONS: [12, null], ATTENDANCE_PCT: [75.4, null] });
    await undo("c1", "kush");
    expect(rows("activityRecord")).toEqual([]);
  });

  it("an older file approved after a newer one applied is refused; undo still goes back", async () => {
    rows("changeProposal").push(row("c1", p({ questions: 15 })) as never);
    await applyProposals(["c1"], { status: "APPROVED" });
    rows("changeProposal").push(row("c0", p({})) as never);
    expect((await applyProposals(["c0"], { status: "APPROVED" })).failed).toEqual(["c0"]);
    expect(stored()).toMatchObject({ QUESTIONS: [15, null] });
  });

  it("a stored figure that turns to not reported needs a human", async () => {
    rows("activityRecord").push({ id: "a", personId: "p1", legislature: "LS-18", session: "term", kind: "ATTENDANCE_PCT", value: 70, note: null } as never);
    expect(await check(p({ attendancePct: null, note: "NOT_REPORTED" }))).toEqual(["figure_dropped"]);
  });

  it("refuses a Person that does not exist", async () => {
    rows("changeProposal").push(row("c1", p({}, "nobody")) as never);
    expect((await applyProposals(["c1"], { status: "APPROVED" })).failed).toEqual(["c1"]);
  });

  it("a lower count, a reversed period or a future end needs a human", async () => {
    expect(await check(p({}))).toEqual([]);
    rows("activityRecord").push({ id: "a", personId: "p1", legislature: "LS-18", session: "term", kind: "QUESTIONS", value: 20, note: null } as never);
    expect(await check(p({}))).toEqual(["figure_decrease"]);
    expect(await check(p({ questions: 25, periodFrom: "2026-12-04" }))).toEqual(["period_order"]);
    expect(await check(p({ questions: 25, periodTo: "2027-01-01" }))).toEqual(["period_future"]);
  });
});
