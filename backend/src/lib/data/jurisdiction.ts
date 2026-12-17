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
      children: { select: { id: true, code: true, name: true, kind: true } },
    },
  }));
  if (!j) return null;

  const positions = await prisma.position.findMany({
    where: {
      seatNo: { not: null }, institution: { slug: { in: HOUSES } },
      OR: [{ jurisdictionId: j.id }, ...(j.kind === "STATE" ? [{ institution: { slug: "lok-sabha" }, jurisdiction: { parentId: j.id } }] : [])],
    },
    select: {
      id: true, layer: true, tier: true,
      institution: { select: { id: true, slug: true } },
      jurisdiction: { select: { id: true, code: true, name: true, reservation: true } },
      vacancies: { where: { endsOn: null, startsOn: { lte: now } }, orderBy: { startsOn: "desc" }, take: 1, select: { startsOn: true } },
    },
  });
  const seats = withSuppression(s, "Position", positions).filter((p) => !s.has("Institution", p.institution.id));
  const active = await getActiveTenuresForPositions(seats.map((p) => p.id), now);
  const sourceIds = Array.from(active.values()).flatMap((t) => (t && typeof t === "object" && t.sourceId ? [t.sourceId] : []));
  const sources = new Map((sourceIds.length ? await prisma.source.findMany({
    where: { id: { in: sourceIds } }, select: { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true },
  }) : []).map((x) => [x.id, x]));

  const lokSabha: Seat[] = [], rajyaSabha: Seat[] = [];
  for (const p of seats) {
    const pc = p.institution.slug === "lok-sabha" ? p.jurisdiction : null;
    if (pc && s.has("Jurisdiction", pc.id)) continue; // a hidden constituency takes its seat with it
    const base = { id: p.id, constituency: pc ? { code: pc.code, name: pc.name, reservation: pc.reservation } : null };
    const t = active.get(p.id);
    const age = t && typeof t === "object" ? freshness(p.layer, p.tier, t.lastCheckedAt, now) : null;
    // A hidden holder (no Tenure) or an expired District check is not a Vacancy: only an open Vacancy row is.
    const seat: Seat = t && typeof t === "object" && age !== "hidden"
      ? { ...base, state: "held", holder: {
          person: { id: t.person.id, name: t.person.name, slug: personSlug(t.person.id, t.person.name) },
          party: t.partyName, since: ymd(t.startDate), stale: age === "flagged",
          provenance: buildProvenance(t.sourceId ? sources.get(t.sourceId) ?? null : null, t.sourceUpdatedAt, t.lastCheckedAt),
        } }
      : p.vacancies[0] ? { ...base, state: "vacant", since: ymd(p.vacancies[0].startsOn) } : { ...base, state: "unknown" };
    (pc ? lokSabha : rajyaSabha).push(seat);
  }
  const holderName = (x: Seat) => (x.state === "held" ? x.holder.person.name : "");
  lokSabha.sort((a, b) => a.constituency!.name.localeCompare(b.constituency!.name, "en"));
  rajyaSabha.sort((a, b) => RANK[a.state] - RANK[b.state] || holderName(a).localeCompare(holderName(b), "en"));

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
