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

  it("a year-only date is 1 January and approximate", async () => {
    const t = (await wikidataOffices.parse(doc("Q3344881"))).find((p) => p.entityType === "tenure")!;
    expect(t.after).toMatchObject({ startDate: "1998-01-01", endDate: "2002-01-01", startDateApproximate: true });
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

  it("two open holders of one office both go to review (overlap); the closed term applies", async () => {
    const r = await runAdapter(adapter("Q3522413"));
    const props = fake.current.rows("changeProposal").filter((p) => p.entityType === "tenure");
    const byPerson = (q: string) => props.find((p) => (p.after as { personQid: string }).personQid === q)!;
    expect(byPerson("Q112220939")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["overlap"] });
    expect(byPerson("Q124883782")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["overlap"] });
    expect(byPerson("Q106481418")).toMatchObject({ status: "AUTO_APPLIED" });
    expect(r.counts).toMatchObject({ review: 2 });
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
  });

  it("a statement with no dates is missing data, not an open term: it does not make real open terms overlap", async () => {
    const { prepareRules, validate } = await import("../../rules");
    const t = (k: string, startDate: string | null): Proposal =>
      ({ entityType: "tenure", op: "create", matchKey: k, sourceUrl: "u", after: { personQid: "Q19901232", positionId: "pos-x", startDate, endDate: null } });
    const ps = [t("a", "2020-01-01"), t("b", null), t("c", null)];
    const extra = await prepareRules(ps);
    const now = new Date("2026-12-16T00:00:00Z");
    expect(ps.map((p) => validate(p, { now, extra }))).toEqual([[], ["no_start"], ["no_start"]]);
  });
});
