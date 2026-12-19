import { prisma } from "@/lib/db";
import { applyProposals } from "./apply/apply";
import { refreshSource, settleRun, undoProposal } from "./review";
import { ReviewConflict, ReviewNotFound, ReviewRejected } from "./review-errors";
import { groupWhere, OPEN, spotChecks } from "./spot-check";

// Bulk approval of a spot-checked group, and its undo (Story 8.10). Both can be repeated after an interruption: they
// take up what is left.
// shortcut: runs inside the request, which Nginx cuts at 60 s: measured 6 ms per approval and 23 ms per undo. Move both to
// a queue job before a group passes about 2,000 changes.

/** Proposals per transaction: a refused one re-runs only its chunk. */
const CHUNK = 200;

async function loadBatch(id: string) {
  const b = await prisma.reviewBatch.findUnique({ where: { id } });
  if (!b) throw new ReviewNotFound(`batch ${id} not found`);
  return b;
}

/** Applies the rest of a group whose spot-check passed. A proposal the applier refuses goes to the review list as `apply_failed`. */
export async function approveBatch(id: string, reviewer: string) {
  const b = await loadBatch(id);
  const [check] = await spotChecks([b]);
  if (check.state === "blocked") throw new ReviewRejected("the spot-check failed: review the rest one by one, or reject the run");
  if (check.state !== "passed") throw new ReviewRejected(`${check.pending.length} of ${b.sampleIds.length} spot-check items are still open`);
  const run = await prisma.updateRun.findUniqueOrThrow({ where: { id: b.runId }, select: { status: true, source: true } });
  if (run.status !== "held") throw new ReviewConflict(`run ${b.runId} is ${run.status}`);

  // Left behind by an approval that was killed between a refusal and its return to review.
  await prisma.changeProposal.updateMany({
    where: { batchId: id, status: "FAILED", appliedAt: null }, data: { status: "NEEDS_REVIEW", failedChecks: ["apply_failed"], batchId: null },
  });
  const ids = (await prisma.changeProposal.findMany({ where: groupWhere(b), select: { id: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((r) => r.id);
  await prisma.reviewBatch.update({ where: { id }, data: { approvedBy: reviewer, approvedAt: new Date() } });
  let applied = 0, failed = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = { in: ids.slice(i, i + CHUNK) };
    // Marked before they apply: a crash in between must not leave applied changes outside the batch's undo.
    await prisma.changeProposal.updateMany({ where: { id: chunk, ...OPEN }, data: { batchId: id } });
    try {
      const r = await applyProposals(chunk.in, { status: "APPROVED", reviewedBy: reviewer });
      applied += r.applied.length; failed += r.failed.length;
    } finally {
      // Also after a throw partway: proposals already marked FAILED return to review instead of leaving the queue.
      // A tenure whose person still waits, or a portfolio whose Tenure does (Story 9.4), is checked again by the next run;
      // any other refusal needs a human.
      const refused = await prisma.changeProposal.findMany({ where: { id: chunk, status: "FAILED", appliedAt: null }, select: { id: true, reviewNote: true } });
      const pending = refused.filter((r) => r.reviewNote?.startsWith("person_unresolved")).map((r) => r.id);
      const tenurePending = refused.filter((r) => r.reviewNote?.startsWith("tenure_pending")).map((r) => r.id);
      const other = refused.map((r) => r.id).filter((i) => !pending.includes(i) && !tenurePending.includes(i));
      for (const [ids, check] of [[pending, "person_pending"], [tenurePending, "tenure_pending"], [other, "apply_failed"]] as const) {
        if (ids.length) await prisma.changeProposal.updateMany({ where: { id: { in: [...ids] }, status: "FAILED", appliedAt: null }, data: { status: "NEEDS_REVIEW", failedChecks: [check] } });
      }
      await prisma.changeProposal.updateMany({ where: { id: chunk, batchId: id, appliedAt: null }, data: { batchId: null } });
    }
  }
  await settleRun(b.runId);
  if (applied && b.entityType === "person") await refreshSource(run.source);
  // `total` also counts what an interrupted earlier call applied: the audit row of the last call has the whole batch.
  return { applied, failed, total: await prisma.changeProposal.count({ where: { batchId: id, NOT: { appliedAt: null } } }) };
}

/** Undoes every bulk-approved change of the batch that still stands; one that cannot be undone is listed with the reason. */
export async function undoBatch(id: string, reviewer: string) {
  await loadBatch(id);
  const rows = await prisma.changeProposal.findMany({ where: { batchId: id, NOT: { appliedAt: null } }, select: { id: true, source: true, matchKey: true }, orderBy: [{ appliedAt: "desc" }, { id: "desc" }] });
  if (!rows.length) throw new ReviewConflict(`batch ${id} has nothing to undo`);
  // Also a second click on the same undo: two at once would each report the other's work as failures.
  if (await prisma.updateRun.count({ where: { source: rows[0].source, status: "running" } })) throw new ReviewConflict(`a run or undo of ${rows[0].source} is in progress: try again in a few minutes`);
  const run = await prisma.updateRun.create({ data: { source: rows[0].source, status: "running", startedAt: new Date() }, select: { id: true } });
  const failed: { id: string; matchKey: string; reason: string }[] = [];
  let status = "failed";
  try {
    for (const r of rows) {
      try { await undoProposal(r.id, reviewer, run.id); } catch (e) {
        if (!(e instanceof ReviewRejected || e instanceof ReviewNotFound)) throw e;
        failed.push({ id: r.id, matchKey: r.matchKey, reason: e.message });
      }
    }
    if (failed.length < rows.length) status = "applied";
  } finally {
    await prisma.updateRun.update({ where: { id: run.id }, data: { status, finishedAt: new Date() } });
  }
  return { undone: rows.length - failed.length, failed: failed.length, reasons: failed.slice(0, 20) };
}

/** Bulk approvals with changes that still stand, newest first. */
export async function listBatches(q: { limit: number; offset: number }) {
  const stands = { appliedAt: { not: null } };
  const where = { proposals: { some: stands } };
  const [rows, total] = await prisma.$transaction([
    prisma.reviewBatch.findMany({
      where, take: q.limit, skip: q.offset, orderBy: [{ approvedAt: "desc" }, { id: "desc" }],
      select: {
        id: true, entityType: true, op: true, reviewGroup: true, approvedBy: true, approvedAt: true,
        run: { select: { source: true } }, _count: { select: { proposals: { where: stands } } },
      },
    }),
    prisma.reviewBatch.count({ where }),
  ]);
  return { data: rows.map(({ run, _count, ...b }) => ({ ...b, source: run.source, changes: _count.proposals })), total, limit: q.limit, offset: q.offset };
}
