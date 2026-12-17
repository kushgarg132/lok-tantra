import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { approve, approveRun, openReviewCount, pickCandidate, raiseReviewAlerts, refreshSource, reject, rejectRun, undoProposal, HELD_RULE, STALE_RULE } from "../review";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected } from "../review-errors";

const SRC = "wikidata-offices";
const URL = "https://www.wikidata.org/wiki/Q1";
const NOW = new Date("2026-12-16T12:00:00Z");
const person = (id: string, name: string) => ({ id, name, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null });
const ext = (entityType: string, entityId: string, system: string, value: string) => ({ id: `x-${value}`, entityType, entityId, system, value });
const run = (id: string, status = "applied") => ({ id, source: SRC, status, heldReason: status === "held" ? "close 5 > max(3, 10% of 9)" : null, startedAt: NOW, finishedAt: NOW });
type P = Record<string, unknown>;
const proposal = (id: string, o: P = {}): P => ({
  id, runId: "run-1", source: SRC, entityType: "tenure", op: "create", matchKey: `stmt:${id}`, entityId: null, before: null,
  after: { personQid: "Q10", positionId: "pos-1", startDate: "2020-01-01", endDate: null, startDateApproximate: false, statementId: `S-${id}` },
  status: "NEEDS_REVIEW", failedChecks: ["overlap"], candidates: null, person: null, aiGenerated: false, aiPending: false,
  sourceUrl: URL, reviewedBy: null, reviewNote: null, createdAt: NOW, appliedAt: null, ...o,
});
const tenureRow = (id: string, start: string, end: string | null = null) =>
  ({ id, personId: "p1", positionId: "pos-1", startDate: new Date(`${start}T00:00:00Z`), endDate: end ? new Date(`${end}T00:00:00Z`) : null, startDateApproximate: false, mechanism: null });

function seed(extra: Record<string, P[]> = {}) {
  fake.current = fakePrisma({
    person: [person("p1", "Droupadi Murmu"), person("p2", "Ram Nath Kovind")],
    externalId: [ext("person", "p1", "wikidata", "Q10")],
    updateRun: [run("run-1")],
    ...extra,
  } as never);
}
const rows = (n: string) => fake.current.rows(n);
const prop = (id: string) => rows("changeProposal").find((r) => r.id === id)!;

beforeEach(() => seed());

describe("approve", () => {
  it("applies a held tenure create as APPROVED, with provenance", async () => {
    seed({ changeProposal: [proposal("c1")] });
    await approve("c1", "admin-1");
    expect(prop("c1")).toMatchObject({ status: "APPROVED", reviewedBy: "admin-1", entityId: expect.any(String), appliedAt: expect.any(Date) });
    expect(rows("tenure")).toEqual([expect.objectContaining({ personId: "p1", positionId: "pos-1", endDate: null })]);
    expect(rows("dataProvenance")).toHaveLength(1);
  });

  it("returns a proposal that cannot apply to the queue with the reason", async () => {
    seed({ changeProposal: [proposal("c1", { failedChecks: ["no_start"], after: { personQid: "Q10", positionId: "pos-1", startDate: null, endDate: null, statementId: "S" } })] });
    const err = await approve("c1", "admin-1").catch((e) => e);
    expect(err).toBeInstanceOf(ReviewRejected);
    expect(err.message).toMatch(/startDate/);
    expect(prop("c1")).toMatchObject({ status: "NEEDS_REVIEW", appliedAt: null, reviewNote: expect.stringMatching(/startDate/) });
    expect(rows("tenure")).toEqual([]);
  });

  it("refuses an item that is no longer in review, and an unknown id", async () => {
    seed({ changeProposal: [proposal("c1", { status: "REJECTED" })] });
    await expect(approve("c1", "admin-1")).rejects.toBeInstanceOf(ReviewConflict);
    await expect(approve("nope", "admin-1")).rejects.toBeInstanceOf(ReviewNotFound);
  });
});

