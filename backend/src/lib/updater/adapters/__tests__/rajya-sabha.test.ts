import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { pickCandidate, reject, undoProposal } from "../../review";
import { runAdapter } from "../../run";
import { hindiName, isoDate, rajyaSabha, type Left, type Member, type Roster } from "../rajya-sabha";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-17T00:00:00Z");
const seats = (state: string, code: string | null, n: number) => Array.from({ length: n }, (_, i) =>
  ({ id: `${code ?? "NOM"}${i + 1}`, slug: "rajya-sabha", seatNo: i + 1, jurisdiction: { kind: code ? "STATE" : "INDIA", name: state, stateUT: code ? { code } : null } }));
const SEATS = [...seats("Kerala", "KL", 3), ...seats("India", null, 1), ...seats("Uttar Pradesh", "UP", 14)];
const mp = (id: string, name: string, state: string, o: Partial<Member> = {}): Member => ({ id, name, nameHi: null, party: "Party A", state, start: "2022-07-05", ...o });
// Fourteen members so that one change stays under the guard's limits.
const filler = Array.from({ length: 14 }, (_, i) => mp(`${100 + i}`, `Filler ${"abcdefghijklmn"[i]}xyz`, "Uttar Pradesh"));
const BASE = [mp("1", "Asha Verma", "Keralam", { nameHi: "आशा वर्मा", start: "2021-04-24" }), mp("2", "Bina Nair", "Keralam"), mp("3", "Chitra Rao", "Nominated", { party: "Nominated" })];
const LEFT: Left[] = [{ id: "8", state: "Keralam", reason: "Death", end: "2026-11-22" }, { id: "9", state: "Keralam", reason: "Retirement", end: "2026-12-01" }];
const run = (members = BASE, left = LEFT, now = NOW) => runAdapter(rajyaSabha, { now, docs: [{
  key: "rs-sitting", url: "https://sansad.in/rs/members", contentType: "application/json", body: JSON.stringify({ members: [...members, ...filler], left } satisfies Roster),
}] });
const rows = (n: string) => fake.current.rows(n);
const props = (f: Row = {}) => rows("changeProposal").filter((p) => Object.entries(f).every(([k, v]) => p[k] === v));
const seed = (people: Row[] = []) => { fake.current = fakePrisma({ position: SEATS, person: people.map((p) => ({ dateOfBirth: null, stateCode: null, constituency: null, chamber: null, lokSabhaTerms: [], ...p })) } as never); };
const ymd = (d: unknown) => (d as Date | null)?.toISOString().slice(0, 10) ?? null;
const held = (seat: string) => rows("tenure").filter((t) => t.positionId === seat).map((t) => [ymd(t.startDate), ymd(t.endDate)]);
beforeEach(() => { seed(); http.get.mockReset(); });

it.each([["23/04/2027", "2027-04-23"], ["31/02/2024", ""], ["2027", ""], [null, ""]])("isoDate %s", (a, b) => expect(isoDate(a)).toBe(b));
it.each([["अग्रवाल, डा. राधा मोहन दास", "राधा मोहन दास अग्रवाल"], ["अब्दुल वहाब, श्री ", "अब्दुल वहाब"], [", श्रीमती राजाथी", "राजाथी"], ["Agrawal, श्री", null], ["", null]])(
  "hindiName %s", (a, b) => expect(hindiName(a)).toBe(b));

