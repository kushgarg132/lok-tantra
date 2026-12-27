// Run-level change limits (Decision 8): a broken source page cannot close or rewrite many records at once.
export const MAX_CLOSE_MIN = 3;
export const MAX_CLOSE_RATIO = 0.1;
export const MAX_UPDATE_RATIO = 0.25;

/** The held reason, or null when the run may apply. Counts the proposals that passed their rules. */
export function guardRun(proposals: { op: string }[], counts: { active: number; total: number }, maxUpdateRatio = MAX_UPDATE_RATIO): string | null {
  const ok = (n: number) => Number.isFinite(n) && n >= 0;
  if (!ok(counts.active) || !ok(counts.total)) return `counts_invalid (active ${counts.active}, total ${counts.total})`;
  const closes = proposals.filter((p) => p.op === "close").length;
  const updates = proposals.filter((p) => p.op === "update").length;
  const closeLimit = Math.max(MAX_CLOSE_MIN, MAX_CLOSE_RATIO * counts.active);
  if (closes > closeLimit) return `close ${closes} > max(${MAX_CLOSE_MIN}, 10% of ${counts.active})`;
  if (updates > maxUpdateRatio * counts.total) return `update ${updates} > ${Math.round(maxUpdateRatio * 100)}% of ${counts.total}`;
  return null;
}

/** One Election a run brings: its seats, the items parsed for it and its clean proposals. */
export interface ElectionRun { label: string; seats: number; items: number; proposals: { entityType: string; op: string }[] }

/**
 * Election mode (D35, Story 10.5), in place of guardRun and shrinkHold while the Election is counting or declared: every seat may
 * change hands, so the run is held only for zero items, or for more Tenures opened, closed or changed than there are seats.
 * Candidates are not turnover (a seat has many), so only Tenures are counted.
 */
export function guardElection(e: ElectionRun): string | null {
  if (e.items === 0) return `${e.label}: zero items`;
  for (const op of ["create", "close", "update"]) {
    const n = e.proposals.filter((p) => p.entityType === "tenure" && p.op === op).length;
    if (n > e.seats) return `${e.label}: ${op} ${n} > ${e.seats} seats`;
  }
  return null;
}

/** Row-count hold (V5, CV-FR-18): a document that lost more than a fifth of its items is probably a broken or partial source. */
export const MIN_ROW_RATIO = 0.8;

export interface DocCount { key: string; items: number; prevItems: number | null }

/** The docs below MIN_ROW_RATIO of their previous parse. Zero items is the zero-items check's (run.ts). */
export const shrunkDocs = (docs: DocCount[]) =>
  docs.filter((d): d is DocCount & { prevItems: number } => d.prevItems !== null && d.prevItems > 0 && d.items > 0 && d.items / d.prevItems < MIN_ROW_RATIO);

/** The held reason for shrunken documents, or null. */
export function shrinkHold(docs: DocCount[]): string | null {
  const [first, ...more] = shrunkDocs(docs);
  if (!first) return null;
  return `rows ${first.items} < 80% of ${first.prevItems} (${first.key})${more.length ? ` +${more.length} more` : ""}`;
}
