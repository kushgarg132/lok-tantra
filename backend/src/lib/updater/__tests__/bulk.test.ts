import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { approveBatch, undoBatch } from "../bulk";
import { approve, pickCandidate, reject, undoProposal, HELD_RULE } from "../review";
import { ReviewConflict, ReviewNotFound, ReviewRejected } from "../review-errors";
import { drawSpotCheck, spotChecks } from "../spot-check";

const SRC = "test-source", NOW = new Date("2026-12-17T00:00:00Z");
type P = Record<string, unknown>;
const create = (id: string, o: P = {}): P => ({
  id, runId: "run-h", source: SRC, entityType: "person", op: "create", matchKey: `k:${id}`, entityId: null, before: null, after: { name: `Person ${id}` },
  status: "NEEDS_REVIEW", failedChecks: [], candidates: null, person: { system: "it", value: id, name: `Person ${id}` }, reviewGroup: "IN-RJ", batchId: null,
  aiGenerated: false, aiPending: false, sourceUrl: "https://example.org/x", reviewedBy: null, reviewNote: null, createdAt: NOW, appliedAt: null, ...o,
});
const rows = (n: string) => fake.current.rows(n);
const prop = (id: string) => rows("changeProposal").find((r) => r.id === id)!;
const runStatus = () => rows("updateRun").find((r) => r.id === "run-h")!.status;
const G = { runId: "run-h", entityType: "person", op: "create", reviewGroup: "IN-RJ" };

/** 25 people of Rajasthan, plus rows that are not of the group. */
function seed(n = 25, others: P[] = [create("bihar", { reviewGroup: "IN-BR" }), create("dup", { failedChecks: ["possible_duplicate"] }),
  create("otherRun", { runId: "run-x" }), create("otherOp", { op: "update", entityId: "existing", after: { photoUrl: "https://img/1" } }),
  create("otherType", { entityType: "tenure" }), create("refused", { status: "REJECTED" })]) {
  fake.current = fakePrisma({
    updateRun: [{ id: "run-h", source: SRC, status: "held", heldReason: "x", shrunk: null, startedAt: NOW, finishedAt: NOW }],
    changeProposal: [...Array.from({ length: n }, (_, i) => create(`p${i}`)), ...others],
    sourceSnapshot: [{ id: "s", source: SRC, key: "a", url: "u", contentHash: "h", itemCount: 27, fetchedAt: NOW }],
    alertEvent: [{ id: "al", rule: HELD_RULE, context: { adapterId: SRC }, resolvedAt: null, createdAt: NOW }],
    person: [{ id: "existing", name: "Existing" }],
  } as never);
}
const draw = async () => {
  const { batchId } = await drawSpotCheck(G, "kush");
  return { batchId, sample: rows("reviewBatch").find((b) => b.id === batchId)!.sampleIds as string[] };
};
const state = async () => (await spotChecks(rows("reviewBatch") as never))[0].state;
const passed = async () => { const d = await draw(); for (const id of d.sample) await approve(id, "kush"); return d; };

beforeEach(() => seed());

describe("drawSpotCheck", () => {
  it("draws 10 different proposals of the group only, all when there are fewer", async () => {
    const { sample } = await draw();
    expect(new Set(sample).size).toBe(10);
    expect(sample.every((id) => /^p\d+$/.test(id))).toBe(true);
    seed(4);
    expect((await draw()).sample.sort()).toEqual(["p0", "p1", "p2", "p3"]);
  });

  it("is random: 30 draws do not all start with the same row, and reach every row", async () => {
    const seen = new Set<string>(), first = new Set<string>();
    for (let i = 0; i < 30; i++) { seed(12); const { sample } = await draw(); sample.forEach((s) => seen.add(s)); first.add(sample[0]); }
    expect(seen.size).toBe(12);
    expect(first.size).toBeGreaterThan(1);
  });

  it("refuses a run that is not held, an unknown run and an empty group", async () => {
    await expect(drawSpotCheck({ ...G, runId: "nope" }, "kush")).rejects.toBeInstanceOf(ReviewNotFound);
    await expect(drawSpotCheck({ ...G, reviewGroup: "IN-KL" }, "kush")).rejects.toBeInstanceOf(ReviewNotFound);
    rows("updateRun")[0].status = "applied";
    await expect(draw()).rejects.toBeInstanceOf(ReviewConflict);
  });

  it("maps the unique key to a conflict: a group is drawn once", async () => {
    fake.current.hooks.failOn = (m, op) => { if (m === "reviewBatch" && op === "create") throw Object.assign(new Error("unique"), { code: "P2002" }); };
    await expect(draw()).rejects.toThrow("already drawn");
  });
});