describe("edit then approve", () => {
  const noStart = () => proposal("c1", { failedChecks: ["no_start"], after: { personQid: "Q10", positionId: "pos-1", startDate: null, endDate: null, startDateApproximate: false, statementId: "S" } });

  it("writes the edited fields, applies them and keeps the original in the note", async () => {
    seed({ changeProposal: [noStart()] });
    const r = await approve("c1", "admin-1", { startDate: "1999-04-01", startDateApproximate: true }, "date from the gazette");
    expect(r.edited).toEqual({ startDate: null, startDateApproximate: false });
    expect(prop("c1")).toMatchObject({
      status: "APPROVED", after: expect.objectContaining({ startDate: "1999-04-01", startDateApproximate: true }),
      reviewNote: 'edited: {"startDate":null,"startDateApproximate":false} | note: date from the gazette',
    });
    expect(rows("tenure")[0]).toMatchObject({ startDate: new Date("1999-04-01T00:00:00Z"), startDateApproximate: true });
  });

  it("refuses locked, unknown and inherited keys, and type changes", async () => {
    seed({ changeProposal: [noStart()] });
    await expect(approve("c1", "admin-1", { personQid: "Q99" })).rejects.toBeInstanceOf(ReviewInvalid);
    await expect(approve("c1", "admin-1", { mechanism: "elected" })).rejects.toBeInstanceOf(ReviewInvalid);
    await expect(approve("c1", "admin-1", { constructor: "x" })).rejects.toBeInstanceOf(ReviewInvalid);
    await expect(approve("c1", "admin-1", { startDateApproximate: "true" })).rejects.toBeInstanceOf(ReviewInvalid);
    expect(prop("c1")).toMatchObject({ status: "NEEDS_REVIEW", after: expect.objectContaining({ personQid: "Q10" }) });
  });

  it("puts the original values back when the apply throws", async () => {
    seed({ changeProposal: [noStart()] });
    fake.current.hooks.failOn = (model, op) => { if (model === "tenure" && op === "create") throw Object.assign(new Error("connection lost"), { code: "P2028" }); };
    await expect(approve("c1", "admin-1", { startDate: "1999-04-01" })).rejects.toThrow("connection lost");
    expect(prop("c1")).toMatchObject({ status: "NEEDS_REVIEW", appliedAt: null, reviewNote: null, after: expect.objectContaining({ startDate: null }) });
  });

  it("clears an old failure reason from the note of an item approved later", async () => {
    seed({ changeProposal: [proposal("c1", { reviewNote: "tenure: create needs startDate" })] });
    await approve("c1", "admin-1");
    expect(prop("c1")).toMatchObject({ status: "APPROVED", reviewNote: null });
  });

  it("puts the original values back when the edited change cannot apply", async () => {
    seed({ changeProposal: [noStart()], tenure: [] });
    await expect(approve("c1", "admin-1", { startDate: "not a date" })).rejects.toBeInstanceOf(ReviewRejected);
    expect(prop("c1")).toMatchObject({ status: "NEEDS_REVIEW", after: expect.objectContaining({ startDate: null }) });
  });
});

describe("reject", () => {
  it("closes the item once; a second reject is a conflict", async () => {
    seed({ changeProposal: [proposal("c1")] });
    await reject("c1", "admin-1", "duplicate statement");
    expect(prop("c1")).toMatchObject({ status: "REJECTED", reviewedBy: "admin-1", reviewNote: "note: duplicate statement" });
    await expect(reject("c1", "admin-1")).rejects.toBeInstanceOf(ReviewConflict);
    await expect(reject("nope", "admin-1")).rejects.toBeInstanceOf(ReviewNotFound);
    expect(rows("tenure")).toEqual([]);
  });
});

