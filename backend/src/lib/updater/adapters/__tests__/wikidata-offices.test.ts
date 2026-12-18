import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const { publish } = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: publish }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { sparqlFor, toDate, wikidataOffices } from "../wikidata-offices";
import { runAdapter } from "../../run";
import { undo } from "../../apply/undo";
import type { Proposal, RawDoc } from "../../types";

const FX = join(__dirname, "../__fixtures__/wikidata-offices");
const doc = (qid: string): RawDoc => ({ key: qid, url: `https://www.wikidata.org/wiki/${qid}`, body: readFileSync(join(FX, `${qid}.json`), "utf8"), contentType: "application/sparql-results+json" });
const adapter = (...qids: string[]) => ({ ...wikidataOffices, fetch: async () => qids.map(doc) });

const KOVIND = "Q16845347-5677c3cd-45d8-6d47-255c-2f77f5444441";
const MURMU = "Q19901232-6924241A-7C6E-421C-919E-92DE62663898";
const person = (id: string, name: string) => ({ id, name, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null });
const ext = (entityType: string, entityId: string, system: string, value: string) => ({ id: `x-${value}`, entityType, entityId, system, value });
const tenure = (id: string, personId: string, positionId: string, start: string, end: string | null = null) =>
  ({ id, personId, positionId, startDate: new Date(`${start}T00:00:00Z`), endDate: end ? new Date(`${end}T00:00:00Z`) : null, startDateApproximate: false, mechanism: null });

/** Offices mapped to positions; Murmu, Rajiv Kumar and Om Birla are seeded and mapped. */
function seed(extra: Record<string, unknown[]> = {}) {
  fake.current = fakePrisma({
    person: [person("p-murmu", "Droupadi Murmu"), person("p-rk", "Rajiv Kumar"), ...((extra.person as never[]) ?? [])],
    externalId: [
      ext("position", "pos-pres", "wikidata", "Q313383"), ext("position", "pos-pm", "wikidata", "Q192711"),
      ext("position", "pos-cec", "wikidata", "Q3522413"), ext("position", "pos-spk", "wikidata", "Q3344881"),
      ext("person", "p-murmu", "wikidata", "Q19901232"), ext("person", "p-rk", "wikidata", "Q112220939"),
      ...((extra.externalId as never[]) ?? []),
    ],
    tenure: (extra.tenure as never[]) ?? [],
  } as never);
}

beforeEach(() => { vi.clearAllMocks(); seed(); });

describe("toDate", () => {
  it("keeps day precision, approximates month and year, drops anything coarser", () => {
    expect(toDate("+2022-07-25T00:00:00Z", "11")).toEqual({ date: "2022-07-25", approximate: false });
    expect(toDate("+1998-03-00T00:00:00Z", "10")).toEqual({ date: "1998-03-01", approximate: true });
    expect(toDate("+1998-01-01T00:00:00Z", "9")).toEqual({ date: "1998-01-01", approximate: true });
    expect(toDate("+1900-00-00T00:00:00Z", "8")).toBeNull();
    expect(toDate("+2022-02-30T00:00:00Z", "11")).toBeNull();
    expect(toDate(undefined, "11")).toBeNull();
  });

  it("builds a query only for a QID", () => {
    expect(sparqlFor("Q313383")).toContain("ps:P39 wd:Q313383");
    expect(() => sparqlFor("Q1 } DROP")).toThrow();
  });
});

