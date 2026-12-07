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

export {
  resolvePersonActiveTenure, resolveActiveTenure, resolveOfficeState, windowState,
  type OfficeState, type ExistenceWindow,
} from "@/lib/data/tenure-rules";
import { resolveActiveTenure, resolvePersonActiveTenure } from "@/lib/data/tenure-rules";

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