describe("pickCandidate", () => {
  const dup = (o: P = {}) => proposal("c1", {
    entityType: "person", op: "create", matchKey: "wikidata:Q20", failedChecks: ["possible_duplicate"],
    after: { name: "Ram Nath Kovind" }, person: { system: "wikidata", value: "Q20", name: "Ram Nath Kovind" },
    candidates: [{ personId: "p2", name: "Ram Nath Kovind", score: 1 }], ...o,
  });

  it("maps a person create to the picked person: ExternalId saved, no new row, snapshot hashes cleared", async () => {
    seed({ changeProposal: [dup()], sourceSnapshot: [{ id: "s1", source: SRC, key: "Q1", url: URL, contentHash: "h", itemCount: 3, fetchedAt: NOW }] });
    const r = await pickCandidate("c1", "p2", "admin-1");
    expect(r).toEqual({ fromCandidates: true });
    expect(rows("externalId")).toContainEqual(expect.objectContaining({ entityType: "person", entityId: "p2", system: "wikidata", value: "Q20" }));
    expect(prop("c1")).toMatchObject({ status: "APPROVED", entityId: "p2", appliedAt: expect.any(Date), reviewedBy: "admin-1" });
    expect(rows("person")).toHaveLength(2);
    expect(rows("sourceSnapshot")).toEqual([expect.objectContaining({ contentHash: "", itemCount: 3 })]);
  });

  it("refuses when the ExternalId already maps to another existing person, and writes nothing", async () => {
    seed({ changeProposal: [dup()], externalId: [ext("person", "p1", "wikidata", "Q20")] });
    await expect(pickCandidate("c1", "p2", "admin-1")).rejects.toThrow(/already maps to person p1/);
    expect(prop("c1").status).toBe("NEEDS_REVIEW");
    expect(rows("externalId")).toEqual([ext("person", "p1", "wikidata", "Q20")]);
  });

  it("re-points an ExternalId whose person was deleted", async () => {
    seed({ changeProposal: [dup()], externalId: [ext("person", "gone", "wikidata", "Q20")] });
    await pickCandidate("c1", "p2", "admin-1");
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityId: "p2", value: "Q20" })]);
  });

  it("applies an unmatched update to the picked person", async () => {
    seed({ changeProposal: [dup({ op: "update", failedChecks: ["unmatched"], after: { photoUrl: "https://x/y.jpg" } })] });
    const r = await pickCandidate("c1", "p2", "admin-1");
    expect(r).toEqual({ fromCandidates: true });
    expect(prop("c1")).toMatchObject({ status: "APPROVED", entityId: "p2" });
    expect(rows("person").find((p) => p.id === "p2")!.photoUrl).toBe("https://x/y.jpg");
  });

  it("refuses to give a person a second id of the same system", async () => {
    seed({ changeProposal: [dup()], externalId: [ext("person", "p2", "wikidata", "Q30")] });
    await expect(pickCandidate("c1", "p2", "admin-1")).rejects.toThrow(/already has wikidata id Q30/);
    expect(prop("c1").status).toBe("NEEDS_REVIEW");
  });

  it("a matched person create cannot be undone (it would delete the existing person)", async () => {
    seed({ changeProposal: [dup()] });
    await pickCandidate("c1", "p2", "admin-1");
    await expect(undoProposal("c1", "admin-1")).rejects.toThrow(/nothing was created/);
    expect(rows("person")).toHaveLength(2);
  });

  it("needs a person proposal with a hint, and an existing person", async () => {
    seed({ changeProposal: [proposal("c1", { person: { system: "wikidata", value: "Q10", name: "Droupadi Murmu" } }), dup({ id: "c2" })] });
    await expect(pickCandidate("c1", "p2", "admin-1")).rejects.toBeInstanceOf(ReviewInvalid);
    await expect(pickCandidate("c2", "nope", "admin-1")).rejects.toBeInstanceOf(ReviewInvalid);
  });
});