describe("parse (saved SPARQL responses)", () => {
  it("new appointments: person creates first (unmapped only), then one tenure create per statement", async () => {
    const ps = await wikidataOffices.parse(doc("Q313383"));
    expect(ps.filter((p) => p.entityType === "person").map((p) => p.matchKey).sort()).toEqual(["wikidata:Q16845347", "wikidata:Q9513"]);
    expect(ps.findIndex((p) => p.entityType === "tenure")).toBe(2); // both persons before any tenure
    const kovind = ps.find((p) => p.matchKey === "wikidata:Q16845347")!;
    expect(kovind).toMatchObject({ op: "create", person: { system: "wikidata", value: "Q16845347", name: "Ram Nath Kovind", dateOfBirth: "1945-10-01" },
      after: { name: "Ram Nath Kovind", dateOfBirth: "1945-10-01", photoUrl: expect.stringMatching(/^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/.+\?width=400$/) } });
    expect(ps.find((p) => p.matchKey === `wikidata-stmt:${MURMU}`)).toMatchObject({
      entityType: "tenure", op: "create", after: { personQid: "Q19901232", positionId: "pos-pres", startDate: "2022-07-25", endDate: null, startDateApproximate: false, statementId: MURMU },
    });
    expect(wikidataOffices.countItems!(doc("Q313383"))).toBe(3);
  });

  it("a resignation: a mapped open tenure whose statement now has an end is closed", async () => {
    seed({ tenure: [tenure("t-kovind", "p-kov", "pos-pres", "2017-07-25")], externalId: [ext("tenure", "t-kovind", "wikidata-stmt", KOVIND), ext("person", "p-kov", "wikidata", "Q16845347")] });
    const ps = await wikidataOffices.parse(doc("Q313383"));
    expect(ps.filter((p) => p.matchKey === `wikidata-stmt:${KOVIND}`)).toEqual([
      { entityType: "tenure", op: "close", matchKey: `wikidata-stmt:${KOVIND}`, sourceUrl: "https://www.wikidata.org/wiki/Q16845347", entityId: "t-kovind", after: { endDate: "2022-07-25" } },
    ]);
    expect(ps.some((p) => p.matchKey === "wikidata:Q16845347")).toBe(false); // mapped person not re-proposed
  });

  it("a year-only start is 1 January, a year-only end 31 December, both approximate", async () => {
    const t = (await wikidataOffices.parse(doc("Q3344881"))).find((p) => p.entityType === "tenure")!;
    expect(t.after).toMatchObject({ startDate: "1998-01-01", endDate: "2002-12-31", startDateApproximate: true });
  });

  it("a name kept only as the multilingual label is used, and one person create covers two terms", async () => {
    const ps = await wikidataOffices.parse(doc("Q192711"));
    expect(ps.filter((p) => p.matchKey === "wikidata:Q233289")).toEqual([expect.objectContaining({ after: expect.objectContaining({ name: "Atal Bihari Vajpayee" }) })]);
    expect(ps.filter((p) => (p.after as { personQid?: string }).personQid === "Q233289")).toHaveLength(2);
  });

  it("a response without results.bindings throws (retried), an unmapped office parses to nothing", async () => {
    await expect(wikidataOffices.parse({ ...doc("Q313383"), body: "<html>busy</html>" })).rejects.toThrow();
    await expect(wikidataOffices.parse({ ...doc("Q313383"), body: '{"error":1}' })).rejects.toThrow(/results\.bindings/);
    expect(await wikidataOffices.parse({ ...doc("Q313383"), key: "Q999" })).toEqual([]);
  });
});

