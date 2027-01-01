import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { readFileSync } from "fs";
import { join } from "path";
import { handEntry, type HandEntryFile } from "../hand-entry";
import { wikidataOffices } from "../wikidata-offices";
import { checkUpload } from "../../import";
import { runAdapter } from "../../run";
import { undo } from "../../apply/undo";
import { ImportInvalid } from "../../contract";
import type { RawDoc } from "../../types";

// Story 9.2: hand entries of the top Offices. QIDs are the real ones (checked 2026-12-18).
const PIB = "https://pib.gov.in/PressReleasePage.aspx?PRID=2252918";
const doc = (file: HandEntryFile | object, url = PIB): RawDoc => ({ key: "entry", url, contentType: "application/json", body: JSON.stringify(file) });
const ext = (entityType: string, entityId: string, system: string, value: string) => ({ id: `x-${value}`, entityType, entityId, system, value });
const position = (id: string, catalogueKey: string, title: string) => ({ id, catalogueKey, title, layer: "PARLIAMENT", tier: "A" });
const day = (s: string) => new Date(`${s}T00:00:00Z`);

function seed(extra: Record<string, unknown[]> = {}) {
  fake.current = fakePrisma({
    position: [
      position("pos-dc", "parliament.rajya-sabha-deputy-chairman", "Deputy Chairman of the Rajya Sabha"),
      position("pos-loo-rs", "parliament.rajya-sabha-leader-of-opposition", "Leader of the Opposition in the Rajya Sabha"),
      position("pos-ds", "parliament.lok-sabha-deputy-speaker", "Deputy Speaker of the Lok Sabha"),
    ],
    person: [{ id: "p-azad", name: "Ghulam Nabi Azad" }, ...((extra.person as never[]) ?? [])],
    externalId: [ext("person", "p-azad", "wikidata", "Q3595131"), ...((extra.externalId as never[]) ?? [])],
    tenure: (extra.tenure as never[]) ?? [],
    vacancy: (extra.vacancy as never[]) ?? [],
  } as never);
}
beforeEach(() => seed());

const run = (file: object, url?: string) => runAdapter({ ...handEntry, fetch: async () => [] }, { docs: [doc(file, url)], trigger: "import" });