describe("held runs", () => {
  const heldSeed = () => seed({
    updateRun: [run("run-1"), run("run-h", "held")],
    tenure: [tenureRow("t1", "2010-01-01"), tenureRow("t2", "2011-01-01")],
    changeProposal: [
      proposal("h1", { runId: "run-h", op: "close", entityId: "t1", after: { endDate: "2015-01-01" }, failedChecks: [] }),
      proposal("h2", { runId: "run-h", op: "close", entityId: "t2", after: { endDate: "2016-01-01" }, failedChecks: [] }),
      proposal("h3", { runId: "run-h", failedChecks: ["no_start"] }),
    ],
    alertEvent: [{ id: "al-1", rule: HELD_RULE, severity: "warning", message: "held", context: { adapterId: SRC, runId: "run-h" }, resolvedAt: null, createdAt: NOW }],
  });

  it("approve-all applies the guard-held proposals, leaves the ones with their own checks, and resolves the alert", async () => {
    heldSeed();
    const r = await approveRun("run-h", "admin-1");
    expect(r).toMatchObject({ applied: ["h1", "h2"], failed: [] });
    expect([prop("h1").status, prop("h2").status, prop("h3").status]).toEqual(["APPROVED", "APPROVED", "NEEDS_REVIEW"]);
    expect(rows("tenure").map((t) => t.endDate)).toEqual([new Date("2015-01-01T00:00:00Z"), new Date("2016-01-01T00:00:00Z")]);
    expect(rows("updateRun").find((x) => x.id === "run-h")!.status).toBe("applied");
    expect(rows("alertEvent")[0].resolvedAt).toEqual(expect.any(Date));
    await expect(approveRun("run-h", "admin-1")).rejects.toBeInstanceOf(ReviewConflict);
  });

  it("approve-all moves a proposal that fails to the review list as apply_failed, with its reason", async () => {
    heldSeed();
    prop("h2").after = { endDate: "2000-01-01" }; // before its start: the applier refuses
    const r = await approveRun("run-h", "admin-1");
    expect(r).toMatchObject({ applied: ["h1"], failed: ["h2"] });
    expect(prop("h2")).toMatchObject({ status: "NEEDS_REVIEW", appliedAt: null, failedChecks: ["apply_failed"], reviewNote: expect.any(String) });
    expect(rows("updateRun").find((x) => x.id === "run-h")!.status).toBe("applied");
  });

  it("approve-all returns proposals marked FAILED to review when the apply throws partway", async () => {
    heldSeed();
    prop("h2").after = { endDate: "2000-01-01" };
    let calls = 0;
    fake.current.hooks.failOn = (model, op) => { // claims h1, h2; marks h2 FAILED; the retry's claim dies on a DB error
      if (model === "changeProposal" && op === "updateMany" && ++calls === 4) throw Object.assign(new Error("tx timeout"), { code: "P2028" });
    };
    await expect(approveRun("run-h", "admin-1")).rejects.toThrow("tx timeout");
    fake.current.hooks.failOn = () => {};
    expect(prop("h2")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["apply_failed"] });
  });

  it("a held run whose proposals are all handled one by one is settled and its alert resolved", async () => {
    heldSeed();
    await reject("h1", "admin-1");
    expect(rows("updateRun").find((x) => x.id === "run-h")!.status).toBe("held");
    await approve("h2", "admin-1");
    expect(rows("updateRun").find((x) => x.id === "run-h")!.status).toBe("applied");
    expect(rows("alertEvent")[0].resolvedAt).toEqual(expect.any(Date));
  });

  it("reject-all rejects the guard-held proposals and marks the run rejected", async () => {
    heldSeed();
    expect(await rejectRun("run-h", "admin-1", "source page broken")).toEqual({ rejected: 2 });
    expect([prop("h1").status, prop("h2").status, prop("h3").status]).toEqual(["REJECTED", "REJECTED", "NEEDS_REVIEW"]);
    expect(rows("updateRun").find((x) => x.id === "run-h")!.status).toBe("rejected");
    expect(rows("tenure").every((t) => t.endDate === null)).toBe(true);
    expect(rows("alertEvent")[0].resolvedAt).toEqual(expect.any(Date));
    await expect(rejectRun("nope", "admin-1")).rejects.toBeInstanceOf(ReviewNotFound);
  });
});

describe("undoProposal", () => {
  it("undoes an approved tenure create and turns refusals into ReviewRejected", async () => {
    seed({ changeProposal: [proposal("c1")] });
    await approve("c1", "admin-1");
    const { undoneBy } = await undoProposal("c1", "admin-1");
    expect(prop(undoneBy)).toMatchObject({ op: "delete", status: "APPROVED", reviewNote: "undo of c1" });
    expect(rows("tenure")).toEqual([]);
    await expect(undoProposal("c1", "admin-1")).rejects.toBeInstanceOf(ReviewRejected);
  });

  it("a reviewer note cannot pose as an undo marker", async () => {
    seed({ changeProposal: [proposal("c1"), proposal("c2", { matchKey: "x" })] });
    await approve("c1", "admin-1");
    await reject("c2", "admin-1", "undo of c1");
    await expect(undoProposal("c1", "admin-1")).resolves.toMatchObject({ undoneBy: expect.any(String) });
  });

  it("keeps unexpected errors as errors, not refusals", async () => {
    seed({ changeProposal: [proposal("c1", { status: "APPROVED", appliedAt: NOW, entityId: "t-x" })], tenure: [{ ...tenureRow("t-x", "2020-01-01") }] });
    prop("c1").after = { startDate: "2020-01-01" };
    fake.current.hooks.failOn = (model) => { if (model === "updateRun") throw new TypeError("boom"); };
    await expect(undoProposal("c1", "admin-1")).rejects.toBeInstanceOf(TypeError);
  });
});