describe("runAdapter with wikidata-offices", () => {
  it("backfills persons and tenures in one run, maps them, and publishes sync events after commit", async () => {
    const r = await runAdapter(adapter("Q313383"));
    expect(r).toMatchObject({ status: "applied", counts: { applied: 5, review: 0, failed: 0 } });
    expect(fake.current.rows("tenure")).toHaveLength(3);
    expect(fake.current.rows("externalId").filter((e) => e.system === "wikidata-stmt")).toHaveLength(3);
    const murmu = fake.current.rows("tenure").find((t) => t.personId === "p-murmu")!;
    expect(murmu).toMatchObject({ positionId: "pos-pres", endDate: null });
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(3));
    expect(publish).toHaveBeenCalledWith("upsert", expect.objectContaining({ id: murmu.id }));
    expect(fake.current.rows("sourceSnapshot")[0]).toMatchObject({ key: "Q313383", itemCount: 3 });
    // next run, same response: nothing to do, and no zero-items failure
    const again = await runAdapter({ ...adapter("Q313383"), fetch: async () => [{ ...doc("Q313383"), body: doc("Q313383").body + " " }] });
    expect(again).toMatchObject({ status: "applied", counts: { proposals: 0 } });
  });

  it("Story 8.4: new Tenures carry the Wikidata Source and lastCheckedAt; an unchanged re-run confirms them again", async () => {
    const t0 = new Date("2026-12-15T00:15:00Z"), t1 = new Date("2026-12-16T00:15:00Z");
    await runAdapter(adapter("Q313383"), { now: t0 });
    const src = fake.current.rows("source").find((s) => s.name === "wikidata-offices")!;
    for (const t of fake.current.rows("tenure")) expect(t).toMatchObject({ sourceId: src.id, lastCheckedAt: t0, sourceUpdatedAt: null });
    // a hand-entered Tenure on the same office has no wikidata-stmt id: Wikidata does not confirm it
    fake.current.rows("tenure").push({ ...tenure("t-hand", "p-rk", "pos-pres", "1950-01-26"), lastCheckedAt: null, sourceId: null } as never);
    const r = await runAdapter(adapter("Q313383"), { now: t1 });
    expect(r.counts).toMatchObject({ skipped: 1, proposals: 0, checked: 3 });
    expect(fake.current.rows("tenure").filter((t) => t.lastCheckedAt === t1)).toHaveLength(3);
    expect(fake.current.rows("tenure").find((t) => t.id === "t-hand")!.lastCheckedAt).toBeNull();
    expect(src).toMatchObject({ fetchCount: 2, lastFetchedAt: t1 });
  });

  it("Story 8.4: checkedScope confirms only statements still in the doc", async () => {
    await runAdapter(adapter("Q313383"));
    const [kept] = fake.current.rows("externalId").filter((e) => e.system === "wikidata-stmt");
    const gone = { ...kept, id: "x-gone", value: "Q1-dropped-statement", entityId: "t-gone" };
    fake.current.rows("externalId").push(gone as never);
    fake.current.rows("tenure").push({ ...tenure("t-gone", "p-murmu", "pos-pres", "1990-01-01", "1991-01-01"), lastCheckedAt: null } as never);
    const scope = await wikidataOffices.checkedScope!(doc("Q313383"));
    expect(scope.rows.map((r) => r.id)).toContain(kept.entityId);
    expect(scope.rows.map((r) => r.id)).not.toContain("t-gone");
    expect(scope.rows).toHaveLength(3);
  });

  it("Story 9.3 (AC 2): of two open holders, the older goes to review (later_holder), the latest applies; the closed term applies", async () => {
    const r = await runAdapter(adapter("Q3522413"));
    const props = fake.current.rows("changeProposal").filter((p) => p.entityType === "tenure");
    const byPerson = (q: string) => props.find((p) => (p.after as { personQid: string }).personQid === q)!;
    expect(byPerson("Q112220939")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["later_holder"] });
    expect(byPerson("Q124883782")).toMatchObject({ status: "AUTO_APPLIED" });
    expect(byPerson("Q106481418")).toMatchObject({ status: "AUTO_APPLIED" });
    expect(r.counts).toMatchObject({ review: 1 });
  });

  it("closing the old holder and opening the new one in one run both apply", async () => {
    seed({ tenure: [tenure("t-kovind", "p-kov", "pos-pres", "2017-07-25")], person: [person("p-kov", "Ram Nath Kovind")],
      externalId: [ext("tenure", "t-kovind", "wikidata-stmt", KOVIND), ext("person", "p-kov", "wikidata", "Q16845347")] });
    const r = await runAdapter(adapter("Q313383"));
    expect(r.counts).toMatchObject({ review: 0, failed: 0 });
    expect(fake.current.rows("tenure").find((t) => t.id === "t-kovind")!.endDate).toEqual(new Date("2022-07-25T00:00:00Z"));
    expect(fake.current.rows("tenure").filter((t) => t.endDate === null)).toHaveLength(1);
  });

  it("an unmatched namesake goes to review with candidates, and its tenure waits (person_pending), not FAILED", async () => {
    seed({ person: [person("p-other", "Ram Nath Kovind")] });
    await runAdapter(adapter("Q313383"));
    const rows = fake.current.rows("changeProposal");
    expect(rows.find((p) => p.matchKey === "wikidata:Q16845347")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"], candidates: [{ personId: "p-other", name: "Ram Nath Kovind", score: 1 }] });
    expect(rows.find((p) => p.matchKey === `wikidata-stmt:${KOVIND}`)).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["person_pending"] });
    expect(rows.filter((p) => p.status === "FAILED")).toEqual([]);
    expect(fake.current.rows("person").filter((p) => p.name === "Ram Nath Kovind")).toHaveLength(1);
  });

  it("undo of a tenure create deletes it, drops its mapping and publishes the delete", async () => {
    await runAdapter(adapter("Q313383"));
    const cp = fake.current.rows("changeProposal").find((p) => p.matchKey === `wikidata-stmt:${MURMU}`)!;
    publish.mockClear();
    await undo(cp.id, "admin-1");
    expect(fake.current.rows("tenure").some((t) => t.id === cp.entityId)).toBe(false);
    expect(fake.current.rows("externalId").some((e) => e.value === MURMU)).toBe(false);
    await vi.waitFor(() => expect(publish).toHaveBeenCalledWith("delete", { id: cp.entityId }));
  });
});

