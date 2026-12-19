import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: get }));

import { FIRST_LOAD, PAGE, nameKey, parseList, portfolioLine, unionMinisters, type CouncilList } from "../union-ministers";
import { runAdapter } from "../../run";
import { undo } from "../../apply/undo";
import { approve, pickCandidate } from "../../review";
import { prepareTenureRules, tenureRules } from "../../rules/tenure";
import { ImportInvalid } from "../../contract";
import type { RawDoc } from "../../types";

const PAGE_HTML = readFileSync(join(__dirname, "../__fixtures__/union-ministers/council-2026-11-30.html"), "utf8");
const TODAY = new Date("2026-12-19T06:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);

let seq = 0;
/** The adapter with a fixed list; `stored` changes each call so the run parses again (what the real fetch does after a change). */
const withList = (list: CouncilList) => ({ ...unionMinisters, fetch: async (): Promise<RawDoc[]> => [{ key: "council", url: `${PAGE}#as-on=${list.asOn}`, body: JSON.stringify({ ...list, stored: [String(++seq)] }), contentType: "application/json" }] });
const list0 = () => parseList(PAGE_HTML);
const find = (l: CouncilList, name: string) => l.ministers.find((m) => m.name === name)!;

const person = (id: string, name: string) => ({ id, name, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null });
const tenure = (id: string, personId: string, positionId: string, start: string) => ({ id, personId, positionId, startDate: d(start), endDate: null, startDateApproximate: false, mechanism: null });
/** Every minister sits in a House (as in prod); a few get short ids for the tests. Modi holds the PM Tenure (wikidata-offices'). */
const IDS: Record<string, string> = {
  "Narendra Modi": "p-modi", "Raj Nath Singh": "p-rajnath", "Pralhad Joshi": "p-joshi", "Jayant Chaudhary": "p-jayant", "Pabitra Margherita": "p-pabitra",
  "Rajiv Ranjan Singh": "p-lalan", "G. Kishan Reddy": "p-kishan", "Chirag Paswan": "p-chirag", "Krishan Pal": "p-krishan",
};
/** Names as the House rosters write them, where they differ from the list: matched by key or by alias, or not at all. */
const STORED: Record<string, string> = { "Raj Nath Singh": "Rajnath Singh", "Rajiv Ranjan Singh": "Lalan Singh" };
function seed(extra: { person?: unknown[]; tenure?: unknown[]; names?: Record<string, string> } = {}) {
  const names = { ...STORED, ...extra.names };
  const mps = list0().ministers.map((m, i) => ({ id: IDS[m.name] ?? `p-${nameKey(m.name)}`, name: names[m.name] ?? m.name, seat: i % 3 ? "seat-ls" : "seat-rs" }));
  fake.current = fakePrisma({
    institution: [{ id: "inst-ls", slug: "lok-sabha" }, { id: "inst-rs", slug: "rajya-sabha" }, { id: "inst-uc", slug: "union-council-of-ministers" }],
    position: [
      { id: "pos-pm", catalogueKey: "union.prime-minister", multiHolder: false, institutionId: "inst-uc" },
      { id: "pos-cab", catalogueKey: "union.cabinet-minister", multiHolder: true, institutionId: "inst-uc" },
      { id: "pos-ic", catalogueKey: "union.minister-of-state-ic", multiHolder: true, institutionId: "inst-uc" },
      { id: "pos-mos", catalogueKey: "union.minister-of-state", multiHolder: true, institutionId: "inst-uc" },
      { id: "seat-ls", catalogueKey: null, multiHolder: false, institutionId: "inst-ls" },
      { id: "seat-rs", catalogueKey: null, multiHolder: false, institutionId: "inst-rs" },
    ],
    person: [...mps.map((m) => person(m.id, m.name)), ...((extra.person as never[]) ?? [])],
    tenure: [tenure("t-pm", "p-modi", "pos-pm", "2014-05-26"), ...mps.map((m) => tenure(`t-${m.id}`, m.id, m.seat, "2024-06-04")), ...((extra.tenure as never[]) ?? [])],
  } as never);
}
const open = (personId: string, positionId: string) => fake.current.rows("tenure").filter((t) => t.personId === personId && t.positionId === positionId && t.endDate === null);
const portfolios = (tenureId: string) => fake.current.rows("portfolio").filter((p) => p.tenureId === tenureId);
const ministry = (personId: string) => fake.current.rows("portfolio").filter((p) => fake.current.rows("tenure").find((t) => t.id === p.tenureId)?.personId === personId);

/**
 * First load. Its person updates (the cabsec ids of matched MPs) make the run guard hold it (no records yet): the owner's
 * spot-check approves every held change in order, which settles the run. Then a second run of the same list.
 */
async function load(list = list0()) {
  const first = await runAdapter(withList(list), { now: TODAY });
  expect(first).toMatchObject({ status: "held", heldReason: expect.stringMatching(/^update \d+ > 25% of \d+$/) });
  for (const p of fake.current.rows("changeProposal").filter((x) => x.runId === first.runId && x.status === "NEEDS_REVIEW" && !(x.failedChecks as string[]).length)) await approve(p.id, "admin-1");
  const second = await runAdapter(withList(list), { now: TODAY });
  return { first, second };
}

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ now: TODAY, toFake: ["Date"] }); seed(); });
afterEach(() => { vi.useRealTimers(); });

