import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withNested, withSuppression, type Suppressions } from "@/lib/data/suppression";

// Constitution text, amendments and writs are editorial explainers (not Facts, Story 8.5); landmark cases and their
// courts are Facts, also where they are nested in an article.

export const CASE_LIST_SELECT = {
  id: true, name: true, citation: true, year: true, dateDecided: true, significance: true,
  court:               { select: { id: true, name: true, type: true } },
  articlesInterpreted: { select: { id: true, number: true, title: true } },
} as const;

const caseRows = <T extends { court?: { id: string } | null }>(s: Suppressions, rows: T[]) =>
  withNested(s, "Court", withSuppression(s, "LandmarkCase", rows), "court");
/** Articles (or rows) carrying a nested `cases` list: hidden cases removed. */
export const withVisibleCases = async <T extends { cases: { id: string }[] }>(rows: T[]) =>
  withNested(await loadSuppressions(["LandmarkCase"]), "LandmarkCase", rows, "cases");

export async function getConstitutionParts() {
  return prisma.constitutionPart.findMany({ orderBy: { number: "asc" } });
}

export async function getArticles(category?: string) {
  return withVisibleCases(await prisma.constitutionArticle.findMany({
    where: category ? { category } : undefined,
    include: {
      amendments: true,
      cases: true,
      part: true,
    },
    orderBy: { number: "asc" },
  }));
}

export async function getArticleByNumber(number: string) {
  const article = await prisma.constitutionArticle.findUnique({
    where: { number },
    include: {
      amendments: true,
      cases: true,
      part: true,
    },
  });
  return article && (await withVisibleCases([article]))[0];
}

export async function searchArticles(query: string) {
  return withVisibleCases(await prisma.constitutionArticle.findMany({
    where: {
      OR: [
        { title: { contains: query, mode: "insensitive" } },
        { text: { contains: query, mode: "insensitive" } },
        { number: { contains: query } },
      ],
    },
    include: { amendments: true, cases: true, part: true },
  }));
}

export async function getAmendments() {
  return prisma.amendment.findMany({
    include: { articlesAffected: true },
    orderBy: { number: "asc" },
  });
}

export async function searchAmendments(query: string) {
  return prisma.amendment.findMany({
    where: {
      OR: [
        { description: { contains: query, mode: "insensitive" } },
      ],
    },
    orderBy: { number: "asc" },
  });
}

export async function getLandmarkCases() {
  const s = await loadSuppressions(["LandmarkCase", "Court"]);
  return caseRows(s, await prisma.landmarkCase.findMany({
    include: { court: true, articlesInterpreted: true },
    orderBy: { year: "asc" },
  }));
}

const caseSearch = (query: string, fields: ("name" | "summary" | "significance")[]) =>
  ({ OR: fields.map((f) => ({ [f]: { contains: query, mode: "insensitive" as const } })) });

export async function searchCases(query: string) {
  const s = await loadSuppressions(["LandmarkCase", "Court"]);
  return caseRows(s, await prisma.landmarkCase.findMany({
    where: caseSearch(query, ["name", "summary"]),
    include: { court: true, articlesInterpreted: true },
    orderBy: { year: "asc" },
  }));
}

/** GET /constitution?type=cases and /judiciary?type=cases: one page plus the total, hidden cases left out of both. */
export async function listLandmarkCases(search: string | undefined, limit: number, offset: number) {
  const s = await loadSuppressions(["LandmarkCase", "Court"]);
  const where = notHidden(s, "LandmarkCase", search ? caseSearch(search, ["name", "summary"]) : {});
  const [rows, total] = await prisma.$transaction([
    prisma.landmarkCase.findMany({ where, select: CASE_LIST_SELECT, orderBy: { year: "asc" }, take: limit, skip: offset }),
    prisma.landmarkCase.count({ where }),
  ]);
  return { rows: caseRows(s, rows), total };
}

/** GET /judiciary (all types): the first `take` cases, no count. */
export async function getLandmarkCaseList(take: number) {
  const s = await loadSuppressions(["LandmarkCase", "Court"]);
  return caseRows(s, await prisma.landmarkCase.findMany({
    where: notHidden(s, "LandmarkCase"), select: CASE_LIST_SELECT, orderBy: { year: "asc" }, take,
  }));
}

/** Up to 4 cases matching `q`, for the constitution search. */
export async function searchCasesBrief(q: string) {
  const s = await loadSuppressions(["LandmarkCase"]);
  return withSuppression(s, "LandmarkCase", await prisma.landmarkCase.findMany({
    where: notHidden(s, "LandmarkCase", caseSearch(q, ["name", "summary", "significance"])),
    take: 4,
    select: { id: true, name: true, year: true, summary: true, significance: true },
  }));
}

/** GET /views/judiciary and /views/constitution: every case with the page's fields; articles as ids+numbers or numbers. */
export async function getLandmarkCasesForView() {
  const s = await loadSuppressions(["LandmarkCase"]);
  return withSuppression(s, "LandmarkCase", await prisma.landmarkCase.findMany({
    select: {
      id: true, name: true, year: true, citation: true, summary: true, significance: true, impact: true,
      articlesInterpreted: { select: { id: true, number: true } },
    },
    orderBy: { year: "asc" },
  }));
}

export async function getWrits() {
  return prisma.writ.findMany();
}
