import { prisma } from "@/lib/db";
import { NOT_DISTRICT_OFFICE } from "@/lib/data/district-gate";
import type { Tenure, Person, PoliticalParty } from "@prisma/client";
import { loadSuppressions, withNested, withSuppression, type Suppressions } from "@/lib/data/suppression";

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
 * Tenures without the hidden ones and without those of a hidden Person (a hidden holder leaves the Office looking vacant on
 * that date: the hidden Fact is who held it). Person fields and a hidden party are nulled.
 */
function visibleTenures(s: Suppressions, rows: TenureWithPerson[]): TenureWithPerson[] {
  return withSuppression(s, "Tenure", rows).flatMap((t) => {
    const person = withSuppression(s, "Person", t.person);
    return person ? [{ ...t, person: withNested(s, "PoliticalParty", [person], "party")[0] }] : [];
  });
}

/**
 * Get all tenures for a person, ordered by startDate ascending (chronological). Hidden Tenures, and Tenures of a hidden
 * Position or Institution, are left out, and District terms: only the Person and Office pages know their gate and age (11.3).
 */
export async function getTenuresForPerson(personId: string) {
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Institution"]);
  if (s.has("Person", personId)) return [];
  const rows = await prisma.tenure.findMany({
    where: { personId, position: NOT_DISTRICT_OFFICE },
    orderBy: { startDate: "asc" },
    include: { position: { include: { institution: true } } },
  });
  return withSuppression(s, "Tenure", rows)
    .filter((t) => !s.has("Position", t.position.id) && !s.has("Institution", t.position.institution.id))
    // Non-null: hidden-whole Positions and Institutions were filtered out just above; this nulls hidden fields.
    .map((t) => ({
      ...t,
      position: { ...withSuppression(s, "Position", t.position)!, institution: withSuppression(s, "Institution", t.position.institution)! },
    }));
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
  const s = await loadSuppressions(["Tenure", "Person", "PoliticalParty"]);
  const tenures = visibleTenures(s, await prisma.tenure.findMany({
    where: { positionId: { in: positionIds } },
    include: { person: { include: { party: true } } },
  }));
  for (const id of positionIds) result.set(id, resolveActiveTenure(tenures, id, queryDate));
  return result;
}

/** The position a Person holds at `date` (default today), or null. */
export async function getActivePositionForPerson(personId: string, date?: Date) {
  const active = resolvePersonActiveTenure(await getTenuresForPerson(personId), date ?? new Date());
  return active ? active.position : null;
}

