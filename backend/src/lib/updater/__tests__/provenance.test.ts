import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

// Story 8.4 (AC 2, 3, 7): Source, lastCheckedAt, fieldProvenance and aliases written by the updater.
const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn(async () => {}) }));

import { runAdapter, ZeroItemsError } from "../run";
import { applyProposals } from "../apply/apply";
import { undo } from "../apply/undo";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

const NOW = new Date("2026-12-16T06:15:00Z");
const OLD = new Date("2026-11-01T00:00:00Z");
const tenure = (id: string, extra: Record<string, unknown> = {}) => ({
  id, personId: "p1", positionId: "pos", startDate: new Date("2024-06-09"), endDate: null, startDateApproximate: false, mechanism: null,
  sourceId: null, sourceUpdatedAt: null, lastCheckedAt: OLD, ...extra,
});
const person = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, name: "Narendra Modi", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null, fieldProvenance: null, ...extra });
const upd = (after: Record<string, unknown>): Proposal =>
  ({ entityType: "person", op: "update", matchKey: "m:1", entityId: "p1", after, sourceUrl: "https://example.org/item/1" });

/** A test adapter whose docs confirm Tenures t1 (doc a) and t2 (doc b). */
function scoped(docs: RawDoc[]): SourceAdapter & { parsed: string[] } {
  const a = testAdapter(docs, { active: 0, total: 100 });
  a.expectsItems = false;
  const scope: Record<string, { id: string; matchKey: string }[]> = { a: [{ id: "t1", matchKey: "stmt:1" }], b: [{ id: "t2", matchKey: "stmt:2" }] };
  a.checkedScope = async (d) => ({ entityType: "tenure", rows: scope[d.key] ?? [] });
  return a;
}
const checked = (id: string) => fake.current.rows("tenure").find((t) => t.id === id)!.lastCheckedAt;

beforeEach(() => {
  fake.current = fakePrisma({ person: [person("p1")], tenure: [tenure("t1"), tenure("t2"), tenure("t3")] });
});

