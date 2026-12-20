import { prisma } from "@/lib/db";
import { personSlug } from "@/lib/data/person";
import { parseStatements } from "@/lib/data/power-statements";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { freshness } from "@shared/freshness";
import type { OfficeHolder, OfficeView } from "@/types/views/office";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;
/** Ended terms listed at most; the rest is counted as `pastTruncated` (a court's judges since 1950 run to thousands). */
export const PAST_LIMIT = 200;

/**
 * One Office (Story 9.11): its powers and Constitutional Citation, who holds it today (every holder of a multi-holder
 * Office), else an open Vacancy, and past holders with their Sources. Seat Positions (Story 8.3) are Offices too: the
 * Person page links every term. Null when unknown or hidden, or a seat whose constituency is hidden.
 */
export async function getOfficeView(id: string, now = new Date()): Promise<OfficeView | null> {
  const s = await loadSuppressions(["Position", "Institution", "Jurisdiction", "Tenure", "Person"]);
  const position = withSuppression(s, "Position", await prisma.position.findUnique({
    where: { id },
    select: {
      id: true, title: true, layer: true, tier: true, seatNo: true, historyFrom: true, multiHolder: true,
      constitutionalBasis: true, powerStatements: true, appointedBy: true, removableBy: true,
      institution: { select: { id: true, slug: true, name: true, constitutionalBasis: true, powerStatements: true } },
      jurisdiction: { select: { id: true, code: true, name: true } },
      vacancies: {
        where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] }, orderBy: { startsOn: "desc" }, take: 1,
        select: { id: true, startsOn: true, sourceId: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true },
      },
    },
  }));
  if (!position || position.title == null || position.layer == null || position.tier == null) return null;
  const inst = withSuppression(s, "Institution", position.institution);
  if (!inst || inst.name == null) return null;
  const place = position.jurisdiction ? withSuppression(s, "Jurisdiction", position.jurisdiction) : null;
  if (position.seatNo != null && !place) return null; // as on the place page: a hidden constituency takes its seat with it

  const TENURE = {
    id: true, startDate: true, endDate: true, startDateApproximate: true, partyName: true,
    sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true, source: { select: SOURCE },
    person: { select: { id: true, name: true } },
  } as const;
  const order = [{ startDate: "desc" as const }, { id: "asc" as const }];
  const [currentRows, pastRows] = await Promise.all([
    prisma.tenure.findMany({
      where: { positionId: position.id, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] },
      orderBy: order,
      select: { ...TENURE, portfolios: {
        where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, orderBy: { ministry: "asc" }, select: { ministry: true },
      } },
    }),
    prisma.tenure.findMany({ where: { positionId: position.id, endDate: { lte: now } }, orderBy: order, take: PAST_LIMIT + 1, select: TENURE }),
  ]);

  const layer = position.layer, tier = position.tier;
  type Row = (typeof pastRows)[number] & { portfolios?: { ministry: string }[] };
  const holders = (rows: Row[], current: boolean): OfficeHolder[] => withSuppression(s, "Tenure", rows).flatMap((t) => {
    // A hidden holder drops the term: the hidden Fact is who held it.
    const person = withSuppression(s, "Person", t.person);
    if (!person || person.name == null) return [];
    const age = current ? freshness(layer, tier, t.lastCheckedAt, now) : "fresh";
    if (age === "hidden") return []; // an expired District check is not shown as held (Story 8.14)
    return [{
      tenureId: t.id, person: { id: person.id, name: person.name, slug: personSlug(person.id, person.name) },
      party: t.partyName, startDate: ymd(t.startDate), startDateApproximate: t.startDateApproximate,
      endDate: t.endDate ? ymd(t.endDate) : null,
      portfolios: current ? Array.from(new Set((t.portfolios ?? []).map((p) => p.ministry))) : [],
      stale: age === "flagged", // an ended term does not go out of date
      provenance: buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
    }];
  });
  const current = holders(currentRows, true);

  const open = current.length ? undefined : (position.vacancies ?? [])[0];
  const vacancySource = open?.sourceId
    ? await prisma.source.findUnique({ where: { id: open.sourceId }, select: SOURCE }) : null;

  // An Office's own field wins; a field an admin hid on the Office is not filled from its Institution.
  const ownPowers = parseStatements(position.powerStatements, position.id);
  const useInstitution = !ownPowers.length && !s.has("Position", position.id, "powerStatements");
  const ownCitation = position.constitutionalBasis?.trim() || null;
  return {
    id: position.id,
    title: position.title.replace(/ \(seat \d+\)$/, ""), // a Rajya Sabha seat number is a slot of ours, not a fact (Story 8.3)
    institution: { name: inst.name, slug: inst.slug },
    jurisdiction: place ? { code: place.code, name: place.name } : null,
    layer, tier, multiHolder: position.multiHolder,
    citation: ownCitation ?? (s.has("Position", position.id, "constitutionalBasis") ? null : inst.constitutionalBasis?.trim() || null),
    powers: useInstitution ? parseStatements(inst.powerStatements, inst.id) : ownPowers,
    powersOf: useInstitution ? "institution" : "office",
    appointedBy: position.appointedBy, removableBy: position.removableBy,
    current,
    vacancy: open ? {
      since: ymd(open.startsOn), stale: freshness(layer, tier, open.lastCheckedAt, now) !== "fresh",
      provenance: buildProvenance(vacancySource, open.sourceUpdatedAt, open.lastCheckedAt, open.sourceUrl),
    } : null,
    past: holders(pastRows.slice(0, PAST_LIMIT), false),
    pastTruncated: pastRows.length > PAST_LIMIT,
    historyFrom: position.historyFrom,
  };
}
