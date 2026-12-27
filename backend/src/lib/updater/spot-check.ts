import type { ReviewBatch } from "@prisma/client";
import { prisma } from "@/lib/db";
import { randomSample } from "@/lib/random";
import { flagDuplicates } from "./apply/duplicates";
import { UNDO_NOTE } from "./apply/types";
import { ReviewConflict, ReviewNotFound } from "./review-errors";

// Spot-check of a held run's group before its bulk approval (Story 8.10, CV-FR-21). A group is one run's clean proposals
// of one entity type, op and adapter label, so a sample speaks for rows of its own kind. Proposals with a failed check
// (a possible duplicate, an unmatched person, an overlap) are never bulk-approved: each needs its own answer.

export const SAMPLE_SIZE = 10;
/** Entity types with a larger sample. Affidavits: 30 of an Election's first imports are read one by one (Story 10.10). */
const SAMPLE_SIZES: Record<string, number> = { affidavit: 30 };
export const OPEN = { status: "NEEDS_REVIEW", appliedAt: null } as const;
/** Clean proposals held by the run guard: reviewed on their run's card (Story 5.3, Decision 2). */
export const HELD_ROW = { ...OPEN, failedChecks: { isEmpty: true } } as const;
export const MATCHED_NOTE = "matched to existing person";
export const EDITED_NOTE = "edited: ";

export interface Group { runId: string; entityType: string; op: string; reviewGroup: string }
export const groupKey = (g: Group) => JSON.stringify([g.runId, g.entityType, g.op, g.reviewGroup]);
/** The proposals of a group still waiting. */
export const groupWhere = (g: Group) => ({ runId: g.runId, entityType: g.entityType, op: g.op, reviewGroup: g.reviewGroup, ...HELD_ROW });

/** "passed": every sampled proposal was approved as it was. "blocked": one was rejected, edited, re-matched or undone. */
export type CheckState = "checking" | "passed" | "blocked";
export type Checked = ReviewBatch & { state: CheckState; pending: string[] };

/** Read from the sampled proposals each time, so no action on them can be missed. */
export async function spotChecks(batches: ReviewBatch[]): Promise<Checked[]> {
  const ids = batches.flatMap((b) => b.sampleIds);
  if (!ids.length) return [];
  const [rows, undos] = await Promise.all([
    prisma.changeProposal.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, appliedAt: true, reviewNote: true } }),
    prisma.changeProposal.findMany({ where: { reviewNote: { in: ids.map((id) => `${UNDO_NOTE}${id}`) }, NOT: { appliedAt: null } }, select: { reviewNote: true } }),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const undone = new Set(undos.map((u) => u.reviewNote));
  const passed = (id: string) => {
    const r = byId.get(id);
    return r?.status === "APPROVED" && !!r.appliedAt && !undone.has(`${UNDO_NOTE}${id}`)
      && !r.reviewNote?.startsWith(EDITED_NOTE) && !r.reviewNote?.startsWith(MATCHED_NOTE);
  };
  return batches.map((b) => {
    const pending = b.sampleIds.filter((id) => byId.get(id)?.status === "NEEDS_REVIEW");
    const state = b.sampleIds.some((id) => !pending.includes(id) && !passed(id)) ? "blocked" : pending.length ? "checking" : "passed";
    return { ...b, state, pending };
  });
}

/** Draws the group's sample, once: SAMPLE_SIZE (or its SAMPLE_SIZES entry) random proposals, or all when there are fewer. */
export async function drawSpotCheck(g: Group, reviewer: string) {
  const run = await prisma.updateRun.findUnique({ where: { id: g.runId }, select: { status: true } });
  if (!run) throw new ReviewNotFound(`run ${g.runId} not found`);
  if (run.status !== "held") throw new ReviewConflict(`run ${g.runId} is ${run.status}`);
  const group = (await prisma.changeProposal.findMany({ where: groupWhere(g), select: { id: true } })).map((r) => r.id);
  // Before the draw: a duplicate in the sample would fail the whole group when the reviewer picks the stored person.
  const duplicates = new Set(await flagDuplicates(group));
  const ids = group.filter((id) => !duplicates.has(id));
  if (!ids.length) throw new ReviewNotFound("the group has no held change");
  const sampleIds = randomSample(ids, SAMPLE_SIZES[g.entityType] ?? SAMPLE_SIZE);
  const { runId, entityType, op, reviewGroup } = g;
  try {
    const b = await prisma.reviewBatch.create({ data: { runId, entityType, op, reviewGroup, sampleIds, createdBy: reviewer }, select: { id: true } });
    return { batchId: b.id, sample: sampleIds.length, total: ids.length };
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new ReviewConflict("the group's spot-check is already drawn");
    throw e;
  }
}
