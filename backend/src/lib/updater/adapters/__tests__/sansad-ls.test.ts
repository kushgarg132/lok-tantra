import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { runAdapter } from "../../run";
import { approveBatch } from "../../bulk";
import { approve, undoProposal } from "../../review";
import { drawSpotCheck } from "../../spot-check";
import type { Proposal, RawDoc } from "../../types";
import { firstDate, sansadLs, termEnd, termStart, type Member, type Roster } from "../sansad-ls";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-17T00:00:00Z");
const JUNE = [{ period: "June 2024", text: "Elected to 18th Lok Sabha" }];
const seat = (id: string, name: string, state: string, code: string) =>
  ({ id, slug: "lok-sabha", seatNo: 1, jurisdiction: { name, parent: { name: state, stateUT: { code } } } });
const SEATS = [
  seat("pos-rpr", "Raipur", "Chhattisgarh", "CG"), seat("pos-kod", "Koderma", "Jharkhand", "JH"), seat("pos-way", "Wayanad", "Kerala", "KL"),
  seat("pos-ndd", "Nanded", "Maharashtra", "MH"), seat("pos-sgr", "Srinagar", "Jammu & Kashmir", "JK"),
];
const mp = (id: string, name: string, state: string, seatName: string, o: Partial<Member> = {}): Member =>
  ({ id, name, nameHi: null, party: "Party A", state, seat: seatName, status: "Sitting", dob: "1960-01-01", events: JUNE, ...o });
const MEMBERS = [
  mp("1", "Asha Verma", "Chhattisgarh", "Raipur", { nameHi: "आशा वर्मा" }),
  mp("2", "Annpurna Devi", "Jharkhand", "Kodarma", { dob: "1970-02-02" }),
  mp("3", "Priya Nair", "Keralam", "Wayanad", { events: [{ period: "23-Nov-2024 - ", text: "Elected in bye-election to 18th Lok Sabha" }] }),
  mp("4", "Old Holder", "Maharashtra", "Nanded", { status: "Died", events: [...JUNE, { period: "26 Aug 2024", text: "Passed away at Hyderabad" }] }),
  mp("5", "New Holder", "Maharashtra", "Nanded", { events: [{ period: "23-Nov-2024 - ", text: "Elected in bye-election to 18th Lok Sabha" }] }),
  mp("6", "Gone Member", "Jammu and Kashmir", "Srinagar", { status: "Resigned", events: [...JUNE, { period: "03 Nov 2026 ", text: "Resigned from Srinagar Constituency on 03.11.2026" }] }),
];
const doc = (members = MEMBERS, vacant: Roster["vacant"] = [{ state: "Jammu and Kashmir", seat: "Srinagar" }]): RawDoc =>
  ({ key: "ls-18", url: "https://sansad.in/ls/members", contentType: "application/json", body: JSON.stringify({ members, vacant }) });
const run = (d = doc()) => runAdapter(sansadLs, { now: NOW, docs: [d] });
const rows = (n: string) => fake.current.rows(n);
const props = (f: Row = {}) => rows("changeProposal").filter((p) => Object.entries(f).every(([k, v]) => p[k] === v));
const person = (o: Row & { id: string }) => ({ dateOfBirth: null, stateCode: null, constituency: null, ...o });
const seed = (o: Record<string, unknown[]> = {}) => { fake.current = fakePrisma({ position: SEATS, ...o } as never); };
const tenureOf = (id: string) => rows("tenure").find((t) => t.id === rows("externalId").find((e) => e.system === "sansad-ls-term" && e.value === `${id}:18`)?.entityId)!;
const ymd = (d: unknown) => (d as Date | null)?.toISOString().slice(0, 10) ?? null;

beforeEach(() => { seed(); http.get.mockReset(); });

