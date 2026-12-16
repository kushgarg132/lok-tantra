// Story 8.4 (P2): the one freshness function. CV-PRD §6.3 thresholds live here and nowhere else.
import type { PositionLayer, PositionTier } from "./types/provenance";

/** Days unconfirmed before a Fact is flagged as possibly outdated (`flag`) or is hidden (`hide`, null = never). */
export const FRESHNESS_DAYS = {
  UNION_A: { flag: 14, hide: null }, // Union, Parliament, State: Tier A (checked daily)
  UNION_B: { flag: 30, hide: null }, // Union, State: Tier B (checked weekly)
  DISTRICT: { flag: 60, hide: 180 },
} as const;

export type Freshness = "fresh" | "flagged" | "hidden";

const DAY_MS = 86_400_000;

/** Row of §6.3 for a Position: District first, then Tier B, else Tier A. */
export function freshnessRule(layer: PositionLayer, tier: PositionTier): { flag: number; hide: number | null } {
  if (layer === "DISTRICT") return FRESHNESS_DAYS.DISTRICT;
  return tier === "B" ? FRESHNESS_DAYS.UNION_B : FRESHNESS_DAYS.UNION_A;
}

/**
 * Age in whole UTC days since `lastChecked`. Flagged when age > flag (so day 14 is still fresh for Tier A),
 * hidden when hide is set and age > hide. Never checked (null) is flagged; a future date counts as age 0.
 */
export function freshness(layer: PositionLayer, tier: PositionTier, lastChecked: string | Date | null, now: Date): Freshness {
  if (lastChecked == null) return "flagged";
  const at = typeof lastChecked === "string" ? new Date(lastChecked) : lastChecked;
  if (Number.isNaN(at.getTime())) return "flagged";
  const age = Math.max(0, Math.floor((now.getTime() - at.getTime()) / DAY_MS));
  const rule = freshnessRule(layer, tier);
  if (rule.hide != null && age > rule.hide) return "hidden";
  return age > rule.flag ? "flagged" : "fresh";
}