describe("first import", () => {
  it("gives each member a seat of the State, nominated ones under India, and dates the empty seat", async () => {
    expect((await run()).status).toBe("applied");
    expect([held("KL1"), held("KL2"), held("KL3"), held("NOM1")]).toEqual([[["2021-04-24", null]], [["2022-07-05", null]], [], [["2022-07-05", null]]]);
    expect(rows("tenure").find((t) => t.positionId === "NOM1")).toMatchObject({ mechanism: "nominated", partyName: "Nominated", startDateApproximate: false });
    expect(rows("tenure").find((t) => t.positionId === "KL1")).toMatchObject({ mechanism: "elected", lastCheckedAt: NOW });
    expect(rows("vacancy")).toEqual([expect.objectContaining({ positionId: "KL3", startsOn: new Date("2026-11-22"), endsOn: null })]); // not the retirement
    expect(rows("personAlias")).toEqual([expect.objectContaining({ name: "आशा वर्मा", lang: "hi" })]);
  });

  it("two empty seats in one State: a human dates them", async () => {
    await run([BASE[0], BASE[2]]);
    expect(props({ entityType: "vacancy" }).map((p) => p.failedChecks)).toEqual([["no_start"], ["no_start"]]);
  });

  it("a name and State match is the same person only for someone known from this House", async () => {
    seed([{ id: "rs", name: "Asha Verma", stateCode: "KL", chamber: "rajya_sabha" }, { id: "ls", name: "Bina Nair", stateCode: "KL", constituency: "Wayanad" }]);
    expect((await run()).status).toBe("held");
    expect(props({ matchKey: "rajya-sabha:1" })[0]).toMatchObject({ op: "update", entityId: "rs", failedChecks: [] });
    expect(props({ matchKey: "rajya-sabha:2" })[0]).toMatchObject({ op: "create", failedChecks: ["exists"], candidates: [expect.objectContaining({ personId: "ls" })] });
    expect(props({ matchKey: "rajya-sabha-term:2:2022-07-05" })[0].failedChecks).toEqual(["person_pending"]);
  });

  it("queued members keep their seat when the roster changes", async () => {
    seed([{ id: "rs", name: "Asha Verma", stateCode: "KL", chamber: "rajya_sabha" }]);
    await run();
    const n = rows("changeProposal").length;
    await run([mp("0", "New Member", "Keralam", { start: "2026-12-10" }), ...BASE]);
    const fresh = rows("changeProposal").slice(n);
    expect(fresh.map((p) => [p.matchKey, (p.after as Row).positionId])).toEqual([["rajya-sabha:0", undefined], ["rajya-sabha-term:0:2026-12-10", "KL3"]]);
  });

  it("initials against full names wait for review, in any State; a pick gets the names and State later", async () => {
    seed([{ id: "jp", name: "A.B. Verma", stateCode: "UP", chamber: "rajya_sabha" }]);
    const members = [mp("1", "Asha Bala Verma", "Keralam", { nameHi: "आशा वर्मा" }), BASE[2]];
    await run(members);
    const p = props({ matchKey: "rajya-sabha:1" })[0];
    expect(p).toMatchObject({ failedChecks: ["possible_duplicate"], candidates: [expect.objectContaining({ personId: "jp" })] });
    await pickCandidate(p.id as string, "jp", "kush");
    await run(members);
    expect(rows("person").find((x) => x.id === "jp")).toMatchObject({ stateCode: "KL" });
    expect(rows("personAlias").map((a) => a.name)).toEqual(["Asha Bala Verma", "आशा वर्मा"]);
  });

  it("a rejected term stays rejected", async () => {
    seed([{ id: "rs", name: "Asha Verma", stateCode: "KL", chamber: "rajya_sabha" }]); // holds the run
    await run();
    await reject(props({ matchKey: "rajya-sabha-term:2:2022-07-05" })[0].id as string, "kush");
    const n = rows("changeProposal").length;
    await run(BASE, [...LEFT, { id: "77", state: "Keralam", reason: "Retirement", end: "2026-12-02" }]);
    expect(rows("changeProposal")).toHaveLength(n);
  });

  it("stops on an unknown State, or more members than seats", async () => {
    await expect(run([mp("1", "X", "Atlantis")])).rejects.toThrow("unknown State Atlantis");
    await expect(run([BASE[2], mp("4", "D", "Nominated")])).rejects.toThrow("more members than seats for nominated");
  });
});

