import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { runAdapter } from "../run";
import { applyProposals } from "../apply/apply";
import { undo } from "../apply/undo";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal } from "../types";

const URL = "https://example.org/x";
const ASSETS = { total: 950000, affidavitYear: 2024, sourceUrl: null, fetchedAt: "2026-12-01" };
const person = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null, ...extra });
const upd = (value: string, name: string, after: Record<string, unknown>, extra: Partial<Proposal["person"]> = {}): Proposal =>
  ({ entityType: "person", op: "update", matchKey: `myneta:${value}`, person: { system: "myneta", value, name, ...extra }, after, sourceUrl: URL });

beforeEach(() => {
  fake.current = fakePrisma({ person: [person("p1", "Narendra Modi", { stateCode: "GJ" }), person("p2", "Rahul Gandhi")] });
});

describe("runAdapter", () => {
  it("applies a clean run with provenance and event, and saves the ExternalId of a rule-2 match", async () => {
    const r = await runAdapter(testAdapter([doc("a", [upd("1", "Shri Narendra Modi", { assets: ASSETS }, { stateCode: "GJ" })])]));
    expect(r).toMatchObject({ status: "applied", counts: { docs: 1, skipped: 0, proposals: 1, applied: 1, review: 0, failed: 0 } });
    expect(fake.current.rows("person")[0].assets).toEqual(ASSETS);
    const [p] = fake.current.rows("changeProposal");
    expect(p).toMatchObject({ status: "AUTO_APPLIED", entityId: "p1", before: expect.objectContaining({ assets: null }) });
    expect(fake.current.rows("externalId")).toEqual([expect.objectContaining({ system: "myneta", value: "1", entityId: "p1", entityType: "person" })]);
    expect(fake.current.rows("dataProvenance")[0]).toMatchObject({ entityType: "person", entityId: "p1", verificationStatus: "VERIFIED", rawData: { sourceUrl: URL, proposalId: p.id } });
    expect(fake.current.rows("entityEvent")[0]).toMatchObject({ eventType: "updater.update", payload: { before: expect.objectContaining({ assets: null }), after: { assets: ASSETS } } });
    expect(fake.current.rows("updateRun")[0]).toMatchObject({ status: "applied", finishedAt: expect.any(Date) });
  });

  it("skips documents whose hash is unchanged, and parses changed ones", async () => {
    const a = doc("a", [upd("1", "Narendra Modi", { assets: ASSETS }, { stateCode: "GJ" })]);
    await runAdapter(testAdapter([a]));
    const second = testAdapter([a, doc("b", [])]);
    const r = await runAdapter(second);
    expect(second.parsed).toEqual(["b"]);
    expect(r.counts).toMatchObject({ docs: 2, skipped: 1, proposals: 0 });
    const third = testAdapter([doc("a", [upd("1", "Narendra Modi", { assets: { ...ASSETS, total: 1 } })])]);
    await runAdapter(third);
    expect(third.parsed).toEqual(["a"]);
  });

  it("does not save snapshots when the run throws, so the doc is parsed again", async () => {
    const a = testAdapter([doc("a", [])]);
    a.recordCounts = async () => { throw new Error("boom"); };
    a.parse = async () => [upd("1", "Narendra Modi", { assets: ASSETS }, { stateCode: "GJ" })];
    await expect(runAdapter(a)).rejects.toThrow("boom");
    expect(fake.current.rows("sourceSnapshot")).toEqual([]);
    expect(fake.current.rows("updateRun")[0].status).toBe("failed");
  });

  it("matches by ExternalId first (rule 1)", async () => {
    fake.current.rows("externalId").push({ id: "e1", entityType: "person", entityId: "p2", system: "myneta", value: "9" });
    const r = await runAdapter(testAdapter([doc("a", [upd("9", "R. Gandhi", { assets: ASSETS })])]));
    expect(r.counts.applied).toBe(1);
    expect(fake.current.rows("person")[1].assets).toEqual(ASSETS);
  });

  it("sends an unmatched person to review with 3 candidates, and a failed rule to review", async () => {
    fake.current.rows("person").push(person("p3", "Narendra Singh"));
    const r = await runAdapter(testAdapter([doc("a", [
      upd("1", "Narendra Modi", { assets: ASSETS }),
      upd("2", "Rahul Gandhi", { assets: { total: -5 } }, { system: "myneta" }),
    ])]));
    expect(r.counts).toMatchObject({ applied: 0, review: 2 });
    const [a, b] = fake.current.rows("changeProposal");
    expect(a).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["unmatched"], entityId: null });
    expect((a.candidates as { personId: string }[]).map((c) => c.personId)).toEqual(["p1", "p3", "p2"]);
    expect(b).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["assets_invalid", "unmatched"] });
    expect(fake.current.rows("person")[0].assets).toBeNull();
  });

  it("holds the whole run when updates exceed 25% of the source's records", async () => {
    const props = [1, 2].map((i) => ({ ...upd(String(i), "x", { photoUrl: `https://img/${i}` }), entityId: i === 1 ? "p1" : "p2" }));
    const r = await runAdapter(testAdapter([doc("a", props)], { active: 4, total: 4 }));
    expect(r).toMatchObject({ status: "held", heldReason: "update 2 > 25% of 4", counts: { applied: 0, review: 2 } });
    expect(fake.current.rows("changeProposal").every((p) => p.status === "NEEDS_REVIEW")).toBe(true);
    expect(fake.current.rows("person")[0].photoUrl).toBeNull();
  });

  it("does not recreate a proposal identical to an open one", async () => {
    const p = upd("1", "Narendra Modi", { assets: ASSETS });
    await runAdapter(testAdapter([doc("a", [p])]));
    const r = await runAdapter(testAdapter([doc("b", [p])]));
    expect(r.counts).toMatchObject({ proposals: 1, duplicates: 1 });
    expect(fake.current.rows("changeProposal")).toHaveLength(1);
  });

  it("refuses a create whose ExternalId already exists", async () => {
    fake.current.rows("externalId").push({ id: "e1", entityType: "person", entityId: "p2", system: "myneta", value: "9" });
    await runAdapter(testAdapter([doc("a", [{ ...upd("9", "Rahul Gandhi", { name: "Rahul Gandhi" }), op: "create" }])]));
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["exists"] });
  });
});

