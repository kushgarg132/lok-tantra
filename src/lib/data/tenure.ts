import { prisma } from "@/lib/db";
import type { Tenure, Person, PoliticalParty } from "@prisma/client";

// ── Types ────────────────────────────────────────────────────

export type TenureWithPerson = Tenure & {
  person: Person & { party: PoliticalParty | null };
};

export type ActiveTenureResult =
  | TenureWithPerson
  | "not-yet-established"
  | null; // null = vacant

// ── Pure resolution logic (testable without DB) ─────────────

type Dated = { startDate: Date; endDate: Date | null };

/** Rules 1, 2 and 5: tenures active at `date` (both ends inclusive), latest startDate first. */
function latestActive<T extends Dated>(tenures: T[], date: Date): T | null {
  let best: T | null = null;
  for (const t of tenures) {
    if (t.startDate <= date && (t.endDate === null || t.endDate >= date) && (!best || t.startDate > best.startDate)) best = t;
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
  if (window.abolishedOn && date > window.abolishedOn) return { state: "discontinued", tenure: null };
  if (window.establishedOn && date < window.establishedOn) return { state: "not-established", tenure: null };
  const r = resolveActiveTenure(tenures, positionId, date);
  if (r === "not-yet-established") return { state: window.establishedOn ? "vacant" : "not-established", tenure: null };
  return r ? { state: "occupied", tenure: r } : { state: "vacant", tenure: null };
}

// ── Database-backed functions ────────────────────────────────

/**
 * Get the active tenure for a position at a given date.
 * Defaults to today if no date is provided.
 */
export async function getActiveTenure(
  positionId: string,
  date?: Date,
): Promise<ActiveTenureResult> {
  const queryDate = date ?? new Date();

  // Query tenures active at the target date
  const tenures = await prisma.tenure.findMany({
    where: {
      positionId,
      startDate: { lte: queryDate },
      OR: [
        { endDate: null },
        { endDate: { gte: queryDate } },
      ],
    },
    orderBy: { startDate: "desc" },
    take: 1,
    include: { person: { include: { party: true } } },
  });

  if (tenures.length > 0) return tenures[0];

  // Check if position has any tenures — if all are after queryDate, not-yet-established
  const earliest = await prisma.tenure.findFirst({
    where: { positionId },
    orderBy: { startDate: "asc" },
    select: { startDate: true },
  });

  if (earliest && queryDate < earliest.startDate) {
    return "not-yet-established";
  }

  return null; // vacant
}

/**
 * Get all tenures for a position, ordered by startDate descending (most recent first).
 */
export async function getTenuresForPosition(positionId: string) {
  return prisma.tenure.findMany({
    where: { positionId },
    orderBy: { startDate: "desc" },
    include: { person: { include: { party: true } } },
  });
}

/**
 * Get all tenures for a person, ordered by startDate ascending (chronological).
 */
export async function getTenuresForPerson(personId: string) {
  return prisma.tenure.findMany({
    where: { personId },
    orderBy: { startDate: "asc" },
    include: { position: { include: { institution: true } } },
  });
}

/**
 * Resolve the active tenure for many positions with one query (avoids one query per position).
 * Returns a Map keyed by positionId using the same rules as `resolveActiveTenure`.
 */
export async function getActiveTenuresForPositions(
  positionIds: string[],
  date?: Date,
): Promise<Map<string, ActiveTenureResult>> {
  const queryDate = date ?? new Date();
  const result = new Map<string, ActiveTenureResult>();
  if (positionIds.length === 0) return result;
  const tenures = await prisma.tenure.findMany({
    where: { positionId: { in: positionIds } },
    include: { person: { include: { party: true } } },
  });
  for (const id of positionIds) result.set(id, resolveActiveTenure(tenures, id, queryDate));
  return result;
}

/** The position a Person holds at `date` (default today), or null. */
export async function getActivePositionForPerson(personId: string, date?: Date) {
  const active = resolvePersonActiveTenure(await getTenuresForPerson(personId), date ?? new Date());
  return active ? active.position : null;
}