describe("approveBatch", () => {
  it("waits for every sampled item, then applies only the rest of the group", async () => {
    const { batchId, sample } = await draw();
    for (const id of sample.slice(1)) await approve(id, "kush");
    await expect(approveBatch(batchId, "kush")).rejects.toThrow("1 of 10 spot-check items are still open");
    expect(rows("person")).toHaveLength(10);
    await approve(sample[0], "kush");
    expect(await approveBatch(batchId, "kush")).toEqual({ applied: 15, failed: 0, total: 15 });
    expect(rows("person")).toHaveLength(26);
    const bulk = rows("changeProposal").filter((p) => p.batchId === batchId);
    expect(bulk).toHaveLength(15);
    expect(bulk.every((p) => p.status === "APPROVED" && p.reviewedBy === "kush" && !sample.includes(p.id))).toBe(true);
    for (const id of ["bihar", "dup", "otherRun", "otherOp", "otherType"]) expect(prop(id)).toMatchObject({ status: "NEEDS_REVIEW", batchId: null });
    expect(prop("refused")).toMatchObject({ status: "REJECTED", batchId: null });
    expect(rows("reviewBatch")[0]).toMatchObject({ approvedBy: "kush", approvedAt: expect.any(Date) });
    expect(runStatus()).toBe("held"); // Bihar still waits
    expect(rows("sourceSnapshot")[0]).toMatchObject({ contentHash: "", itemCount: 27 });
  });

  it("closes the run and its alert after the last group", async () => {
    seed(12, []);
    const { batchId } = await passed();
    await approveBatch(batchId, "kush");
    expect(runStatus()).toBe("applied");
    expect(rows("alertEvent")[0].resolvedAt).toEqual(expect.any(Date));
    await expect(approveBatch(batchId, "kush")).rejects.toBeInstanceOf(ReviewConflict);
  });

  it.each<[string, (id: string) => Promise<unknown>]>([
    ["a rejection", (id) => reject(id, "kush")],
    ["an edit", (id) => approve(id, "kush", { name: "Corrected" })],
    ["a match to another person", (id) => pickCandidate(id, "existing", "kush")],
    ["an undone approval", async (id) => { await approve(id, "kush"); await undoProposal(id, "kush"); }],
  ])("%s in the sample blocks it", async (_n, act) => {
    const { batchId, sample } = await draw();
    await act(sample[0]);
    expect(await state()).toBe("blocked");
    for (const id of sample.slice(1)) await approve(id, "kush");
    await expect(approveBatch(batchId, "kush")).rejects.toBeInstanceOf(ReviewRejected);
    expect(rows("changeProposal").filter((p) => p.batchId)).toHaveLength(0);
  });

  it("a reviewer's note does not block it", async () => {
    const { sample } = await draw();
    for (const id of sample) await approve(id, "kush", {}, "edited: looks fine");
    expect(await state()).toBe("passed");
  });

  it("sends a refused proposal to the review list with its reason and applies the others", async () => {
    const { batchId, sample } = await passed();
    const bad = rows("changeProposal").find((p) => /^p\d+$/.test(p.id) && !sample.includes(p.id))!;
    bad.after = {}; // a person create without a name
    expect(await approveBatch(batchId, "kush")).toEqual({ applied: 14, failed: 1, total: 14 });
    expect(prop(bad.id)).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["apply_failed"], batchId: null, reviewNote: expect.stringMatching(/name/) });
  });

  it("can be repeated after an interruption and takes up the rest", async () => {
    seed(215, []);
    const { batchId } = await passed(); // 205 left: two transactions
    let claims = 0;
    fake.current.hooks.failOn = (m, op, a) => {
      if (m === "changeProposal" && op === "updateMany" && (a as { data: P }).data.appliedAt && ++claims === 202) throw Object.assign(new Error("tx timeout"), { code: "P2028" });
    };
    await expect(approveBatch(batchId, "kush")).rejects.toThrow("tx timeout");
    expect(rows("changeProposal").filter((p) => p.batchId)).toHaveLength(200);
    fake.current.hooks.failOn = () => {};
    expect(await approveBatch(batchId, "kush")).toEqual({ applied: 5, failed: 0, total: 205 });
    expect(rows("changeProposal").filter((p) => p.batchId)).toHaveLength(205);
  });
});

