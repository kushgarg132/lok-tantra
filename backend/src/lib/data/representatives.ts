import { prisma } from "@/lib/db";
import { gatedPeople } from "@/lib/data/district-gate";
import { getActivePositionForPerson } from "@/lib/data/tenure";
import { CURRENT_LS } from "@/lib/updater/adapters/sansad-ls";
import { loadSuppressions, notHidden, withSuppression, withNested } from "@/lib/data/suppression";

/**
 * People the lists and search show: not the former members imported only with the Lok Sabhas they sat in (Story 8.12),
 * who have no Office, State or party on record yet, nor people known only as election candidates (Story 10.7).
 * A former member is listed once the results history gives them a Tenure (Story 10.8).
 */
export const LISTED = { OR: [{ lokSabhaTerms: { isEmpty: true }, candidacies: { none: {} } }, { lokSabhaTerms: { has: CURRENT_LS } }, { chamber: { not: null } }, { designation: { not: null } }, { tenures: { some: {} } }] };

const LIST_SELECT = {
  id: true, name: true, designation: true, state: true, constituency: true,
  chamber: true, thumbnailUrl: true, photoUrl: true,
  party: { select: { id: true, name: true, abbreviation: true, color: true } },
} as const;

/** GET /representatives?id: the Person with party and current Office; null when unknown or hidden. */
export async function getRepresentativeById(id: string) {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  const person = withSuppression(s, "Person", await prisma.person.findUnique({
    where: { id },
    include: {
      party: { select: { id: true, name: true, abbreviation: true, color: true, logoUrl: true } },
    },
  }));
  if (!person) return null;
  const currentPosition = await getActivePositionForPerson(id);
  if (!currentPosition && (await gatedPeople(id)).length) return null; // Story 11.3
  return { ...withNested(s, "PoliticalParty", [person], "party")[0], currentPosition };
}

/** Party id by abbreviation or name, for the list filter: null when unknown (filter ignored), false when hidden (no rows). */
export async function findPartyId(party: string): Promise<string | null | false> {
  const s = await loadSuppressions(["PoliticalParty"]);
  const row = await prisma.politicalParty.findFirst({
    where: { OR: [{ abbreviation: party }, { name: party }] },
    select: { id: true },
  });
  if (!row) return null;
  return s.has("PoliticalParty", row.id) ? false : row.id;
}

/** GET /representatives: one page plus the total, hidden Persons left out of both. */
export async function listRepresentatives(where: Record<string, unknown>, limit: number, offset: number) {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  const w = notHidden(s, "Person", { AND: [where, LISTED, { id: { notIn: await gatedPeople() } }] });
  const [rows, total] = await prisma.$transaction([
    prisma.person.findMany({ where: w, select: LIST_SELECT, orderBy: { name: "asc" }, take: limit, skip: offset }),
    prisma.person.count({ where: w }),
  ]);
  return { rows: withNested(s, "PoliticalParty", withSuppression(s, "Person", rows), "party"), total };
}
