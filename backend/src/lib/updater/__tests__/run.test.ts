import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { runAdapter, ZeroItemsError } from "../run";
import { refreshSource } from "../review";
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
    second.expectsItems = false; // an empty new doc is not the layout check under test here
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

  it("closes the PENDING proposals of a failed run, so the next run re-proposes and applies them", async () => {
    const a = testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 });
    const counts = a.recordCounts;
    a.recordCounts = async () => { throw new Error("boom"); };
    await expect(runAdapter(a)).rejects.toThrow("boom");
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "FAILED", reviewNote: "run failed: boom" });
    a.recordCounts = counts;
    const r = await runAdapter(a);
    expect(r.counts).toMatchObject({ duplicates: 0, applied: 1 });
    expect(fake.current.rows("person")[0].photoUrl).toBe("https://img/1");
  });

  it("drops repeats inside one run and updates that change nothing", async () => {
    const p = { ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" };
    const r = await runAdapter(testAdapter([doc("a", [p, p]), doc("b", [{ ...p, after: { photoUrl: null }, matchKey: "k2" }])], { active: 0, total: 4 }));
    expect(r.counts).toMatchObject({ proposals: 3, duplicates: 1, unchanged: 1, applied: 1 });
  });

  it("an adapter delete and a non-object after go to review", async () => {
    const r = await runAdapter(testAdapter([doc("a", [
      { ...upd("1", "x", {}), op: "delete", entityId: "p1" },
      { ...upd("2", "y", {}), after: null as never },
    ])]));
    expect(r.counts).toMatchObject({ applied: 0, review: 2 });
    expect(fake.current.rows("changeProposal").map((p) => p.failedChecks)).toEqual([["op_not_allowed"], ["after_invalid"]]);
    expect(fake.current.rows("person")).toHaveLength(2);
  });

  it("a person close is refused, not run as an update", async () => {
    const r = await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), op: "close", entityId: "p1" }])], { active: 100, total: 100 }));
    expect(r.counts.failed).toBe(1);
    expect(fake.current.rows("changeProposal")[0].reviewNote).toMatch(/op close not supported/);
  });

  it("refuses creates that duplicate a person: rule-2 namesake, repeated hint, missing hint", async () => {
    await runAdapter(testAdapter([doc("a", [
      { entityType: "person", op: "create", matchKey: "c1", person: { system: "myneta", value: "5", name: "Narendra Modi", stateCode: "GJ" }, after: { name: "Narendra Modi" }, sourceUrl: URL },
      { entityType: "person", op: "create", matchKey: "c2", person: { system: "myneta", value: "6", name: "New One" }, after: { name: "New One" }, sourceUrl: URL },
      { entityType: "person", op: "create", matchKey: "c3", person: { system: "myneta", value: "6", name: "New One" }, after: { name: "New One", photoUrl: "https://i" }, sourceUrl: URL },
      { entityType: "person", op: "create", matchKey: "c4", after: { name: "No Hint" }, sourceUrl: URL },
    ])]));
    const rows = fake.current.rows("changeProposal");
    expect(rows.map((p) => [p.matchKey, p.status, p.failedChecks])).toEqual([
      ["c1", "NEEDS_REVIEW", ["exists"]], ["c2", "AUTO_APPLIED", []], ["c3", "NEEDS_REVIEW", ["exists"]], ["c4", "NEEDS_REVIEW", ["no_hint"]],
    ]);
    expect(rows[0].candidates).toEqual([{ personId: "p1", name: "Narendra Modi", score: 1 }]);
    expect(fake.current.rows("person")).toHaveLength(3);
  });

  it("refuses a create whose ExternalId already exists", async () => {
    fake.current.rows("externalId").push({ id: "e1", entityType: "person", entityId: "p2", system: "myneta", value: "9" });
    await runAdapter(testAdapter([doc("a", [{ ...upd("9", "Rahul Gandhi", { name: "Rahul Gandhi" }), op: "create" }])]));
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["exists"] });
  });
});