describe("a person stored by another import meanwhile (Story 8.13 review)", () => {
  const stored = (id: string) => rows("person").push({ id: `other-${id}`, name: `Person ${id}`, dateOfBirth: null, stateCode: null, constituency: null } as never);

  it("is flagged before the draw, so the sample never holds it", async () => {
    stored("p3");
    const { sample } = await draw();
    expect(sample).not.toContain("p3");
    expect(prop("p3")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"], candidates: [{ personId: "other-p3", name: "Person p3", score: 1 }] });
  });

  it("is left out of the bulk approval; a human who saw the flag can still say it is a new person", async () => {
    const { batchId, sample } = await passed();
    const id = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10", "p11"].find((x) => !sample.includes(x))!;
    stored(id);
    expect(await approveBatch(batchId, "kush")).toMatchObject({ applied: 14, failed: 1 });
    expect(prop(id)).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"], batchId: null });
    await approve(id, "kush");
    expect(prop(id).status).toBe("APPROVED");
  });

  it("a single approval is refused once, with the reason", async () => {
    stored("p3");
    await expect(approve("p3", "kush")).rejects.toThrow("may be a person already stored: Person p3");
    await approve("p3", "kush");
    expect(rows("person").filter((p) => p.name === "Person p3")).toHaveLength(2);
  });

  it("a tenure whose person still waits is checked again later, not left as a failure", async () => {
    const t = (i: number) => create(`t${i}`, { entityType: "tenure", person: null, after: { label: "x", personRef: { system: "it", value: `none${i}` }, positionId: "pos", startDate: "2020-01-01", endDate: null } });
    seed(0, Array.from({ length: 11 }, (_, i) => t(i)));
    const { batchId } = await drawSpotCheck({ ...G, entityType: "tenure" }, "kush");
    const sample = rows("reviewBatch")[0].sampleIds as string[];
    for (const id of sample) Object.assign(prop(id), { status: "APPROVED", appliedAt: NOW });
    expect(await approveBatch(batchId, "kush")).toMatchObject({ failed: 1 });
    expect(rows("changeProposal").find((p) => !sample.includes(p.id))).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["person_pending"] });
  });

  it("Story 9.4: a portfolio whose Tenure is not there yet is checked again later (tenure_pending), not apply_failed", async () => {
    const pf = (i: number) => create(`f${i}`, { entityType: "portfolio", person: null, after: { label: "x", personRef: { system: "it", value: `none${i}` }, positionId: "pos", ministry: "Minister of Coal", startDate: "2020-01-01", startDateApproximate: false } });
    seed(0, Array.from({ length: 11 }, (_, i) => pf(i)));
    const { batchId } = await drawSpotCheck({ ...G, entityType: "portfolio" }, "kush");
    const sample = rows("reviewBatch")[0].sampleIds as string[];
    for (const id of sample) Object.assign(prop(id), { status: "APPROVED", appliedAt: NOW });
    expect(await approveBatch(batchId, "kush")).toMatchObject({ failed: 1 });
    expect(rows("changeProposal").find((p) => !sample.includes(p.id))).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["tenure_pending"] });
  });
});

