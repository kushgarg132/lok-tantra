import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import type { ImportMeta } from "@/types/import";
import { LEGISLATURE, SESSION } from "./adapters/activity";
import { applyProposals, origin } from "./apply/apply";
import { applierFor } from "./apply/index";
import { UNDO_NOTE, type Tx } from "./apply/types";
import { AI_TEXT_LIMIT, aiFields, fillAi, type AiBreaker } from "./ai";
import { assertProposals, redactFreeText } from "./contract";
import { changedDocs, saveSnapshots } from "./fetch";
import { guardElection, guardRun, shrinkHold, shrunkDocs, type ElectionRun } from "./guard";
import { stableJson } from "./json";
import { extKey, lookalikes, matchPerson, normalizeName, toCandidates, type PersonRow } from "./match";
import { prepareRules, validate } from "./rules";
import { nameIndex, type NameIndex } from "./similar";
import { reviewFields } from "./rules/policy";
import type { AiRequest, ElectionRef, MatchCandidate, Proposal, RawDoc, RunStatus, RunTrigger, SourceAdapter } from "./types";

export { stableJson };

const log = createLogger("UPDATER");

/** A changed doc parsed to no valid item when its previous parse had items: the source layout probably changed (Story 5.2). */
export class ZeroItemsError extends Error {
  constructor(readonly adapterId: string, readonly runId: string, readonly docs: { key: string; previousItems: number }[]) {
    super(`${adapterId}: zero items parsed from ${docs.map((d) => `${d.key} (previously ${d.previousItems})`).join(", ")}`);
    this.name = "ZeroItemsError";
  }
}

const isValid = (p: Proposal) => !!p && typeof p.after === "object" && p.after !== null;

interface Staged { p: Proposal; entityId: string | null; failedChecks: string[]; candidates: MatchCandidate[] | null; ai?: { requests: AiRequest[]; generated: boolean }; closed?: string; review?: boolean }

/** `after` without the date the Source was read (`fetchedAt` of nested records, Story 5.6): a new read date alone is not new data. */
const identity = (after: Record<string, unknown>) => Object.fromEntries(Object.entries(after ?? {}).map(([k, v]) =>
  [k, v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>), fetchedAt: undefined } : v]));
/** AI-written keys of a proposal: stored ones (`aiKeys`), else those of its own requests (Story 5.7). */
const keysOfAi = (p: { aiKeys?: string[]; ai?: AiRequest[] }) => (p.aiKeys?.length ? p.aiKeys : (p.ai ?? []).flatMap(aiFields));
/** `after` without its AI-written keys, so a re-parse matches a proposal whose AI fields were filled (or set by the adapter). */
const withoutAi = (after: unknown, omit: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(after as Record<string, unknown>).filter(([k]) => !omit.includes(k)));
/** Proposal identity: neither AI-written keys (5.7) nor read dates (5.6) make a proposal new. */
const proposalKey = (p: Pick<Proposal, "matchKey" | "op" | "after"> & { aiKeys?: string[]; ai?: AiRequest[] }) =>
  `${p.matchKey}|${p.op}|${stableJson(identity(withoutAi(p.after, keysOfAi(p))))}`;

/** Failed checks that close a proposal when an AI fill makes it fail them: it could never be applied (Story 5.11 review). */
const CLOSE_ON_AI: Record<string, string> = { bench_below_five: "bench < 5" };

/**
 * The rules again on an AI-filled `after` (they first ran on the adapter's values): new failed checks are added, and one
 * in CLOSE_ON_AI closes the proposal with its note.
 */
async function recheckAfterAi(p: Proposal, failed: string[], now: Date, extra?: Record<string, unknown>): Promise<{ failedChecks: string[]; close: string | null }> {
  const codes = validate(p, { now, extra: extra ?? await prepareRules([p], { now }) }).filter((c) => !failed.includes(c));
  return { failedChecks: [...failed, ...codes], close: codes.map((c) => CLOSE_ON_AI[c]).find(Boolean) ?? null };
}

/**
 * Fills AI fields of this source's open proposals left pending by an earlier run (Story 5.7, AC 4). Changed tries and
 * given-up requests are always saved, so a bad row leaves the queue after AI_MAX_TRIES; an outage opens the breaker and
 * stops the loop. The write only lands while `after` is what was read: a reviewer's edit is never overwritten. Never fails the run.
 */
