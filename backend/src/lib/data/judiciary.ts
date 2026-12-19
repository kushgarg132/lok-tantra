import { prisma } from "@/lib/db";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";

const COURT_VIEW_SELECT = {
  id: true, name: true, type: true, description: true, basis: true, judges: true, powers: true,
  courtCount: true, jurisdiction: true,
  city: true, states: true, region: true, benches: true, sanctioned: true, notable: true,
} as const;

export async function getCourts() {
  const s = await loadSuppressions(["Court"]);
  return withSuppression(s, "Court", await prisma.court.findMany({ orderBy: { type: "asc" } }));
}

/** GET /views/judiciary: the courts with the page's fields. */
export async function getCourtsForView() {
  const s = await loadSuppressions(["Court"]);
  return withSuppression(s, "Court", await prisma.court.findMany({ select: COURT_VIEW_SELECT, orderBy: { type: "asc" } }));
}

export async function getCourtByName(name: string) {
  const s = await loadSuppressions(["Court", "LandmarkCase"]);
  const court = withSuppression(s, "Court", await prisma.court.findUnique({
    where: { name },
    include: { cases: { include: { articlesInterpreted: true } } },
  }));
  return court && { ...court, cases: withSuppression(s, "LandmarkCase", court.cases) };
}

/**
 * Story 5.11 (AC 6): source link and last-updated date of each given case, from its latest DataProvenance row (cases the
 * updater wrote; seeded ones have none). Only http(s) links. The caller passes ids it already filtered for suppression.
 */
export async function getCaseSources(ids: string[]): Promise<Map<string, { url: string; updatedAt: string }>> {
  const source = new Map<string, { url: string; updatedAt: string }>();
  if (!ids.length) return source;
  const prov = await prisma.dataProvenance.findMany({
    where: { entityType: "case", entityId: { in: ids } }, select: { entityId: true, fetchedAt: true, rawData: true }, orderBy: { fetchedAt: "desc" },
  });
  for (const p of prov) {
    const url = (p.rawData as { sourceUrl?: unknown } | null)?.sourceUrl;
    if (!source.has(p.entityId) && typeof url === "string" && /^https?:\/\//i.test(url)) source.set(p.entityId, { url, updatedAt: p.fetchedAt.toISOString() });
  }
  return source;
}
