// Tenure coverage helpers for scripts/tenure-coverage.ts (Story 5.4 AC 5).

export const GAP_DAYS = 30;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

export interface Span { name: string; start: Date; end: Date | null; approximate: boolean }

/** Gaps over GAP_DAYS where no tenure covers the office, and each tenure overlapping an earlier one (sorted by start). */
export function gapsAndOverlaps(spans: Span[], now = new Date()) {
  const s = [...spans].sort((a, b) => a.start.getTime() - b.start.getTime());
  const gaps: string[] = [], overlaps: string[] = [];
  let cover: Span | null = null; // the earlier tenure that runs latest
  for (const x of s) {
    if (cover) {
      const coverEnd = cover.end ?? now;
      const d = days(coverEnd, x.start);
      if (d > GAP_DAYS) gaps.push(`${ymd(coverEnd)} → ${ymd(x.start)} (${d} days)`);
      if (d < 0) overlaps.push(`${cover.name} / ${x.name} (${Math.min(-d, days(x.start, x.end ?? now))} days)`);
    }
    if (!cover || (x.end ?? now) > (cover.end ?? now)) cover = x;
  }
  return { gaps, overlaps };
}