async function fillPending(source: string, breaker: AiBreaker, now: Date): Promise<number> {
  let filled = 0;
  let rows: { id: string; after: Prisma.JsonValue; aiInput: Prisma.JsonValue; entityType: string; op: string; matchKey: string; sourceUrl: string; failedChecks: string[] }[];
  try {
    rows = await prisma.changeProposal.findMany({
      where: { source, aiPending: true, status: "NEEDS_REVIEW" },
      select: { id: true, after: true, aiInput: true, entityType: true, op: true, matchKey: true, sourceUrl: true, failedChecks: true }, orderBy: { createdAt: "asc" },
    });
  } catch (e) {
    log.error("AI pending fill failed", { source, error: e instanceof Error ? e.message : String(e) });
    return 0;
  }
  for (const r of rows) {
    if (breaker.open) break;
    try {
      const reqs = (r.aiInput as AiRequest[] | null) ?? [];
      if (!reqs.some((q) => !q.done)) { await prisma.changeProposal.updateMany({ where: { id: r.id, aiPending: true }, data: { aiPending: false } }); continue; }
      const after = { ...(r.after as Record<string, unknown>) };
      const { requests, generated } = await fillAi(after, reqs, breaker);
      if (stableJson(requests) === stableJson(reqs)) continue; // breaker opened before any call
      const checked = generated ? await recheckAfterAi({ entityType: r.entityType, op: r.op as Proposal["op"], matchKey: r.matchKey, after, sourceUrl: r.sourceUrl }, r.failedChecks, now) : null;
      const n = await prisma.changeProposal.updateMany({
        where: { id: r.id, status: "NEEDS_REVIEW", after: { equals: r.after as Prisma.InputJsonValue } },
        data: {
          after: after as Prisma.InputJsonValue, aiInput: requests as unknown as Prisma.InputJsonValue,
          aiPending: requests.some((q) => !q.done), ...(generated ? { aiGenerated: true } : {}),
          ...(checked ? { failedChecks: checked.failedChecks, ...(checked.close ? { status: "FAILED", reviewNote: checked.close } : {}) } : {}),
        },
      });
      if (n.count && generated) filled++;
    } catch (e) {
      log.error("AI pending fill failed", { source, proposalId: r.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return filled;
}

/** Checks that can clear without a human (a seat freed later, a person approved later): such held proposals are re-checked. */
const RECHECK = new Set(["overlap", "person_pending", "later_holder", "tenure_pending", "former_member_waiting", "two_seats"]); // later_holder clears when the Source adds the end (9.3)

/**
 * Keys of proposals a human turned down: the last decision on that matchKey and op was a rejection or an undo. The Source
 * repeating the same data does not bring them back (Story 8.10 review); different data is proposed again.
 */
async function turnedDown(source: string, matchKeys: string[]): Promise<Set<string>> {
  if (!matchKeys.length) return new Set();
  const rows = await prisma.changeProposal.findMany({
    where: { source, matchKey: { in: matchKeys }, status: { in: ["REJECTED", "AUTO_APPLIED", "APPROVED"] } },
    select: { id: true, matchKey: true, op: true, after: true, aiKeys: true, status: true, reviewNote: true, createdAt: true },
  });
  const undone = new Set(rows.filter((r) => r.reviewNote?.startsWith(UNDO_NOTE)).map((r) => r.reviewNote!.slice(UNDO_NOTE.length)));
  const last = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    if (r.reviewNote?.startsWith(UNDO_NOTE)) continue;
    const k = `${r.matchKey}|${r.op}`, prev = last.get(k);
    if (!prev || r.createdAt >= prev.createdAt) last.set(k, r);
  }
  return new Set(Array.from(last.values()).filter((r) => r.status === "REJECTED" || undone.has(r.id)).map((r) => proposalKey(r as unknown as Proposal)));
}

/** Resolves the target person, or records why it cannot be (Story 5.1 Decision 1, AC 4). */
function matchStage(s: Staged, people: PersonRow[], index: NameIndex, extMap: Map<string, string>, taken: Map<string, Set<string>>, hintsSeen: Set<string>, namesSeen: Set<string>, claimed: Map<string, Staged>) {
  const { p } = s;
  if (p.entityType === "person" && p.op === "create") {
    if (!p.person) { s.failedChecks.push("no_hint"); return; }
    const key = extKey(p.person.system, p.person.value);
    const near = index.near(p.person.name);
    const m = matchPerson(p.person, near, extMap, index.score);
    if (hintsSeen.has(key) || "personId" in m) {
      s.failedChecks.push("exists");
      if ("personId" in m) s.candidates = people.filter((x) => x.id === m.personId).map((x) => ({ personId: x.id, name: x.name, score: 1 }));
    } else {
      // Same or similar name, nothing to tell them apart: a human decides whether it is the same person (Stories 5.4, 8.11).
      const n = normalizeName(p.person.name);
      const same = lookalikes(p.person, near, taken.get(p.person.system) ?? new Set(), index.score);
      if (same.length || namesSeen.has(n)) { s.failedChecks.push("possible_duplicate"); s.candidates = toCandidates(p.person, same, index.score); }
      if (n) namesSeen.add(n); // two new people with one name in a run: the second waits for a human
    }
    hintsSeen.add(key);
    return;
  }
  if (!p.person || s.entityId) return;
  const m = matchPerson(p.person, index.near(p.person.name), extMap, index.score);
  if (p.entityType === "activity") {
    // The adapter matched what it could by seat and Lok Sabha number (AC 2); a name match here has no term, so a human picks.
    s.failedChecks.push("unmatched");
    s.candidates = "personId" in m ? people.filter((x) => x.id === m.personId).map((x) => ({ personId: x.id, name: x.name, score: 1 })) : m.candidates;
    return;
  }
  if ("personId" in m) {
    const first = claimed.get(m.personId);
    if (!first || extKey(first.p.person!.system, first.p.person!.value) === extKey(p.person.system, p.person.value)) { s.entityId = m.personId; claimed.set(m.personId, first ?? s); return; }
    // Two ids of the Source matched one stored person in this run: a human decides whose record it is, for both.
    for (const x of [first, s]) {
      if (x.failedChecks.includes("possible_duplicate")) continue;
      x.entityId = null;
      x.failedChecks.push("possible_duplicate");
      x.candidates = people.filter((q) => q.id === m.personId).map((q) => ({ personId: q.id, name: q.name, score: 1 }));
    }
  } else { s.failedChecks.push(m.failed); s.candidates = m.candidates; }
}

/** The stored values a passing update would change; null for anything else (or when they cannot be read: the applier then says why). */
async function stored(s: Staged): Promise<Record<string, unknown> | null> {
  if (s.p.op !== "update" || !s.entityId || s.failedChecks.length) return null;
  try { return await applierFor(s.p.entityType).load(prisma as unknown as Tx, s.entityId); } catch { return null; }
}

/** True when an update would write the values already stored (dropped before the guard). */
function isNoOp(s: Staged, current: Record<string, unknown> | null): boolean {
  // The only input of these is the label the reviewer reads (load() cannot return it); a tenure's inputs name its person.
  const inputs = s.p.entityType === "activity" || s.p.entityType === "affidavit" ? ["label"] : [];
  return !!current && Object.keys(s.p.after).filter((k) => !inputs.includes(k)).every((k) => stableJson(current[k] ?? null) === stableJson(s.p.after[k] ?? null));
}

/** The Elections of the run's docs that are counting or declared, by doc key (Story 10.5). A doc of any other Election is guarded as usual. */
async function electionDocs(adapter: SourceAdapter, docs: RawDoc[]): Promise<Map<string, { label: string; seats: number }>> {
  const byKey = new Map<string, { label: string; seats: number } | null>(), out = new Map<string, { label: string; seats: number }>();
  for (const d of adapter.electionOf ? docs : []) {
    const ref: ElectionRef | null = adapter.electionOf!(d);
    if (!ref) continue;
    const label = `${ref.jurisdiction} ${ref.type} ${ref.year}${ref.kind === "bye" ? " bye" : ""}`;
    if (!byKey.has(label)) {
      const e = await prisma.election.findFirst({
        where: { type: ref.type, year: ref.year, kind: ref.kind, status: { in: ["counting", "declared"] }, jurisdiction: { code: ref.jurisdiction } }, select: { totalSeats: true },
      });
      byKey.set(label, e && { label, seats: e.totalSeats });
    }
    const e = byKey.get(label);
    if (e) out.set(d.key, e);
  }
  return out;
}

/**
 * Story 8.4 (AC 7): a completed fetch-and-compare confirms the stored rows of its docs, changed or not. Sets
 * lastCheckedAt = run start (and the Source) on them, except rows a proposal is still open about (PENDING or
 * NEEDS_REVIEW, any run) or that failed to apply in this run: the Source disagrees and no one has decided.
 * Also records the fetch on the Source. No proposal, event or provenance row: a check is not a data change.
 * Idempotent; a failure here is logged and does not fail the run (the date is only delayed).
 */
async function markChecked(adapter: SourceAdapter, runId: string, docs: RawDoc[], now: Date): Promise<number> {
  try {
    if (!docs.length) {
      await prisma.source.updateMany({ where: { name: adapter.id }, data: { lastFetchedAt: now, fetchCount: { increment: 1 } } });
      return 0;
    }
    const source = await prisma.source.upsert({
      where: { name: adapter.id }, create: { name: adapter.id, url: origin(docs[0].url), lastFetchedAt: now, fetchCount: 1 },
      update: { lastFetchedAt: now, fetchCount: { increment: 1 } }, select: { id: true },
    });
    if (!adapter.checkedScope) return 0;
    const scopes = await Promise.all(docs.map((d) => adapter.checkedScope!(d)));
    const rows = scopes.flatMap((s) => s.rows), entityType = scopes[0]?.entityType ?? "tenure";
    if (!rows.length) return 0;
    const disputed = await prisma.changeProposal.findMany({
      where: { source: adapter.id, entityType, OR: [{ status: { in: ["PENDING", "NEEDS_REVIEW"] } }, { runId, status: "FAILED" }] },
      select: { matchKey: true, entityId: true },
    });
    const keys = new Set(disputed.map((d) => d.matchKey));
    const ids = new Set(disputed.flatMap((d) => (d.entityId ? [d.entityId] : [])));
    const confirmed = rows.filter((r) => !keys.has(r.matchKey) && !ids.has(r.id)).map((r) => r.id);
    if (!confirmed.length) return 0;
    const data = { lastCheckedAt: now, sourceId: source.id };
    // Activity scopes are Person ids: their stored figures are confirmed (Story 8.16).
    const { count } = entityType === "activity"
      ? await prisma.activityRecord.updateMany({ where: { personId: { in: confirmed }, legislature: LEGISLATURE, session: SESSION }, data })
      : entityType === "candidateRecord" ? await prisma.candidateRecord.updateMany({ where: { id: { in: confirmed }, OR: [{ sourceId: null }, { sourceId: source.id }] }, data }) // Story 10.7
      : entityType === "affidavit" ? await confirmAffidavits(confirmed, source.id, data)
      // Story 9.2: a row another Source wrote last (a hand-entered end) keeps its provenance; this Source does not confirm it.
      : await prisma.tenure.updateMany({ where: { id: { in: confirmed }, OR: [{ sourceId: null }, { sourceId: source.id }] }, data });
    const ok = new Set(confirmed);
    for (const r of rows) if (r.sourceUpdatedAt && ok.has(r.id)) await prisma.tenure.updateMany({ where: { id: r.id, sourceId: source.id }, data: { sourceUpdatedAt: new Date(r.sourceUpdatedAt) } }); // Story 11.4
    return count;
  } catch (e) {
    log.error("lastCheckedAt update failed", { source: adapter.id, runId, error: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}

/** Story 10.5 (AC 1): an identical re-fetch of an affidavit moves its date and its cases', and nothing else. */
async function confirmAffidavits(candidateRecordIds: string[], sourceId: string, data: { lastCheckedAt: Date; sourceId: string }) {
  // As for a Tenure: a row another Source wrote last keeps its provenance.
  const rows = await prisma.affidavit.findMany({ where: { candidateRecordId: { in: candidateRecordIds }, OR: [{ sourceId: null }, { sourceId }] }, select: { id: true } });
  const ids = rows.map((r) => r.id);
  await prisma.affidavitCase.updateMany({ where: { affidavitId: { in: ids } }, data });
  return prisma.affidavit.updateMany({ where: { id: { in: ids } }, data });
}

/**
 * One adapter end to end: fetch → hash check → parse → match → validate → guard → apply or queue (Decision 8).
 * A manual import (Story 8.8) passes its own `docs` instead of fetching; everything after that is the same.
 */
export async function runAdapter(adapter: SourceAdapter, opts: { now?: Date; docs?: RawDoc[]; trigger?: RunTrigger; importMeta?: ImportMeta } = {}) {
  const now = opts.now ?? new Date();
  // A run still `running` was cut off (worker killed): close it so its PENDING proposals do not block re-proposal.
  // shortcut: assumes one worker process (source-sync concurrency 1); take a Redis lock per adapter before running several workers.
  const stale = await prisma.updateRun.findMany({ where: { source: adapter.id, status: "running" }, select: { id: true } });
  if (stale.length) {
    const ids = stale.map((s) => s.id);
    await prisma.changeProposal.updateMany({ where: { runId: { in: ids }, status: "PENDING", appliedAt: null }, data: { status: "FAILED", reviewNote: "run interrupted" } });
    await prisma.updateRun.updateMany({ where: { id: { in: ids } }, data: { status: "failed", finishedAt: now } });
    log.warn("closed interrupted runs", { source: adapter.id, runs: ids });
  }
  const run = await prisma.updateRun.create({ data: {
    source: adapter.id, status: "running", startedAt: now, trigger: opts.trigger ?? "schedule",
    ...(opts.importMeta ? { importMeta: opts.importMeta as unknown as Prisma.InputJsonValue } : {}),
  } });
  try {
    const docs = opts.docs ?? await adapter.fetch();
    const changed = await changedDocs(adapter.id, docs);
    const parsed: Proposal[] = [];
    const docOf = new Map<Proposal, string>();
    const items = new Map<string, number>();
    for (const d of changed) {
      const ps = await adapter.parse(d);
      assertProposals(adapter, d.key, ps);
      redactFreeText(adapter, ps);
      parsed.push(...ps);
      for (const p of ps) docOf.set(p, d.key);
      items.set(d.key, adapter.countItems ? adapter.countItems(d) : ps.filter(isValid).length);
    }
    const emptied = changed.filter((d) => items.get(d.key) === 0 && (d.prevItems ?? 0) > 0);
    if (adapter.expectsItems && emptied.length) throw new ZeroItemsError(adapter.id, run.id, emptied.map((d) => ({ key: d.key, previousItems: d.prevItems! })));
    const sizes = changed.map((d) => ({ key: d.key, items: items.get(d.key)!, prevItems: d.prevItems }));
    const elections = await electionDocs(adapter, changed);
    const sized = sizes.filter((d) => !elections.has(d.key)); // election mode has no row-count hold
    const shrunk = shrunkDocs(sized);

    // Skip repeats inside this run and proposals identical to one still open (Decision 7).
    const valid = parsed.filter(isValid);
    const open = valid.length ? await prisma.changeProposal.findMany({
      where: { source: adapter.id, status: { in: ["PENDING", "NEEDS_REVIEW"] }, matchKey: { in: valid.map((p) => p.matchKey) } },
      select: { id: true, matchKey: true, op: true, after: true, aiKeys: true, status: true, failedChecks: true },
    }) : [];
    const recheck = (o: (typeof open)[number]) => o.status === "NEEDS_REVIEW" && (!!adapter.latestWins || (o.failedChecks.length > 0 && o.failedChecks.every((c) => RECHECK.has(c))));
    const superseded = open.filter(recheck).map((o) => o.id);
    const seen = await turnedDown(adapter.id, valid.map((p) => p.matchKey));
    for (const o of open) if (!recheck(o)) seen.add(proposalKey(o as Pick<Proposal, "matchKey" | "op" | "after"> & { aiKeys: string[] }));
    const fresh = parsed.filter((p) => {
      if (!valid.includes(p)) return true; // validate() reports it as after_invalid
      const k = proposalKey(p);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const hints = fresh.flatMap((p) => (p?.person ? [p.person] : []));
    const [people, ext] = hints.length ? await Promise.all([
      prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, lokSabhaTerms: true } }) as Promise<PersonRow[]>,
      prisma.externalId.findMany({
        where: { entityType: "person", system: { in: Array.from(new Set(hints.map((h) => h.system))) } },
        select: { system: true, value: true, entityId: true },
      }),
    ]) : [[] as PersonRow[], []];
    const extMap = new Map(ext.map((e) => [extKey(e.system, e.value), e.entityId]));
    const taken = new Map<string, Set<string>>(); // system -> people who already have an id in it
    for (const e of ext) taken.set(e.system, (taken.get(e.system) ?? new Set()).add(e.entityId));

    const index = await nameIndex(hints.map((h) => h.name), people);
    const extra = await prepareRules(fresh.filter(isValid), { now, newIdsWait: !!(adapter.reviewNewIds || adapter.reviewNewPeople), index });
    const hintsSeen = new Set<string>(), namesSeen = new Set<string>(), claimed = new Map<string, Staged>(); // claimed: person -> the first proposal matched to it
    const staged: Staged[] = [];
    let unchanged = 0;
    for (const p of fresh) {
      const s: Staged = { p, entityId: p.entityId ?? null, failedChecks: validate(p, { now, extra }), candidates: null };
      if (!s.failedChecks.includes("after_invalid")) matchStage(s, people, index, extMap, taken, hintsSeen, namesSeen, claimed);
      // Story 5.6: a person this Source has no id for yet waits for a human, even when the name match is exact.
      if (adapter.reviewNewIds && p.person && !extMap.has(extKey(p.person.system, p.person.value)) && !s.failedChecks.length) s.failedChecks.push("new_mapping");
      // An update with no fields only saves the person's id (Story 9.4, D-4): not a no-op while that id is new.
      const maps = !Object.keys(p.after ?? {}).length && !!p.person && !extMap.has(extKey(p.person.system, p.person.value));
      const current = await stored(s);
      if (!maps && isNoOp(s, current)) { unchanged++; continue; }
      // Story 10.5: held without a failed check, so its group can be spot-checked and approved together.
      s.review = !s.failedChecks.length && (reviewFields(p, current).length > 0 || (!!adapter.reviewNewPeople && p.entityType === "person" && p.op === "create")); // Story 10.7
      staged.push(s);
    }

    // AI fields (Story 5.7): pending ones of earlier runs first, then the new proposals; any AI request means review.
    // ai_review: never bulk-approved (HELD_ROW needs no failed check) and never superseded (not in RECHECK).
    const breaker: AiBreaker = { open: false };
    const aiFilled = await fillPending(adapter.id, breaker, now);
    for (const s of staged) {
      if (!s.p.ai?.length || s.failedChecks.includes("after_invalid")) continue;
      s.failedChecks.push("ai_review");
      // Stored as the model is given it (shortcut: the limit is per request kind, not per prompt).
      const reqs = s.p.ai.map((r) => ({ ...r, text: r.text.slice(0, AI_TEXT_LIMIT[r.kind === "judgment" ? "judgment" : "summary"]) }));
      s.ai = await fillAi(s.p.after, reqs, breaker);
      if (s.ai.generated) {
        const c = await recheckAfterAi(s.p, s.failedChecks, now, extra);
        s.failedChecks = c.failedChecks;
        if (c.close) s.closed = c.close;
      }
      // An empty summary field the reviewer can write in by hand.
      if (s.ai.requests.some((q) => q.kind !== "judgment" && !q.done)) s.p.after.summary ??= null;
    }

    // The re-parsed copy replaces a held one, so it is checked again (and applies once its check clears).
    const [, ...rows] = await prisma.$transaction([
      prisma.changeProposal.updateMany({ where: { id: { in: superseded }, status: "NEEDS_REVIEW" }, data: { status: "FAILED", reviewNote: `superseded by run ${run.id}` } }),
      ...staged.map((s) => prisma.changeProposal.create({ data: {
      // Story 13.6 (D21): an admin's hand entry is kept apart from feed changes.
      ...(adapter.id === "hand-entry" ? { kind: "hand_entry" } : {}),
      runId: run.id, source: adapter.id, entityType: String(s.p.entityType), op: String(s.p.op), matchKey: String(s.p.matchKey), entityId: s.entityId,
      after: (s.failedChecks.includes("after_invalid") ? { invalid: stableJson(s.p.after) ?? null } : s.p.after) as Prisma.InputJsonValue,
      person: (s.p.person ?? undefined) as Prisma.InputJsonValue | undefined,
      status: s.closed ? "FAILED" : s.failedChecks.length || s.review ? "NEEDS_REVIEW" : "PENDING", failedChecks: s.failedChecks, ...(s.closed ? { reviewNote: s.closed } : {}),
      ...(s.ai ? {
        aiInput: s.ai.requests as unknown as Prisma.InputJsonValue, aiKeys: keysOfAi(s.p),
        aiGenerated: s.ai.generated, aiPending: s.ai.requests.some((q) => !q.done),
      } : {}),
      candidates: (s.candidates ?? undefined) as Prisma.InputJsonValue | undefined, sourceUrl: String(s.p.sourceUrl), reviewGroup: s.p.group ?? "",
    }, select: { id: true, op: true, status: true } })),
    ]);

    const clean = rows.filter((r) => r.status === "PENDING");
    // The row-count hold does not depend on proposals: a page that lost rows may propose nothing at all.
    const usual: typeof clean = [], runs = new Map<string, ElectionRun>();
    for (const d of changed) {
      const e = elections.get(d.key);
      if (e) runs.set(e.label, { ...e, proposals: runs.get(e.label)?.proposals ?? [], items: (runs.get(e.label)?.items ?? 0) + items.get(d.key)! });
    }
    rows.forEach((r, i) => { // rows are in the order of `staged`
      if (r.status !== "PENDING") return;
      const e = elections.get(docOf.get(staged[i].p) ?? "");
      if (e) runs.get(e.label)!.proposals.push({ entityType: staged[i].p.entityType, op: r.op }); else usual.push(r);
    });
    const guardReason = [usual.length ? guardRun(usual, await adapter.recordCounts(), adapter.maxUpdateRatio) : null, ...Array.from(runs.values(), guardElection), shrinkHold(sized)].filter(Boolean).join("; ") || null;
    // A first import that waits for review holds itself, not the rest of the run.
    const waiting = staged.filter((s) => s.review && !s.failedChecks.length && !s.closed).length;
    const heldReason = [guardReason, waiting ? `first import: ${waiting} to review` : null].filter(Boolean).join("; ") || null;
    let status: RunStatus = heldReason ? "held" : "applied", applied: string[] = [], failed: string[] = [];
    if (guardReason) {
      await prisma.changeProposal.updateMany({ where: { id: { in: clean.map((r) => r.id) } }, data: { status: "NEEDS_REVIEW" } });
    } else {
      ({ applied, failed } = await applyProposals(clean.map((r) => r.id), { status: "AUTO_APPLIED" }));
    }
    if (heldReason) log.warn("run held", { source: adapter.id, runId: run.id, heldReason });

    // A shrunken doc keeps its old snapshot: the next run checks it again (its open proposals are not repeated).
    await saveSnapshots(adapter.id, changed.filter((d) => !shrunk.some((x) => x.key === d.key)), now, items);
    const checked = await markChecked(adapter, run.id, guardReason ? docs.filter((d) => !changed.some((c) => c.key === d.key)) : docs, now);
    await prisma.updateRun.update({ where: { id: run.id }, data: { status, heldReason, finishedAt: new Date(), ...(shrunk.length ? { shrunk: shrunk as unknown as Prisma.InputJsonValue } : {}) } });
    const counts = {
      docs: docs.length, skipped: docs.length - changed.length, proposals: parsed.length, duplicates: parsed.length - fresh.length, unchanged,
      applied: applied.length, review: rows.filter((r) => r.status === "NEEDS_REVIEW").length + (guardReason ? clean.length : 0), failed: failed.length, checked, aiFilled,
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