describe("parseList (the Cabinet Secretariat page of 30.11.2026)", () => {
  it("reads the date, the PM row and every rank in order, without honorifics", () => {
    const l = list0();
    expect(l.asOn).toBe("2026-11-30");
    const by = (r: string) => l.ministers.filter((m) => m.rank === r).length;
    expect([by("pm"), by("cabinet"), by("mos-ic"), by("mos")]).toEqual([1, 29, 5, 32]);
    expect(l.ministers[0]).toMatchObject({ rank: "pm", name: "Narendra Modi" });
    expect(l.ministers[0].portfolios).toContain("Department of Space");
    expect(l.ministers[0].portfolios.some((p) => /Prime Minister/.test(p))).toBe(false);
    expect(find(l, "Rajiv Ranjan Singh")).toMatchObject({ alias: "Lalan Singh", portfolios: ["Minister of Panchayati Raj", "Minister of Fisheries, Animal Husbandry and Dairying"] });
    expect(find(l, "Rao Inderjit Singh").rank).toBe("mos-ic"); // Rao is part of the name, not an honorific
    expect(find(l, "Shobha Karandlaje").rank).toBe("mos"); // "Sushri" dropped
    expect(find(l, "Pralhad Joshi").portfolios).toContain("Minister of Education");
  });

  it("review: a lost section heading or a repeated name key fails the parse; <p> lines and numeric entities read the same", () => {
    expect(() => parseList(PAGE_HTML.replace("MINISTERS OF STATE (INDEPENDENT CHARGE)", "MINISTERS"))).toThrow(/heading missing \(mos-ic\)/);
    expect(() => parseList(PAGE_HTML.replace("Shri Jitin Prasada", "Shri Amit Shah"))).toThrow(/share the name key amitshah/);
    const reworded = PAGE_HTML.replace(/<br\s*\/?>/gi, "</p><p>").replace("Minister of Defence", "Minister of Defen&#99;e");
    expect(parseList(reworded)).toEqual(list0());
  });

  it("portfolio lines lose their trailing '; and', ';' or '.'; name keys drop initials and spaces", () => {
    expect(portfolioLine("Minister of Home Affairs; and")).toBe("Minister of Home Affairs");
    expect(portfolioLine(" Minister of Cooperation. ")).toBe("Minister of Cooperation");
    expect(nameKey("Raj Nath Singh")).toBe(nameKey("Rajnath Singh"));
    expect(nameKey("Jyotiraditya M. Scindia")).toBe(nameKey("Jyotiraditya Scindia"));
    expect(nameKey("Shri G. Kishan Reddy")).toBe(nameKey("G Kishan Reddy"));
  });

  it("a page without the list, the date, or with too few rows throws (no silent empty run)", () => {
    expect(() => parseList("<html><body>Maintenance</body></html>")).toThrow(/As on/);
    expect(() => parseList(PAGE_HTML.replace(/as on/gi, "Updated"))).toThrow(/As on/);
    expect(() => parseList('<script id="__NEXT_DATA__">{"props":{}}</script>')).toThrow(/no list/);
    const short = PAGE_HTML.replace(/MINISTERS OF STATE[\s\S]*$/, "</table>");
    expect(() => parseList(short)).toThrow(/^union-ministers: /);
  });
});