describe("lastCheckedAt rule (AC 7)", () => {
  it("an unchanged doc (same hash) confirms its Tenures only: no proposal, provenance row or event", async () => {
    await runAdapter(scoped([doc("a", []), doc("b", [])]), { now: new Date("2026-12-15T00:00:00Z") });
    fake.current.rows("tenure").forEach((t) => { t.lastCheckedAt = OLD; });
    const second = scoped([doc("a", []), doc("b", [])]);
    const r = await runAdapter(second, { now: NOW });
    expect(second.parsed).toEqual([]); // both hashes unchanged: nothing parsed
    expect(r.counts).toMatchObject({ skipped: 2, checked: 2 });
    expect([checked("t1"), checked("t2"), checked("t3")]).toEqual([NOW, NOW, OLD]); // t3 is in no doc's scope
    const src = fake.current.rows("source").find((s) => s.name === "test-source")!;
    expect(fake.current.rows("tenure").find((t) => t.id === "t1")!.sourceId).toBe(src.id);
    expect(fake.current.rows("changeProposal")).toEqual([]);
    expect(fake.current.rows("dataProvenance")).toEqual([]);
    expect(fake.current.rows("entityEvent")).toEqual([]);
  });

  it("a failed run confirms nothing (an HTTP error, or zero items)", async () => {
    const http = scoped([]);
    http.fetch = async () => { throw new Error("HTTP 503"); };
    await expect(runAdapter(http, { now: NOW })).rejects.toThrow("HTTP 503");

    await runAdapter(scoped([doc("a", [upd({ photoUrl: "https://img/1" })])]), { now: new Date("2026-12-15T00:00:00Z") });
    fake.current.rows("tenure").forEach((t) => { t.lastCheckedAt = OLD; });
    const zero = scoped([doc("a", [])]);
    zero.expectsItems = true;
    await expect(runAdapter(zero, { now: NOW })).rejects.toBeInstanceOf(ZeroItemsError);
    expect([checked("t1"), checked("t2")]).toEqual([OLD, OLD]);
  });

  it("a held run confirms its unchanged docs only", async () => {
    await runAdapter(scoped([doc("a", []), doc("b", [])]), { now: new Date("2026-12-15T00:00:00Z") });
    fake.current.rows("tenure").forEach((t) => { t.lastCheckedAt = OLD; });
    // doc b changes and its update is more than the guard allows (1 of 1 active record): the run is held.
    const held = scoped([doc("a", []), doc("b", [upd({ photoUrl: "https://img/2" })])]);
    held.recordCounts = async () => ({ active: 1, total: 1 });
    const r = await runAdapter(held, { now: NOW });
    expect(r.status).toBe("held");
    expect([checked("t1"), checked("t2")]).toEqual([NOW, OLD]);
  });

  it("skips a Tenure that an open proposal disputes (by matchKey or entityId)", async () => {
    const run = { id: "r0", source: "test-source", status: "held", startedAt: OLD };
    const open = (id: string, extra: Record<string, unknown>) => ({
      id, runId: "r0", source: "test-source", entityType: "tenure", op: "close", matchKey: "x", entityId: null, after: {},
      status: "NEEDS_REVIEW", failedChecks: ["overlap"], sourceUrl: "https://example.org", appliedAt: null, ...extra,
    });
    fake.current = fakePrisma({
      person: [person("p1")], tenure: [tenure("t1"), tenure("t2")], updateRun: [run as never],
      changeProposal: [open("cp1", { matchKey: "stmt:1" }), open("cp2", { entityId: "t2" })] as never,
    });
    const r = await runAdapter(scoped([doc("a", []), doc("b", [])]), { now: NOW });
    expect(r.counts.checked).toBe(0);
    expect([checked("t1"), checked("t2")]).toEqual([OLD, OLD]);
  });

  it("records each successful fetch on the Source", async () => {
    await runAdapter(scoped([doc("a", [])]), { now: new Date("2026-12-15T00:00:00Z") });
    await runAdapter(scoped([doc("a", [])]), { now: NOW });
    const [src] = fake.current.rows("source");
    expect(src).toMatchObject({ name: "test-source", url: "https://example.org", lastFetchedAt: NOW, fetchCount: 2 });
  });
});