describe("later runs", () => {
  const later = new Date("2026-12-24T00:00:00Z");
  beforeEach(async () => { await run(); });

  it("no change: nothing proposed, the terms are confirmed", async () => {
    const r = await run(BASE, [...LEFT, { id: "7", state: "Uttar Pradesh", reason: "Death", end: "2024-02-02" }], later);
    expect(r.counts).toMatchObject({ skipped: 0, proposals: 0, checked: 17 });
  });

  it("a death closes the term and opens a Vacancy; the successor fills that seat and closes it", async () => {
    const left = [...LEFT, { id: "2", state: "Keralam", reason: "Death", end: "2026-12-20" }];
    await run([BASE[0], BASE[2]], left, later);
    expect(held("KL2")).toEqual([["2022-07-05", "2026-12-20"]]);
    expect(rows("vacancy").find((v) => v.positionId === "KL2")).toMatchObject({ startsOn: new Date("2026-12-20"), endsOn: null });
    const won = mp("20", "Divya Menon", "Keralam", { start: "2026-12-30" }), now = new Date("2027-01-05T00:00:00Z");
    await run([BASE[0], BASE[2], won], left, now);
    const seat = rows("tenure").find((t) => ymd(t.startDate) === "2026-12-30")!.positionId;
    await run([BASE[0], BASE[2], won, mp("21", "Esha Iyer", "Keralam", { start: "2026-12-31" })], left, now);
    expect(rows("vacancy").find((v) => v.positionId === seat)!.endsOn).toEqual(new Date("2026-12-30"));
  });

  it("a re-elected member keeps the seat with a second term", async () => {
    await run([{ ...BASE[0], start: "2026-12-18", previousEnd: "2026-12-17" }, BASE[1], BASE[2]], LEFT, later);
    expect(held("KL1")).toEqual([["2021-04-24", "2026-12-17"], ["2026-12-18", null]]);
    expect(rows("person")).toHaveLength(17);
  });

  it("a member who is gone without a date waits for review", async () => {
    await run([BASE[0], BASE[2]], LEFT, later);
    expect(props({ op: "close" })[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["end_invalid"] });
    expect(props({ matchKey: "vacancy:KL2" })[0].failedChecks).toEqual(["no_start"]);
  });

  it("a member who sits again in an ended term needs a human's date", async () => {
    await run([BASE[0], BASE[2]], [...LEFT, { id: "2", state: "Keralam", reason: "Disqualification", end: "2026-12-20" }], later);
    await run(BASE, LEFT, new Date("2026-12-31T00:00:00Z"));
    expect(props({ matchKey: "rajya-sabha-term:2:2022-07-05:2" })[0]).toMatchObject({ op: "create", failedChecks: ["no_start"] });
  });

  it("a third spell in one term is proposed too", async () => {
    await run([BASE[0], BASE[2]], [...LEFT, { id: "2", state: "Keralam", reason: "Disqualification", end: "2026-12-20" }], later);
    const first = rows("tenure").find((t) => t.positionId === "KL2")!;
    rows("tenure").push({ ...first, id: "second", startDate: new Date("2026-12-21"), endDate: new Date("2026-12-22") } as never);
    rows("externalId").push({ id: "x2", entityType: "tenure", entityId: "second", system: "rajya-sabha-term", value: "2:2022-07-05:2" } as never);
    await run(BASE, LEFT, new Date("2026-12-31T00:00:00Z"));
    expect(props({ matchKey: "rajya-sabha-term:2:2022-07-05:3" })[0]).toMatchObject({ failedChecks: ["no_start"] });
  });

  it("an undone term does not come back on a vacant seat, nor open a Vacancy", async () => {
    const p = props({ matchKey: "rajya-sabha-term:2:2022-07-05" })[0];
    await undoProposal(p.id as string, "kush");
    await run([...BASE, mp("0", "Esha Iyer", "Uttar Pradesh", { start: "2026-12-18" })].slice(0, 3), [...LEFT, { id: "77", state: "Keralam", reason: "Retirement", end: "2026-12-02" }], later);
    expect(rows("tenure").filter((t) => String(t.positionId).startsWith("KL"))).toHaveLength(1);
    expect(rows("vacancy").map((v) => v.positionId)).toEqual(["KL3"]);
    expect(props({ status: "NEEDS_REVIEW" })).toEqual([]);
  });

  it("a new member gets the seat that was free when the term began, the longest free first", async () => {
    const left = [...LEFT, { id: "2", state: "Keralam", reason: "Death", end: "2026-12-20" }];
    await run([BASE[0], BASE[2]], left, later); // KL3 free since 22 Nov, KL2 since 20 Dec
    await run([BASE[0], BASE[2], mp("20", "Divya Menon", "Keralam", { start: "2026-12-25" })], left, new Date("2027-01-01T00:00:00Z"));
    expect(held("KL3")).toEqual([["2026-12-25", null]]);
  });

  it("a term that begins before its only free seat was freed waits for a human", async () => {
    const left = [...LEFT, { id: "3", state: "Nominated", reason: "Death", end: "2026-12-20" }];
    await run([BASE[0], BASE[1], mp("30", "Farah Khan", "Nominated", { start: "2026-12-19" })], left, later);
    expect(props({ matchKey: "rajya-sabha-term:30:2026-12-19" })[0].failedChecks).toEqual(["overlap"]);
  });

  it("a party change updates the term, and everything can be undone", async () => {
    await run([{ ...BASE[0], party: "Party B" }, BASE[1], BASE[2]], LEFT, later);
    expect(rows("tenure").find((t) => t.positionId === "KL1")!.partyName).toBe("Party B");
    const all = [...rows("changeProposal")].reverse();
    for (const p of all) await undoProposal(p.id as string, "kush");
    expect([rows("vacancy"), rows("tenure"), rows("person")].map((r) => r.length)).toEqual([0, 0, 0]);
  });
});

