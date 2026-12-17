import { prisma } from "@/lib/db";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { freshness } from "@shared/freshness";
import type { FieldProvenance } from "@/types/provenance";
import type { PersonPartySpell, PersonTenure, PersonView, SourcedField } from "@/types/views/person";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;

/** `<id>-<name>`: the id decides, the name is for people. A name without Latin letters leaves the id alone. */
export function personSlug(id: string, name: string): string {
  const words = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return words ? `${id}-${words}` : id;
}

/** Party per stretch of consecutive Tenures: a minister's seat and Office with one party are one spell. Input and output are latest first. */
function partySpells(tenures: PersonTenure[]): PersonPartySpell[] {
  const out: PersonPartySpell[] = [];
  for (const t of [...tenures].reverse()) {
    if (!t.party) continue;
    const last = out[out.length - 1];
    if (last?.party === t.party) {
      if (last.to !== null && (t.endDate === null || t.endDate > last.to)) Object.assign(last, { to: t.endDate, provenance: t.provenance });
    } else {
      out.push({ id: t.id, party: t.party, from: t.startDate, fromApproximate: t.startDateApproximate, to: t.endDate, provenance: t.provenance });
    }
  }
  return out.reverse();
}

/** Everything the Person page shows (Story 8.14), with the Source of each Fact; null when not found or hidden. */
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
          sourceUpdatedAt: true, lastCheckedAt: true, source: { select: SOURCE },
          position: { select: { id: true, title: true, layer: true, tier: true, institution: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Institution", "PoliticalParty"]);
  const person = withSuppression(s, "Person", found);
  if (!person) return null;

  const tenures = withSuppression(s, "Tenure", person.tenures ?? []).flatMap((t): PersonTenure[] => {
    const { position: p } = t;
    if (s.has("Position", p.id) || s.has("Institution", p.institution.id)) return [];
    const age = freshness(p.layer, p.tier, t.lastCheckedAt, now);
    if (t.endDate === null && age === "hidden") return [];
    return [{
      id: t.id, institution: p.institution.name, layer: p.layer,
      title: p.title.replace(/ \(seat \d+\)$/, ""), // a Rajya Sabha seat number is a slot of ours, not a fact (Story 8.3)
      party: t.partyName, termNo: t.termNo, startDate: ymd(t.startDate), startDateApproximate: t.startDateApproximate,
      endDate: t.endDate ? ymd(t.endDate) : null,
      stale: t.endDate === null && age === "flagged", // an ended term does not go out of date
      provenance: buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt),
    }];
  });

  const fp = (person.fieldProvenance ?? {}) as FieldProvenance;
  const sourceIds = [fp.name, fp.dateOfBirth, fp.lokSabhaTerms].flatMap((f) => (f ? [f.sourceId] : []));
  const sources = new Map((sourceIds.length ? await prisma.source.findMany({ where: { id: { in: sourceIds } }, select: SOURCE }) : []).map((x) => [x.id, x]));
  const sourced = <T>(value: T, f: FieldProvenance["name"]): SourcedField<T> => ({
    value, provenance: f ? buildProvenance(sources.get(f.sourceId) ?? null, f.sourceUpdated ? new Date(f.sourceUpdated) : null, new Date(f.lastChecked)) : null,
  });

  const spells = partySpells(tenures);
  const stored = (person.partyHistory ?? []).flatMap((h): PersonPartySpell[] => {
    const party = withSuppression(s, "PoliticalParty", h.party);
    return party ? [{ id: h.id, party: party.name, from: ymd(h.validFrom), fromApproximate: false, to: h.validTo ? ymd(h.validTo) : null, provenance: null }] : [];
  });
  return {
    id: person.id, slug: personSlug(person.id, person.name),
    name: sourced(person.name, fp.name),
    aliases: (person.aliases ?? []).filter((a) => a.name !== person.name),
    dateOfBirth: person.dateOfBirth ? sourced(ymd(person.dateOfBirth), fp.dateOfBirth) : null,
    lokSabhaTerms: person.lokSabhaTerms?.length ? sourced([...person.lokSabhaTerms].sort((a, b) => b - a), fp.lokSabhaTerms) : null,
    photo: person.photoUrl && fp.photo?.licence && fp.photo.licence !== "unknown"
      ? { url: person.photoUrl, licence: fp.photo.licence, author: fp.photo.author, page: fp.photo.url } : null,
    rank: (tenures.find((t) => t.endDate === null) ?? tenures[0])?.layer ?? null,
    tenures,
    // The party table has no Source: only for someone without a party on any Tenure.
    partyHistory: spells.length ? spells : stored,
  };
}
