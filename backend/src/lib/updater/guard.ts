// Run-level change limits (Decision 8): a broken source page cannot close or rewrite many records at once.
export const MAX_CLOSE_MIN = 3;
export const MAX_CLOSE_RATIO = 0.1;
export const MAX_UPDATE_RATIO = 0.25;

/** The held reason, or null when the run may apply. Counts the proposals that passed their rules. */
export function guardRun(proposals: { op: string }[], counts: { active: number; total: number }): string | null {
  const ok = (n: number) => Number.isFinite(n) && n >= 0;
  if (!ok(counts.active) || !ok(counts.total)) return `counts_invalid (active ${counts.active}, total ${counts.total})`;
  const closes = proposals.filter((p) => p.op === "close").length;
  const updates = proposals.filter((p) => p.op === "update").length;
  const closeLimit = Math.max(MAX_CLOSE_MIN, MAX_CLOSE_RATIO * counts.active);
  if (closes > closeLimit) return `close ${closes} > max(${MAX_CLOSE_MIN}, 10% of ${counts.active})`;
  if (updates > MAX_UPDATE_RATIO * counts.total) return `update ${updates} > 25% of ${counts.total}`;
  return null;
}