describe("tenure rules (validate)", () => {
  it("missing start, start in the future, end before start, close without end", async () => {
    const { validate } = await import("../../rules");
    const t = (after: Record<string, unknown>, op: Proposal["op"] = "create"): Proposal => ({ entityType: "tenure", op, matchKey: "k", sourceUrl: "u", after });
    const now = new Date("2026-12-16T00:00:00Z");
    expect(validate(t({ startDate: null, positionId: "x" }), { now })).toEqual(["no_start"]);
    expect(validate(t({ startDate: "2027-01-01", positionId: "x" }), { now })).toEqual(["start_future"]);
    expect(validate(t({ startDate: "2020-01-01", endDate: "2019-01-01", positionId: "x" }), { now })).toEqual(["end_before_start"]);
    expect(validate(t({ endDate: null }, "close"), { now })).toEqual(["close_without_end"]);
    expect(validate(t({ startDate: "2020-01-01", endDate: "2027-08-01", positionId: "x" }), { now })).toEqual(["end_future"]);
    expect(validate(t({ startDate: "2020-01-01", endDate: "+1900-00-00T00:00:00Z", positionId: "x" }), { now })).toEqual(["end_invalid"]);
  });

  it("a statement with no dates is missing data, not an open term: it does not make real open terms overlap", async () => {
    const { prepareRules, validate } = await import("../../rules");
    const t = (k: string, startDate: string | null): Proposal =>
      ({ entityType: "tenure", op: "create", matchKey: k, sourceUrl: "u", after: { personQid: "Q19901232", positionId: "pos-x", startDate, endDate: null } });
    const ps = [t("a", "2020-01-01"), t("b", null), t("c", null)];
    const now = new Date("2026-12-16T00:00:00Z");
    const extra = await prepareRules(ps, { now });
    expect(ps.map((p) => validate(p, { now, extra }))).toEqual([[], ["no_start"], ["no_start"]]);
  });
});

// Review patches (Story 5.4 code review).
type B = Record<string, { value: string }>;
const bind = (st: string, holder: string, label: string, o: { start?: string; startPrec?: string; end?: string; endPrec?: string; birth?: string } = {}): B => ({
  st: { value: `http://www.wikidata.org/entity/statement/${st}` }, holder: { value: `http://www.wikidata.org/entity/${holder}` }, label: { value: label },
  ...(o.birth ? { birth: { value: o.birth } } : {}),
  ...(o.start ? { start: { value: `+${o.start}T00:00:00Z` }, startPrec: { value: o.startPrec ?? "11" } } : {}),
  ...(o.end ? { end: { value: `+${o.end}T00:00:00Z` }, endPrec: { value: o.endPrec ?? "11" } } : {}),
});
const custom = (key: string, bindings: B[]): RawDoc => ({ key, url: `https://www.wikidata.org/wiki/${key}`, body: JSON.stringify({ results: { bindings } }), contentType: "application/json" });

