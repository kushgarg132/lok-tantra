import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { applyProposals } from "./apply/apply";
import { undo } from "./apply/undo";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected } from "./review-errors";
import type { PersonHint } from "./types";

// Review Queue (Story 5.3): human decisions on held proposals. Domain rows are written only through applyProposals.

/** Identity and input keys: an edit cannot point a proposal at another person, office or statement. */
const LOCKED = new Set(["personQid", "personId", "positionId", "statementId", "invalid"]);
const OPEN = { status: "NEEDS_REVIEW", appliedAt: null } as const;
/** Clean proposals held by the run guard: reviewed as one item with their run (Decision 2). */
const HELD_ROW = { ...OPEN, failedChecks: { isEmpty: true } } as const;
export const STALE_RULE = "updater.review-stale";
export const HELD_RULE = "updater.held";
const STALE_DAYS = 7;

const SELECT = {
  id: true, runId: true, source: true, entityType: true, op: true, matchKey: true, entityId: true, before: true, after: true,
  status: true, failedChecks: true, candidates: true, person: true, aiGenerated: true, sourceUrl: true, reviewedBy: true,
  reviewNote: true, createdAt: true, appliedAt: true,
} as const;

export type Edits = Record<string, string | boolean | null>;

export async function listProposals(q: { view: "review" | "applied"; source?: string; entityType?: string; limit: number; offset: number }) {
  const where: Prisma.ChangeProposalWhereInput = {
    ...(q.source ? { source: q.source } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.view === "review"
      ? { ...OPEN, NOT: { failedChecks: { isEmpty: true }, run: { status: "held" } } }
      : { status: { in: ["AUTO_APPLIED", "APPROVED"] }, appliedAt: { not: null } }),
  };
  const [data, total, sources] = await prisma.$transaction([
    prisma.changeProposal.findMany({
      where, select: SELECT, take: q.limit, skip: q.offset,
      orderBy: q.view === "review" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ appliedAt: "desc" }, { id: "desc" }],
    }),
    prisma.changeProposal.count({ where }),
    prisma.changeProposal.findMany({ distinct: ["source"], select: { source: true }, orderBy: { source: "asc" } }),
  ]);
  return { data, total, limit: q.limit, offset: q.offset, sources: sources.map((s) => s.source) };
}

export async function listHeldRuns(q: { limit: number; offset: number }) {
  const where = { status: "held" };
  const [runs, total] = await prisma.$transaction([
    prisma.updateRun.findMany({
      where, take: q.limit, skip: q.offset, orderBy: { startedAt: "desc" },
      select: {
        id: true, source: true, heldReason: true, startedAt: true,
        proposals: { where: HELD_ROW, take: 20, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, entityType: true, op: true, matchKey: true, before: true, after: true, sourceUrl: true } },
      },
    }),
    prisma.updateRun.count({ where }),
  ]);
  const counts = runs.length ? await prisma.changeProposal.groupBy({
    by: ["runId", "op"], where: { runId: { in: runs.map((r) => r.id) }, ...HELD_ROW }, _count: { _all: true }, orderBy: { runId: "asc" },
  }) : [];
  const data = runs.map((r) => ({
    ...r,
    counts: Object.fromEntries(counts.filter((c) => c.runId === r.id).map((c) => [c.op, (c._count as { _all: number })._all])),
  }));
  return { data, total, limit: q.limit, offset: q.offset };
}