describe("raiseReviewAlerts", () => {
  const old = new Date(NOW.getTime() - 8 * 86_400_000);

  it("raises one alert for items older than 7 days, does not repeat it, and resolves it when they are gone", async () => {
    seed({ changeProposal: [proposal("c1", { createdAt: old }), proposal("c2")] });
    await raiseReviewAlerts(NOW);
    await raiseReviewAlerts(NOW);
    expect(rows("alertEvent")).toEqual([expect.objectContaining({ rule: STALE_RULE, severity: "warning", message: "1 review item(s) older than 7 days" })]);
    await reject("c1", "admin-1");
    await raiseReviewAlerts(NOW);
    expect(rows("alertEvent")[0].resolvedAt).toEqual(NOW);
  });

  it("raises nothing when every item is recent", async () => {
    seed({ changeProposal: [proposal("c1")] });
    await raiseReviewAlerts(NOW);
    expect(rows("alertEvent")).toEqual([]);
  });
});

describe("refreshSource", () => {
  it("clears only the source's hashes and keeps the counts, so the row guards stay on", async () => {
    seed({ sourceSnapshot: [
      { id: "s1", source: SRC, key: "a", url: URL, contentHash: "h", itemCount: 1, fetchedAt: NOW },
      { id: "s2", source: "other", key: "a", url: URL, contentHash: "h", itemCount: 1, fetchedAt: NOW },
    ] });
    await refreshSource(SRC);
    expect(rows("sourceSnapshot").map((s) => [s.id, s.contentHash, s.itemCount])).toEqual([["s1", "", 1], ["s2", "h", 1]]);
  });
});

describe("runs held by the row count (Story 8.8)", () => {
  const snapshot = (key: string, itemCount: number) => ({ id: `s-${key}`, source: SRC, key, url: URL, contentHash: "old", itemCount, fetchedAt: NOW });
  const shrunkSeed = (changeProposal: P[] = []) => seed({
    updateRun: [run("run-1"), { ...run("run-s", "held"), shrunk: [{ key: "a", items: 7, prevItems: 10 }] }],
    sourceSnapshot: [snapshot("a", 10), snapshot("b", 5)],
    changeProposal,
    alertEvent: [{ id: "al-1", rule: HELD_RULE, severity: "warning", message: "held", context: { adapterId: SRC, runId: "run-s" }, resolvedAt: null, createdAt: NOW }],
  });
  const status = () => rows("updateRun").find((x) => x.id === "run-s")!.status;
  const counts = () => rows("sourceSnapshot").map((s) => [s.key, s.itemCount, s.contentHash]);

  it("approving an empty one accepts the lower count and keeps the hash, so the next run re-parses and passes", async () => {
    shrunkSeed();
    expect(await approveRun("run-s", "admin-1")).toMatchObject({ applied: [], failed: [] });
    expect(status()).toBe("applied");
    expect(counts()).toEqual([["a", 7, "old"], ["b", 5, "old"]]);
    expect(rows("alertEvent")[0].resolvedAt).toEqual(expect.any(Date));
  });

  it("approving an old one leaves the count of a newer parse alone", async () => {
    shrunkSeed();
    rows("sourceSnapshot")[0].fetchedAt = new Date(NOW.getTime() + 1);
    await approveRun("run-s", "admin-1");
    expect(status()).toBe("applied");
    expect(counts()[0]).toEqual(["a", 10, "old"]);
  });

  it("rejecting an empty one changes no snapshot", async () => {
    shrunkSeed();
    expect(await rejectRun("run-s", "admin-1")).toEqual({ rejected: 0 });
    expect(status()).toBe("rejected");
    expect(counts()).toEqual([["a", 10, "old"], ["b", 5, "old"]]);
  });

  it("handling its proposals one by one does not decide the run: the row count still needs an answer", async () => {
    shrunkSeed([proposal("c1", { runId: "run-s" })]);
    await reject("c1", "admin-1");
    expect(status()).toBe("held");
    expect(rows("alertEvent")[0].resolvedAt).toBeNull();
  });
});

describe("openReviewCount", () => {
  it("counts the items waiting for review", async () => {
    seed({ changeProposal: [proposal("c1"), proposal("c2", { failedChecks: [] }), proposal("c3", { status: "REJECTED" })] });
    expect(await openReviewCount()).toBe(2);
  });
});
