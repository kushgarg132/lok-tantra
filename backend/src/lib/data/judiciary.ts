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