describe("applyProposals", () => {
  it("marks a proposal that throws FAILED and still applies the rest", async () => {
    const props = ["p1", "p2", "p1"].map((id, i) => ({ ...upd(String(i), "x", { photoUrl: `https://img/${i}` }), entityId: id }));
    props[1] = { ...props[1], after: { notAField: 1 } };
    const r = await runAdapter(testAdapter([doc("a", props)], { active: 0, total: 100 }));
    expect(r.counts).toMatchObject({ applied: 2, failed: 1, review: 0 });
    const rows = fake.current.rows("changeProposal");
    expect(rows.map((p) => p.status)).toEqual(["AUTO_APPLIED", "FAILED", "AUTO_APPLIED"]);
    expect(rows[1].reviewNote).toMatch(/notAField/);
    expect(fake.current.rows("person")[0].photoUrl).toBe("https://img/2");
    expect(fake.current.rows("dataProvenance")).toHaveLength(2);
    expect(fake.current.rows("entityEvent")).toHaveLength(2);
  });

  it("rolls back the writes of the attempt that failed", async () => {
    let calls = 0;
    fake.current.hooks.failOn = (model, op) => { if (model === "entityEvent" && op === "create" && ++calls === 2) throw new Error("event write failed"); };
    const props = ["p1", "p2"].map((id, i) => ({ ...upd(String(i), "x", { photoUrl: `https://img/${i}` }), entityId: id }));
    const r = await runAdapter(testAdapter([doc("a", props)], { active: 0, total: 100 }));
    expect(r.counts).toMatchObject({ applied: 1, failed: 1 });
    expect(fake.current.rows("person").map((p) => p.photoUrl)).toEqual(["https://img/0", null]);
    expect(fake.current.rows("entityEvent")).toHaveLength(1);
  });

  it("returns nothing for no ids", async () => {
    expect(await applyProposals([], { status: "APPROVED" })).toEqual({ applied: [], failed: [] });
  });
});

describe("undo", () => {
  it("restores the previous values through a new APPROVED proposal, and undo of undo re-applies", async () => {
    await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { assets: ASSETS }), entityId: "p1" }])], { active: 0, total: 100 }));
    const first = fake.current.rows("changeProposal")[0].id;
    const u = await undo(first, "admin-1");
    expect(fake.current.rows("person")[0].assets).toBeNull();
    expect(fake.current.rows("changeProposal").find((p) => p.id === u)).toMatchObject({
      op: "update", status: "APPROVED", reviewedBy: "admin-1", reviewNote: `undo of ${first}`, after: { assets: null },
    });
    expect(fake.current.rows("entityEvent")).toHaveLength(2);
    await undo(u, "admin-1");
    expect(fake.current.rows("person")[0].assets).toEqual(ASSETS);
  });

  it("undo of a create deletes the row and its ExternalId; undo of that re-creates it", async () => {
    await runAdapter(testAdapter([doc("a", [{ entityType: "person", op: "create", matchKey: "myneta:7", person: { system: "myneta", value: "7", name: "New Person" }, after: { name: "New Person", dateOfBirth: "1970-01-02" }, sourceUrl: URL }])]));
    const created = fake.current.rows("changeProposal")[0];
    expect(fake.current.rows("person")).toHaveLength(3);
    expect(fake.current.rows("externalId")).toHaveLength(1);
    const u = await undo(created.id, "admin-1");
    expect(fake.current.rows("person")).toHaveLength(2);
    expect(fake.current.rows("externalId")).toHaveLength(0);
    await undo(u, "admin-1");
    expect(fake.current.rows("person").map((p) => p.name)).toContain("New Person");
  });

  it("refuses a proposal that is not applied, and a delete of a person with tenures fails", async () => {
    await runAdapter(testAdapter([doc("a", [upd("1", "Nobody", { assets: ASSETS })])]));
    await expect(undo(fake.current.rows("changeProposal")[0].id, "a")).rejects.toThrow(/NEEDS_REVIEW, not applied/);
    await runAdapter(testAdapter([doc("b", [{ entityType: "person", op: "create", matchKey: "m:8", after: { name: "Z" }, sourceUrl: URL }])]));
    const created = fake.current.rows("changeProposal")[1];
    fake.current.rows("tenure").push({ id: "t1", personId: created.entityId as string });
    await expect(undo(created.id, "a")).rejects.toThrow(/undo of/);
    expect(fake.current.rows("changeProposal").at(-1)).toMatchObject({ status: "FAILED", reviewNote: expect.stringMatching(/1 tenures/) });
  });
});