describe("dates", () => {
  it.each([
    ["June 2024", "2024-06-01", true], ["May, 2019", "2019-05-01", true], ["23-Nov-2024 - ", "2024-11-23", false], ["01 Dec 2026", "2026-12-01", false],
    ["09 Oct. 2019 onwards", "2019-10-09", false], ["on 01 December, 2026", "2026-12-01", false], ["on 03.11.2026", "2026-11-03", false],
  ])("reads %s", (s, date, approximate) => expect(firstDate(s)).toEqual({ date, approximate }));
  it.each(["", "2009", "1997-99", "31 Feb 2024", "45.13.2024"])("does not invent a date from %j", (s) => expect(firstDate(s)).toBeNull());

  it("start: this Lok Sabha only", () => {
    expect(termStart([{ period: "May, 2019", text: "Elected to 17th Lok Sabha" }, ...JUNE])?.date).toBe("2024-06-01");
    expect(termStart([{ period: "May, 2019", text: "Elected to 17th Lok Sabha" }])).toBeNull();
    expect(termStart([{ period: "26-Jun-2024", text: "Elected Speaker, 18th Lok Sabha" }, ...JUNE])?.date).toBe("2024-06-01");
  });

  it("end: not an earlier resignation, nor one from a committee or ministry", () => {
    const e = (period: string, text: string) => ({ period, text });
    expect(termEnd([e("22 March 2022", "Resigned")], "2024-06-01")).toBeNull();
    expect(termEnd([e("01 Jan 2025", "Resigned from Committee on Water")], "2024-06-01")).toBeNull();
    expect(termEnd([e("", "Passed away at Shillong on 19 February, 2026")], "2024-06-01")).toBe("2026-02-19");
  });
});

describe("a first run on an empty database", () => {
  it("stores people, tenures with party and Lok Sabha number, ids and the vacancy", async () => {
    expect((await run()).status).toBe("applied");
    expect(rows("person")).toHaveLength(6);
    expect(rows("personAlias")).toEqual([expect.objectContaining({ name: "आशा वर्मा", lang: "hi", script: "Deva" })]);
    expect(tenureOf("1")).toMatchObject({ positionId: "pos-rpr", partyName: "Party A", termNo: 18, mechanism: "elected", startDateApproximate: true, endDate: null, lastCheckedAt: NOW });
    expect([ymd(tenureOf("3").startDate), tenureOf("3").startDateApproximate]).toEqual(["2024-11-23", false]);
    expect([ymd(tenureOf("4").endDate), tenureOf("5").endDate]).toEqual(["2024-08-26", null]);
    expect(tenureOf("2").positionId).toBe("pos-kod"); // spelled Kodarma there
    expect(rows("vacancy")).toEqual([expect.objectContaining({ positionId: "pos-sgr", startsOn: new Date("2026-11-03"), endsOn: null, sourceId: expect.any(String) })]);
  });

  it("the next day with no change proposes nothing and bumps lastCheckedAt", async () => {
    await run();
    const n = rows("changeProposal").length, later = new Date("2026-12-18T00:00:00Z");
    const members = MEMBERS.map(({ events: _e, ...m }) => m); // the second fetch asks for no events
    const r = await runAdapter(sansadLs, { now: later, docs: [doc(members)] });
    expect([r.status, r.counts.proposals, rows("changeProposal").length]).toEqual(["applied", 0, n]);
    expect(rows("tenure").every((t) => t.lastCheckedAt === later || (t.lastCheckedAt as Date).getTime() === later.getTime())).toBe(true);
  });

  it("a member without a readable start or end waits for review, never open by mistake", async () => {
    await run(doc([mp("1", "Asha Verma", "Chhattisgarh", "Raipur", { events: [] }), mp("6", "Gone Member", "Jammu and Kashmir", "Srinagar", { status: "Resigned" })]));
    expect(props({ entityType: "tenure" }).map((p) => p.failedChecks)).toEqual([["no_start"], ["end_invalid"]]);
    expect(props({ entityType: "vacancy" })[0].failedChecks).toEqual(["no_start"]);
    expect(rows("tenure")).toHaveLength(0);
  });

  it("stops on an unknown constituency instead of dropping its member", async () => {
    await expect(run(doc([mp("9", "X", "Kerala", "Newtown")], []))).rejects.toThrow("unknown constituency Newtown (Kerala)");
    expect(rows("person")).toHaveLength(0);
  });
});

