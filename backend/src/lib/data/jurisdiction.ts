import { prisma } from "@/lib/db";
import { personSlug } from "@/lib/data/person";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { getActiveTenuresForPositions } from "@/lib/data/tenure";
import { freshness } from "@shared/freshness";
import type { JurisdictionView, Seat } from "@/types/views/jurisdiction";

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
const HOUSES = ["lok-sabha", "rajya-sabha"];
const RANK = { held: 0, vacant: 1, unknown: 2 } as const;
const PROVENANCE_SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;

/**
 * A Jurisdiction with its children and its Parliament seats (Story 8.15): a State's Lok Sabha seats (those of its PCs)
 * and its Rajya Sabha seats; a PC's own seat; India's nominated Rajya Sabha seats. Null when unknown or hidden.
 */
export async function getJurisdictionView(code: string, now = new Date()): Promise<JurisdictionView | null> {
  const s = await loadSuppressions(["Jurisdiction", "Position", "Institution"]);
  const j = withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findUnique({
    where: { code },
    select: {
      id: true, code: true, name: true, kind: true, reservation: true,
      parent: { select: { id: true, code: true, name: true } },
      children: { where: { OR: [{ validTo: null }, { validTo: { gt: now } }] }, select: { id: true, code: true, name: true, kind: true } },
    },
  }));
  if (!j) return null;

  const positions = await prisma.position.findMany({
    where: {
      seatNo: { not: null }, institution: { slug: { in: HOUSES } },
      // A constituency closed by delimitation (validTo passed) no longer has a seat to show.
      jurisdiction: { OR: [{ validTo: null }, { validTo: { gt: now } }] },
      OR: [{ jurisdictionId: j.id }, ...(j.kind === "STATE" ? [{ institution: { slug: "lok-sabha" }, jurisdiction: { parentId: j.id } }] : [])],
    },
    select: {
      id: true, layer: true, tier: true,
      institution: { select: { id: true, slug: true } },
      jurisdiction: { select: { id: true, code: true, name: true, reservation: true } },
      vacancies: {
        where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] }, orderBy: { startsOn: "desc" }, take: 1,
        select: { startsOn: true, sourceId: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true },
      },
    },
  });
  const seats = withSuppression(s, "Position", positions).filter((p) => !s.has("Institution", p.institution.id));
  const active = await getActiveTenuresForPositions(seats.map((p) => p.id), now);
  const sourceIds = [
    ...Array.from(active.values()).flatMap((t) => (t && typeof t === "object" && t.sourceId ? [t.sourceId] : [])),
    ...seats.flatMap((p) => p.vacancies.flatMap((v) => (v.sourceId ? [v.sourceId] : []))),
  ];
  const sources = new Map((sourceIds.length ? await prisma.source.findMany({
    where: { id: { in: sourceIds } }, select: PROVENANCE_SOURCE,
  }) : []).map((x) => [x.id, x]));

  type Open = { startsOn: Date; sourceId: string | null; sourceUpdatedAt: Date | null; lastCheckedAt: Date | null; sourceUrl: string | null } | undefined;
  // Only an open Vacancy row makes a seat vacant; it carries its Source and goes stale like a member's term.
  const vacancy = (base: Pick<Seat, "id" | "constituency">, v: Open, layer: Parameters<typeof freshness>[0], tier: Parameters<typeof freshness>[1]): Seat =>
    v ? { ...base, state: "vacant", since: ymd(v.startsOn), stale: freshness(layer, tier, v.lastCheckedAt, now) !== "fresh",
      provenance: buildProvenance(v.sourceId ? sources.get(v.sourceId) ?? null : null, v.sourceUpdatedAt, v.lastCheckedAt, v.sourceUrl) } : { ...base, state: "unknown" };
  const lokSabha: Seat[] = [], rajyaSabha: Seat[] = [];
  for (const p of seats) {
    const lok = p.institution.slug === "lok-sabha";
    // A hidden constituency takes its seat with it; a hidden field of it is null, as on its own page.
    const pc = lok && p.jurisdiction ? withSuppression(s, "Jurisdiction", p.jurisdiction) : null;
    if (lok && !pc) continue;
    const base = { id: p.id, constituency: pc ? { code: pc.code, name: pc.name, reservation: pc.reservation } : null };
    const t = active.get(p.id);
    const age = t && typeof t === "object" ? freshness(p.layer, p.tier, t.lastCheckedAt, now) : null;
    // A hidden holder (no Tenure) or an expired District check is not a Vacancy: only an open Vacancy row is.
    const seat: Seat = t && typeof t === "object" && age !== "hidden"
      ? { ...base, state: "held", holder: {
          tenureId: t.id,
          person: { id: t.person.id, name: t.person.name, slug: personSlug(t.person.id, t.person.name) },
          party: t.partyName, since: ymd(t.startDate), stale: age === "flagged",
          provenance: buildProvenance(t.sourceId ? sources.get(t.sourceId) ?? null : null, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
        } }
      : vacancy(base, p.vacancies[0], p.layer, p.tier);
    (lok ? lokSabha : rajyaSabha).push(seat);
  }
  const holderName = (x: Seat) => (x.state === "held" ? x.holder.person.name : "");
  const byId = (a: Seat, b: Seat) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); // ties stay in one order between requests
  lokSabha.sort((a, b) => (a.constituency?.name ?? "").localeCompare(b.constituency?.name ?? "", "en") || byId(a, b));
  rajyaSabha.sort((a, b) => RANK[a.state] - RANK[b.state] || holderName(a).localeCompare(holderName(b), "en") || byId(a, b));

  const parent = j.parent && withSuppression(s, "Jurisdiction", j.parent);
  return {
    code: j.code, name: j.name, kind: j.kind, reservation: j.reservation,
    parent: parent ? { code: parent.code, name: parent.name } : null,
    children: withSuppression(s, "Jurisdiction", j.children ?? []).map(({ code: c, name, kind }) => ({ code: c, name, kind })).sort(byName),
    lokSabha, rajyaSabha,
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
