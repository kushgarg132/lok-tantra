import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { applyProposals } from "./apply/apply";
import { undo } from "./apply/undo";
import { stableJson } from "./json";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected, ReviewStale } from "./review-errors";
import { groupKey, groupWhere, HELD_ROW, MATCHED_NOTE, OPEN, spotChecks } from "./spot-check";
import type { AiRequest, PersonHint } from "./types";

// Review Queue (Story 5.3): human decisions on held proposals. Domain rows are written only through applyProposals.

/** Identity and input keys: an edit cannot point a proposal at another person, office or statement. */
const LOCKED = new Set(["personQid", "personId", "positionId", "statementId", "label", "invalid", "electionId", "jurisdictionId"]);
export const STALE_RULE = "updater.review-stale";
export const HELD_RULE = "updater.held";
const STALE_DAYS = 7;

const SELECT = {
  id: true, runId: true, source: true, entityType: true, op: true, matchKey: true, entityId: true, before: true, after: true,
  status: true, failedChecks: true, candidates: true, person: true, aiGenerated: true, aiPending: true, aiInput: true, sourceUrl: true, reviewedBy: true,
  reviewNote: true, createdAt: true, appliedAt: true, kind: true,
} as const;

/** What the reviewer saw of `after`: approve answers 409 when it changed since (a late AI fill, another edit; Story 5.7). */
export const afterHash = (after: unknown) => createHash("sha256").update(stableJson(after)).digest("hex").slice(0, 16);
/** Characters of the model's input shown in the queue. */
const AI_INPUT_SHOWN = 1_000;
const shownAiInput = (v: Prisma.JsonValue) => ((v as AiRequest[] | null) ?? []).map((r) => ({
  kind: r.kind, text: r.text.slice(0, AI_INPUT_SHOWN), truncated: r.text.length > AI_INPUT_SHOWN, done: !!r.done, gaveUp: !!r.gaveUp,
}));

export type Edits = Record<string, string | boolean | number | null>;
/** A number field takes a number, or a whole-number string ("7"), stored as a number (Story 5.11: a bench size). */
const asNumber = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : undefined);

