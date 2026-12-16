import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";

export async function getAllParties() {
  const s = await loadSuppressions(["PoliticalParty"]);
  return withSuppression(s, "PoliticalParty", await prisma.politicalParty.findMany({
    include: { _count: { select: { members: true } } },
    orderBy: { name: "asc" },
  }));
}

export async function getPartyByAbbreviation(abbr: string) {
  const s = await loadSuppressions(["PoliticalParty", "Person"]);
  const party = withSuppression(s, "PoliticalParty", await prisma.politicalParty.findUnique({
    where: { abbreviation: abbr },
    include: { members: true },
  }));
  return party && { ...party, members: withSuppression(s, "Person", party.members) };
}

/** GET /parties?abbr: the party with up to 50 members (the route's card fields); null when unknown or hidden. */
export async function getPartyWithMembers(abbr: string) {
  const s = await loadSuppressions(["PoliticalParty", "Person"]);
  const party = withSuppression(s, "PoliticalParty", await prisma.politicalParty.findUnique({
    where: { abbreviation: abbr },
    include: {
      members: {
        where: notHidden(s, "Person"),
        select: { id: true, name: true, designation: true, constituency: true, state: true, thumbnailUrl: true },
        take: 50,
      },
    },
  }));
  return party && { ...party, members: withSuppression(s, "Person", party.members) };
}

/** GET /parties: one page plus the total. `_count.members` counts every member, hidden ones too (a number, not a Fact about them). */
export async function listParties(limit: number, offset: number) {
  const s = await loadSuppressions(["PoliticalParty"]);
  const where = notHidden(s, "PoliticalParty");
  const [rows, total] = await prisma.$transaction([
    prisma.politicalParty.findMany({
      where,
      select: {
        id: true, name: true, abbreviation: true, ideology: true, color: true,
        type: true, logoUrl: true, currentSeats: true, founded: true,
        _count: { select: { members: true } },
      },
      orderBy: { name: "asc" },
      take: limit,
      skip: offset,
    }),
    prisma.politicalParty.count({ where }),
  ]);
  return { rows: withSuppression(s, "PoliticalParty", rows), total };
}

/** GET /views/parties. */
export async function getPartiesForView() {
  const s = await loadSuppressions(["PoliticalParty"]);
  return withSuppression(s, "PoliticalParty", await prisma.politicalParty.findMany({
    select: {
      id: true, name: true, abbreviation: true, color: true, type: true, history: true,
      founded: true, president: true, ideology: true, currentSeats: true,
    },
    orderBy: { name: "asc" },
  }));
}

/** Editorial (not a Fact): the fixed ideology spectrum. */
export async function getIdeologySpectrum() {
  return prisma.ideologyPosition.findMany({ orderBy: { order: "asc" } });
}