describe("zero items (Story 5.2)", () => {
  const t1 = new Date("2026-12-01T00:00:00Z"), t2 = new Date("2026-12-02T00:00:00Z"), t3 = new Date("2026-12-03T00:00:00Z");
  const itemsDoc = (key: string, total = 1) => doc(key, [upd("1", "Narendra Modi", { assets: { ...ASSETS, total } }, { stateCode: "GJ" })]);

  it("fails when a changed doc that had items parses to none: no proposals, no snapshot, data unchanged", async () => {
    await runAdapter(testAdapter([itemsDoc("a")]), { now: t1 });
    expect(fake.current.rows("sourceSnapshot")[0]).toMatchObject({ key: "a", itemCount: 1 });
    const before = structuredClone(fake.current.rows("person"));
    const err = await runAdapter(testAdapter([doc("a", [])]), { now: t2 }).catch((e) => e);
    expect(err).toBeInstanceOf(ZeroItemsError);
    expect(err).toMatchObject({ adapterId: "test-source", runId: fake.current.rows("updateRun")[1].id, docs: [{ key: "a", previousItems: 1 }] });
    expect(fake.current.rows("updateRun")[1]).toMatchObject({ status: "failed" });
    expect(fake.current.rows("changeProposal")).toHaveLength(1);
    expect(fake.current.rows("person")).toEqual(before);
    // snapshot not saved: the same empty doc is parsed and fails again
    const again = testAdapter([doc("a", [])]);
    await expect(runAdapter(again, { now: t3 })).rejects.toBeInstanceOf(ZeroItemsError);
    expect(again.parsed).toEqual(["a"]);
  });

  it("checks each doc: a new empty doc next to one with items passes; a broken doc next to a healthy one fails", async () => {
    await runAdapter(testAdapter([itemsDoc("a"), itemsDoc("b", 2)]), { now: t1 });
    await expect(runAdapter(testAdapter([itemsDoc("a"), itemsDoc("b", 2), doc("c", [])]), { now: t2 })).resolves.toMatchObject({ status: "applied" });
    const err = await runAdapter(testAdapter([itemsDoc("a", 3), doc("b", [])]), { now: t3 }).catch((e) => e);
    expect(err).toMatchObject({ name: "ZeroItemsError", docs: [{ key: "b", previousItems: 1 }] });
  });

  it("counts only valid items, and passes when hashes are unchanged or the adapter does not expect items", async () => {
    await runAdapter(testAdapter([itemsDoc("a")]), { now: t1 });
    const junk = doc("a", [{ ...upd("1", "Narendra Modi", {}), after: null as never }]);
    await expect(runAdapter(testAdapter([junk]), { now: t2 })).rejects.toBeInstanceOf(ZeroItemsError);
    await expect(runAdapter(testAdapter([itemsDoc("a")]), { now: t2 })).resolves.toMatchObject({ counts: { skipped: 1, proposals: 0 } });
    const lax = testAdapter([doc("a", [])]);
    lax.expectsItems = false;
    await expect(runAdapter(lax, { now: t3 })).resolves.toMatchObject({ status: "applied" });
    expect(fake.current.rows("sourceSnapshot")[0]).toMatchObject({ itemCount: 0 });
  });

  it("closes a run left running by a killed worker, so its proposals are proposed again", async () => {
    fake.current.rows("updateRun").push({ id: "old", source: "test-source", status: "running", startedAt: t1 });
    fake.current.rows("changeProposal").push({ id: "cp-old", runId: "old", source: "test-source", status: "PENDING", appliedAt: null,
      matchKey: "myneta:1", op: "update", after: { assets: ASSETS } } as never);
    const r = await runAdapter(testAdapter([itemsDoc("a")]), { now: t2 });
    expect(r).toMatchObject({ status: "applied", counts: { applied: 1, duplicates: 0 } });
    expect(fake.current.rows("updateRun")[0]).toMatchObject({ id: "old", status: "failed" });
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ id: "cp-old", status: "FAILED", reviewNote: "run interrupted" });
  });
});