describe("fetch", () => {
  const raw = (id: number, o: Row = {}) => ({
    mpsno: id, firstName: "Asha   ", lastName: "Verma ", hname: "वर्मा, श्रीमती आशा", party: "Party A", state: "Keralam   ", mpFlag: 1, status: "Sitting", notificationDate: "05/07/2022", expirationDate: "04/07/2028",
    emailID: "asha@example.in", localAdd: "1 Test Marg", permanentAdd: "Village X 492001", localTele: "9800000001", permanentTele: "9800000002", ...o,
  });
  const page = (records: Row[], totalElements = records.length, totalPages = 1) => ({ _metadata: { totalElements, totalPages }, records });
  const serve = (sitting: Row[], all: Row[], terms: unknown = []) => http.get.mockImplementation(async (url: string) => ({ body: JSON.stringify(
    url.includes("term-years") ? terms : page(url.includes("mpFlag=1") ? sitting : all)) }));

  it("keeps no phone, email or address", async () => {
    serve([raw(1)], [raw(1), raw(2, { mpFlag: 0, status: "Death", expirationDate: "22/11/2026" }), raw(3, { mpFlag: 0, status: "Retirement", expirationDate: "02/04/2000" })]);
    const [d] = await rajyaSabha.fetch();
    expect(JSON.parse(d.body)).toEqual({
      members: [{ id: "1", name: "Asha Verma", nameHi: "आशा वर्मा", party: "Party A", state: "Keralam", start: "2022-07-05" }], left: [{ id: "2", state: "Keralam", reason: "Death", end: "2026-11-22" }], stored: [],
    });
  });

  it("refuses a short list, on one page or over several", async () => {
    const answer = (sitting: unknown, pages: unknown[]) => http.get.mockImplementation(async (url: string) =>
      ({ body: JSON.stringify(url.includes("mpFlag=1") ? sitting : pages[Number(/&page=(\d+)/.exec(url)![1]) - 1]) }));
    answer(page([raw(1)], 2), [page([])]);
    await expect(rajyaSabha.fetch()).rejects.toThrow("got 1 of 2 members");
    answer(page([raw(1)], 1, 2), [page([])]);
    await expect(rajyaSabha.fetch()).rejects.toThrow("do not fit one page");
    answer(page([raw(1)]), [page([raw(1)], 3, 2), page([raw(2)], 3, 2)]);
    await expect(rajyaSabha.fetch()).rejects.toThrow("got 2 of 3 members");
    const gone = raw(2, { mpFlag: 0, status: "Death", expirationDate: "22/11/2026" });
    answer(page([raw(1)]), [page([raw(1)], 2, 2), page([gone], 2, 2)]);
    expect((JSON.parse((await rajyaSabha.fetch())[0].body) as Roster).left).toHaveLength(1);
  });

  it("an unchanged roster still closes the Vacancy a new member filled", async () => {
    await run();
    const all = [...BASE, ...filler, mp("20", "Divya Menon", "Keralam", { start: "2026-12-18" })]
      .map((x) => raw(Number(x.id), { firstName: x.name, lastName: "", hname: "", party: x.party, state: x.state, notificationDate: x.start.split("-").reverse().join("/") }));
    serve(all, []);
    const weekly = (d: string) => runAdapter(rajyaSabha, { now: new Date(d) });
    await weekly("2026-12-21");
    expect(rows("vacancy")[0].endsOn).toBeNull();
    await weekly("2026-12-28");
    expect(rows("vacancy")[0]).toMatchObject({ positionId: "KL3", endsOn: new Date("2026-12-18") });
    await weekly("2027-01-04");
    expect((await weekly("2027-01-11")).counts).toMatchObject({ skipped: 1, proposals: 0 });
  });

  it("an early exit ends on the vacation date, not at the end of the period", async () => {
    await run();
    serve([raw(1, { notificationDate: "24/04/2027" })], [], [{ records: [{ termPeriod: "24/04/2021-23/04/2027", vacationDate: "01/02/2026" }] }]);
    expect((JSON.parse((await rajyaSabha.fetch())[0].body) as Roster).members[0].previousEnd).toBe("2026-02-01");
  });

  it("asks when the earlier term of a re-elected member ended", async () => {
    await run();
    serve([raw(1, { notificationDate: "24/04/2027" })], [], [{ records: [{ termPeriod: "03/04/2004-02/04/2010" }, { termPeriod: "24/04/2021-23/04/2027", vacationDate: null }] }]);
    expect((JSON.parse((await rajyaSabha.fetch())[0].body) as Roster).members[0].previousEnd).toBe("2027-04-23");
  });
});
