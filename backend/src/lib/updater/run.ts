import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { applyProposals } from "./apply/apply";
import { applierFor } from "./apply/index";
import type { Tx } from "./apply/types";
import { changedDocs, saveSnapshots } from "./fetch";
import { guardRun } from "./guard";
import { stableJson } from "./json";
import { extKey, matchPerson, type PersonRow } from "./match";
import { validate } from "./rules";
import type { MatchCandidate, Proposal, RunStatus, SourceAdapter } from "./types";

export { stableJson };

const log = createLogger("UPDATER");

/** Changed docs parsed to nothing after a run that had items: the source layout probably changed (Story 5.2). */
export class ZeroItemsError extends Error {
  constructor(readonly adapterId: string, readonly previousItems: number) {
    super(`${adapterId}: zero items parsed, previous run had ${previousItems}`);
    this.name = "ZeroItemsError";
  }
}

interface Staged { p: Proposal; entityId: string | null; failedChecks: string[]; candidates: MatchCandidate[] | null }

const proposalKey = (p: Pick<Proposal, "matchKey" | "op" | "after">) => `${p.matchKey}|${p.op}|${stableJson(p.after)}`;

/** Resolves the target person, or records why it cannot be (Story 5.1 Decision 1, AC 4). */
function matchStage(s: Staged, people: PersonRow[], extMap: Map<string, string>, hintsSeen: Set<string>) {
  const { p } = s;
  if (p.entityType === "person" && p.op === "create") {
    if (!p.person) { s.failedChecks.push("no_hint"); return; }
    const key = extKey(p.person.system, p.person.value);
    const m = matchPerson(p.person, people, extMap);
    if (hintsSeen.has(key) || "personId" in m) {
      s.failedChecks.push("exists");
      if ("personId" in m) s.candidates = people.filter((x) => x.id === m.personId).map((x) => ({ personId: x.id, name: x.name, score: 1 }));
    }
    hintsSeen.add(key);
    return;
  }
  if (!p.person || s.entityId) return;
  const m = matchPerson(p.person, people, extMap);
  if ("personId" in m) s.entityId = m.personId;
  else { s.failedChecks.push(m.failed); s.candidates = m.candidates; }
}

/** True when an update would write the values already stored (dropped before the guard). */
async function isNoOp(s: Staged): Promise<boolean> {
  if (s.p.op !== "update" || !s.entityId || s.failedChecks.length) return false;
  let current: Record<string, unknown> | null;
  try { current = await applierFor(s.p.entityType).load(prisma as unknown as Tx, s.entityId); } catch { return false; }
  return !!current && Object.keys(s.p.after).every((k) => stableJson(current![k] ?? null) === stableJson(s.p.after[k] ?? null));
}

