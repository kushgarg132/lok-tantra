import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { handEntry, type HandEntryFile } from "../hand-entry";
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
  ])("refuses a wrong file at upload with its reason: %j", async (file, reason) => {
    const got = await checkUpload({ adapter: "hand-entry", file: Buffer.from(JSON.stringify(file)), fileName: "e.json", declaredMime: "application/json", url: PIB }, [handEntry])
      .then(() => "accepted", (e) => { if (!(e instanceof ImportInvalid)) throw e; return e.message; });
    expect(got).toBe(reason);
  });

  it("is import-only: fetch returns nothing", async () => {
    expect(handEntry.importOnly).toBe(true);
    expect(await handEntry.fetch()).toEqual([]);
  });
});