describe("review patches", () => {
  const now = new Date("2026-12-16T00:00:00Z");

  it("a coarse end is the last day of its month or year", () => {
    expect(toDate("+1998-01-01T00:00:00Z", "9", true)).toEqual({ date: "1998-12-31", approximate: true });
    expect(toDate("+2004-02-00T00:00:00Z", "10", true)).toEqual({ date: "2004-02-29", approximate: true });
    expect(toDate("+2004-02-17T00:00:00Z", "11", true)).toEqual({ date: "2004-02-17", approximate: false });
  });

  it("an end the feed cannot read is end_invalid, not an open term", async () => {
    const ps = await wikidataOffices.parse(custom("Q313383", [bind("S1", "Q500", "A Holder", { start: "1990-01-01", end: "1900-00-00", endPrec: "7" })]));
    const t = ps.find((p) => p.entityType === "tenure")!;
    expect(t.after.endDate).toBe("+1900-00-00T00:00:00Z");
    const { validate } = await import("../../rules");
    expect(validate(t, { now })).toEqual(["end_invalid"]);
  });

  it("two statements for one term (same holder and start) make one tenure create", async () => {
    const ps = await wikidataOffices.parse(custom("Q313383", [
      bind("Q500-b", "Q500", "A Holder", { start: "1990-01-01", end: "1995-01-01" }), bind("Q500-a", "Q500", "A Holder", { start: "1990-01-01" }),
    ]));
    expect(ps.filter((p) => p.entityType === "tenure").map((p) => p.after.statementId)).toEqual(["Q500-a"]);
  });

  it("several start values on one statement: the most precise wins, whatever the row order", async () => {
    const rows = [bind("S1", "Q500", "A Holder", { start: "1990-01-01", startPrec: "9" }), bind("S1", "Q500", "A Holder", { start: "1990-03-04" })];
    for (const order of [rows, [...rows].reverse()]) {
      const t = (await wikidataOffices.parse(custom("Q313383", order))).find((p) => p.entityType === "tenure")!;
      expect(t.after).toMatchObject({ startDate: "1990-03-04", startDateApproximate: false });
    }
  });

  it("a close that fails its own check does not free the seat for the new holder", async () => {
    seed({ tenure: [tenure("t-kovind", "p-kov", "pos-pres", "2017-07-25")], person: [person("p-kov", "Ram Nath Kovind")],
      externalId: [ext("tenure", "t-kovind", "wikidata-stmt", KOVIND), ext("person", "p-kov", "wikidata", "Q16845347")] });
    const doc2 = custom("Q313383", [
      bind(KOVIND, "Q16845347", "Ram Nath Kovind", { start: "2017-07-25", end: "2016-01-01" }),
      bind(MURMU, "Q19901232", "Droupadi Murmu", { start: "2022-07-25" }),
    ]);
    await runAdapter({ ...wikidataOffices, fetch: async () => [doc2] });
    const rows = fake.current.rows("changeProposal");
    expect(rows.find((p) => p.op === "close")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["end_before_start"] });
    expect(rows.find((p) => p.matchKey === `wikidata-stmt:${MURMU}`)).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["overlap"] });
    expect(fake.current.rows("tenure").filter((t) => t.endDate === null)).toHaveLength(1);
  });

  it("a held later_holder is re-checked next run and applies once the old term has an end", async () => {
    await runAdapter(adapter("Q3522413"));
    const fx = JSON.parse(doc("Q3522413").body);
    for (const b of fx.results.bindings) if (b.holder.value.endsWith("/Q112220939")) { b.end = { value: "+2025-02-18T00:00:00Z" }; b.endPrec = { value: "11" }; }
    await runAdapter({ ...wikidataOffices, fetch: async () => [{ ...doc("Q3522413"), body: JSON.stringify(fx) }] });
    const rows = fake.current.rows("changeProposal").filter((p) => p.entityType === "tenure");
    expect(rows.filter((p) => String(p.reviewNote ?? "").startsWith("superseded by run"))).toHaveLength(1);
    expect(rows.filter((p) => p.status === "NEEDS_REVIEW")).toEqual([]);
    const open = fake.current.rows("tenure").filter((t) => t.endDate === null);
    expect(open).toHaveLength(1);
    expect(fake.current.rows("externalId").find((e) => e.entityId === open[0].personId)?.value).toBe("Q124883782");
    expect(fake.current.rows("tenure")).toHaveLength(3); // Rajiv Kumar's term, now closed, applied too
  });

  it("Story 9.3 (AC 2): an open statement older than a stored term (a later holder already recorded) goes to review, even with no open term stored", async () => {
    seed({ tenure: [tenure("t-later", "p-rk", "pos-pres", "2020-01-01", "2024-01-01")] });
    await runAdapter({ ...wikidataOffices, fetch: async () => [custom("Q313383", [bind("S1", "Q19901232", "Droupadi Murmu", { start: "2015-01-01" })])] });
    expect(fake.current.rows("changeProposal").find((p) => p.entityType === "tenure")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["later_holder"] });
  });

  it("Story 9.3: a statement with a future start (announced, held as start_future) does not hold today's holder as later_holder", async () => {
    await runAdapter({ ...wikidataOffices, fetch: async () => [custom("Q313383", [
      bind("S1", "Q19901232", "Droupadi Murmu", { start: "2022-07-25" }), bind("S2", "Q112220939", "Rajiv Kumar", { start: "2099-01-01" }),
    ])] }, { now });
    const t = fake.current.rows("changeProposal").filter((p) => p.entityType === "tenure");
    expect(t.find((p) => (p.after as { personQid: string }).personQid === "Q19901232")).toMatchObject({ status: "AUTO_APPLIED" });
    expect(t.find((p) => (p.after as { personQid: string }).personQid === "Q112220939")!.failedChecks).toContain("start_future");
  });

  it("Story 9.3: two open statements with the same latest start are an overlap (Tripura-style data error), not one current holder", async () => {
    await runAdapter({ ...wikidataOffices, fetch: async () => [custom("Q313383", [
      bind("S1", "Q19901232", "Droupadi Murmu", { start: "2022-05-15" }), bind("S2", "Q112220939", "Rajiv Kumar", { start: "2022-05-15" }),
    ])] });
    const t = fake.current.rows("changeProposal").filter((p) => p.entityType === "tenure");
    expect(t.map((p) => p.failedChecks)).toEqual([["overlap"], ["overlap"]]);
  });

  it("a person create held for its own checks leaves its tenure waiting (person_pending), not FAILED", async () => {
    await runAdapter({ ...wikidataOffices, fetch: async () => [custom("Q313383", [bind("S1", "Q500", "Old Holder", { start: "1990-01-01", end: "1995-01-01", birth: "+1800-01-01T00:00:00Z" })])] });
    const rows = fake.current.rows("changeProposal");
    expect(rows.find((p) => p.entityType === "person")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["dob_invalid"] });
    expect(rows.find((p) => p.entityType === "tenure")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["person_pending"] });
  });

  it("two new people with one name in a run: the second goes to review", async () => {
    await runAdapter({ ...wikidataOffices, fetch: async () => [custom("Q313383", [
      bind("S1", "Q500", "Same Name", { start: "1990-01-01", end: "1995-01-01" }), bind("S2", "Q501", "Same Name", { start: "1996-01-01", end: "2000-01-01" }),
    ])] });
    const people = fake.current.rows("changeProposal").filter((p) => p.entityType === "person");
    expect(people.map((p) => p.status).sort()).toEqual(["AUTO_APPLIED", "NEEDS_REVIEW"]);
    expect(fake.current.rows("person").filter((p) => p.name === "Same Name")).toHaveLength(1);
  });

  it("a failed Neo4j publish is logged, not an unhandled rejection", async () => {
    publish.mockRejectedValue(new Error("redis down"));
    await runAdapter(adapter("Q3344881"));
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    publish.mockReset();
  });
});
