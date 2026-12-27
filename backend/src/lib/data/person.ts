import { retirementAgeOf, retirementDate } from "./derived";
import { prisma } from "@/lib/db";
import { AFFIDAVIT_ENTITIES } from "@/lib/data/affidavit";
import { candidaciesOf } from "@/lib/data/candidates";
import { districtGate, gatedPeople } from "@/lib/data/district-gate";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { freshness } from "@shared/freshness";
import { GAP_DAYS } from "@/lib/updater/coverage";
import type { FieldProvenance, Provenance } from "@/types/provenance";
import type { ActivityKind, PersonActivity, PersonPartySpell, PersonTenure, PersonView, SourcedField } from "@/types/views/person";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const https = (u: string | null | undefined): u is string => !!u && /^https:\/\//i.test(u);
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;

/** `<id>-<name>`: the id decides, the name is for people. A name without Latin letters leaves the id alone. */
export function personSlug(id: string, name: string): string {
  const words = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return words ? `${id}-${words}` : id;
}

/**
 * Party spells from the Tenures (input latest first, output latest first). Terms of one party join when the next starts
 * within GAP_DAYS of the spell's end (a House ends, the next begins); a longer gap starts a new spell. A term of another
 * party in between (a minister's post, an alliance label) does not split a spell. A joined spell lists every Source.
 */
function partySpells(tenures: PersonTenure[]): PersonPartySpell[] {
  const latest = new Map<string, PersonPartySpell>();
  const out: PersonPartySpell[] = [];
  for (const t of [...tenures].reverse()) {
    if (!t.party) continue;
    const spell = latest.get(t.party);
    if (spell && (spell.to === null || days(spell.to, t.startDate) <= GAP_DAYS)) {
      if (spell.to !== null && (t.endDate === null || t.endDate > spell.to)) spell.to = t.endDate;
      if (t.provenance && !spell.sources.some((x) => x.source.id === t.provenance!.source.id)) spell.sources.push(t.provenance);
    } else {
      const next = { id: t.id, party: t.party, from: t.startDate, fromApproximate: t.startDateApproximate, to: t.endDate, sources: t.provenance ? [t.provenance] : [] };
      latest.set(t.party, next);
      out.push(next);
    }
  }
  return out.reverse();
}

type ActivityRow = {
  id: string; legislature: string; session: string; periodFrom: Date | null; periodTo: Date | null; kind: ActivityKind; value: { toString(): string } | null; note: string | null;
  sourceUpdatedAt: Date | null; lastCheckedAt: Date | null; source: Parameters<typeof buildProvenance>[0];
};
/** Rows grouped by legislature and session (Story 8.16). The rows of one import share their Source, so the first one speaks for the group. */
function activityOf(rows: ActivityRow[]): PersonActivity[] {
  const out = new Map<string, PersonActivity>();
  for (const r of rows) {
    if (r.legislature == null || r.session == null || r.kind == null) continue;
    const key = `${r.legislature}|${r.session}`;
    if (!out.has(key)) out.set(key, {
      legislature: r.legislature, session: r.session,
      periodFrom: r.periodFrom ? ymd(r.periodFrom) : null, periodTo: r.periodTo ? ymd(r.periodTo) : null,
      figures: [], provenance: buildProvenance(r.source, r.sourceUpdatedAt, r.lastCheckedAt),
    });
    // The applier stores a note with every null; a null without one was hidden by an admin: "not available", never the Source's "not reported".
    out.get(key)!.figures.push({ id: r.id, kind: r.kind, value: r.value == null ? null : Number(r.value), note: r.value == null ? r.note : null });
  }
  return Array.from(out.values());
}

/** Ids a card about this Person depends on (Story 12.7): the Person, their terms and Offices, hidden ones included. Never sent to a client. */
export async function personRefs(id: string): Promise<string[]> {
  const terms = await prisma.tenure.findMany({ where: { personId: id }, select: { id: true, positionId: true } });
  return Array.from(new Set([id, ...terms.flatMap((t) => [t.id, t.positionId])]));
}