/** One adapter end to end: fetch → hash check → parse → match → validate → guard → apply or queue (Decision 8). */
export async function runAdapter(adapter: SourceAdapter, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const run = await prisma.updateRun.create({ data: { source: adapter.id, status: "running", startedAt: now } });
  try {
    const docs = await adapter.fetch();
    const changed = await changedDocs(adapter.id, docs);
    const parsed: Proposal[] = [];
    for (const d of changed) parsed.push(...(await adapter.parse(d)));
    if (adapter.expectsItems && changed.length > 0 && parsed.length === 0) {
      const prev = await prisma.updateRun.findFirst({
        where: { source: adapter.id, itemCount: { not: null }, id: { not: run.id } }, orderBy: { startedAt: "desc" }, select: { itemCount: true },
      });
      if (prev?.itemCount) throw new ZeroItemsError(adapter.id, prev.itemCount);
    }

    // Skip repeats inside this run and proposals identical to one still open (Decision 7).
    const valid = parsed.filter((p) => p && typeof p.after === "object" && p.after !== null);
    const open = valid.length ? await prisma.changeProposal.findMany({
      where: { source: adapter.id, status: { in: ["PENDING", "NEEDS_REVIEW"] }, matchKey: { in: valid.map((p) => p.matchKey) } },
      select: { matchKey: true, op: true, after: true },
    }) : [];
    const seen = new Set(open.map((o) => proposalKey(o as Pick<Proposal, "matchKey" | "op" | "after">)));
    const fresh = parsed.filter((p) => {
      if (!valid.includes(p)) return true; // validate() reports it as after_invalid
      const k = proposalKey(p);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const hints = fresh.flatMap((p) => (p?.person ? [p.person] : []));
    const [people, ext] = hints.length ? await Promise.all([
      prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true } }) as Promise<PersonRow[]>,
      prisma.externalId.findMany({
        where: { entityType: "person", OR: hints.map((h) => ({ system: h.system, value: h.value })) },
        select: { system: true, value: true, entityId: true },
      }),
    ]) : [[] as PersonRow[], []];
    const extMap = new Map(ext.map((e) => [extKey(e.system, e.value), e.entityId]));

    const hintsSeen = new Set<string>();
    const staged: Staged[] = [];
    let unchanged = 0;
    for (const p of fresh) {
      const s: Staged = { p, entityId: p.entityId ?? null, failedChecks: validate(p, { now }), candidates: null };
      if (!s.failedChecks.includes("after_invalid")) matchStage(s, people, extMap, hintsSeen);
      if (await isNoOp(s)) { unchanged++; continue; }
      staged.push(s);
    }

    const rows = await prisma.$transaction(staged.map((s) => prisma.changeProposal.create({ data: {
      runId: run.id, source: adapter.id, entityType: String(s.p.entityType), op: String(s.p.op), matchKey: String(s.p.matchKey), entityId: s.entityId,
      after: (s.failedChecks.includes("after_invalid") ? { invalid: stableJson(s.p.after) ?? null } : s.p.after) as Prisma.InputJsonValue,
      person: (s.p.person ?? undefined) as Prisma.InputJsonValue | undefined,
      status: s.failedChecks.length ? "NEEDS_REVIEW" : "PENDING", failedChecks: s.failedChecks,
      candidates: (s.candidates ?? undefined) as Prisma.InputJsonValue | undefined, sourceUrl: String(s.p.sourceUrl),
    }, select: { id: true, op: true, status: true } })));

    const clean = rows.filter((r) => r.status === "PENDING");
    const heldReason = clean.length ? guardRun(clean, await adapter.recordCounts()) : null;
    let status: RunStatus = "applied", applied: string[] = [], failed: string[] = [];
    if (heldReason) {
      status = "held";
      await prisma.changeProposal.updateMany({ where: { id: { in: clean.map((r) => r.id) } }, data: { status: "NEEDS_REVIEW" } });
      log.warn("run held", { source: adapter.id, runId: run.id, heldReason });
    } else {
      ({ applied, failed } = await applyProposals(clean.map((r) => r.id), { status: "AUTO_APPLIED" }));
    }

    await saveSnapshots(adapter.id, changed, now);
    await prisma.updateRun.update({ where: { id: run.id }, data: { status, heldReason, itemCount: changed.length ? parsed.length : null, finishedAt: new Date() } });
    const counts = {
      docs: docs.length, skipped: docs.length - changed.length, proposals: parsed.length, duplicates: parsed.length - fresh.length, unchanged,
      applied: applied.length, review: rows.length - clean.length + (heldReason ? clean.length : 0), failed: failed.length,
    };
    log.info("run finished", { source: adapter.id, runId: run.id, status, ...counts });
    return { runId: run.id, status, heldReason, counts };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Unapplied proposals of a failed run are closed, so the re-parse next run is not taken for a duplicate.
    await prisma.changeProposal.updateMany({ where: { runId: run.id, status: "PENDING", appliedAt: null }, data: { status: "FAILED", reviewNote: `run failed: ${msg}` } }).catch(() => {});
    await prisma.updateRun.update({ where: { id: run.id }, data: { status: "failed", finishedAt: new Date() } }).catch(() => {});
    log.error("run failed", { source: adapter.id, runId: run.id, error: msg });
    throw e;
  }
}