describe("applier provenance (AC 2, 3, 7)", () => {
  const proposal = (id: string, extra: Record<string, unknown>) => ({
    id, runId: "r1", source: "wikidata-offices", entityType: "tenure", op: "create", matchKey: `stmt:${id}`, entityId: null,
    before: null, after: {}, person: null, status: "PENDING", failedChecks: [], candidates: null, sourceUrl: "https://www.wikidata.org/wiki/Q1",
    reviewedBy: null, reviewNote: null, appliedAt: null, aiGenerated: false, aiPending: false, createdAt: OLD, ...extra,
  });
  const seed = (rows: Record<string, unknown>[]) => {
    fake.current = fakePrisma({
      person: [person("p1")], tenure: [tenure("t1", { lastCheckedAt: null })],
      updateRun: [{ id: "r1", source: "wikidata-offices", status: "running", startedAt: NOW }] as never,
      source: [{ id: "src-wd", name: "wikidata-offices", url: "https://www.wikidata.org", lastFetchedAt: null, fetchCount: 0 }] as never,
      changeProposal: rows as never,
    });
  };

  it("a created or closed Tenure gets its Source and lastCheckedAt = run start; sourceUpdatedAt stays null", async () => {
    seed([
      proposal("c1", { after: { personId: "p1", positionId: "pos2", startDate: "2020-01-01" } }),
      proposal("c2", { op: "close", entityId: "t1", after: { endDate: "2025-01-01" } }),
    ]);
    const r = await applyProposals(["c1", "c2"], { status: "AUTO_APPLIED" });
    expect(r.applied).toHaveLength(2);
    for (const t of fake.current.rows("tenure")) expect(t).toMatchObject({ sourceId: "src-wd", lastCheckedAt: NOW, sourceUpdatedAt: null });
  });

  it("a late approval never moves lastCheckedAt backwards", async () => {
    seed([proposal("c2", { op: "close", entityId: "t1", after: { endDate: "2025-01-01" } })]);
    const later = new Date("2026-12-20T00:00:00Z");
    fake.current.rows("tenure")[0].lastCheckedAt = later;
    await applyProposals(["c2"], { status: "APPROVED", reviewedBy: "admin" });
    expect(fake.current.rows("tenure")[0]).toMatchObject({ endDate: new Date("2025-01-01T00:00:00Z"), lastCheckedAt: later });
  });

  it("an unregistered Source is created with its base URL, not the item URL", async () => {
    seed([proposal("c1", { source: "new-feed", after: { personId: "p1", positionId: "pos2", startDate: "2020-01-01" } })]);
    await applyProposals(["c1"], { status: "AUTO_APPLIED" });
    expect(fake.current.rows("source").find((s) => s.name === "new-feed")).toMatchObject({ url: "https://www.wikidata.org" });
  });

  it("an undo does not count as a check", async () => {
    seed([proposal("c2", { op: "close", entityId: "t1", after: { endDate: "2025-01-01" } })]);
    await applyProposals(["c2"], { status: "AUTO_APPLIED" });
    fake.current.rows("tenure")[0].lastCheckedAt = OLD;
    await undo("c2", "admin");
    expect(fake.current.rows("tenure")[0]).toMatchObject({ endDate: null, lastCheckedAt: OLD });
  });

  it("a person photo writes fieldProvenance.photo with the Commons file page and no invented licence", async () => {
    const photoUrl = "https://commons.wikimedia.org/wiki/Special:FilePath/Modi.jpg?width=400";
    seed([proposal("p", { entityType: "person", op: "update", entityId: "p1", after: { photoUrl, name: "Narendra Modi" } })]);
    await applyProposals(["p"], { status: "AUTO_APPLIED" });
    const entry = { sourceId: "src-wd", sourceUpdated: null, lastChecked: NOW.toISOString() };
    expect(fake.current.rows("person")[0].fieldProvenance).toEqual({
      name: entry, photo: { ...entry, licence: "unknown", author: null, url: "https://commons.wikimedia.org/wiki/File:Modi.jpg" },
    });
  });

  it("refuses fieldProvenance in after: only the applier sets it", async () => {
    seed([proposal("p", { entityType: "person", op: "update", entityId: "p1", after: { fieldProvenance: {} } })]);
    const r = await applyProposals(["p"], { status: "AUTO_APPLIED" });
    expect(r.failed).toEqual(["p"]);
  });

  it("writes aliases idempotently on create and update, deduped by name and language", async () => {
    const aliases = [{ name: "नरेन्द्र मोदी", lang: "hi", script: "Deva" }, { name: "Narendra  Modi", lang: "en", script: "Latn" }, { name: "narendra modi", lang: "en", script: "Latn" }];
    seed([
      proposal("u1", { entityType: "person", op: "update", entityId: "p1", after: { aliases } }),
      proposal("u2", { entityType: "person", op: "update", entityId: "p1", after: { aliases } }),
    ]);
    await applyProposals(["u1"], { status: "AUTO_APPLIED" });
    await applyProposals(["u2"], { status: "AUTO_APPLIED" });
    expect(fake.current.rows("personAlias").map((a) => [a.name, a.lang, a.script, a.sourceId])).toEqual([
      ["नरेन्द्र मोदी", "hi", "Deva", "src-wd"], ["Narendra  Modi", "en", "Latn", "src-wd"],
    ]);
    expect(fake.current.rows("person")[0]).not.toHaveProperty("aliases");
  });

  it("rejects a malformed alias", async () => {
    seed([proposal("u1", { entityType: "person", op: "update", entityId: "p1", after: { aliases: [{ name: "X", lang: "hindi", script: "Deva" }] } })]);
    expect((await applyProposals(["u1"], { status: "AUTO_APPLIED" })).failed).toEqual(["u1"]);
  });
});
