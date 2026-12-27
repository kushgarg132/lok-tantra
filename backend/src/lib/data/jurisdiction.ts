import { prisma } from "@/lib/db";
import { latestCandidates } from "@/lib/data/candidates";
import { districtGate } from "@/lib/data/district-gate";
import { SHARED_HIGH_COURT } from "@/lib/data/high-courts";
import { currentHolders, currentOfficeSelect } from "@/lib/data/office";
import { personSlug } from "@/lib/data/person";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { getActiveTenuresForPositions } from "@/lib/data/tenure";
import { freshness } from "@shared/freshness";
import type { PositionLayer, PositionTier } from "@/types/provenance";
import type { JurisdictionView, PlaceOffice, Seat } from "@/types/views/jurisdiction";

// Story 8.3: the only Jurisdiction mutation besides upsert-from-seed. Nothing deletes a Jurisdiction (FKs are Restrict).

// Aliases are names of their Jurisdiction: they hide with it.
export async function getJurisdictionByCode(code: string) {
  const s = await loadSuppressions(["Jurisdiction"]);
  return withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findUnique({ where: { code }, include: { aliases: true } }));
}

export async function getJurisdictionChildren(code: string) {
  const s = await loadSuppressions(["Jurisdiction"]);
  return withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findMany({ where: { parent: { code } }, orderBy: { code: "asc" } }));
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en");
const HOUSES = ["lok-sabha", "rajya-sabha", "state-legislative-assembly"];
const RANK = { held: 0, vacant: 1, unknown: 2 } as const;
const PROVENANCE_SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;

/** Last part of the catalogue key (Story 9.1) -> role, in page order. A State has one of the first three. */
const ROLES: Record<string, PlaceOffice["role"]> = {
  governor: "governor", "lieutenant-governor": "governor", administrator: "governor", "chief-minister": "chief-minister",
  minister: "minister", speaker: "speaker", "deputy-speaker": "deputy-speaker", "chief-justice": "chief-justice", "chief-secretary": "chief-secretary", "police-head": "dgp",
  "state-election-commissioner": "state-election-commissioner",
};
/** The three Offices of a District (Story 11.1), in page order. */
const DISTRICT_ROLES: Record<string, PlaceOffice["role"]> = { collector: "collector", "police-head": "district-police", "principal-judge": "principal-judge" };
const ROLE_ORDER = [...Object.values(ROLES), ...Object.values(DISTRICT_ROLES)];
/** The State government a District's page shows (Story 11.6); its ministers and the rest are on the State's page. */
const GOVERNMENT = ["governor", "lieutenant-governor", "administrator", "chief-minister"];

/** A District's Offices and its State's Governor and Chief Minister with their terms. */
const districtOffices = (id: string, state: string | null, now: Date) => prisma.position.findMany({
  where: { OR: [{ jurisdictionId: id, layer: "DISTRICT" }, { catalogueKey: { in: state ? GOVERNMENT.map((k) => `state.${state}.${k}`) : [] } }] },
  select: currentOfficeSelect(now),
});
/** The constituencies that cover all or part of a District (Story 11.2). */
const districtSeats = (id: string) => prisma.districtConstituency.findMany({
  where: { districtId: id }, orderBy: { lastCheckedAt: "asc" }, select: { constituencyId: true, lastCheckedAt: true, sourceUrl: true, source: { select: PROVENANCE_SOURCE } },
});

/** A State's Offices with their terms, in one round of queries. */
async function stateOffices(j: { id: string; code: string }, now: Date) {
  const court = SHARED_HIGH_COURT[j.code];
  return prisma.position.findMany({
    where: { OR: [
      { catalogueKey: { in: [...Object.keys(ROLES).map((k) => `state.${j.code}.${k}`), ...(court ? [`hc.${court}.chief-justice`] : [])] } },
      { jurisdictionId: j.id, catalogueKey: { startsWith: "hc.", endsWith: ".chief-justice" } },
    ] },
    select: currentOfficeSelect(now),
  });
}

