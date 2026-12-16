// Tenure coverage helpers for scripts/tenure-coverage.ts (Story 5.4 AC 5).

export const GAP_DAYS = 30;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

export interface Span { name: string; start: Date; end: Date | null; approximate: boolean }

/** Gaps over GAP_DAYS between consecutive tenures, and overlapping ones (sorted by start). */
export function gapsAndOverlaps(spans: Span[], now = new Date()) {
  const s = [...spans].sort((a, b) => a.start.getTime() - b.start.getTime());
  const gaps: string[] = [], overlaps: string[] = [];
  for (let i = 1; i < s.length; i++) {
    const prevEnd = s[i - 1].end ?? now;
    const d = days(prevEnd, s[i].start);
    if (d > GAP_DAYS) gaps.push(`${ymd(prevEnd)} → ${ymd(s[i].start)} (${d} days)`);
    if (d < 0) overlaps.push(`${s[i - 1].name} / ${s[i].name} (${-d} days)`);
  }
  return { gaps, overlaps };
}
