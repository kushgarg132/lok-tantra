import { prisma } from "@/lib/db";
import type { ConstitutionArticleView, ConstitutionView } from "@/types/views/constitution";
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

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII"];
/** Part IXA is stored as 9.1 and Part IXB as 9.2. */
const partLabel = (n: number) => ROMAN[Math.floor(n)] + ["", "A", "B"][Math.round((n % 1) * 10)];
/** The order of the Constitution: 21, 21A, 22; 239A, 239AA, 239B; 243Z, 243ZA. */
const inOrder = (a: { number: string }, b: { number: string }) =>
  parseInt(a.number, 10) - parseInt(b.number, 10) || (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);

/** GET /views/constitution/parts: the Parts with the number and title of every Article, and our notes on amendments and cases. */
export async function getConstitutionIndex(): Promise<ConstitutionView> {
  const [parts, amendments, cases] = await Promise.all([
    prisma.constitutionPart.findMany({
      select: { number: true, name: true, constitutionArticles: { select: { number: true, title: true, isRepealed: true } } },
      orderBy: { number: "asc" },
    }),
    prisma.amendment.findMany({
      select: { number: true, year: true, description: true, articlesAffected: { select: { number: true } } },
      orderBy: { number: "asc" },
    }),
    getLandmarkCasesForView(),
  ]);
  return {
    parts: parts.filter((p) => p.constitutionArticles.length).map((p) => ({
      number: partLabel(p.number), name: p.name,
      articles: [...p.constitutionArticles].sort(inOrder).map((a) => ({ number: a.number, title: a.title, repealed: a.isRepealed })),
    })),
    amendments: amendments.map(({ articlesAffected, ...a }) => ({ ...a, articles: [...articlesAffected].sort(inOrder).map((x) => x.number) })),
    cases: cases.map((c) => ({ id: c.id, name: c.name, year: c.year, citation: c.citation, summary: c.summary, articles: [...c.articlesInterpreted].sort(inOrder).map((x) => x.number) })),
  };
}

/** GET /views/constitution/article/:number: one Article with its text and what we hold about it, or null. */
export async function getConstitutionArticle(number: string): Promise<ConstitutionArticleView | null> {
  const s = await loadSuppressions(["LandmarkCase"]);
  const a = await prisma.constitutionArticle.findUnique({
    where: { number },
    select: {
      number: true, title: true, text: true, explanation: true, isRepealed: true, relatedArticles: true,
      amendments: { select: { number: true, year: true, description: true }, orderBy: { number: "asc" } },
      cases: { select: { id: true, name: true, year: true, citation: true, summary: true }, orderBy: { year: "asc" } },
    },
  });
  if (!a) return null;
  const related = a.relatedArticles.length
    ? await prisma.constitutionArticle.findMany({ where: { number: { in: a.relatedArticles } }, select: { number: true, title: true } }) : [];
  return {
    number: a.number, title: a.title, text: a.text, explanation: a.explanation, repealed: a.isRepealed,
    amendments: a.amendments, cases: withSuppression(s, "LandmarkCase", a.cases), related: related.sort(inOrder),
  };
}