/**
 * A Jurisdiction with its children, a State's leadership (Story 9.12) and its Parliament seats (Story 8.15): a State's Lok Sabha seats (those of its PCs)
 * and its Rajya Sabha seats; a PC's or an Assembly Constituency's own seat, with the latter's candidates (Story 10.11); India's nominated Rajya Sabha seats. A District (Story 11.6): its Offices,
 * the seats of its constituencies and the head of the State government. Null when unknown or hidden.
 * `now` may be a past date (?on=): holders, seats and Vacancies are those of that day. `clock` is the time freshness is
 * measured at, as in getOfficeView.
 */
export async function getJurisdictionView(code: string, now = new Date(), clock = now): Promise<JurisdictionView | null> {
  const s = await loadSuppressions(["Jurisdiction", "Position", "Institution", "Tenure", "Person", "CandidateRecord"]);
  const open = { AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gt: now } }] }] };
  const j = withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findUnique({
    where: { code },
    select: {
      id: true, code: true, name: true, kind: true, reservation: true,
      parent: { select: { id: true, code: true, name: true } },
      children: { where: open, select: { id: true, code: true, name: true, kind: true } },
    },
  }));
  if (!j) return null;
  const parent = j.parent && withSuppression(s, "Jurisdiction", j.parent);
  const isDistrict = j.kind === "DISTRICT";
  const links = isDistrict ? await districtSeats(j.id) : [];

  const [positions, officeRows] = await Promise.all([prisma.position.findMany({
    where: {
      seatNo: { not: null }, institution: { slug: { in: HOUSES } },
      // A constituency closed by delimitation (validTo passed), or not yet made, has no seat to show.
      jurisdiction: open,
      OR: [{ jurisdictionId: j.id }, ...(j.kind === "STATE" ? [{ institution: { slug: "lok-sabha" }, jurisdiction: { parentId: j.id } }] : []),
        ...(isDistrict ? [{ jurisdictionId: { in: links.map((l) => l.constituencyId) } }] : [])],
    },
    select: {
      id: true, layer: true, tier: true,
      institution: { select: { id: true, slug: true } },
      jurisdiction: { select: { id: true, code: true, name: true, reservation: true } },
      vacancies: currentOfficeSelect(now).vacancies,
    },
  }), j.kind === "STATE" ? stateOffices(j, now) : isDistrict ? districtOffices(j.id, parent?.code ?? null, now) : []]);
  const offices = withSuppression(s, "Position", officeRows).filter((p) => !s.has("Institution", p.institution.id));
  const seats = withSuppression(s, "Position", positions).filter((p) => !s.has("Institution", p.institution.id));
  const active = await getActiveTenuresForPositions(seats.map((p) => p.id), now);
  const sourceIds = [
    ...Array.from(active.values()).flatMap((t) => (t && typeof t === "object" && t.sourceId ? [t.sourceId] : [])),
    ...[...seats, ...offices].flatMap((p) => p.vacancies.flatMap((v) => (v.sourceId ? [v.sourceId] : []))),
  ];
  const sources = new Map((sourceIds.length ? await prisma.source.findMany({
    where: { id: { in: sourceIds } }, select: PROVENANCE_SOURCE,
  }) : []).map((x) => [x.id, x]));

  type Open = { startsOn: Date; sourceId: string | null; sourceUpdatedAt: Date | null; lastCheckedAt: Date | null; sourceUrl: string | null } | undefined;
  // Only an open Vacancy row makes a seat vacant; it carries its Source and goes stale like a member's term.
  const vacancy = (v: Open, { layer, tier }: { layer: PositionLayer; tier: PositionTier }): PlaceOffice["vacancy"] =>
    v && freshness(layer, tier, v.lastCheckedAt, clock) !== "hidden" ? { since: ymd(v.startsOn), stale: freshness(layer, tier, v.lastCheckedAt, clock) !== "fresh",
      provenance: buildProvenance(v.sourceId ? sources.get(v.sourceId) ?? null : null, v.sourceUpdatedAt, v.lastCheckedAt, v.sourceUrl) } : null;

  const own = { layer: "DISTRICT", jurisdiction: { parentId: j.parent?.id ?? null } };
  const gated = isDistrict && (await districtGate([own]))(own); // Story 11.3
  const placeOffices = offices.map((p): PlaceOffice => {
    const { holders, held } = currentHolders(s, p, now, clock);
    const closed = gated && p.layer === "DISTRICT";
    return {
      id: p.id, title: p.title, role: (p.layer === "DISTRICT" ? DISTRICT_ROLES : ROLES)[p.catalogueKey!.split(".").pop()!],
      holders: closed ? [] : holders,
      vacancy: held || closed ? null : vacancy(p.vacancies[0], p),
    };
  }).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));

  const lokSabha: Seat[] = [], rajyaSabha: Seat[] = [], assembly: Seat[] = [];
  for (const p of seats) {
    const list = p.institution.slug === "lok-sabha" ? lokSabha : p.institution.slug === "rajya-sabha" ? rajyaSabha : assembly;
    const local = list !== rajyaSabha; // the seat of one constituency
    // A hidden constituency takes its seat with it; a hidden field of it is null, as on its own page.
    const pc = local && p.jurisdiction ? withSuppression(s, "Jurisdiction", p.jurisdiction) : null;
    if (local && !pc) continue;
    const base = { id: p.id, constituency: pc ? { code: pc.code, name: pc.name, reservation: pc.reservation } : null };
    const t = active.get(p.id);
    const age = t && typeof t === "object" ? (t.endDate && t.endDate <= clock ? "fresh" : freshness(p.layer, p.tier, t.lastCheckedAt, clock)) : null;
    const vacant = vacancy(p.vacancies[0], p);
    // A hidden holder (no Tenure) or an expired District check is not a Vacancy: only an open Vacancy row is.
    const seat: Seat = t && typeof t === "object" && age !== "hidden"
      ? { ...base, state: "held", holder: {
          tenureId: t.id,
          person: { id: t.person.id, name: t.person.name, slug: personSlug(t.person.id, t.person.name) },
          party: t.partyName, since: ymd(t.startDate), sinceApproximate: t.startDateApproximate, stale: age === "flagged",
          provenance: buildProvenance(t.sourceId ? sources.get(t.sourceId) ?? null : null, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
        } }
      : vacant ? { ...base, state: "vacant", ...vacant } : { ...base, state: "unknown" };
    list.push(seat);
  }
  const holderName = (x: Seat) => (x.state === "held" ? x.holder.person.name : "");
  const byId = (a: Seat, b: Seat) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); // ties stay in one order between requests
  lokSabha.sort((a, b) => (a.constituency?.name ?? "").localeCompare(b.constituency?.name ?? "", "en") || byId(a, b));
  assembly.sort((a, b) => (a.constituency?.name ?? "").localeCompare(b.constituency?.name ?? "", "en") || byId(a, b));
  rajyaSabha.sort((a, b) => RANK[a.state] - RANK[b.state] || holderName(a).localeCompare(holderName(b), "en") || byId(a, b));

  const isOwn = (o: PlaceOffice) => !isDistrict || Object.values(DISTRICT_ROLES).includes(o.role);
  return {
    code: j.code, name: j.name, kind: j.kind, reservation: j.reservation,
    parent: parent ? { code: parent.code, name: parent.name } : null,
    children: withSuppression(s, "Jurisdiction", j.children ?? []).map(({ code: c, name, kind }) => ({ code: c, name, kind })).sort(byName),
    leadership: placeOffices.filter(isOwn), government: placeOffices.filter((o) => !isOwn(o)), lokSabha, rajyaSabha, assembly,
    // The link checked longest ago speaks for all of them.
    constituenciesProvenance: links[0] ? buildProvenance(links[0].source, null, links[0].lastCheckedAt, links[0].sourceUrl) : null,
    candidates: j.kind === "AC" ? await latestCandidates(s, j.id, now) : null,
  };
}

/** Closing a Jurisdiction sets validTo; it never deletes. */
export async function closeJurisdiction(code: string, validTo: Date) {
  const j = await prisma.jurisdiction.findUnique({ where: { code }, select: { id: true, validFrom: true, validTo: true } });
  if (!j) throw new Error(`Unknown Jurisdiction ${code}`);
  if (j.validTo) throw new Error(`${code} is already closed (validTo ${j.validTo.toISOString()})`);
  if (j.validFrom && validTo < j.validFrom) throw new Error(`validTo ${validTo.toISOString()} is before validFrom for ${code}`);
  return prisma.jurisdiction.update({ where: { code }, data: { validTo } });
}