export async function listProposals(q: { view: "review" | "applied"; source?: string; entityType?: string; limit: number; offset: number }) {
  // A held run's clean proposals wait on its card, until a failed spot-check leaves them to be reviewed one by one.
  const blocked = q.view === "review"
    ? (await spotChecks(await prisma.reviewBatch.findMany({ where: { run: { status: "held" } } }))).filter((b) => b.state === "blocked") : [];
  const where: Prisma.ChangeProposalWhereInput = {
    ...(q.source ? { source: q.source } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.view === "review"
      ? { ...OPEN, OR: [{ NOT: { failedChecks: { isEmpty: true }, run: { status: "held" } } }, ...blocked.map(groupWhere)] }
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
  return {
    data: (q.view === "review" ? await withOffices(await withCandidates(data)) : data).map((p) => ({ ...p, aiInput: p.aiInput ? shownAiInput(p.aiInput) : null, afterHash: afterHash(p.after) })),
    total, limit: q.limit, offset: q.offset, sources: sources.map((s) => s.source),
  };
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
  const ids = runs.map((r) => r.id);
  // "person" sorts before "tenure": approve people first, their tenures need them.
  const groups = ids.length ? await prisma.changeProposal.groupBy({
    by: ["runId", "entityType", "op", "reviewGroup"], where: { runId: { in: ids }, ...HELD_ROW }, _count: { _all: true },
    orderBy: [{ entityType: "asc" }, { op: "asc" }, { reviewGroup: "asc" }],
  }) : [];
  const checks = new Map((await spotChecks(ids.length ? await prisma.reviewBatch.findMany({ where: { runId: { in: ids } } }) : [])).map((b) => [groupKey(b), b]));
  const waiting = Array.from(checks.values()).filter((b) => b.state === "checking").flatMap((b) => b.pending);
  const samples = waiting.length ? await prisma.changeProposal.findMany({ where: { id: { in: waiting } }, select: SELECT, orderBy: { id: "asc" } }) : [];
  const data = runs.map((r) => {
    const mine = groups.filter((g) => g.runId === r.id).map((g) => {
      const b = checks.get(groupKey(g));
      return {
        entityType: g.entityType, op: g.op, reviewGroup: g.reviewGroup, open: g._count._all,
        batch: b ? { id: b.id, state: b.state, size: b.sampleIds.length, pending: samples.filter((s) => b.pending.includes(s.id)) } : null,
      };
    });
    const counts: Record<string, number> = {};
    for (const g of mine) counts[g.op] = (counts[g.op] ?? 0) + g.open;
    return { ...r, counts, groups: mine };
  });
  return { data, total, limit: q.limit, offset: q.offset };
}

async function openProposal(id: string) {
  const p = await prisma.changeProposal.findUnique({ where: { id }, select: {
    id: true, runId: true, status: true, appliedAt: true, after: true, entityType: true, op: true, person: true, source: true, candidates: true, reviewNote: true,
    kind: true, aiPending: true,
  } });
  if (!p) throw new ReviewNotFound(`proposal ${id} not found`);
  if (p.status !== "NEEDS_REVIEW" || p.appliedAt) throw new ReviewConflict(`proposal ${id} is ${p.status}`);
  return p;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/** Reviewer notes are stored prefixed, so they can never read as the system's markers ("undo of …", "matched to …"). */
const noteText = (note?: string) => (note ? `note: ${note}` : "");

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

/**
 * The next run re-parses every doc of the source, so held tenures waiting on a person are re-checked (Decision 6).
 * Only the hash goes: without the item count the next run would skip the zero-items check and the row-count hold (Story 8.8).
 */
// shortcut: clears every doc of the source, per-doc keys when a source has hundreds of docs.
export async function refreshSource(source: string) {
  await prisma.sourceSnapshot.updateMany({ where: { source }, data: { contentHash: "" } });
}

/**
 * A held run with no guard-held proposal left is closed and its alert resolved. `status` is the run-level decision;
 * after single-item actions it is "applied" when any of its proposals applied, else "rejected". A run held for its
 * row count waits for the run-level decision: its proposals do not answer whether the lower count is right (Story 8.8).
 */
export async function settleRun(runId: string, status?: "applied" | "rejected") {
  const run = await prisma.updateRun.findUnique({ where: { id: runId }, select: { status: true, source: true, shrunk: true } });
  if (run?.status !== "held" || (!status && shrunkOf(run).length) || (await prisma.changeProposal.count({ where: { runId, ...HELD_ROW } }))) return;
  const next = status ?? ((await prisma.changeProposal.count({ where: { runId, status: "APPROVED" } })) ? "applied" : "rejected");
  await prisma.updateRun.updateMany({ where: { id: runId, status: "held" }, data: { status: next } });
  await resolveHeldAlert(run.source);
}

/**
 * Approve, or edit then approve. Rules are not re-run: approving is the human override; the applier keeps the hard invariants.
 * `afterHash`: what the reviewer saw (409 when `after` changed since). A proposal whose AI field is still pending needs
 * `allowPending` (approved without it; Story 5.7).
 */
export async function approve(id: string, reviewer: string, edits: Edits = {}, note?: string, opts: { afterHash?: string; allowPending?: boolean } = {}) {
  const p = await openProposal(id);
  if (p.kind === "error_report") return acceptReport(p, reviewer, edits, note);
  const after = p.after as Record<string, unknown>;
  if (opts.afterHash && opts.afterHash !== afterHash(after)) throw new ReviewStale(`proposal ${id} changed since it was shown`);
  if (p.aiPending && !opts.allowPending) throw new ReviewStale(`proposal ${id}: its AI field is still pending (approve without it, or wait for the next run)`);
  const keys = Object.keys(edits);
  let original: Record<string, unknown> | undefined;
  let restore: Restore | undefined;
  if (keys.length) {
    // Only text, boolean, number or empty values already in `after`, keeping their type (an empty one may take any of them).
    edits = { ...edits };
    const bad = keys.filter((k) => {
      if (LOCKED.has(k) || !own(after, k)) return true;
      const old = after[k], v = edits[k];
      if (typeof old === "number") {
        if (v === null) return false;
        const n = asNumber(v);
        if (n === undefined) return true;
        edits[k] = n;
        return false;
      }
      if (old !== null && typeof old !== "string" && typeof old !== "boolean") return true;
      if (old === null && typeof v === "number" && !Number.isFinite(v)) return true;
      return old !== null && v !== null && typeof v !== typeof old;
    });
    if (bad.length) throw new ReviewInvalid(`not editable: ${bad.join(", ")}`);
    original = Object.fromEntries(keys.map((k) => [k, after[k]]));
    restore = { after: after as Prisma.InputJsonValue, reviewNote: p.reviewNote };
    // The original values are recorded in the same guarded write as the edit (Decision 3).
    // Guarded on `after` as read: a late AI fill in between must not be approved unseen.
    const n = await prisma.changeProposal.updateMany({ where: { id, ...OPEN, after: { equals: after as Prisma.InputJsonValue } }, data: {
      after: { ...after, ...edits } as Prisma.InputJsonValue, reviewNote: `edited: ${JSON.stringify(original)}`,
    } });
    if (!n.count) throw new ReviewConflict(`proposal ${id} already handled`);
  }
  await applyReviewed(id, reviewer, restore);
  // Always rewritten: an earlier failure reason must not stay on an approved item.
  const reviewNote = [original ? `edited: ${JSON.stringify(original)}` : "", noteText(note)].filter(Boolean).join(" | ");
  await prisma.changeProposal.update({ where: { id }, data: { reviewNote: reviewNote || null, ...(p.aiPending ? { aiPending: false } : {}) } });
  await settleRun(p.runId);
  if (p.entityType === "person") await refreshSource(p.source);
  return { edited: original ?? null };
}

/**
 * An error report changes no data (Story 13.4): approving marks it accepted, the fix itself goes in by hand entry.
 * Its run is the day's synthetic run, never held, so there is nothing to settle.
 */
async function acceptReport(p: { id: string }, reviewer: string, edits: Edits, note?: string) {
  if (Object.keys(edits).length) throw new ReviewInvalid("an error report cannot be edited: fix the Fact by hand entry");
  const n = await prisma.changeProposal.updateMany({ where: { id: p.id, ...OPEN }, data: { status: "APPROVED", reviewedBy: reviewer, reviewNote: noteText(note) || null } });
  if (!n.count) throw new ReviewConflict(`proposal ${p.id} already handled`);
  return { edited: null };
}

export async function reject(id: string, reviewer: string, note?: string) {
  const p = await openProposal(id);
  const n = await prisma.changeProposal.updateMany({ where: { id, ...OPEN }, data: { status: "REJECTED", reviewedBy: reviewer, reviewNote: noteText(note) || null } });
  if (!n.count) throw new ReviewConflict(`proposal ${id} already handled`);
  await settleRun(p.runId);
}

/** sansad.in's second number for one member: both records have Houses and share none (two people sat in a shared one). */
async function otherHouses(tx: Prisma.TransactionClient, hint: PersonHint, after: unknown, personId: string): Promise<boolean> {
  const terms = (after as { lokSabhaTerms?: number[] } | null)?.lokSabhaTerms ?? [];
  if (hint.system !== "sansad-ls" || !terms.length) return false;
  const stored = (await tx.person.findUnique({ where: { id: personId }, select: { lokSabhaTerms: true } }))?.lokSabhaTerms ?? [];
  return stored.length > 0 && !terms.some((t) => stored.includes(t));
}

/** Same-named people for a possible duplicate flagged against another new person of its run: nobody was stored yet to offer. */
async function withCandidates<T extends { op: string; entityType: string; failedChecks: string[]; candidates: unknown; after: unknown }>(rows: T[]): Promise<T[]> {
  const nameOf = (p: T) => String((p.after as { name?: unknown } | null)?.name ?? "");
  const bare = rows.filter((p) => p.entityType === "person" && p.op === "create" && p.failedChecks.includes("possible_duplicate") && !(p.candidates as unknown[] | null)?.length && nameOf(p));
  if (!bare.length) return rows;
  const people = await prisma.person.findMany({
    where: { OR: Array.from(new Set(bare.map(nameOf))).map((n) => ({ name: { equals: n, mode: "insensitive" as const } })) },
    select: { id: true, name: true, lokSabhaTerms: true },
  });
  return rows.map((p) => (bare.includes(p) ? { ...p, candidates: people.filter((x) => x.name.toLowerCase() === nameOf(p).toLowerCase())
    .map((x) => ({ personId: x.id, name: x.lokSabhaTerms?.length ? `${x.name}, Lok Sabha ${x.lokSabhaTerms.join(", ")}` : x.name, score: 1 })) } : p));
}

/** Each candidate with the offices they hold now: namesakes are told apart by seat and State. */
export async function withOffices<T extends { candidates: unknown }>(rows: T[]): Promise<T[]> {
  const of = (p: T) => (Array.isArray(p.candidates) ? p.candidates : []) as { personId: string; name: string }[];
  const ids = Array.from(new Set(rows.flatMap((p) => of(p).map((c) => c.personId))));
  if (!ids.length) return rows;
  const open = await prisma.tenure.findMany({ where: { personId: { in: ids }, endDate: null }, select: { personId: true, position: { select: { title: true } } } });
  const office = (id: string) => open.filter((t) => t.personId === id).map((t) => t.position.title).join("; ") || "no current office on record";
  return rows.map((p) => (of(p).length ? { ...p, candidates: of(p).map((c) => ({ ...c, name: `${c.name}, ${office(c.personId)}` })) } : p));
}

/**
 * Says which existing person the proposal's source record is, and saves the ExternalId so rule 1 matches next time.
 * A person create becomes APPROVED with no new row; a person or activity update is then applied to that person.
 */
export async function pickCandidate(id: string, personId: string, reviewer: string) {
  const p = await openProposal(id);
  const hint = p.person as PersonHint | null;
  if (p.kind === "error_report") throw new ReviewInvalid("an error report has no person to match");
  // An MP's activity row names its person too, and has no other way to be matched by hand.
  if (p.entityType !== "person" && p.entityType !== "activity") throw new ReviewInvalid(`a ${p.entityType} proposal has no person to match`);
  if (!hint) throw new ReviewInvalid("proposal has no person to match");
  if (!(await prisma.person.findUnique({ where: { id: personId }, select: { id: true } }))) throw new ReviewInvalid(`person ${personId} not found`);
  const isCreate = p.op === "create";

  await prisma.$transaction(async (tx) => {
    // One id per person per system: a second one would merge two people of the source. sansad.in is the exception: it
    // gives some members a new number in a later House.
    const other = await tx.externalId.findFirst({
      where: { entityType: "person", entityId: personId, system: hint.system, NOT: { value: hint.value } }, select: { value: true },
    });
    if (other && !(await otherHouses(tx, hint, p.after, personId))) throw new ReviewRejected(`person ${personId} already has ${hint.system} id ${other.value}`);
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

  if (!isCreate) {
    await applyReviewed(id, reviewer);
    await prisma.changeProposal.update({ where: { id }, data: { reviewNote: `${MATCHED_NOTE} ${personId}` } }); // fails a spot-check it was drawn for
  }
  await settleRun(p.runId);
  await refreshSource(p.source);
  const candidates = (p.candidates ?? []) as { personId: string }[];
  return { fromCandidates: Array.isArray(candidates) && candidates.some((c) => c.personId === personId) };
}

/** Undo through apply/undo.ts. Its refusals (plain Errors) are 422; Prisma "not found" is 404; anything else stays a 500. */
export async function undoProposal(id: string, reviewer: string, runId?: string) {
  const p = await prisma.changeProposal.findUnique({ where: { id }, select: { op: true, reviewNote: true, kind: true } });
  if (!p) throw new ReviewNotFound(`proposal ${id} not found`);
  if (p.kind === "error_report") throw new ReviewRejected("an error report changed nothing, there is nothing to undo");
  // A candidate pick created nothing: undoing it as a create would delete the person who already existed.
  if (p.op === "create" && p.reviewNote?.startsWith(MATCHED_NOTE)) throw new ReviewRejected("matched to an existing person, nothing was created to undo");
  try {
    return { undoneBy: await undo(id, reviewer, runId) };
  } catch (e) {
    if ((e as { code?: string })?.code === "P2025") throw new ReviewNotFound(`proposal ${id} not found`);
    if (e instanceof Error && e.constructor === Error) throw new ReviewRejected(e.message);
    throw e;
  }
}

async function heldRun(runId: string) {
  const run = await prisma.updateRun.findUnique({ where: { id: runId }, select: { id: true, status: true, source: true, shrunk: true, startedAt: true } });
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
 * The run-level approval: accepts the lower row counts of a run whose changes are all handled. The changes themselves
 * go through their groups' spot-checks (bulk.ts, Story 8.10), so nothing is applied in bulk unseen.
 */
export async function approveRun(runId: string) {
  const run = await heldRun(runId);
  const left = await prisma.changeProposal.count({ where: { runId, ...HELD_ROW } });
  if (left) throw new ReviewRejected(`${left} held change(s) need their spot-check first`);
  // Accept the lower counts. The hash stays old, so the next run re-parses the doc, compares with this count and passes.
  // A snapshot saved after this run started is a newer parse (the source recovered): its count stands.
  for (const d of shrunkOf(run)) await prisma.sourceSnapshot.updateMany({
    where: { source: run.source, key: d.key, itemCount: d.prevItems, fetchedAt: { lte: run.startedAt } }, data: { itemCount: d.items },
  });
  await settleRun(runId, "applied");
}

export async function rejectRun(runId: string, reviewer: string, note?: string) {
  await heldRun(runId);
  const n = await prisma.changeProposal.updateMany({ where: { runId, ...HELD_ROW }, data: { status: "REJECTED", reviewedBy: reviewer, reviewNote: noteText(note) || null } });
  await settleRun(runId, "rejected");
  return { rejected: n.count };
}

/** Open review items at which expansion adapters and `pauseImports` pause (CV-NFR-14): REVIEW_QUEUE_PAUSE_AT, else 50. */
export function reviewQueuePauseAt(): number {
  const v = process.env.REVIEW_QUEUE_PAUSE_AT?.trim() ?? "";
  return /^\d+$/.test(v) && Number(v) >= 1 ? Number(v) : 50;
}

/** Items waiting in the Review Queue, for the expansion pause (CV-NFR-14, Story 8.8). */
// Error reports are left out: a burst of public reports must not pause the feeds (Story 13.4).
// Rows waiting for a person or a Tenure to be approved are not human work: they clear on the next run (Story 9.5 review).
export const openReviewCount = () => prisma.changeProposal.count({
  where: { ...OPEN, NOT: { OR: [{ kind: "error_report" }, { failedChecks: { hasSome: ["person_pending", "tenure_pending"] } }] } },
});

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
