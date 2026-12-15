import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { ConstitutionView } from "@/types/views/constitution";

// 1st, 2nd, 3rd, 11th, 12th, 13th, 21st, 42nd (the page's old version said "42th").
function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

/**
 * GET /views/constitution: the props of frontend/src/app/constitution/page.tsx.
 * Article `text` is sent because the explorers render it; amendment `fullText` is not.
 */
export const constitutionView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/constitution", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [articles, amendments, cases] = await Promise.all([
      prisma.constitutionArticle.findMany({
        select: {
          number: true, title: true, text: true, explanation: true, category: true, relatedArticles: true,
          part: { select: { number: true } },
        },
        orderBy: { number: "asc" },
      }),
      prisma.amendment.findMany({
        select: {
          id: true, number: true, year: true, description: true, significance: true,
          articlesAffected: { select: { number: true } },
        },
        orderBy: { number: "asc" },
      }),
      prisma.landmarkCase.findMany({
        select: {
          id: true, name: true, citation: true, year: true, summary: true, significance: true, impact: true,
          articlesInterpreted: { select: { number: true } },
        },
        orderBy: { year: "asc" },
      }),
    ]);

    return {
      articles: articles.map(({ part, ...a }) => ({ ...a, partNum: part.number })),
      amendments: amendments.map(({ articlesAffected, ...a }) => ({
        ...a,
        title: `${ordinal(a.number)} Amendment`,
        articlesAmended: articlesAffected.map((x) => x.number),
      })),
      cases: cases.map(({ articlesInterpreted, ...c }) => ({
        ...c,
        articlesInterpreted: articlesInterpreted.map((x) => x.number),
      })),
    } satisfies ConstitutionView;
  });
};