/** Everything the Person page shows (Story 8.14), with the Source of each Fact; null when not found or hidden. `now` only measures freshness. */
export async function getPersonView(id: string, now = new Date()): Promise<PersonView | null> {
  const found = await prisma.person.findUnique({
    where: { id },
    select: {
      id: true, name: true, dateOfBirth: true, photoUrl: true, lokSabhaTerms: true, fieldProvenance: true,
      aliases: { select: { name: true, lang: true }, orderBy: [{ lang: "asc" }, { name: "asc" }] },
      partyHistory: {
        orderBy: { validFrom: "desc" },
        select: { id: true, validFrom: true, validTo: true, party: { select: { id: true, name: true } } },
      },
      tenures: {
        orderBy: [{ startDate: "desc" }, { id: "asc" }],
        select: {
          id: true, startDate: true, endDate: true, startDateApproximate: true, partyName: true, termNo: true,
          sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true, source: { select: SOURCE },
          position: { select: { id: true, title: true, layer: true, tier: true, catalogueKey: true, institution: { select: { id: true, name: true } }, jurisdiction: { select: { parentId: true } } } },
        },
      },
      activity: {
        orderBy: [{ legislature: "desc" }, { session: "asc" }, { kind: "asc" }],
        select: { id: true, legislature: true, session: true, periodFrom: true, periodTo: true, kind: true, value: true, note: true, sourceUpdatedAt: true, lastCheckedAt: true, source: { select: SOURCE } },
      },
    },
  });
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Institution", "PoliticalParty", "ActivityRecord", ...AFFIDAVIT_ENTITIES]);
  const person = withSuppression(s, "Person", found);
  if (!person) return null;

  // Story 11.3: District terms of a State whose sample has not passed, and people known only by them.
  const offices = (found?.tenures ?? []).map((t) => t.position), gated = await districtGate(offices);
  if (offices.some(gated) && (await gatedPeople(id)).length) return null;

  const ageOf = new Map<string, number>(); // Tenure id -> retirement age of its Office (Story 9.8)
  const tenures = withSuppression(s, "Tenure", person.tenures ?? []).flatMap((t): PersonTenure[] => {
    if (gated(t.position)) return [];
    // A hidden Position or Institution, or a hidden field the row needs, leaves the Office out.
    const p = withSuppression(s, "Position", t.position);
    const inst = p && withSuppression(s, "Institution", p.institution);
    if (!p || !inst || p.title == null || p.layer == null || inst.name == null) return [];
    const age = freshness(p.layer, p.tier, t.lastCheckedAt, now);
    if (t.endDate === null && age === "hidden") return [];
    const retireAt = t.endDate === null && p.catalogueKey ? retirementAgeOf(p.catalogueKey) : undefined;
    if (retireAt) ageOf.set(t.id, retireAt);
    return [{
      id: t.id, positionId: p.id, institution: inst.name, layer: p.layer,
      title: p.title.replace(/ \(seat \d+\)$/, ""), // a Rajya Sabha seat number is a slot of ours, not a fact (Story 8.3)
      party: t.partyName, termNo: t.termNo, startDate: ymd(t.startDate), startDateApproximate: t.startDateApproximate,
      endDate: t.endDate ? ymd(t.endDate) : null,
      retiresOn: null, retirementAge: null, // set below, once the date of birth's Source is known
      stale: t.endDate === null && age === "flagged", // an ended term does not go out of date
      provenance: buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
    }];
  });

  const fp = (person.fieldProvenance ?? {}) as FieldProvenance;
  const sourceIds = [fp.name, fp.dateOfBirth, fp.lokSabhaTerms].flatMap((f) => (f ? [f.sourceId] : []));
  const sources = new Map((sourceIds.length ? await prisma.source.findMany({ where: { id: { in: sourceIds } }, select: SOURCE }) : []).map((x) => [x.id, x]));
  // The JSON column is not validated: an unreadable date means no provenance, not a 500.
  const date = (v: string | null | undefined) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
  const provenanceOf = (f: FieldProvenance["name"]): Provenance | null =>
    f ? buildProvenance(sources.get(f.sourceId) ?? null, date(f.sourceUpdated), date(f.lastChecked)) : null;
  const sourced = <T>(value: T, f: FieldProvenance["name"]): SourcedField<T> => ({ value, provenance: provenanceOf(f) });

  // A date of birth only with its Source: the seeded ones have none.
  const dateOfBirth = person.dateOfBirth && provenanceOf(fp.dateOfBirth) ? sourced(ymd(person.dateOfBirth), fp.dateOfBirth) : null;
  // A judge's last day in an open term, computed from that sourced date of birth only (Story 9.8 D-4).
  for (const t of tenures) { const a = ageOf.get(t.id); if (a && dateOfBirth) { t.retiresOn = retirementDate(dateOfBirth.value, a); t.retirementAge = a; } }

  const spells = partySpells(tenures);
  const stored = (person.partyHistory ?? []).flatMap((h): PersonPartySpell[] => {
    const party = withSuppression(s, "PoliticalParty", h.party);
    return party ? [{ id: h.id, party: party.name, from: ymd(h.validFrom), fromApproximate: false, to: h.validTo ? ymd(h.validTo) : null, sources: [] }] : [];
  });
  return {
    id: person.id, slug: personSlug(person.id, person.name),
    name: sourced(person.name, fp.name),
    aliases: (person.aliases ?? []).filter((a) => a.name !== person.name),
    dateOfBirth,
    lokSabhaTerms: person.lokSabhaTerms?.length ? sourced([...person.lokSabhaTerms].sort((a, b) => b - a), fp.lokSabhaTerms) : null,
    photo: https(person.photoUrl) && https(fp.photo?.url) && fp.photo?.licence && fp.photo.licence !== "unknown"
      ? { url: person.photoUrl, licence: fp.photo.licence, author: fp.photo.author, page: fp.photo.url } : null,
    rank: (tenures.find((t) => t.endDate === null) ?? tenures[0])?.layer ?? null,
    tenures,
    // The party table has no Source: only for someone without a party on any Tenure.
    partyHistory: spells.length ? spells : stored,
    candidacies: await candidaciesOf(s, person.id),
    activity: activityOf(withSuppression(s, "ActivityRecord", person.activity ?? [])),
  };
}
