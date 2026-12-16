import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { applyProposals } from "./apply/apply";
import { changedDocs, saveSnapshots } from "./fetch";
import { guardRun } from "./guard";
import { matchPerson, type PersonRow } from "./match";
import { validate } from "./rules";
import type { MatchCandidate, Proposal, RunStatus, SourceAdapter } from "./types";

const log = createLogger("UPDATER");

/** JSON with sorted keys: jsonb reorders keys, so compare stored and new `after` this way. */
export const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));

interface Staged { p: Proposal; entityId: string | null; failedChecks: string[]; candidates: MatchCandidate[] | null }

/** One adapter end to end: fetch → hash check → parse → match → validate → guard → apply or queue (Decision 8). */
export async function runAdapter(adapter: SourceAdapter, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const run = await prisma.updateRun.create({ data: { source: adapter.id, status: "running", startedAt: now } });
  try {
    const docs = await adapter.fetch();
    const changed = await changedDocs(adapter.id, docs);
    const parsed: Proposal[] = [];
    for (const d of changed) parsed.push(...(await adapter.parse(d)));

    // Skip a proposal identical to one still open (Story 5.1 Decision 7).
    const open = parsed.length ? await prisma.changeProposal.findMany({
      where: { source: adapter.id, status: { in: ["PENDING", "NEEDS_REVIEW"] }, matchKey: { in: parsed.map((p) => p.matchKey) } },
      select: { matchKey: true, op: true, after: true },
    }) : [];
    const openKeys = new Set(open.map((o) => `${o.matchKey}|${o.op}|${stableJson(o.after)}`));
    const fresh = parsed.filter((p) => !openKeys.has(`${p.matchKey}|${p.op}|${stableJson(p.after)}`));

    const hints = fresh.flatMap((p) => (p.person ? [p.person] : []));
    const [people, ext] = hints.length ? await Promise.all([
      prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true } }) as Promise<PersonRow[]>,
      prisma.externalId.findMany({ where: { OR: hints.map((h) => ({ system: h.system, value: h.value })) }, select: { system: true, value: true, entityId: true } }),
    ]) : [[] as PersonRow[], []];
    const extMap = new Map(ext.map((e) => [`${e.system}:${e.value}`, e.entityId]));

    const staged: Staged[] = fresh.map((p) => {
      const failedChecks = validate(p, { now });
      let entityId = p.entityId ?? null, candidates: MatchCandidate[] | null = null;
      if (p.person && !entityId) {
        if (p.op === "create") {
          if (extMap.has(`${p.person.system}:${p.person.value}`)) failedChecks.push("exists");
        } else {
          const m = matchPerson(p.person, people, extMap);
          if ("personId" in m) entityId = m.personId;
          else { failedChecks.push(m.failed); candidates = m.candidates; }
        }
      }
      return { p, entityId, failedChecks, candidates };
    });

    const rows = await prisma.$transaction(staged.map((s) => prisma.changeProposal.create({ data: {
      runId: run.id, source: adapter.id, entityType: s.p.entityType, op: s.p.op, matchKey: s.p.matchKey, entityId: s.entityId,
      after: s.p.after as Prisma.InputJsonValue, person: (s.p.person ?? undefined) as Prisma.InputJsonValue | undefined,
      status: s.failedChecks.length ? "NEEDS_REVIEW" : "PENDING", failedChecks: s.failedChecks,
      candidates: (s.candidates ?? undefined) as Prisma.InputJsonValue | undefined, sourceUrl: s.p.sourceUrl,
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
    await prisma.updateRun.update({ where: { id: run.id }, data: { status, heldReason, finishedAt: new Date() } });
    const counts = {
      docs: docs.length, skipped: docs.length - changed.length, proposals: parsed.length, duplicates: parsed.length - fresh.length,
      applied: applied.length, review: rows.length - clean.length + (heldReason ? clean.length : 0), failed: failed.length,
    };
    log.info("run finished", { source: adapter.id, runId: run.id, status, ...counts });
    return { runId: run.id, status, heldReason, counts };
  } catch (e) {
    await prisma.updateRun.update({ where: { id: run.id }, data: { status: "failed", finishedAt: new Date() } }).catch(() => {});
    log.error("run failed", { source: adapter.id, runId: run.id, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