describe("fetch and import", () => {
  it("fetch reads the page through httpGet and adds the stored state to the document", async () => {
    get.mockResolvedValue({ key: PAGE, url: PAGE, body: PAGE_HTML, contentType: "text/html", status: 200 });
    const [doc] = await unionMinisters.fetch();
    expect(get).toHaveBeenCalledWith(PAGE, "text/html");
    const body = JSON.parse(doc.body) as CouncilList;
    expect(body).toMatchObject({ asOn: "2026-11-30", stored: ["tenure:t-pm"] }); // the PM Tenure is on a Position this list covers
    expect(unionMinisters.countItems!(doc)).toBe(67);
  });

  it("an import of the saved page parses the same list; any other file is ImportInvalid", () => {
    expect(JSON.parse(unionMinisters.importBody!(PAGE_HTML) as string)).toEqual(list0());
    expect(() => unionMinisters.importBody!("<html>a login page</html>")).toThrow(ImportInvalid);
  });
});

describe("runAdapter with union-ministers", () => {
  it("first load: MPs matched by name (cabsec id saved), Tenures from the oath, portfolios from allocation, moved ones from their date", async () => {
    const { first, second } = await load();
    expect(first.counts).toMatchObject({ failed: 0 });
    expect(second.counts).toMatchObject({ failed: 0, review: 0 });

    expect(open("p-rajnath", "pos-cab")).toHaveLength(1);
    expect(open("p-rajnath", "pos-cab")[0]).toMatchObject({ startDate: d(FIRST_LOAD.tenure), startDateApproximate: false });
    expect(open("p-lalan", "pos-cab")).toHaveLength(1); // matched through "alias Lalan Singh"
    expect(open("p-jayant", "pos-ic")).toHaveLength(1);
    expect(open("p-modi", "pos-cab")).toHaveLength(0); // the PM gets no minister Tenure
    expect(fake.current.rows("externalId").filter((e) => e.system === "cabsec")).toHaveLength(67);
    expect(fake.current.rows("externalId").find((e) => e.system === "cabsec" && e.value === "rajnathsingh")).toMatchObject({ entityId: "p-rajnath" });

    expect(portfolios("t-pm").map((p) => p.ministry)).toContain("Department of Atomic Energy"); // on wikidata-offices' PM Tenure
    const joshi = ministry("p-joshi");
    expect(joshi.find((p) => p.ministry === "Minister of Education")).toMatchObject({ startDate: d("2026-07-25"), endDate: null });
    expect(joshi.find((p) => p.ministry === "Minister of New and Renewable Energy")).toMatchObject({ startDate: d(FIRST_LOAD.portfolio), sourceUrl: PAGE });

    // multi-holder Positions: 29 + 5 + 32 open Tenures, no overlap; every portfolio line stored once
    expect(fake.current.rows("tenure").filter((t) => ["pos-cab", "pos-ic", "pos-mos"].includes(t.positionId as string))).toHaveLength(66);
    const lines = list0().ministers.reduce((n, m) => n + m.portfolios.length, 0);
    expect(fake.current.rows("portfolio")).toHaveLength(lines);
    expect(fake.current.rows("changeProposal").filter((p) => (p.failedChecks as string[])?.includes("overlap"))).toEqual([]);

    // a re-run of the same list changes nothing
    const again = await runAdapter(withList(list0()), { now: TODAY });
    expect(again.counts).toMatchObject({ proposals: 0 });
  });

  it("AC 2: a reshuffle closes the old Portfolio rows and opens new ones, dated by the new list; nothing is overwritten", async () => {
    await load();
    const before = structuredClone(ministry("p-kishan").find((p) => p.ministry === "Minister of Coal")!);
    const l = list0();
    l.asOn = "2026-12-15";
    find(l, "G. Kishan Reddy").portfolios = ["Minister of Mines"];
    find(l, "Chirag Paswan").portfolios.push("Minister of Coal");
    const r = await runAdapter(withList(l), { now: TODAY });
    expect(r.counts).toMatchObject({ failed: 0, review: 0, applied: 2 });

    const coal = fake.current.rows("portfolio").filter((p) => p.ministry === "Minister of Coal");
    expect(coal).toHaveLength(2);
    expect(coal.find((p) => p.id === before.id)).toMatchObject({ startDate: before.startDate, endDate: d("2026-12-15"), tenureId: before.tenureId });
    expect(ministry("p-chirag").find((p) => p.ministry === "Minister of Coal")).toMatchObject({ startDate: d("2026-12-15"), startDateApproximate: false, endDate: null });
    expect(ministry("p-kishan").find((p) => p.ministry === "Minister of Mines")).toMatchObject({ endDate: null }); // kept
  });

  it("a rank change closes the old Tenure and its portfolios and opens the new rank; a minister not listed any more is closed", async () => {
    await load();
    const l = list0();
    l.asOn = "2026-12-15";
    Object.assign(find(l, "Jayant Chaudhary"), { rank: "cabinet", portfolios: ["Minister of Skill Development and Entrepreneurship"] });
    l.ministers = l.ministers.filter((m) => m.name !== "Pabitra Margherita");
    const ic = open("p-jayant", "pos-ic")[0].id;
    const pab = open("p-pabitra", "pos-mos")[0].id;
    const r = await runAdapter(withList(l), { now: TODAY });
    expect(r.counts).toMatchObject({ failed: 0, review: 0 });

    const rows = fake.current.rows("tenure");
    expect(rows.find((t) => t.id === ic)).toMatchObject({ endDate: d("2026-12-15") });
    expect(portfolios(ic).every((p) => +(p.endDate as Date) === +d("2026-12-15"))).toBe(true);
    const cab = open("p-jayant", "pos-cab");
    expect(cab).toHaveLength(1);
    expect(cab[0]).toMatchObject({ startDate: d("2026-12-15") });
    expect(portfolios(cab[0].id).map((p) => p.ministry)).toEqual(["Minister of Skill Development and Entrepreneurship"]);
    expect(rows.find((t) => t.id === pab)).toMatchObject({ endDate: d("2026-12-15") });
    expect(portfolios(pab).every((p) => p.endDate !== null)).toBe(true);
    expect(fake.current.rows("portfolio").length).toBeGreaterThan(0); // nothing deleted
  });

  it("a change under the same 'As on' date is dated today, approximate", async () => {
    await load();
    const l = list0();
    find(l, "Chirag Paswan").portfolios.push("Minister of Coal");
    await runAdapter(withList(l), { now: TODAY });
    expect(ministry("p-chirag").find((p) => p.ministry === "Minister of Coal")).toMatchObject({ startDate: d("2026-12-19"), startDateApproximate: true });
  });

  it("namesakes among MPs: the minister goes to review with both as candidates, its Tenure and portfolios wait, nothing fails", async () => {
    seed({ person: [person("p-cp2", "Chirag Paswan")], tenure: [tenure("t-cp2", "p-cp2", "seat-rs", "2020-01-01")] });
    await load();
    const rows = fake.current.rows("changeProposal").filter((p) => p.status === "NEEDS_REVIEW"); // the second run superseded the first's
    const who = rows.find((p) => p.matchKey === "cabsec:chiragpaswan")!;
    expect(who).toMatchObject({ entityType: "person", op: "update", status: "NEEDS_REVIEW", failedChecks: ["unmatched"] });
    expect((who.candidates as { personId: string }[]).slice(0, 2).map((c) => c.personId).sort()).toEqual(["p-chirag", "p-cp2"]);
    expect(rows.find((p) => p.matchKey === "union-ministers:cabinet:cabsec:chiragpaswan")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["person_pending"] });
    expect(rows.find((p) => p.matchKey === "union-ministers:pf:cabinet:cabsec:chiragpaswan:Minister of Food Processing Industries")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["tenure_pending"] });
    expect(fake.current.rows("changeProposal").filter((p) => p.status === "FAILED" && !String(p.reviewNote).startsWith("superseded"))).toEqual([]);
    expect(fake.current.rows("person").filter((p) => p.name === "Chirag Paswan")).toHaveLength(2); // nobody created
  });

  it("a minister under another name in the roster: never a new person; once a human picks the MP, the next run loads them and the waiting changes are superseded", async () => {
    seed({ names: { "Krishan Pal": "Krishan Pal Gurjar" } });
    await load();
    const who = fake.current.rows("changeProposal").find((p) => p.matchKey === "cabsec:krishanpal")!;
    expect(who).toMatchObject({ op: "update", status: "NEEDS_REVIEW", failedChecks: ["unmatched"] });
    expect((who.candidates as { personId: string; name: string }[])[0]).toMatchObject({ personId: "p-krishan", name: "Krishan Pal Gurjar" });
    expect(open("p-krishan", "pos-mos")).toHaveLength(0);

    await pickCandidate(who.id, "p-krishan", "admin-1");
    expect(fake.current.rows("externalId").find((e) => e.system === "cabsec" && e.value === "krishanpal")).toMatchObject({ entityId: "p-krishan" });
    const r = await runAdapter(withList(list0()), { now: TODAY });
    expect(r.counts).toMatchObject({ failed: 0, review: 0 });
    expect(open("p-krishan", "pos-mos")[0]).toMatchObject({ startDate: d(FIRST_LOAD.tenure) });
    expect(ministry("p-krishan").map((p) => p.ministry)).toEqual(["Minister of State in the Ministry of Cooperation"]);
    expect(fake.current.rows("changeProposal").filter((p) => p.source === "union-ministers" && p.status === "NEEDS_REVIEW")).toEqual([]);
    expect(fake.current.rows("person")).toHaveLength(67);
  });

  it("review: a listed minister the run cannot resolve (spelled differently) keeps their Tenure and portfolios open", async () => {
    await load();
    const pab = open("p-pabitra", "pos-mos")[0].id;
    const l = list0();
    find(l, "Pabitra Margherita").name = "Pabitra Margherrita"; // a typo on the page
    const r = await runAdapter(withList(l), { now: TODAY });
    expect(r.counts).toMatchObject({ failed: 0 });
    expect(fake.current.rows("tenure").find((t) => t.id === pab)).toMatchObject({ endDate: null });
    expect(portfolios(pab).every((p) => p.endDate === null)).toBe(true);
    expect(fake.current.rows("changeProposal").filter((p) => p.op === "close")).toEqual([]);
    expect(fake.current.rows("changeProposal").find((p) => p.matchKey === "cabsec:pabitramargherrita")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["unmatched"] });
  });

  it("review (decision 2): a name that agrees only once initials are dropped goes to review, not auto-matched", async () => {
    seed({ names: { "Jyotiraditya M. Scindia": "Jyotiraditya Scindia" } });
    await load();
    const who = fake.current.rows("changeProposal").find((p) => p.matchKey === "cabsec:jyotiradityascindia" && p.status === "NEEDS_REVIEW")!;
    expect(who).toMatchObject({ op: "update", failedChecks: ["unmatched"] });
    expect((who.candidates as { personId: string }[])[0].personId).toBe("p-jyotiradityascindia");
    expect(open("p-rajnath", "pos-cab")).toHaveLength(1); // "Raj Nath" = "Rajnath": spaces only, still automatic
  });

  it("review: two listed ministers resolving to one person both go to review", async () => {
    const l = list0();
    find(l, "Jitin Prasada").alias = "Amit Shah"; // a bad alias that names another minister's MP
    seed({ names: { "Jitin Prasada": "J. Prasada" } }); // his own roster name does not match: the alias is the only hit
    await load(l);
    const rows = fake.current.rows("changeProposal").filter((p) => p.status === "NEEDS_REVIEW" && p.entityType === "person");
    expect(rows.map((p) => p.matchKey).sort()).toEqual(["cabsec:amitshah", "cabsec:jitinprasada"]);
    expect(open("p-amitshah", "pos-cab")).toHaveLength(0);
  });

  it("review: a portfolio that would start before the stored Tenure is held (start_before_tenure), not FAILED", async () => {
    seed({ tenure: [tenure("t-joshi-cab", "p-joshi", "pos-cab", "2025-01-01")] });
    await load();
    const held = fake.current.rows("changeProposal").filter((p) => p.entityType === "portfolio" && p.status === "NEEDS_REVIEW");
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((p) => (p.failedChecks as string[]).includes("start_before_tenure"))).toBe(true);
    expect(fake.current.rows("changeProposal").filter((p) => p.status === "FAILED" && !String(p.reviewNote).startsWith("superseded"))).toEqual([]);
  });

  it("review: portfolios on a Tenure another source closed (the PM's) end with it", async () => {
    await load();
    Object.assign(fake.current.rows("tenure").find((t) => t.id === "t-pm")!, { endDate: d("2026-12-10") });
    await runAdapter(withList(list0()), { now: TODAY });
    expect(portfolios("t-pm").every((p) => +(p.endDate as Date) === +d("2026-12-10"))).toBe(true);
  });

  it("review: a first load of a list other than the checked one fails; a held close keeps its first end date on re-parse", async () => {
    const l = list0();
    l.asOn = "2026-12-15";
    await expect(unionMinisters.parse(withList(l).fetch ? (await withList(l).fetch())[0] : (null as never))).rejects.toThrow(/FIRST_LOAD was checked for 2026-11-30/);

    await load();
    const coal = ministry("p-kishan").find((p) => p.ministry === "Minister of Coal")!;
    fake.current.rows("changeProposal").push({ id: "held-close", source: "union-ministers", status: "NEEDS_REVIEW", op: "close", entityType: "portfolio",
      matchKey: `union-ministers:pf-end:${coal.id}`, after: { label: "x", endDate: "2026-12-05" } } as never);
    find(l, "G. Kishan Reddy").portfolios = ["Minister of Mines"];
    const ps = await unionMinisters.parse((await withList(l).fetch())[0]);
    expect(ps.find((p) => p.entityId === coal.id)).toMatchObject({ op: "close", after: { endDate: "2026-12-05" } });
  });

  it("review: one person cannot hold two open Tenures on a multi-holder Position (overlap); undo of a Tenure with portfolios is refused", async () => {
    await load();
    const p = { entityType: "tenure", op: "create", matchKey: "x", after: { label: "x", personId: "p-rajnath", positionId: "pos-cab", startDate: "2026-12-01", startDateApproximate: false, endDate: null } } as never;
    const ctx = { now: TODAY, extra: { tenure: await prepareTenureRules([p], { now: TODAY } as never) } } as never;
    expect(tenureRules.map((r) => r(p, ctx)).filter(Boolean)).toContain("overlap");
    const other = { ...(p as object), after: { ...(p as { after: object }).after, personId: "p-somebody-new" } } as never;
    expect(tenureRules.map((r) => r(other, ctx)).filter(Boolean)).not.toContain("overlap");

    const create = fake.current.rows("changeProposal").find((x) => x.entityType === "tenure" && x.op === "create" && x.entityId === open("p-rajnath", "pos-cab")[0].id)!;
    await expect(undo(create.id, "admin-1")).rejects.toThrow(/portfolio row/);
  });

  it("review: undo of a portfolio close does not re-open a ministry held again on the Tenure", async () => {
    await load();
    const l = list0();
    l.asOn = "2026-12-15";
    find(l, "G. Kishan Reddy").portfolios = ["Minister of Mines"];
    await runAdapter(withList(l), { now: TODAY });
    const close = fake.current.rows("changeProposal").find((p) => p.entityType === "portfolio" && p.op === "close")!;
    const coal = fake.current.rows("portfolio").find((p) => p.id === close.entityId)!;
    fake.current.rows("portfolio").push({ ...coal, id: "pf-again", startDate: d("2026-12-16"), endDate: null } as never);
    await expect(undo(close.id, "admin-1")).rejects.toThrow(/held \(open\) again/);
  });

  it("undo of a portfolio close re-opens it; undo of a portfolio create deletes it", async () => {
    await load();
    const l = list0();
    l.asOn = "2026-12-15";
    find(l, "G. Kishan Reddy").portfolios = ["Minister of Mines"];
    await runAdapter(withList(l), { now: TODAY });
    const close = fake.current.rows("changeProposal").find((p) => p.entityType === "portfolio" && p.op === "close")!;
    await undo(close.id, "admin-1");
    expect(fake.current.rows("portfolio").find((p) => p.id === close.entityId)).toMatchObject({ endDate: null });

    const create = fake.current.rows("changeProposal").find((p) => p.entityType === "portfolio" && p.op === "create" && p.status === "APPROVED")!; // first load: approved in the spot-check
    await undo(create.id, "admin-1");
    expect(fake.current.rows("portfolio").some((p) => p.id === create.entityId)).toBe(false);
  });
});