describe("applyProposals", () => {
  it("marks a proposal that throws FAILED and still applies the rest", async () => {
    const props = ["p1", "p2", "p1"].map((id, i) => ({ ...upd(String(i), "x", { photoUrl: `https://img/${i}` }), entityId: id }));
    props[1] = { ...props[1], after: { notAField: 1 } };
    props[2] = { ...props[2], person: props[0].person }; // one person, one id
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
    expect(await applyProposals([], { status: "APPROVED" })).toEqual({ applied: [], failed: [], skipped: [] });
  });

  it("skips proposals that are applied, rejected or failed, and never re-applies", async () => {
    await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 }));
    const [p] = fake.current.rows("changeProposal");
    fake.current.rows("changeProposal").push({ ...p, id: "rej", status: "REJECTED", appliedAt: null });
    const r = await applyProposals([p.id, "rej", "missing"], { status: "APPROVED" });
    expect(r).toEqual({ applied: [], failed: [], skipped: [p.id, "rej", "missing"] });
    expect(fake.current.rows("entityEvent")).toHaveLength(1);
  });

  it("an ExternalId already mapped to another person fails the proposal instead of being kept silently", async () => {
    fake.current.rows("externalId").push({ id: "e1", entityType: "person", entityId: "p2", system: "myneta", value: "1" });
    const r = await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 }));
    expect(r.counts.failed).toBe(1);
    expect(fake.current.rows("changeProposal")[0].reviewNote).toMatch(/already maps to person p2/);
  });

  it("a hook that throws after commit does not fail the run", async () => {
    const { personApplier } = await import("../apply/person");
    const orig = personApplier.apply;
    personApplier.apply = async (tx, p, meta) => ({ ...(await orig(tx, p, meta)), afterCommit: () => { throw new Error("publish failed"); } });
    try {
      const r = await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 }));
      expect(r).toMatchObject({ status: "applied", counts: { applied: 1 } });
    } finally { personApplier.apply = orig; }
  });

  it("a transaction error is not blamed on a proposal", async () => {
    fake.current.hooks.failOn = (model, op) => { if (model === "entityEvent" && op === "create") throw Object.assign(new Error("Transaction already closed"), { code: "P2028" }); };
    await expect(runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 }))).rejects.toThrow("Transaction already closed");
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "FAILED", reviewNote: "run failed: Transaction already closed" });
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
    const recreated = fake.current.rows("person").find((p) => p.name === "New Person")!;
    expect(fake.current.rows("externalId")).toEqual([expect.objectContaining({ system: "myneta", value: "7", entityId: recreated.id })]);
  });

  it("refuses a proposal that is not applied, and a delete of a person with tenures fails", async () => {
    await runAdapter(testAdapter([doc("a", [upd("1", "Nobody", { assets: ASSETS })])]));
    await expect(undo(fake.current.rows("changeProposal")[0].id, "a")).rejects.toThrow(/NEEDS_REVIEW, not applied/);
    await runAdapter(testAdapter([doc("b", [{ entityType: "person", op: "create", matchKey: "m:8", person: { system: "m", value: "8", name: "Z" }, after: { name: "Z" }, sourceUrl: URL }])]));
    const created = fake.current.rows("changeProposal")[1];
    fake.current.rows("tenure").push({ id: "t1", personId: created.entityId as string });
    await expect(undo(created.id, "a")).rejects.toThrow(/undo of .* failed: person: not deleted, it has 1 tenures/);
    expect(fake.current.rows("changeProposal").at(-1)).toMatchObject({ status: "FAILED" });
    expect(fake.current.rows("updateRun").at(-1)).toMatchObject({ status: "failed", finishedAt: expect.any(Date) });
    fake.current.rows("tenure").length = 0;
    fake.current.rows("personRole").push({ id: "r1", personId: created.entityId as string });
    await expect(undo(created.id, "a")).rejects.toThrow(/1 roles/);
    fake.current.rows("personRole").length = 0;
    fake.current.rows("candidateRecord").push({ id: "c1", personId: created.entityId as string }); // Story 10.3
    await expect(undo(created.id, "a")).rejects.toThrow(/1 candidate records/);
  });

  it("refuses a second undo, and an undo after a newer change to the same fields", async () => {
    await runAdapter(testAdapter([doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], { active: 0, total: 100 }));
    const first = fake.current.rows("changeProposal")[0].id;
    await runAdapter(testAdapter([doc("b", [{ ...upd("1", "x", { photoUrl: "https://img/2" }), entityId: "p1" }])], { active: 0, total: 100 }));
    await expect(undo(first, "a")).rejects.toThrow(/changed since \(photoUrl\)/);
    const second = fake.current.rows("changeProposal")[1].id;
    await undo(second, "a");
    await expect(undo(second, "a")).rejects.toThrow(/already undone/);
    expect(fake.current.rows("person")[0].photoUrl).toBe("https://img/1");
  });
});

