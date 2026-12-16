import type { ChangeProposal, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import type { PersonHint } from "../types";
import { applierFor } from "./index";
import type { Fields, Tx } from "./types";

const log = createLogger("UPDATER");

class ProposalError extends Error {
  constructor(readonly proposalId: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

async function applyOne(tx: Tx, p: ChangeProposal, status: "AUTO_APPLIED" | "APPROVED", reviewedBy: string | undefined, sourceIds: Map<string, string>) {
  const applier = applierFor(p.entityType);
  const before = p.entityId ? await applier.load(tx, p.entityId) : null;
  if (p.entityId && before === null) throw new Error(`${p.entityType} ${p.entityId} not found`);
  const { entityId, afterCommit } = await applier.apply(tx, p);

  if (p.op === "delete") await tx.externalId.deleteMany({ where: { entityType: p.entityType, entityId } });
  const hint = p.person as PersonHint | null;
  if (hint && p.entityType === "person" && p.op !== "delete") {
    // A rule-2 match, a candidate picked in review, or a new person: rule 1 matches it next time.
    await tx.externalId.upsert({
      where: { system_value: { system: hint.system, value: hint.value } },
      create: { entityType: "person", entityId, system: hint.system, value: hint.value }, update: {},
    });
  }

  let sourceId = sourceIds.get(p.source);
  if (!sourceId) {
    sourceId = (await tx.dataSource.upsert({ where: { name: p.source }, create: { name: p.source, url: p.sourceUrl }, update: {}, select: { id: true } })).id;
    sourceIds.set(p.source, sourceId);
  }
  const run = await tx.updateRun.findUniqueOrThrow({ where: { id: p.runId }, select: { startedAt: true } });
  await tx.dataProvenance.create({ data: {
    entityType: p.entityType, entityId, sourceId, fetchedAt: run.startedAt, confidence: 1.0, verificationStatus: "VERIFIED",
    rawData: { sourceUrl: p.sourceUrl, proposalId: p.id },
  } });
  await tx.entityEvent.create({ data: {
    entityType: p.entityType, entityId, eventType: `updater.${p.op}`, source: p.source,
    payload: { before: before as Prisma.InputJsonValue, after: p.after as Prisma.InputJsonValue, proposalId: p.id, runId: p.runId } as Prisma.InputJsonObject,
  } });
  await tx.changeProposal.update({ where: { id: p.id }, data: {
    status, entityId, appliedAt: new Date(), reviewedBy: reviewedBy ?? p.reviewedBy,
    before: before === null ? undefined : (before as Prisma.InputJsonValue),
  } });
  return afterCommit;
}

/**
 * Applies the proposals in one transaction. A proposal that throws is marked FAILED and the
 * transaction is re-run without it (Postgres aborts the whole transaction on the first error).
 */
export async function applyProposals(ids: string[], opts: { status: "AUTO_APPLIED" | "APPROVED"; reviewedBy?: string }) {
  if (ids.length === 0) return { applied: [] as string[], failed: [] as string[] };
  const rows = await prisma.changeProposal.findMany({ where: { id: { in: ids } } });
  let pending = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is ChangeProposal => !!r);
  const failed: string[] = [];

  while (pending.length) {
    const hooks: (() => void)[] = [];
    try {
      await prisma.$transaction(async (tx) => {
        const sourceIds = new Map<string, string>();
        for (const p of pending) {
          try {
            const hook = await applyOne(tx, p, opts.status, opts.reviewedBy, sourceIds);
            if (hook) hooks.push(hook);
          } catch (e) { throw new ProposalError(p.id, e); }
        }
      }, { timeout: 60_000 });
      for (const h of hooks) h();
      return { applied: pending.map((p) => p.id), failed };
    } catch (e) {
      if (!(e instanceof ProposalError)) throw e;
      log.warn("proposal failed to apply", { proposalId: e.proposalId, error: e.message });
      await prisma.changeProposal.update({ where: { id: e.proposalId }, data: { status: "FAILED", reviewNote: e.message } });
      failed.push(e.proposalId);
      pending = pending.filter((p) => p.id !== e.proposalId);
    }
  }
  return { applied: [] as string[], failed };
}