describe("people already stored", () => {
  it("same name and constituency is the same person; the run is held for the spot-check", async () => {
    seed({ person: [person({ id: "seed1", name: "Asha Verma", stateCode: "CG", constituency: "Raipur" })] });
    const r = await run();
    expect(r.status).toBe("held");
    expect(props({ entityType: "person", op: "update" })).toEqual([expect.objectContaining({ entityId: "seed1", failedChecks: [], reviewGroup: "18th Lok Sabha" })]);
    expect(props({ entityType: "tenure", matchKey: "sansad-ls-term:1:18" })[0].failedChecks).toEqual([]); // not person_pending
    for (const [entityType, op] of [["person", "create"], ["person", "update"], ["tenure", "create"], ["vacancy", "create"]]) {
      const { batchId } = await drawSpotCheck({ runId: r.runId, entityType, op, reviewGroup: "18th Lok Sabha" }, "kush");
      for (const id of rows("reviewBatch").find((b) => b.id === batchId)!.sampleIds as string[]) await approve(id, "kush");
      if (props({ entityType, op, status: "NEEDS_REVIEW" }).length) await approveBatch(batchId, "kush");
    }
    expect(props({ status: "NEEDS_REVIEW" })).toEqual([]);
    expect(rows("person")).toHaveLength(6);
    expect(tenureOf("1").personId).toBe("seed1");
    expect(rows("updateRun")[0].status).toBe("applied");
  });

  it.each([
    ["another spelling, same seat", person({ id: "x", name: "Annapurna Devi", stateCode: "JH", constituency: "Kodarma" })],
    ["a longer name, same State", person({ id: "x", name: "Annpurna Devi Yadav", stateCode: "JH" })],
    ["a similar name, same birth date", person({ id: "x", name: "Annapurna Devi", dateOfBirth: new Date("1970-02-02") })],
  ])("%s: a human decides, no duplicate is created", async (_n, p) => {
    seed({ person: [p] });
    await run(doc([MEMBERS[1]], []));
    expect(props({ entityType: "person" })[0]).toMatchObject({ op: "create", status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"], candidates: [expect.objectContaining({ personId: "x" })] });
    expect(props({ entityType: "tenure" })[0].failedChecks).toEqual(["person_pending"]);
    expect(rows("person")).toHaveLength(1);
  });

  it("a different birth date is a different person", async () => {
    seed({ person: [person({ id: "x", name: "Annapurna Devi", stateCode: "JH", dateOfBirth: new Date("1950-01-01") })] });
    await run(doc([MEMBERS[1]], []));
    expect(rows("person")).toHaveLength(2);
  });
});

describe("changes after the first import", () => {
  const bare = (m: Member, o: Partial<Member> = {}) => { const { events: _e, ...r } = m; return { ...r, ...o }; };
  const many = Array.from({ length: 12 }, (_, i) => i); // enough terms that one change is under the guard's limits
  const filler = many.map((i) => mp(`${100 + i}`, `Filler ${"abcdefghijkl"[i]}xyz${i}`, "Kerala", `Seat ${i}`));
  beforeEach(async () => {
    seed({ position: [...SEATS, ...many.map((i) => seat(`f${i}`, `Seat ${i}`, "Kerala", "KL"))] });
    await run(doc([...MEMBERS, ...filler]));
  });
  const next = (members: Member[], vacant?: Roster["vacant"]) => runAdapter(sansadLs, { now: new Date("2026-12-18T00:00:00Z"), docs: [doc([...members, ...filler.map((f) => bare(f))], vacant)] });

  it("a party change updates the Tenure", async () => {
    await next(MEMBERS.map((m) => bare(m, m.id === "1" ? { party: "Party B" } : {})));
    expect(tenureOf("1").partyName).toBe("Party B");
    await undoProposal(props({ matchKey: "sansad-ls-term:1:18", op: "update" })[0].id, "kush");
    expect(tenureOf("1").partyName).toBe("Party A");
  });

  it("a resignation closes the Tenure and opens a Vacancy from that day", async () => {
    await next(MEMBERS.map((m) => (m.id === "1" ? { ...m, status: "Resigned", events: [...JUNE, { period: "10 Dec 2026", text: "Resigned" }] } : bare(m))),
      [{ state: "Jammu and Kashmir", seat: "Srinagar" }, { state: "Chhattisgarh", seat: "Raipur" }]);
    expect(ymd(tenureOf("1").endDate)).toBe("2026-12-10");
    expect(rows("vacancy").find((v) => v.positionId === "pos-rpr")).toMatchObject({ startsOn: new Date("2026-12-10"), endsOn: null });
  });

  it("a member who left keeps the State another Source gave since (now in the Rajya Sabha)", async () => {
    const gone = MEMBERS.map((m) => (m.id === "1" ? { ...m, status: "Resigned", events: [...JUNE, { period: "10 Dec 2026", text: "Resigned" }] } : bare(m)));
    const p = rows("person").find((x) => x.name === "Asha Verma")!;
    Object.assign(p, { stateCode: "UP", constituency: null });
    await next(gone);
    expect(p).toMatchObject({ stateCode: "UP", constituency: null });
  });

  it("a bye-election fills the seat and closes the Vacancy", async () => {
    await next([...MEMBERS.map((m) => bare(m)), mp("7", "Fresh Winner", "Jammu and Kashmir", "Srinagar", { events: [{ period: "15 Dec 2026", text: "Elected in bye-election to 18th Lok Sabha" }] })], []);
    expect(tenureOf("7")).toMatchObject({ positionId: "pos-sgr", endDate: null });
    expect(rows("vacancy")[0].endsOn).toBeNull(); // not before the Tenure is stored: it could be waiting for review
    await next([...MEMBERS.map((m) => bare(m)), bare(mp("7", "Fresh Winner", "Jammu and Kashmir", "Srinagar"))], []);
    expect(rows("vacancy")[0].endsOn).toEqual(new Date("2026-12-15"));
  });

  it("a Vacancy stays open while the winner waits as a possible duplicate", async () => {
    rows("person").push(person({ id: "x", name: "Fresh Winer", stateCode: "JK" }));
    const winner = mp("7", "Fresh Winner", "Jammu and Kashmir", "Srinagar", { events: [{ period: "15 Dec 2026", text: "Elected in bye-election to 18th Lok Sabha" }] });
    for (const w of [winner, { ...winner, party: "Party C" }]) await next([...MEMBERS.map((m) => bare(m)), w], []);
    expect(tenureOf("7")).toBeUndefined();
    expect(rows("vacancy")[0].endsOn).toBeNull();
  });

  it("a member who now sits for another seat waits for review, and the old term is not confirmed", async () => {
    const before = tenureOf("1").lastCheckedAt;
    await next(MEMBERS.map((m) => bare(m, m.id === "1" ? { state: "Jammu and Kashmir", seat: "Srinagar" } : {})), [{ state: "Chhattisgarh", seat: "Raipur" }]);
    expect(props({ matchKey: "sansad-ls-term:1:18", op: "close" })).toEqual([expect.objectContaining({ status: "NEEDS_REVIEW", failedChecks: ["end_invalid"] })]);
    expect(props({ matchKey: "vacancy:pos-rpr" })[0].failedChecks).toEqual(["no_start"]);
    expect(tenureOf("1")).toMatchObject({ endDate: null, lastCheckedAt: before });
  });

  it("a member who returns to the House gets a second term", async () => {
    const back = (events: Member["events"]) => next(MEMBERS.map((m) => (m.id === "6" ? { ...m, status: "Sitting", events } : bare(m))), []);
    await back(MEMBERS[5].events); // seat restored, no new election: a human sets the date
    expect(props({ matchKey: "sansad-ls-term:6:18:2" })[0]).toMatchObject({ op: "create", failedChecks: ["no_start"] });
    await back([...MEMBERS[5].events!, { period: "15 Dec 2026", text: "Re-elected to 18th Lok Sabha" }].reverse());
    const terms = rows("tenure").filter((t) => t.positionId === "pos-sgr").map((t) => [ymd(t.startDate), ymd(t.endDate)]);
    expect(terms).toEqual([["2024-06-01", "2026-11-03"], ["2026-12-15", null]]);
    const n = rows("changeProposal").filter((p) => p.entityType === "tenure").length;
    await next(MEMBERS.map((m) => bare(m, m.id === "6" ? { status: "Sitting" } : {})), []);
    expect(rows("changeProposal").filter((p) => p.entityType === "tenure")).toHaveLength(n);
  });

  it("a Vacancy does not take an earlier holder's end when the last end is unknown", async () => {
    await next(MEMBERS.map((m) => (m.id === "5" ? { ...m, status: "Resigned" } : bare(m))), [{ state: "Jammu and Kashmir", seat: "Srinagar" }, { state: "Maharashtra", seat: "Nanded" }]);
    expect(props({ matchKey: "vacancy:pos-ndd" })[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["no_start"] });
  });

  it("every imported change can be undone: vacancy, then terms, then people", async () => {
    for (const type of ["vacancy", "tenure", "person"]) for (const p of props({ entityType: type })) await undoProposal(p.id as string, "kush");
    expect([rows("vacancy"), rows("tenure"), rows("person")].map((r) => r.length)).toEqual([0, 0, 0]);
  });
});

describe("fetch", () => {
  const raw = (o: Row) => ({
    mpsno: 1, mpFirstLastName: "Asha  Verma", partyFname: "Party A ", stateName: "Chhattisgarh", constName: "Raipur", status: "Sitting", dob: "1960-01-01",
    email: ["asha@example.in"], personalPhone: "9800000001", phone: ["9800000002"], delhiPhone: "<body>9800000003</body>", presentFaddr: "1 Test Marg", permanentFaddr: "Village X 492001", maritalStatus: "Married", ...o,
  });
  const serve = (en: Row[], hi: Row[], vacant: unknown = [], total = en.length) => http.get.mockImplementation(async (url: string) => ({ body: JSON.stringify(
    url.includes("positionHeld") ? [{ period: "June 2024", positionHeld: "<body>\n Elected to 18<sup>th</sup> Lok Sabha\n</body>" }, { period: "2025", positionHeld: "Member, Committee on Water" }]
      : url.includes("vacant") ? vacant : { metaDatasDto: { totalElements: total }, membersDtoList: url.includes("locale=hi") ? hi : en }) }));

  it("keeps no phone, email, address or family detail from the API (AC 3)", async () => {
    serve([raw({})], [raw({ mpFirstLastName: "आशा वर्मा" })]);
    const [d] = await sansadLs.fetch();
    expect(JSON.parse(d.body)).toEqual({ vacant: [], members: [{
      id: "1", name: "Asha Verma", nameHi: "आशा वर्मा", party: "Party A", state: "Chhattisgarh", seat: "Raipur", status: "Sitting", dob: "1960-01-01", events: JUNE,
    }] });
    const ps: Proposal[] = await sansadLs.parse(d);
    expect(JSON.stringify(ps)).not.toMatch(/98000|example\.in|Marg|492001|Married/);
  });

  it("drops a Hindi name that mixes scripts", async () => {
    serve([raw({})], [raw({ mpFirstLastName: "Asha आशा" })]);
    expect((JSON.parse((await sansadLs.fetch())[0].body) as Roster).members[0].nameHi).toBeNull();
  });

  it("asks for dates only of members whose term is not stored or waiting", async () => {
    serve([raw({})], [raw({ mpFirstLastName: "आशा वर्मा" })]);
    await runAdapter(sansadLs, { now: NOW });
    const asked = () => http.get.mock.calls.filter(([u]) => String(u).includes("positionHeld")).length;
    expect(asked()).toBe(1);
    await runAdapter(sansadLs, { now: NOW });
    expect(asked()).toBe(1);
  });

  it("does not quote a broken response: it can hold a phone number", async () => {
    http.get.mockResolvedValue({ body: '{"phone":["9800000001",]}' });
    await expect(sansadLs.fetch()).rejects.toThrow(/^sansad\.in: response is not JSON$/);
  });

  it("refuses a partial roster", async () => {
    serve([raw({})], [], [], 545);
    await expect(sansadLs.fetch()).rejects.toThrow("got 1 of 545 members");
  });
});
