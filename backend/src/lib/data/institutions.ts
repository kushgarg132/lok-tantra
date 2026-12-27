import { prisma } from "@/lib/db";
import { NOT_DISTRICT_OFFICE } from "@/lib/data/district-gate";
import { getActiveTenuresForPositions, type ActiveTenureResult } from "@/lib/data/tenure";
import { loadSuppressions, notHidden, withNested, withSuppression } from "@/lib/data/suppression";

// Holders come from getActiveTenuresForPositions, which already leaves out hidden Tenures, Persons and parties.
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

const LIST_SELECT = {
  id: true, slug: true, name: true, type: true, branch: true, level: true, description: true,
  _count: { select: { children: true } },
} as const;

/** GET /institutions: one page plus the total, hidden Institutions left out of both. */
export async function listInstitutions(where: Record<string, unknown>, limit: number, offset: number) {
  const s = await loadSuppressions(["Institution"]);
  const w = notHidden(s, "Institution", where);
  const [rows, total] = await prisma.$transaction([
    prisma.institution.findMany({ where: w, select: LIST_SELECT, orderBy: { name: "asc" }, take: limit, skip: offset }),
    prisma.institution.count({ where: w }),
  ]);
  return { rows: withSuppression(s, "Institution", rows), total };
}

export async function getInstitutionBySlug(slug: string, { childrenLimit = 20, positionsLimit = 10 } = {}) {
  const s = await loadSuppressions(["Institution", "Position"]);
  const institution = withSuppression(s, "Institution", await prisma.institution.findUnique({
    where: { slug },
    include: {
      // Hidden rows are excluded in SQL so the caps still fill.
      children:  { where: notHidden(s, "Institution"), take: childrenLimit, orderBy: { name: "asc" } },
      parent:    true,
      // Offices only: seat Positions (seatNo set, Story 8.3) are 788 rows that belong to the constituency views.
      positions: { where: notHidden(s, "Position", { seatNo: null, ...NOT_DISTRICT_OFFICE }), take: positionsLimit, orderBy: { title: "asc" } },
    },
  }));

  if (!institution) return null;

  const positions = withSuppression(s, "Position", institution.positions);
  const holders = await getActiveTenuresForPositions(positions.map((p) => p.id));
  const positionsWithHolders = positions.map((position) => ({
    ...position,
    currentHolder: toHolder(holders.get(position.id) ?? null),
  }));

  const [visible] = withNested(s, "Institution", withNested(s, "Institution", [institution], "children"), "parent");
  return { ...visible, positions: positionsWithHolders };
}

export async function getInstitutionTree() {
  const s = await loadSuppressions(["Institution", "Position"]);
  const all = withSuppression(s, "Institution", await prisma.institution.findMany({
    include: {
      positions: { where: { seatNo: null, ...NOT_DISTRICT_OFFICE } },
    },
    orderBy: { name: "asc" },
  }));

  const visible = withNested(s, "Position", all, "positions");
  const holders = await getActiveTenuresForPositions(visible.flatMap((inst) => inst.positions.map((p) => p.id)));
  return visible.map((inst) => ({
    ...inst,
    positions: inst.positions.map((position) => ({
      ...position,
      currentHolder: toHolder(holders.get(position.id) ?? null),
    })),
  }));
}

export async function getMinistries() {
  const s = await loadSuppressions(["Ministry"]);
  return withSuppression(s, "Ministry", await prisma.ministry.findMany({ orderBy: { name: "asc" } }));
}

export async function getBureaucraticLevels(hierarchy: string) {
  const s = await loadSuppressions(["BureaucraticLevel"]);
  return withSuppression(s, "BureaucraticLevel", await prisma.bureaucraticLevel.findMany({
    where: { hierarchy },
    orderBy: { level: "asc" },
  }));
}

export async function getCivilServices() {
  const s = await loadSuppressions(["CivilService"]);
  return withSuppression(s, "CivilService", await prisma.civilService.findMany({ orderBy: { name: "asc" } }));
}

/** GET /views/bureaucracy: both hierarchies' levels, the services and the number of Union ministries. */
export async function getBureaucracyViewData() {
  const s = await loadSuppressions(["BureaucraticLevel", "CivilService", "Ministry"]);
  const [levels, services, ministryCount] = await Promise.all([
    prisma.bureaucraticLevel.findMany({
      select: { id: true, hierarchy: true, level: true, title: true, description: true },
      orderBy: [{ hierarchy: "asc" }, { level: "asc" }],
    }),
    prisma.civilService.findMany({
      select: { id: true, name: true, description: true, exam: true, cadre: true },
      orderBy: { name: "asc" },
    }),
    prisma.ministry.count({ where: notHidden(s, "Ministry") }),
  ]);
  return {
    levels: withSuppression(s, "BureaucraticLevel", levels),
    services: withSuppression(s, "CivilService", services),
    ministryCount,
  };
}