describe("hand-entry", () => {
  it("AC 3 regression: the Rajya Sabha Deputy Chairman (empty on 2026-12-16) gets a sourced holder linking its document", async () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const r = await runAdapter(handEntry, { now, trigger: "import", docs: [doc({ entries: [
      { op: "addTenure", office: "parliament.rajya-sabha-deputy-chairman", person: { wikidata: "Q21228917", name: "Harivansh" }, startDate: "2026-04-17" },
    ] })] });
    expect(r).toMatchObject({ status: "applied", counts: { applied: 2, review: 0, failed: 0 } });
    const src = fake.current.rows("source").find((s) => s.name === "hand-entry")!;
    const harivansh = fake.current.rows("person").find((p) => p.name === "Harivansh")!;
    const t = fake.current.rows("tenure").find((x) => x.positionId === "pos-dc")!;
    expect(t).toMatchObject({ personId: harivansh.id, startDate: day("2026-04-17"), endDate: null, sourceId: src.id, lastCheckedAt: now, sourceUrl: PIB });
    expect(fake.current.rows("externalId")).toContainEqual(expect.objectContaining({ system: "wikidata", value: "Q21228917", entityId: harivansh.id }));
  });

  it("AC 2: a change of holder (old one ends, new one starts) applies in one run, and undo reverts each", async () => {
    seed({ tenure: [{ id: "t-azad", personId: "p-azad", positionId: "pos-loo-rs", startDate: day("2014-06-08"), endDate: null, startDateApproximate: false, mechanism: null }] });
    const r = await run({ entries: [
      { op: "endTenure", office: "parliament.rajya-sabha-leader-of-opposition", person: { wikidata: "Q3595131", name: "Ghulam Nabi Azad" }, endDate: "2021-02-15" },
      { op: "addTenure", office: "parliament.rajya-sabha-leader-of-opposition", person: { wikidata: "Q6744197", name: "Mallikarjun Kharge" }, startDate: "2021-02-16" },
    ] }, "https://english.lokmat.com/national/naidu-accords-kharge-recognition-as-leader-of-opposition-in-rs/");
    expect(r.counts).toMatchObject({ applied: 3, review: 0, failed: 0 });
    const tenures = fake.current.rows("tenure").filter((t) => t.positionId === "pos-loo-rs");
    expect(tenures.find((t) => t.id === "t-azad")!.endDate).toEqual(day("2021-02-15"));
    expect(tenures.filter((t) => t.endDate === null)).toHaveLength(1);

    // Story 13.6 AC 1: every hand entry is a ChangeProposal of kind hand_entry, applied, and undoable.
    expect(fake.current.rows("changeProposal").map((p) => [p.kind, p.status])).toEqual(Array(3).fill(["hand_entry", "AUTO_APPLIED"]));
    const close = fake.current.rows("changeProposal").find((p) => p.op === "close")!;
    await undo(close.id, "admin-1");
    expect(fake.current.rows("tenure").find((t) => t.id === "t-azad")!.endDate).toBeNull();
  });

  it("a vacancy opens and later closes", async () => {
    const r = await run({ entries: [{ op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-06-23" }] }, "https://thewire.in/politics/x");
    expect(r.counts).toMatchObject({ applied: 1 });
    expect(fake.current.rows("vacancy")[0]).toMatchObject({ positionId: "pos-ds", startsOn: day("2019-06-23"), endsOn: null, sourceUrl: "https://thewire.in/politics/x" });
    const r2 = await run({ entries: [{ op: "endVacancy", office: "parliament.lok-sabha-deputy-speaker", endsOn: "2026-12-01" }] }, "https://sansad.in/ls");
    expect(r2.counts).toMatchObject({ applied: 1 });
    expect(fake.current.rows("vacancy")[0]).toMatchObject({ endsOn: day("2026-12-01"), sourceUrl: "https://sansad.in/ls" });
  });

  it("Story 9.7: a Union Secretary's department is stored as a Portfolio on the new Tenure, and named in the label", async () => {
    fake.current.rows("position").push({ ...position("pos-secy", "union.secretary", "Secretary to the Government of India"), multiHolder: true });
    const r = await run({ entries: [{ op: "addTenure", office: "union.secretary", person: { personId: "p-azad" }, startDate: "2026-01-05", department: "Department of Expenditure" }] });
    expect(r.counts).toMatchObject({ applied: 2, review: 0 });
    const [t] = fake.current.rows("tenure");
    expect(fake.current.rows("portfolio")).toEqual([expect.objectContaining({ tenureId: t.id, ministry: "Department of Expenditure", startDate: day("2026-01-05"), endDate: null })]);
    expect((fake.current.rows("changeProposal").find((p) => p.entityType === "tenure")!.after as { label: string }).label).toBe("Ghulam Nabi Azad, Secretary to the Government of India, Department of Expenditure, from 2026-01-05");
    const past = await checkUpload({ adapter: "hand-entry", file: Buffer.from(JSON.stringify({ entries: [{ op: "addTenure", office: "union.secretary", person: { personId: "p-azad" }, startDate: "2020-01-01", endDate: "2022-01-01", department: "X" }] })), fileName: "e.json", declaredMime: "application/json", url: PIB }, [handEntry]).catch((e) => e);
    expect(String(past?.message ?? JSON.stringify(past))).toMatch(/department: only for an open term/);
  });

  it("keeps the party the document names on the new term", async () => {
    const r = await run({ entries: [{ op: "addTenure", office: "parliament.lok-sabha-deputy-speaker", person: { personId: "p-azad" }, startDate: "2026-01-05", party: "Example Party" }] });
    expect(r).toMatchObject({ status: "applied" });
    expect(fake.current.rows("tenure").find((t) => t.positionId === "pos-ds")).toMatchObject({ partyName: "Example Party" });
  });

  it("one person with two departments (an additional charge) holds the Office once, with both Portfolios", async () => {
    fake.current.rows("position").push({ ...position("pos-sec", "union.secretary", "Secretary to the Government of India"), multiHolder: true });
    const e = (department: string, startDate: string, name = "Nivedita Shukla Verma") => ({ op: "addTenure", office: "union.secretary", person: { name }, startDate, department });
    const out = await handEntry.parse(doc({ entries: [e("Department A", "2024-11-01"), e("Department B", "2026-12-01"), e("Department C", "2026-01-01", "Someone Else")] }));
    expect(out.filter((p) => p.entityType === "tenure").map((p) => p.after.startDate)).toEqual(["2024-11-01", "2026-01-01"]);
    expect(out.filter((p) => p.entityType === "portfolio").map((p) => [p.after.ministry, p.after.startDate])).toEqual([["Department A", "2024-11-01"], ["Department B", "2026-12-01"], ["Department C", "2026-01-01"]]);
  });

  it("a second open holder of a one-holder Office goes to review (overlap)", async () => {
    seed({ tenure: [{ id: "t-azad", personId: "p-azad", positionId: "pos-loo-rs", startDate: day("2014-06-08"), endDate: null, startDateApproximate: false, mechanism: null }] });
    const r = await run({ entries: [{ op: "addTenure", office: "parliament.rajya-sabha-leader-of-opposition", person: { personId: "p-azad" }, startDate: "2021-02-16" }] });
    expect(r.counts).toMatchObject({ applied: 0, review: 1 });
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["overlap"] });
  });

  it.each([
    [{ entries: [{ op: "addVacancy", office: "parliament.nope", startsOn: "2019-06-23" }] }, "hand-entry: entries.0.office: no Office with catalogue key parliament.nope"],
    [{ entries: [{ op: "endTenure", office: "parliament.rajya-sabha-deputy-chairman", person: { personId: "p-azad" }, endDate: "2020-01-01" }] }, "hand-entry: entries.0: no open term of this person on parliament.rajya-sabha-deputy-chairman"],
    [{ entries: [{ op: "addTenure", office: "parliament.lok-sabha-deputy-speaker", person: { personId: "p-nobody" }, startDate: "2020-01-01" }] }, "hand-entry: entries.0.person: no such personId"],
    [{ entries: [{ op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "23/06/2019" }] }, "hand-entry: entries.0.startsOn: Invalid"],
    [{ entries: [{ op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-06-23", note: "x" }] }, "hand-entry: entries.0: Unrecognized key(s) in object: 'note'"],
    [{ entries: [] }, "hand-entry: entries: Array must contain at least 1 element(s)"],
    [{ entries: [{ op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-02-30" }] }, "hand-entry: entries.0.startsOn: not a calendar date"],
    [{ entries: [{ op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-05-26" }, { op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2020-01-01" }] },
      "hand-entry: more than one vacancy entry for parliament.lok-sabha-deputy-speaker: upload them as separate files, in order"],
  ])("refuses a wrong file at upload with its reason: %j", async (file, reason) => {
    const got = await checkUpload({ adapter: "hand-entry", file: Buffer.from(JSON.stringify(file)), fileName: "e.json", declaredMime: "application/json", url: PIB }, [handEntry])
      .then(() => "accepted", (e) => { if (!(e instanceof ImportInvalid)) throw e; return e.message; });
    expect(got).toBe(reason);
  });

  it("AC 1, D-5: the feed loads the Rajya Sabha LoO history (real 2026-12-18 data), a hand entry corrects it, the next feed run keeps it", async () => {
    seed({ externalId: [ext("position", "pos-loo-rs", "wikidata", "Q63098740")] });
    const wd = { ...wikidataOffices, fetch: async () => [{ key: "Q63098740", url: "https://www.wikidata.org/wiki/Q63098740", contentType: "application/sparql-results+json",
      body: readFileSync(join(__dirname, "../__fixtures__/wikidata-offices/Q63098740.json"), "utf8") }] };
    const first = await runAdapter(wd);
    expect(first.counts).toMatchObject({ review: 0, failed: 0 });
    expect(fake.current.rows("tenure").filter((t) => t.positionId === "pos-loo-rs")).toHaveLength(16); // the whole history
    const open = () => fake.current.rows("tenure").filter((t) => t.positionId === "pos-loo-rs" && t.endDate === null);
    expect(open().map((t) => t.personId)).toEqual(["p-azad"]);

    await run({ entries: [
      { op: "endTenure", office: "parliament.rajya-sabha-leader-of-opposition", person: { wikidata: "Q3595131", name: "Ghulam Nabi Azad" }, endDate: "2021-02-15" },
      { op: "addTenure", office: "parliament.rajya-sabha-leader-of-opposition", person: { wikidata: "Q6744197", name: "Mallikarjun Kharge" }, startDate: "2021-02-16" },
    ] });
    const kharge = fake.current.rows("person").find((p) => p.name === "Mallikarjun Kharge")!;
    expect(open().map((t) => t.personId)).toEqual([kharge.id]);

    const handSource = fake.current.rows("source").find((s) => s.name === "hand-entry")!.id;
    const again = await runAdapter({ ...wd, fetch: async () => (await wd.fetch()).map((d) => ({ ...d, body: d.body + " " })) });
    expect(again.counts).toMatchObject({ proposals: 0 });
    expect(open().map((t) => t.personId)).toEqual([kharge.id]);
    // Wikidata confirms its own rows but not Azad's term, whose end came from the hand-entry document
    const azad = fake.current.rows("tenure").find((t) => t.personId === "p-azad" && t.positionId === "pos-loo-rs")!;
    expect(azad).toMatchObject({ sourceId: handSource, sourceUrl: PIB });
  });

  it("a later, shorter file of the same key is not held by the 80% check (a file is a delta)", async () => {
    const two = { entries: [
      { op: "addTenure", office: "parliament.rajya-sabha-deputy-chairman", person: { wikidata: "Q21228917", name: "Harivansh" }, startDate: "2018-08-09", endDate: "2020-04-09" },
      { op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-05-26" },
    ] };
    expect((await run(two)).status).toBe("applied");
    const one = await run({ entries: [{ op: "addTenure", office: "parliament.rajya-sabha-deputy-chairman", person: { wikidata: "Q21228917", name: "Harivansh" }, startDate: "2026-04-17" }] });
    expect(one).toMatchObject({ status: "applied", heldReason: null });
  });

  it("is import-only: fetch returns nothing", async () => {
    expect(handEntry.importOnly).toBe(true);
    expect(await handEntry.fetch()).toEqual([]);
  });

  it("a person with a name only: created once per document, found again, a stored namesake goes to review", async () => {
    const add = (office: string, name: string) => ({ op: "addTenure", office, person: { name }, startDate: "2026-04-17" });
    const r = await run({ entries: [add("parliament.rajya-sabha-deputy-chairman", "A. B. Rao"), add("parliament.lok-sabha-deputy-speaker", "A. B. Rao")] });
    expect(r.counts).toMatchObject({ applied: 3, review: 0, failed: 0 });
    const rao = fake.current.rows("person").filter((p) => p.name === "A. B. Rao");
    expect(rao).toHaveLength(1);
    expect(fake.current.rows("tenure").map((t) => t.personId)).toEqual([rao[0].id, rao[0].id]);
    expect(fake.current.rows("externalId")).toContainEqual(expect.objectContaining({ system: "hand-entry", value: `${PIB}#a b rao`, entityId: rao[0].id }));

    await run({ entries: [add("parliament.rajya-sabha-leader-of-opposition", "A. B. Rao")] });
    expect(fake.current.rows("person").filter((p) => p.name === "A. B. Rao")).toHaveLength(1);

    const other = await run({ entries: [add("parliament.rajya-sabha-deputy-chairman", "A. B. Rao")] }, "https://pib.gov.in/other");
    expect(other.counts).toMatchObject({ applied: 0, review: 2 });
    expect(fake.current.rows("changeProposal").at(-2)).toMatchObject({ entityType: "person", failedChecks: ["possible_duplicate"] });
  });

  it("ending a term needs a QID or a stored person, not a bare name", async () => {
    await expect(handEntry.parse(doc({ entries: [{ op: "endTenure", office: "parliament.lok-sabha-deputy-speaker", person: { name: "A. B. Rao" }, endDate: "2026-04-17" }] }))).rejects.toThrow(ImportInvalid);
  });
});
