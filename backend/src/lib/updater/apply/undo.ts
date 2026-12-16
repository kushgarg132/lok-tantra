import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { applyProposals } from "./apply";
import type { Fields } from "./types";

/**
 * Undo an applied proposal through the same path (Decision 8): a new APPROVED proposal whose `after`
 * is the original `before`. Undo of a create deletes the row; undo of that delete re-creates it.
 */
export async function undo(proposalId: string, reviewedBy: string) {
  const p = await prisma.changeProposal.findUniqueOrThrow({ where: { id: proposalId } });
  if (p.status !== "AUTO_APPLIED" && p.status !== "APPROVED") throw new Error(`proposal ${proposalId} is ${p.status}, not applied`);
  if (!p.entityId) throw new Error(`proposal ${proposalId} has no entityId`);

  const before = (p.before ?? {}) as Fields;
  const reverse =
    p.op === "create" ? { op: "delete", entityId: p.entityId, after: {} }
    : p.op === "delete" ? { op: "create", entityId: null, after: before }
    : { op: "update", entityId: p.entityId, after: Object.fromEntries(Object.keys(p.after as Fields).map((k) => [k, before[k] ?? null])) };

  const now = new Date();
  const run = await prisma.updateRun.create({ data: { source: p.source, status: "running", startedAt: now } });
  const r = await prisma.changeProposal.create({ data: {
    runId: run.id, source: p.source, entityType: p.entityType, op: reverse.op, matchKey: p.matchKey, entityId: reverse.entityId,
    after: reverse.after as Prisma.InputJsonValue, status: "APPROVED", failedChecks: [], sourceUrl: p.sourceUrl,
    reviewedBy, reviewNote: `undo of ${p.id}`,
  } });
  const res = await applyProposals([r.id], { status: "APPROVED", reviewedBy });
  await prisma.updateRun.update({ where: { id: run.id }, data: { status: res.failed.length ? "failed" : "applied", finishedAt: new Date() } });
  if (res.failed.length) throw new Error(`undo of ${p.id} failed`);
  return r.id;
}