async function openProposal(id: string) {
  const p = await prisma.changeProposal.findUnique({ where: { id }, select: {
    id: true, runId: true, status: true, appliedAt: true, after: true, entityType: true, op: true, person: true, source: true, candidates: true, reviewNote: true,
  } });
  if (!p) throw new ReviewNotFound(`proposal ${id} not found`);
  if (p.status !== "NEEDS_REVIEW" || p.appliedAt) throw new ReviewConflict(`proposal ${id} is ${p.status}`);
  return p;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/** Reviewer notes are stored prefixed, so they can never read as the system's markers ("undo of …", "matched to …"). */
const noteText = (note?: string) => (note ? `note: ${note}` : "");
export const MATCHED_NOTE = "matched to existing person";

/** What to put back when an edited proposal does not apply. */
interface Restore { after: Prisma.InputJsonValue; reviewNote: string | null }

/** Returns a proposal that did not apply to the queue: FAILED (applier refusal) or still NEEDS_REVIEW (the attempt threw). */
async function reopen(id: string, restore: Restore | undefined, reason: string | null) {
  await prisma.changeProposal.updateMany({
    where: { id, status: { in: ["FAILED", "NEEDS_REVIEW"] }, appliedAt: null },
    data: { status: "NEEDS_REVIEW", ...(restore ? { after: restore.after, reviewNote: reason ?? restore.reviewNote } : reason ? { reviewNote: reason } : {}) },
  });
}

/** Applies one reviewed proposal. A failure returns it to the queue with the reason (Decision 4); `restore` puts back an edited `after`. */
async function applyReviewed(id: string, reviewer: string, restore?: Restore) {
  let r: Awaited<ReturnType<typeof applyProposals>>;
  try {
    r = await applyProposals([id], { status: "APPROVED", reviewedBy: reviewer });
  } catch (e) {
    await reopen(id, restore, null).catch(() => {});
    throw e;
  }
  if (r.applied.length) return;
  if (r.failed.length) {
    const reason = (await prisma.changeProposal.findUnique({ where: { id }, select: { reviewNote: true } }))?.reviewNote ?? "not applied";
    await reopen(id, restore, reason);
    throw new ReviewRejected(reason);
  }
  throw new ReviewConflict(`proposal ${id} already handled`);
}

/** The docs the row-count hold fired on (Story 8.8). */
const shrunkOf = (run: { shrunk: Prisma.JsonValue }) => (run.shrunk ?? []) as unknown as { key: string; items: number; prevItems: number }[];

/** The next run re-parses every doc of the source, so held tenures waiting on a person are re-checked (Decision 6). */
// shortcut: clears every doc of the source, per-doc keys when a source has hundreds of docs.
export async function refreshSource(source: string) {
  // A doc whose lower row count was not accepted keeps its previous count, else the refresh would switch the hold off (Story 8.8).
  const runs = await prisma.updateRun.findMany({ where: { source, status: { in: ["held", "rejected"] } }, select: { shrunk: true } });
  const keys = runs.flatMap((r) => shrunkOf(r).map((d) => d.key));
  await prisma.sourceSnapshot.updateMany({ where: { source, key: { in: keys } }, data: { contentHash: "" } });
  await prisma.sourceSnapshot.deleteMany({ where: { source, NOT: { key: { in: keys } } } });
}

/**
 * A held run with no guard-held proposal left is closed and its alert resolved. `status` is the run-level decision;
 * after single-item actions it is "applied" when any of its proposals applied, else "rejected". A run held for its
 * row count waits for the run-level decision: its proposals do not answer whether the lower count is right (Story 8.8).
 */
async function settleRun(runId: string, status?: "applied" | "rejected") {
  const run = await prisma.updateRun.findUnique({ where: { id: runId }, select: { status: true, source: true, shrunk: true } });
  if (run?.status !== "held" || (!status && shrunkOf(run).length) || (await prisma.changeProposal.count({ where: { runId, ...HELD_ROW } }))) return;
  const next = status ?? ((await prisma.changeProposal.count({ where: { runId, status: "APPROVED" } })) ? "applied" : "rejected");
  await prisma.updateRun.updateMany({ where: { id: runId, status: "held" }, data: { status: next } });
  await resolveHeldAlert(run.source);
}

/** Approve, or edit then approve. Rules are not re-run: approving is the human override; the applier keeps the hard invariants. */
export async function approve(id: string, reviewer: string, edits: Edits = {}, note?: string) {
  const p = await openProposal(id);
  const after = p.after as Record<string, unknown>;
  const keys = Object.keys(edits);
  let original: Record<string, unknown> | undefined;
  let restore: Restore | undefined;
  if (keys.length) {
    // Only text, boolean or empty values already in `after`, keeping their type (an empty one may take text or a boolean).
    const bad = keys.filter((k) => {
      if (LOCKED.has(k) || !own(after, k)) return true;
      const old = after[k], v = edits[k];
      if (old !== null && typeof old !== "string" && typeof old !== "boolean") return true;
      return old !== null && v !== null && typeof v !== typeof old;
    });
    if (bad.length) throw new ReviewInvalid(`not editable: ${bad.join(", ")}`);
    original = Object.fromEntries(keys.map((k) => [k, after[k]]));
    restore = { after: after as Prisma.InputJsonValue, reviewNote: p.reviewNote };
    // The original values are recorded in the same guarded write as the edit (Decision 3).
    const n = await prisma.changeProposal.updateMany({ where: { id, ...OPEN }, data: {
      after: { ...after, ...edits } as Prisma.InputJsonValue, reviewNote: `edited: ${JSON.stringify(original)}`,
    } });
    if (!n.count) throw new ReviewConflict(`proposal ${id} already handled`);
  }
  await applyReviewed(id, reviewer, restore);
  // Always rewritten: an earlier failure reason must not stay on an approved item.
  const reviewNote = [original ? `edited: ${JSON.stringify(original)}` : "", noteText(note)].filter(Boolean).join(" | ");
  await prisma.changeProposal.update({ where: { id }, data: { reviewNote: reviewNote || null } });
  await settleRun(p.runId);
  if (p.entityType === "person") await refreshSource(p.source);
  return { edited: original ?? null };
}

export async function reject(id: string, reviewer: string, note?: string) {
  const p = await openProposal(id);
  const n = await prisma.changeProposal.updateMany({ where: { id, ...OPEN }, data: { status: "REJECTED", reviewedBy: reviewer, reviewNote: noteText(note) || null } });
  if (!n.count) throw new ReviewConflict(`proposal ${id} already handled`);
  await settleRun(p.runId);
}

/**
 * Says which existing person the proposal's source record is, and saves the ExternalId so rule 1 matches next time.
 * A person create becomes APPROVED with no new row; a person update is then applied to that person.
 */
export async function pickCandidate(id: string, personId: string, reviewer: string) {
  const p = await openProposal(id);
  const hint = p.person as PersonHint | null;
  if (p.entityType !== "person") throw new ReviewInvalid(`a ${p.entityType} proposal has no person to match`);
  if (!hint) throw new ReviewInvalid("proposal has no person to match");
  if (!(await prisma.person.findUnique({ where: { id: personId }, select: { id: true } }))) throw new ReviewInvalid(`person ${personId} not found`);
  const isCreate = p.op === "create";

  await prisma.$transaction(async (tx) => {
    // One id per person per system: a second one would merge two people of the source.
    const other = await tx.externalId.findFirst({
      where: { entityType: "person", entityId: personId, system: hint.system, NOT: { value: hint.value } }, select: { value: true },
    });
    if (other) throw new ReviewRejected(`person ${personId} already has ${hint.system} id ${other.value}`);
    const ext = await tx.externalId.findUnique({ where: { system_value: { system: hint.system, value: hint.value } }, select: { id: true, entityType: true, entityId: true } });
    if (ext && !(ext.entityType === "person" && ext.entityId === personId)) {
      // A mapping to a person deleted outside the updater may be re-pointed (5.1 deferral); any other mapping stands.
      const gone = ext.entityType === "person" && !(await tx.person.findUnique({ where: { id: ext.entityId }, select: { id: true } }));
      if (!gone) throw new ReviewRejected(`ExternalId ${hint.system}:${hint.value} already maps to ${ext.entityType} ${ext.entityId}`);
      await tx.externalId.update({ where: { id: ext.id }, data: { entityId: personId } });
    } else if (!ext) {
      await tx.externalId.create({ data: { entityType: "person", entityId: personId, system: hint.system, value: hint.value } });
    }
    const n = await tx.changeProposal.updateMany({ where: { id, ...OPEN }, data: isCreate
      ? { status: "APPROVED", entityId: personId, appliedAt: new Date(), reviewedBy: reviewer, reviewNote: `${MATCHED_NOTE} ${personId}` }
      : { entityId: personId } });
    if (!n.count) throw new ReviewConflict(`proposal ${id} already handled`);
  });

  if (!isCreate) await applyReviewed(id, reviewer);
  await settleRun(p.runId);
  await refreshSource(p.source);
  const candidates = (p.candidates ?? []) as { personId: string }[];
  return { fromCandidates: Array.isArray(candidates) && candidates.some((c) => c.personId === personId) };
}

/** Undo through apply/undo.ts. Its refusals (plain Errors) are 422; Prisma "not found" is 404; anything else stays a 500. */
export async function undoProposal(id: string, reviewer: string) {
  const p = await prisma.changeProposal.findUnique({ where: { id }, select: { op: true, reviewNote: true } });
  if (!p) throw new ReviewNotFound(`proposal ${id} not found`);
  // A candidate pick created nothing: undoing it as a create would delete the person who already existed.
  if (p.op === "create" && p.reviewNote?.startsWith(MATCHED_NOTE)) throw new ReviewRejected("matched to an existing person, nothing was created to undo");
  try {
    return { undoneBy: await undo(id, reviewer) };
  } catch (e) {
    if ((e as { code?: string })?.code === "P2025") throw new ReviewNotFound(`proposal ${id} not found`);
    if (e instanceof Error && e.constructor === Error) throw new ReviewRejected(e.message);
    throw e;
  }
}

async function heldRun(runId: string) {
  const run = await prisma.updateRun.findUnique({ where: { id: runId }, select: { id: true, status: true, source: true, shrunk: true } });
  if (!run) throw new ReviewNotFound(`run ${runId} not found`);
  if (run.status !== "held") throw new ReviewConflict(`run ${runId} is ${run.status}`);
  return run;
}

/** Closes the source's held-run alert once it has no held run left. */
async function resolveHeldAlert(source: string) {
  if (await prisma.updateRun.count({ where: { source, status: "held" } })) return;
  await prisma.alertEvent.updateMany({ where: { rule: HELD_RULE, resolvedAt: null, context: { path: ["adapterId"], equals: source } }, data: { resolvedAt: new Date() } });
}

/**
 * Applies the guard-held proposals of a run. Proposals with their own failed checks stay in review; one that fails here
 * gets `apply_failed` (with its reason in reviewNote), so it leaves the run card for the review list.
 */
export async function approveRun(runId: string, reviewer: string) {
  const run = await heldRun(runId);
  const rows = await prisma.changeProposal.findMany({ where: { runId, ...HELD_ROW }, select: { id: true, entityType: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  // Person creates first: the tenures of the same run resolve their holder through the ExternalId these write.
  const ids = [...rows.filter((r) => r.entityType === "person"), ...rows.filter((r) => r.entityType !== "person")].map((r) => r.id);
  let res: Awaited<ReturnType<typeof applyProposals>>;
  try {
    res = await applyProposals(ids, { status: "APPROVED", reviewedBy: reviewer });
  } finally {
    // Also after a throw partway: proposals already marked FAILED return to review instead of leaving the queue.
    await prisma.changeProposal.updateMany({
      where: { runId, status: "FAILED", appliedAt: null, failedChecks: { isEmpty: true } }, data: { status: "NEEDS_REVIEW", failedChecks: ["apply_failed"] },
    });
  }
  // Accept the lower counts. The hash stays old, so the next run re-parses the doc, compares with this count and passes.
  for (const d of shrunkOf(run)) await prisma.sourceSnapshot.updateMany({ where: { source: run.source, key: d.key, itemCount: d.prevItems }, data: { itemCount: d.items } });
  await settleRun(runId, "applied");
  if (res.applied.length && rows.some((r) => r.entityType === "person")) await refreshSource(run.source);
  return res;
}

export async function rejectRun(runId: string, reviewer: string, note?: string) {
  await heldRun(runId);
  const n = await prisma.changeProposal.updateMany({ where: { runId, ...HELD_ROW }, data: { status: "REJECTED", reviewedBy: reviewer, reviewNote: noteText(note) || null } });
  await settleRun(runId, "rejected");
  return { rejected: n.count };
}

/** Items waiting in the Review Queue, for the expansion pause (CV-NFR-14, Story 8.8). */
export const openReviewCount = () => prisma.changeProposal.count({ where: OPEN });

/** One open `updater.review-stale` alert while any review item is older than 7 days; resolved once none is. */
export async function raiseReviewAlerts(now = new Date()) {
  const where = { ...OPEN, createdAt: { lt: new Date(now.getTime() - STALE_DAYS * 86_400_000) } };
  const [count, oldest, open] = await Promise.all([
    prisma.changeProposal.count({ where }),
    prisma.changeProposal.findFirst({ where, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.alertEvent.findFirst({ where: { rule: STALE_RULE, resolvedAt: null }, select: { id: true } }),
  ]);
  if (count && !open) {
    await prisma.alertEvent.create({ data: {
      rule: STALE_RULE, severity: "warning", message: `${count} review item(s) older than ${STALE_DAYS} days`,
      context: { count, oldest: oldest?.createdAt.toISOString() ?? null },
    } });
  } else if (!count && open) {
    await prisma.alertEvent.updateMany({ where: { rule: STALE_RULE, resolvedAt: null }, data: { resolvedAt: now } });
  }
}
