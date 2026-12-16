import { prisma } from "@/lib/db";
import { getActivePositionForPerson } from "@/lib/data/tenure";
import { loadSuppressions, notHidden, withSuppression, withNested } from "@/lib/data/suppression";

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
  return { ...withNested(s, "PoliticalParty", [person], "party")[0], currentPosition };
}

/** Party id by abbreviation or name, for the list filter; a hidden party matches nothing. */
export async function findPartyId(party: string) {
  const s = await loadSuppressions(["PoliticalParty"]);
  const row = await prisma.politicalParty.findFirst({
    where: { OR: [{ abbreviation: party }, { name: party }] },
    select: { id: true },
  });
  return row && !s.has("PoliticalParty", row.id) ? row.id : null;
}

/** GET /representatives: one page plus the total, hidden Persons left out of both. */
export async function listRepresentatives(where: Record<string, unknown>, limit: number, offset: number) {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  const w = notHidden(s, "Person", where);
  const [rows, total] = await prisma.$transaction([
    prisma.person.findMany({ where: w, select: LIST_SELECT, orderBy: { name: "asc" }, take: limit, skip: offset }),
    prisma.person.count({ where: w }),
  ]);
  return { rows: withNested(s, "PoliticalParty", withSuppression(s, "Person", rows), "party"), total };
}
