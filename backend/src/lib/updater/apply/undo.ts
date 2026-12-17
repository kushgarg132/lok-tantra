import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { stableJson } from "../json";
import { applyProposals } from "./apply";
import { applierFor } from "./index";
import { UNDO_NOTE, type Fields, type Tx } from "./types";

/**
 * Undo an applied proposal through the same path (Decision 8): a new APPROVED proposal whose `after`
 * is the original `before`. Undo of a create deletes the row; undo of that delete re-creates it (new id).
 * Refused when already undone, or when the fields changed since (a newer change must be undone first).
 * `runId`: the run of a batch undo (Story 8.10), opened and closed by the caller.
 */
export async function undo(proposalId: string, reviewedBy: string, runId?: string) {
  const p = await prisma.changeProposal.findUniqueOrThrow({ where: { id: proposalId } });
  if (p.status !== "AUTO_APPLIED" && p.status !== "APPROVED") throw new Error(`proposal ${proposalId} is ${p.status}, not applied`);
  if (!p.entityId) throw new Error(`proposal ${proposalId} has no entityId`);
  const done = await prisma.changeProposal.findFirst({ where: { reviewNote: `${UNDO_NOTE}${p.id}`, appliedAt: { not: null } }, select: { id: true } });
  if (done && p.batchId) await prisma.changeProposal.updateMany({ where: { id: p.id }, data: { batchId: null } }); // an undo killed before it left its batch
  if (done) throw new Error(`proposal ${proposalId} already undone by ${done.id}`);

  const after = p.after as Fields;
  const current = p.op === "delete" ? null : await applierFor(p.entityType).load(prisma as unknown as Tx, p.entityId);
  if (p.op !== "delete") {
    if (!current) throw new Error(`${p.entityType} ${p.entityId} no longer exists`);
    const inputs = applierFor(p.entityType).inputKeys ?? []; // e.g. a tenure's personQid is resolved, not stored
    const changed = Object.keys(after).filter((k) => !inputs.includes(k) && stableJson(current[k] ?? null) !== stableJson(after[k] ?? null));
    if (changed.length) throw new Error(`${p.entityType} ${p.entityId} changed since (${changed.join(", ")}); undo the newer change first`);
  }

  const before = (p.before ?? {}) as Fields;
  const reverse =
    p.op === "create" ? { op: "delete", entityId: p.entityId, after: {} }
    : p.op === "delete" ? { op: "create", entityId: null, after: before }
    : { op: "update", entityId: p.entityId, after: Object.fromEntries(Object.keys(after).map((k) => [k, before[k] ?? null])) };

  const run = runId ? { id: runId } : await prisma.updateRun.create({ data: { source: p.source, status: "running", startedAt: new Date() } });
  try {
    const r = await prisma.changeProposal.create({ data: {
      runId: run.id, source: p.source, entityType: p.entityType, op: reverse.op, matchKey: p.matchKey, entityId: reverse.entityId,
      after: reverse.after as Prisma.InputJsonValue, person: (p.person ?? undefined) as Prisma.InputJsonValue | undefined,
      status: "APPROVED", failedChecks: [], sourceUrl: p.sourceUrl, reviewedBy, reviewNote: `${UNDO_NOTE}${p.id}`,
    } });
    const res = await applyProposals([r.id], { status: "APPROVED", reviewedBy });
    if (res.applied.length !== 1) {
      const why = (await prisma.changeProposal.findUnique({ where: { id: r.id }, select: { reviewNote: true } }))?.reviewNote;
      throw new Error(`undo of ${p.id} failed: ${why ?? "not applied"}`);
    }
    if (p.batchId) await prisma.changeProposal.updateMany({ where: { id: p.id }, data: { batchId: null } });
    if (!runId) await prisma.updateRun.update({ where: { id: run.id }, data: { status: "applied", finishedAt: new Date() } });
    return r.id;
  } catch (e) {
    if (!runId) await prisma.updateRun.update({ where: { id: run.id }, data: { status: "failed", finishedAt: new Date() } }).catch(() => {});
    throw e;
  }
}
