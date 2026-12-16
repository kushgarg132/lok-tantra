// Pure temporal rules, no imports: the one implementation behind the server graph API
// (backend/src/lib/data/tenure-rules.ts re-exports it) and the client Time Travel resolver
// (frontend/src/lib/power-explorer/tenure-resolver.ts), so both agree by construction (Architecture Decision 2).

// ── Pure resolution logic (testable without DB) ─────────────

type Dated = { startDate: Date; endDate: Date | null };

/** Rules 1 and 2: a tenure is active at `date` when both ends (inclusive) contain it; open end = ongoing. */
export function isActiveOn(t: Dated, date: Date): boolean {
  return t.startDate <= date && (t.endDate === null || t.endDate >= date);
}

/** Rules 1, 2 and 5: tenures active at `date` (both ends inclusive), latest startDate first. */
function latestActive<T extends Dated>(tenures: T[], date: Date): T | null {
  let best: T | null = null;
  for (const t of tenures) {
    if (isActiveOn(t, date) && (!best || t.startDate > best.startDate)) best = t;
  }
  return best;
}

/** A Person's tenure active at `date` (latest start wins). Future open-ended tenures are excluded. */
export function resolvePersonActiveTenure<T extends Dated>(tenures: T[], date: Date): T | null {
  return latestActive(tenures, date);
}

/**
 * Resolve the active tenure for a position at a given date from a
 * pre-loaded array of tenures.  Implements the 5 temporal resolution rules:
 *
 *   1. startDate is INCLUSIVE
 *   2. endDate is INCLUSIVE
 *   3. No match = vacant (null)
 *   4. Before earliest tenure = "not-yet-established"
 *   5. Overlapping tenures = latest startDate wins
 */
export function resolveActiveTenure<T extends { positionId: string; startDate: Date; endDate: Date | null }>(
  tenures: T[],
  positionId: string,
  date: Date,
): T | "not-yet-established" | null {
  const positionTenures = tenures.filter((t) => t.positionId === positionId);

  if (positionTenures.length === 0) return null; // Rule 3: vacant (no tenures at all)

  const active = latestActive(positionTenures, date);
  if (active) return active;

  // Rule 4: if query date is before all tenures, not-yet-established
  const earliest = positionTenures.reduce((min, t) =>
    t.startDate < min.startDate ? t : min,
  );
  if (date < earliest.startDate) return "not-yet-established";

  return null; // Rule 3: vacant (gap between tenures)
}

export type OfficeState = "occupied" | "vacant" | "not-established" | "discontinued";

/** When the Office existed. Taken from its Institution; either end may be unknown. */
export type ExistenceWindow = { establishedOn: Date | null; abolishedOn: Date | null };

/** "discontinued" / "not-established" when `date` is outside the window, else null. Used for Institutions too. */
export function windowState(window: ExistenceWindow, date: Date): "discontinued" | "not-established" | null {
  if (window.abolishedOn && date > window.abolishedOn) return "discontinued";
  if (window.establishedOn && date < window.establishedOn) return "not-established";
  return null;
}

/**
 * Office state at `date`: the 5 rules of `resolveActiveTenure`, plus the existence window.
 * Shared by the server graph API and the client resolver, so both agree by construction.
 */
export function resolveOfficeState<T extends { positionId: string; startDate: Date; endDate: Date | null }>(
  tenures: T[],
  positionId: string,
  date: Date,
  window: ExistenceWindow = { establishedOn: null, abolishedOn: null },
): { state: OfficeState; tenure: T | null } {
  const outside = windowState(window, date);
  if (outside) return { state: outside, tenure: null };
  const r = resolveActiveTenure(tenures, positionId, date);
  if (r === "not-yet-established") return { state: window.establishedOn ? "vacant" : "not-established", tenure: null };
  return r ? { state: "occupied", tenure: r } : { state: "vacant", tenure: null };
}