describe("row-count hold (Story 8.8)", () => {
  const photo = (n: number) => ({ ...upd(String(n), "x", { photoUrl: `https://img/${n}` }), entityId: "p1" });
  /** A doc of `n` items that proposes `props`. */
  const sized = (docs: ReturnType<typeof doc>[], sizes: Record<string, number>) => {
    const a = testAdapter(docs, { active: 0, total: 100 });
    a.countItems = (d) => sizes[d.key];
    return a;
  };
  const snap = (key: string) => fake.current.rows("sourceSnapshot").find((s) => s.key === key)!;

  it.each(["schedule", "import"] as const)("holds a %s run whose document shrank, keeps only that document's old snapshot", async (trigger) => {
    await runAdapter(sized([doc("a", []), doc("b", [])], { a: 10, b: 10 }));
    const oldHash = snap("a").contentHash;
    const docs = [doc("a", [photo(1)]), doc("b", [photo(2)])];
    const importMeta = { fileName: "f.json", size: 1, sha256: "s", url: URL, key: "a", uploadedBy: "u" };
    const a = sized(trigger === "import" ? [] : docs, { a: 7, b: 9 });
    const r = await runAdapter(a, trigger === "import" ? { docs, trigger, importMeta } : {});
    expect(r).toMatchObject({ status: "held", heldReason: "rows 7 < 80% of 10 (a)", counts: { applied: 0, review: 2 } });
    expect(fake.current.rows("changeProposal").every((p) => p.status === "NEEDS_REVIEW")).toBe(true);
    expect(fake.current.rows("updateRun")[1]).toMatchObject({ trigger, shrunk: [{ key: "a", items: 7, prevItems: 10 }], ...(trigger === "import" ? { importMeta } : {}) });
    expect(snap("a")).toMatchObject({ itemCount: 10, contentHash: oldHash });
    expect(snap("b")).toMatchObject({ itemCount: 9 });
    const again = await runAdapter(sized(docs, { a: 7, b: 9 }));
    expect(again).toMatchObject({ status: "held", counts: { skipped: 1, duplicates: 1 } });
  });

  it("still guards the row count after a person approval refreshed the source", async () => {
    await runAdapter(sized([doc("a", [])], { a: 10 }));
    await refreshSource("test-source");
    expect(await runAdapter(sized([doc("a", [])], { a: 3 }))).toMatchObject({ status: "held", heldReason: "rows 3 < 80% of 10 (a)" });
    await expect(runAdapter(sized([doc("a", [])], { a: 0 }))).rejects.toBeInstanceOf(ZeroItemsError);
  });

  it("holds a run with no proposals at all", async () => {
    await runAdapter(sized([doc("a", [])], { a: 10 }));
    const r = await runAdapter(sized([{ ...doc("a", []), body: "[ ]" }], { a: 7 }));
    expect(r).toMatchObject({ status: "held", counts: { proposals: 0, review: 0 } });
    expect(fake.current.rows("updateRun")[1]).toMatchObject({ status: "held", heldReason: "rows 7 < 80% of 10 (a)" });
  });

  it("joins both reasons when the run guard fires too", async () => {
    await runAdapter(sized([doc("a", [])], { a: 10 }));
    const a = sized([doc("a", [photo(1)])], { a: 7 });
    a.recordCounts = async () => ({ active: 0, total: 1 });
    expect((await runAdapter(a)).heldReason).toBe("update 1 > 25% of 1; rows 7 < 80% of 10 (a)");
  });
});

