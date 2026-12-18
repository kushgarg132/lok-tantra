import type { ChangeProposal, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import type { PersonHint } from "../types";
import { flagDuplicates } from "./duplicates";
import { applierFor } from "./index";
import { UNDO_NOTE, type Tx } from "./types";

const log = createLogger("UPDATER");

/** Entity types whose id is a Person id: applying one saves the Source's person id (ExternalId), as for a person. */
const PERSON_KEYED = new Set(["person", "activity"]);

/** Statuses a proposal may be applied from; anything else (applied, REJECTED, FAILED) is skipped. */
const APPLICABLE = ["PENDING", "NEEDS_REVIEW", "APPROVED"];

class ProposalError extends Error {
  constructor(readonly proposalId: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}
/** The proposal was applied or closed by someone else meanwhile: leave it as it is. */
class AlreadyHandled extends Error {
  constructor(readonly proposalId: string) { super(`proposal ${proposalId} already handled`); }
}
// Prisma "Transaction API error" (timeout, closed transaction): the whole attempt failed, not one proposal.
const isTxError = (e: unknown) => (e as { code?: string })?.code === "P2028";
/** Base URL of a Source from one of its item URLs. */
export const origin = (url: string) => { try { return new URL(url).origin; } catch { return url; } };

interface Ctx { status: "AUTO_APPLIED" | "APPROVED"; reviewedBy?: string; sourceIds: Map<string, string>; runStarts: Map<string, Date> }

/** Whether the proposal that `p` undoes saved the person's id in the Source. */
async function savedId(tx: Tx, p: ChangeProposal): Promise<boolean> {
  const original = p.reviewNote!.slice(UNDO_NOTE.length);
  const e = await tx.entityEvent.findFirst({ where: { entityId: p.entityId!, payload: { path: ["proposalId"], equals: original } }, select: { payload: true } });
  return (e?.payload as { mapped?: boolean } | null)?.mapped === true;
}

async function applyOne(tx: Tx, p: ChangeProposal, ctx: Ctx) {
  // Claim the row first: a concurrent approval of the same proposal finds nothing to claim.
  const claimed = await tx.changeProposal.updateMany({
    where: { id: p.id, appliedAt: null, status: { in: APPLICABLE } }, data: { appliedAt: new Date() },
  });
  if (claimed.count === 0) throw new AlreadyHandled(p.id);

  let sourceId = ctx.sourceIds.get(p.source);
  if (!sourceId) {
    // Upsert by adapter id: an unregistered Source gets a row with null register fields (permissionStatus "unknown").
    // `url` is the register's base URL, never overwritten by a per-item sourceUrl.
    sourceId = (await tx.source.upsert({ where: { name: p.source }, create: { name: p.source, url: origin(p.sourceUrl) }, update: {}, select: { id: true } })).id;
    ctx.sourceIds.set(p.source, sourceId);
  }
  let startedAt = ctx.runStarts.get(p.runId);
  if (!startedAt) {
    startedAt = (await tx.updateRun.findUniqueOrThrow({ where: { id: p.runId }, select: { startedAt: true } })).startedAt;
    ctx.runStarts.set(p.runId, startedAt);
  }
  // An undo restores old values; it is not a check against the Source, so it leaves lastCheckedAt alone.
  const checkedAt = p.reviewNote?.startsWith(UNDO_NOTE) ? null : startedAt;

  const applier = applierFor(p.entityType);
  const before = p.entityId ? await applier.load(tx, p.entityId) : null;
  if (p.entityId && before === null) throw new Error(`${p.entityType} ${p.entityId} not found`);
  const { entityId, afterCommit } = await applier.apply(tx, p, { sourceId, checkedAt, sourceUrl: p.sourceUrl });

  if (p.op === "delete") await tx.externalId.deleteMany({ where: { entityType: p.entityType, entityId } });
  const hint = p.person as PersonHint | null;
  let mapped = false; // this proposal saved the person's id, so its undo removes it
  if (hint && checkedAt === null && p.op === "update" && await savedId(tx, p)) {
    await tx.externalId.deleteMany({ where: { entityType: "person", entityId, system: hint.system, value: hint.value } });
  } else if (hint && PERSON_KEYED.has(p.entityType) && p.op !== "delete") {
    // A rule-2 match, a candidate picked in review, or a new person: rule 1 matches it next time.
    const key = { system_value: { system: hint.system, value: hint.value } };
    const ext = await tx.externalId.findUnique({ where: key, select: { entityType: true, entityId: true } });
    if (ext && (ext.entityType !== "person" || ext.entityId !== entityId)) {
      throw new Error(`ExternalId ${hint.system}:${hint.value} already maps to ${ext.entityType} ${ext.entityId}`);
    }
    if (!ext) {
      // Checked here too: two proposals matched to one person can both wait in the queue, in different runs.
      const other = await tx.externalId.findFirst({ where: { entityType: "person", entityId, system: hint.system }, select: { value: true } });
      if (other) throw new Error(`person ${entityId} already has ${hint.system} id ${other.value}`);
      await tx.externalId.create({ data: { entityType: "person", entityId, system: hint.system, value: hint.value } });
      mapped = true;
    }
  }

  // Legacy entity-level provenance (deprecated, Story 8.4): still written, never shown.
  await tx.dataProvenance.create({ data: {
    entityType: p.entityType, entityId, sourceId, fetchedAt: startedAt, confidence: 1.0, verificationStatus: "VERIFIED",
    rawData: { sourceUrl: p.sourceUrl, proposalId: p.id },
  } });
  await tx.entityEvent.create({ data: {
    entityType: p.entityType, entityId, eventType: `updater.${p.op}`, source: p.source,
    payload: { before: before as Prisma.InputJsonValue, after: p.after as Prisma.InputJsonValue, proposalId: p.id, runId: p.runId, ...(mapped ? { mapped } : {}) } as Prisma.InputJsonObject,
  } });
  await tx.changeProposal.update({ where: { id: p.id }, data: {
    status: ctx.status, entityId, reviewedBy: ctx.reviewedBy ?? p.reviewedBy,
    before: before === null ? undefined : (before as Prisma.InputJsonValue),
  } });
  return afterCommit;
}

/**
 * Applies the proposals in one transaction. A proposal that throws is marked FAILED and the
 * transaction is re-run without it (Postgres aborts the whole transaction on the first error).
 * A person create that now looks like a stored person goes back to review and counts as failed.
 * Proposals not in an applicable state, or claimed meanwhile, are skipped untouched.
 */
export async function applyProposals(ids: string[], opts: { status: "AUTO_APPLIED" | "APPROVED"; reviewedBy?: string }) {
  const result = { applied: [] as string[], failed: [] as string[], skipped: [] as string[] };
  if (ids.length === 0) return result;
  const rows = await prisma.changeProposal.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  let pending: ChangeProposal[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (r && r.appliedAt === null && APPLICABLE.includes(r.status)) pending.push(r); else result.skipped.push(id);
  }
  const duplicates = await flagDuplicates(pending.map((p) => p.id));
  result.failed.push(...duplicates);
  pending = pending.filter((p) => !duplicates.includes(p.id));

  while (pending.length) {
    const hooks: (() => void)[] = [];
    try {
      const ctx: Ctx = { status: opts.status, reviewedBy: opts.reviewedBy, sourceIds: new Map(), runStarts: new Map() };
      await prisma.$transaction(async (tx) => {
        for (const p of pending) {
          try {
            const hook = await applyOne(tx, p, ctx);
            if (hook) hooks.push(hook);
          } catch (e) {
            if (e instanceof AlreadyHandled || isTxError(e)) throw e;
            throw new ProposalError(p.id, e);
          }
        }
      }, { timeout: 60_000 });
    } catch (e) {
      if (e instanceof AlreadyHandled) {
        result.skipped.push(e.proposalId);
        pending = pending.filter((p) => p.id !== e.proposalId);
        continue;
      }
      if (!(e instanceof ProposalError)) throw e;
      log.warn("proposal failed to apply", { proposalId: e.proposalId, error: e.message });
      await prisma.changeProposal.updateMany({ where: { id: e.proposalId, appliedAt: null }, data: { status: "FAILED", reviewNote: e.message } });
      result.failed.push(e.proposalId);
      pending = pending.filter((p) => p.id !== e.proposalId);
      continue;
    }
    // Committed: a failing hook (e.g. a Neo4j publish) must not turn the run into a failure.
    for (const h of hooks) {
      try { h(); } catch (err) { log.error("afterCommit hook failed", { error: err instanceof Error ? err.message : String(err) }); }
    }
    result.applied.push(...pending.map((p) => p.id));
    break;
  }
  return result;
}
