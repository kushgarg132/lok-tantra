import { prisma } from "@/lib/db";
import { affidavitSelect, affidavitView, CONTESTED } from "@/lib/data/affidavit";
import { personSlug } from "@/lib/data/person";
import { buildProvenance } from "@/lib/data/provenance";
import { withSuppression, type Suppressions } from "@/lib/data/suppression";
import type { CandidateFigures, CandidateList, PersonCandidacy } from "@/types/views/candidacy";

// Candidacies on the place and Person pages (Story 10.11): contested ones, so no NOTA row and no withdrawn or rejected nomination (Story 10.7). Declared cases are read in affidavit.ts only (P6).

const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;
const FIGURES = { id: true, partyName: true, votes: true, voteShare: true, result: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true, source: { select: SOURCE } } as const;

type Row = {
  id: string; partyName: string | null; votes: number | null; voteShare: { toString(): string } | null; result: string | null;
  sourceUpdatedAt: Date | null; lastCheckedAt: Date | null; sourceUrl: string | null; source: Parameters<typeof buildProvenance>[0];
};
const figures = (r: Row): CandidateFigures => ({
  id: r.id, party: r.partyName, votes: r.votes, voteShare: r.voteShare == null ? null : Number(r.voteShare), result: r.result,
  provenance: buildProvenance(r.source, r.sourceUpdatedAt, r.lastCheckedAt, r.sourceUrl),
});

/**
 * The candidates of a constituency in its latest election on `on`: by votes, then by name. `s` must hold CandidateRecord and
 * Person; the caller has checked the constituency itself.
 * shortcut: goes by the election's year, so on a past date an election later that year shows too; compare startDate once a feed fills it.
 */
export async function latestCandidates(s: Suppressions, jurisdictionId: string, on: Date): Promise<CandidateList | null> {
  const rows = await prisma.candidateRecord.findMany({
    where: { ...CONTESTED, jurisdictionId, election: { year: { lte: on.getUTCFullYear() } } },
    // A bye-election fills a seat won at a general one, so it is the later of the two in a year.
    orderBy: [{ election: { year: "desc" } }, { election: { kind: "desc" } }, { id: "asc" }],
    select: { ...FIGURES, election: { select: { id: true, year: true, type: true, kind: true, status: true } }, person: { select: { id: true, name: true } } },
  });
  const visible = withSuppression(s, "CandidateRecord", rows).flatMap((r) => {
    const person = withSuppression(s, "Person", r.person);
    if (r.person && !person) return []; // hidden, unlike a row that names nobody
    return [{ election: r.election, candidate: { ...figures(r), person: person && { name: person.name, slug: personSlug(person.id, person.name) } } }];
  });
  if (!visible.length) return null;
  const { id, year, type, kind, status } = visible[0].election;
  return {
    year, type, kind, declared: status === "declared",
    candidates: visible.filter((r) => r.election.id === id).map((r) => r.candidate)
      .sort((a, b) => (b.votes ?? -1) - (a.votes ?? -1) || (a.person?.name ?? "").localeCompare(b.person?.name ?? "", "en")),
  };
}

/** A Person's candidacies with their affidavits, latest first. `s` must hold AFFIDAVIT_ENTITIES. */
export async function candidaciesOf(s: Suppressions, personId: string): Promise<PersonCandidacy[]> {
  const rows = await prisma.candidateRecord.findMany({
    where: { ...CONTESTED, personId }, orderBy: [{ election: { year: "desc" } }, { election: { kind: "desc" } }, { id: "asc" }],
    select: { ...FIGURES, election: { select: { year: true, type: true, kind: true } }, jurisdiction: { select: { id: true, code: true, name: true } }, affidavit: { select: affidavitSelect } },
  });
  return withSuppression(s, "CandidateRecord", rows).flatMap((r) => {
    const place = withSuppression(s, "Jurisdiction", r.jurisdiction);
    return place ? [{ ...figures(r), election: r.election, constituency: { code: place.code, name: place.name }, affidavit: affidavitView(s, r.affidavit) }] : [];
  });
}