describe("imported documents (Story 8.8)", () => {
  it("runs the given docs instead of fetching, and records the import on the run and the Source", async () => {
    const a = testAdapter([]);
    a.fetch = async () => { throw new Error("must not fetch"); };
    const importMeta = { fileName: "f.json", size: 9, sha256: "abc", url: URL, key: "a", uploadedBy: "admin-1" };
    const now = new Date("2026-12-17T00:00:00Z");
    const r = await runAdapter(a, { now, docs: [doc("a", [{ ...upd("1", "x", { photoUrl: "https://img/1" }), entityId: "p1" }])], trigger: "import", importMeta });
    expect(r).toMatchObject({ status: "applied", counts: { applied: 1 } });
    expect(fake.current.rows("updateRun")[0]).toMatchObject({ trigger: "import", importMeta });
    expect(fake.current.rows("sourceSnapshot")[0]).toMatchObject({ key: "a", itemCount: 1 });
    expect(fake.current.rows("source")[0]).toMatchObject({ name: "test-source", lastFetchedAt: now, fetchCount: 1 });
  });

  it("hashes the bytes of a binary document, so two files are not taken for the same one", async () => {
    const bin = (b: number) => ({ key: "a", url: URL, body: "", bytes: new Uint8Array([b]), contentType: "application/pdf" });
    const a = testAdapter([]);
    a.parse = async (d) => { a.parsed.push(d.key); return []; };
    a.expectsItems = false;
    await runAdapter(a, { docs: [bin(1)] });
    await runAdapter(a, { docs: [bin(1)] });
    expect(a.parsed).toHaveLength(1);
    await runAdapter(a, { docs: [bin(2)] });
    expect(a.parsed).toHaveLength(2);
  });
});

describe("changes a human turned down (Story 8.10 review)", () => {
  const make = (after: Record<string, unknown> = { name: "New Person" }): Proposal =>
    ({ entityType: "person", op: "create", matchKey: "myneta:9", person: { system: "myneta", value: "9", name: "New Person" }, after, sourceUrl: URL });
  /** Parsed again although unchanged, as after an approval. */
  const run = async (p = make()) => { await refreshSource("test-source"); return runAdapter(testAdapter([doc("a", [p])])); };
  const people = () => fake.current.rows("person").length;

  it("an undone create does not come back with the same data, only with different data", async () => {
    await run();
    expect(people()).toBe(3);
    await undo(fake.current.rows("changeProposal")[0].id, "kush");
    expect((await run()).counts).toMatchObject({ applied: 0, duplicates: 1 });
    expect(people()).toBe(2);
    expect((await run(make({ name: "New Person", stateCode: "RJ" }))).counts.applied).toBe(1);
  });

  it("a rejected change stays rejected", async () => {
    fake.current.rows("changeProposal").push({ ...make(), id: "r1", source: "test-source", status: "REJECTED", appliedAt: null, reviewNote: null, createdAt: new Date(0) } as never);
    expect((await run()).counts).toMatchObject({ applied: 0, duplicates: 1 });
  });

  it("only the last decision counts: a value applied again later is not blocked by an old rejection", async () => {
    const set = (photoUrl: string) => ({ ...upd("1", "x", { photoUrl }), entityId: "p1" });
    const old = { ...set("https://img/1"), source: "test-source", appliedAt: null, reviewNote: null };
    fake.current.rows("changeProposal").push(
      { ...old, id: "r1", status: "REJECTED", createdAt: new Date(0) } as never, { ...old, ...set("https://img/2"), id: "r2", status: "APPROVED", createdAt: new Date(1) } as never);
    const r = await runAdapter(testAdapter([doc("a", [set("https://img/1")])], { active: 0, total: 100 }));
    expect(r.counts.applied).toBe(1);
  });
});