describe("undoBatch", () => {
  const applied = async () => { const d = await passed(); await approveBatch(d.batchId, "kush"); return d; };

  it("undoes the bulk-approved changes in one run, not the sampled ones", async () => {
    const { batchId } = await applied();
    const runs = rows("updateRun").length;
    expect(await undoBatch(batchId, "kush")).toEqual({ undone: 15, failed: 0, reasons: [] });
    expect(rows("person")).toHaveLength(11); // "existing" and the 10 sampled
    expect(rows("updateRun")).toHaveLength(runs + 1);
    expect(rows("updateRun").at(-1)).toMatchObject({ status: "applied", finishedAt: expect.any(Date) });
    await expect(undoBatch(batchId, "kush")).rejects.toBeInstanceOf(ReviewConflict);
  });

  it("lists what it cannot undo, keeps it in the batch, and skips one undone before", async () => {
    const { batchId } = await applied();
    const [a, b] = rows("changeProposal").filter((p) => p.batchId === batchId);
    rows("person").find((p) => p.id === a.entityId)!.name = "Changed since";
    await undoProposal(b.id, "kush");
    expect(await undoBatch(batchId, "kush")).toEqual({ undone: 13, failed: 1, reasons: [{ id: a.id, matchKey: a.matchKey, reason: expect.stringMatching(/changed since/) }] });
    expect(rows("changeProposal").filter((p) => p.batchId === batchId).map((p) => p.id)).toEqual([a.id]);
  });
  it("refuses while a run or another undo of the source is in progress", async () => {
    const { batchId } = await applied();
    rows("updateRun").push({ id: "now", source: SRC, status: "running" });
    await expect(undoBatch(batchId, "kush")).rejects.toThrow("in progress");
    expect(rows("person")).toHaveLength(26);
  });

  it("an unexpected error stops it, and the run is marked failed", async () => {
    const { batchId } = await applied();
    fake.current.hooks.failOn = (m, op) => { if (m === "changeProposal" && op === "create") throw Object.assign(new TypeError("db gone"), {}); };
    await expect(undoBatch(batchId, "kush")).rejects.toThrow("db gone");
    expect(rows("updateRun").at(-1)!.status).toBe("failed");
  });

  it("a change whose undo was cut short leaves the batch on the next try", async () => {
    const { batchId } = await applied();
    const a = rows("changeProposal").find((p) => p.batchId === batchId)!;
    await undoProposal(a.id, "kush");
    a.batchId = batchId; // killed before this was cleared
    expect(await undoBatch(batchId, "kush")).toMatchObject({ undone: 14, failed: 1 });
    expect(rows("changeProposal").filter((p) => p.batchId === batchId)).toEqual([]);
  });
});

describe("interruptions and re-matches", () => {
  it("a refusal cut short returns to review when the approval is repeated", async () => {
    const { batchId, sample } = await passed();
    const bad = rows("changeProposal").find((p) => /^p\d+$/.test(p.id) && !sample.includes(p.id))!;
    Object.assign(bad, { status: "FAILED", batchId });
    expect(await approveBatch(batchId, "kush")).toEqual({ applied: 14, failed: 0, total: 14 });
    expect(prop(bad.id)).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["apply_failed"], batchId: null });
  });

  it("an update matched to another person fails the spot-check", async () => {
    seed(0, [create("u1", { op: "update", after: { photoUrl: "https://img/1" }, entityId: "existing" })]);
    await drawSpotCheck({ ...G, op: "update" }, "kush");
    await pickCandidate("u1", "existing", "kush");
    expect(await state()).toBe("blocked");
  });
});
