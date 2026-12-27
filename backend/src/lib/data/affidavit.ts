import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { personSlug } from "@/lib/data/person";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression, type FactEntity, type Suppressions } from "@/lib/data/suppression";
import type { CriminalCases, DeclaredAssets } from "@/types/power-explorer";
import type { PersonAffidavit } from "@/types/views/candidacy";

// Affidavits (Story 10.4, D12). The only reader of declared cases (P6): group tables get latestAssets(), which reads a view
// without any column about them. The updater writes the rows (lib/updater/apply/affidavit.ts).

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Fact entities to load the suppressions of, next to the caller's own. */
export const AFFIDAVIT_ENTITIES = ["CandidateRecord", "Jurisdiction", "Affidavit", "AffidavitCase"] as const satisfies readonly FactEntity[];

/** Select on Person.candidacies, latest election first. */
export const candidacySelect = {
  id: true, jurisdictionId: true, election: { select: { year: true } },
  affidavit: { select: {
    id: true, totalAssets: true, caseCount: true, filingUrl: true, lastCheckedAt: true, updatedAt: true, source: { select: { publisher: true } },
    cases: { orderBy: { position: "asc" }, select: { id: true, text: true } },
  } },
} satisfies Prisma.CandidateRecordSelect;
/** On Person.candidacies: a withdrawn or rejected nomination is not a candidacy (Story 10.7), as in the GroupCandidate view. */
export const CONTESTED = { status: "contested" } as const satisfies Prisma.CandidateRecordWhereInput;
type Candidacy = Prisma.CandidateRecordGetPayload<{ select: typeof candidacySelect }>;

/** Declared assets and cases of the latest visible affidavit, with its publisher; null: not available. A count of 0 is data. */
export function latestAffidavit(s: Suppressions, candidacies: Candidacy[]): { assets: DeclaredAssets | null; criminalCases: CriminalCases | null; source: string | null } {
  for (const c of withSuppression(s, "CandidateRecord", candidacies)) {
    const a = s.has("Jurisdiction", c.jurisdictionId) ? null : withSuppression(s, "Affidavit", c.affidavit);
    if (!a) continue;
    const of = { affidavitYear: c.election.year, sourceUrl: a.filingUrl, fetchedAt: ymd(a.lastCheckedAt ?? a.updatedAt) };
    return {
      assets: a.totalAssets === null ? null : { total: Number(a.totalAssets), ...of },
      criminalCases: a.caseCount === null ? null
        : { count: a.caseCount, cases: withSuppression(s, "AffidavitCase", a.cases).map((x) => ({ summary: x.text })), ...of },
      source: a.source?.publisher ?? null,
    };
  }
  return { assets: null, criminalCases: null, source: null };
}

/** Select on CandidateRecord.affidavit for the Person page (Story 10.11). */
export const affidavitSelect = {
  id: true, totalAssets: true, totalLiabilities: true, education: true, caseCount: true, filingUrl: true, sourceUpdatedAt: true, lastCheckedAt: true,
  source: { select: { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } },
  cases: { orderBy: { position: "asc" }, select: { id: true, text: true, sections: true, status: true } },
} satisfies Prisma.AffidavitSelect;

/** One affidavit as the Person page shows it. Cases need a filing to link to, as in getDeclaredCases. */
export function affidavitView(s: Suppressions, row: Prisma.AffidavitGetPayload<{ select: typeof affidavitSelect }> | null): PersonAffidavit | null {
  const a = withSuppression(s, "Affidavit", row);
  if (!a) return null;
  const rupees = (n: bigint | null) => (n == null ? null : Number(n));
  return {
    id: a.id, totalAssets: rupees(a.totalAssets), totalLiabilities: rupees(a.totalLiabilities), education: a.education, filingUrl: a.filingUrl,
    declaredCases: a.caseCount == null || !a.filingUrl ? null
      : { count: a.caseCount, cases: withSuppression(s, "AffidavitCase", a.cases).map(({ id, text, sections, status }) => ({ id, text, sections, status })) },
    provenance: buildProvenance(a.source, a.sourceUpdatedAt, a.lastCheckedAt, a.filingUrl),
  };
}

/** A Person's declared cases as year, count and link (Story 12.6); `cases` is null without a linked affidavit. Null: unknown or hidden. */
export async function getDeclaredCases(id: string) {
  const s = await loadSuppressions(["Person", ...AFFIDAVIT_ENTITIES]);
  const p = withSuppression(s, "Person", await prisma.person.findUnique({
    where: { id }, select: { id: true, name: true, candidacies: { where: CONTESTED, orderBy: { election: { year: "desc" } }, select: candidacySelect } },
  }));
  if (!p || p.name == null) return null;
  const c = latestAffidavit(s, p.candidacies).criminalCases;
  return { person: { name: p.name, slug: personSlug(p.id, p.name) }, cases: c?.sourceUrl ? { count: c.count, year: c.affidavitYear, sourceUrl: c.sourceUrl } : null };
}

type GroupCandidate = { personId: string; candidateRecordId: string; jurisdictionId: string; year: number; affidavitId: string; totalAssets: bigint | null; filingUrl: string | null };

/** Declared assets of the latest visible affidavit per Person, for group tables. `s` must hold AFFIDAVIT_ENTITIES. */
export async function latestAssets(s: Suppressions, personIds: string[]): Promise<Map<string, { total: number; year: number; sourceUrl: string | null }>> {
  const out = new Map<string, { total: number; year: number; sourceUrl: string | null }>();
  if (!personIds.length) return out;
  const rows = await prisma.$queryRaw<GroupCandidate[]>`
    SELECT "personId", "candidateRecordId", "jurisdictionId", "year", "affidavitId", "totalAssets", "filingUrl"
    FROM "GroupCandidate" WHERE "personId" = ANY(${personIds}) AND "affidavitId" IS NOT NULL ORDER BY "year" DESC, "candidateRecordId"`;
  const done = new Set<string>();
  for (const r of rows) {
    if (done.has(r.personId) || s.has("CandidateRecord", r.candidateRecordId) || s.has("Jurisdiction", r.jurisdictionId)) continue;
    const a = withSuppression(s, "Affidavit", r, (x) => x.affidavitId);
    if (!a) continue;
    done.add(r.personId); // a latest affidavit without a figure is "not available", not an older figure
    if (a.totalAssets !== null) out.set(r.personId, { total: Number(a.totalAssets), year: a.year, sourceUrl: a.filingUrl });
  }
  return out;
}
