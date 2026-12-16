import { prisma } from "@/lib/db";
import { getActiveTenuresForPositions, type ActiveTenureResult } from "@/lib/data/tenure";

function toHolder(t: ActiveTenureResult) {
  return t && t !== "not-yet-established"
    ? {
        id: t.person.id, name: t.person.name, designation: t.person.designation, photoUrl: t.person.photoUrl,
        party: t.person.party
          ? { id: t.person.party.id, name: t.person.party.name, abbreviation: t.person.party.abbreviation, color: t.person.party.color }
          : null,
      }
    : null;
}

export async function getAllInstitutions() {
  return prisma.institution.findMany({
    include: { children: true },
    orderBy: { name: "asc" },
  });
}

export async function getInstitutionBySlug(slug: string, { childrenLimit = 20, positionsLimit = 10 } = {}) {
  const institution = await prisma.institution.findUnique({
    where: { slug },
    include: {
      children:  { take: childrenLimit, orderBy: { name: "asc" } },
      parent:    true,
      // Offices only: seat Positions (seatNo set, Story 8.3) are 788 rows that belong to the constituency views.
      positions: { where: { seatNo: null }, take: positionsLimit, orderBy: { title: "asc" } },
    },
  });

  if (!institution) return null;

  const holders = await getActiveTenuresForPositions(institution.positions.map((p) => p.id));
  const positionsWithHolders = institution.positions.map((position) => ({
    ...position,
    currentHolder: toHolder(holders.get(position.id) ?? null),
  }));

  return { ...institution, positions: positionsWithHolders };
}

export async function getInstitutionTree() {
  const all = await prisma.institution.findMany({
    include: {
      positions: { where: { seatNo: null } },
    },
    orderBy: { name: "asc" },
  });

  const holders = await getActiveTenuresForPositions(all.flatMap((inst) => inst.positions.map((p) => p.id)));
  const result = all.map((inst) => ({
    ...inst,
    positions: inst.positions.map((position) => ({
      ...position,
      currentHolder: toHolder(holders.get(position.id) ?? null),
    })),
  }));

  return result;
}

export async function searchInstitutions(query: string) {
  return prisma.institution.findMany({
    where: {
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { description: { contains: query, mode: "insensitive" } },
        { powers: { hasSome: [query] } },
      ],
    },
    include: { children: true },
  });
}

export async function getInstitutionsByLevel(level: string) {
  return prisma.institution.findMany({
    where: { level },
    include: { children: true },
  });
}

export async function getInstitutionsByBranch(branch: string) {
  return prisma.institution.findMany({
    where: { branch },
    include: { children: true },
  });
}

export async function getMinistries() {
  return prisma.ministry.findMany({ orderBy: { name: "asc" } });
}

export async function getBureaucraticLevels(hierarchy: string) {
  return prisma.bureaucraticLevel.findMany({
    where: { hierarchy },
    orderBy: { level: "asc" },
  });
}

export async function getCivilServices() {
  return prisma.civilService.findMany({ orderBy: { name: "asc" } });
}
