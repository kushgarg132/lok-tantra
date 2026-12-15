import { lenientJson, INVALID_JSON } from "@/lib/http/lenient-json";
import { z } from "zod";
import Fuse from "fuse.js";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { ARTICLES_DATA, type ArticleData } from "@/data/constitution/articles-data";
import { DOCTRINES_DATA, type DoctrineData } from "@/data/constitution/doctrines-data";
import { prisma } from "@/lib/db";

// ─── GET /constitution ───────────────────────────────────────────────────────

const ConstitutionQuery = z.object({
  type:     z.enum(["parts", "amendments", "cases", "writs"]).optional(),
  q:        z.string().max(200).optional(),
  category: z.string().max(100).optional(),
  limit:    z.coerce.number().int().min(1).max(100).default(50),
  offset:   z.coerce.number().int().min(0).default(0),
});

// List selects (Story 6.4 trims). Amendment `fullText` is the full amendment act: never in a list.
// Case `summary` and `impact` are the case's body text (free-length columns, filled by ETL):
// lists keep `significance`, the one-line headline (under ~200 chars in the seeds), and leave the
// bodies to GET /views/constitution and /views/judiciary, which render them.
export const AMENDMENT_LIST_SELECT = {
  id: true, number: true, year: true, dateEnacted: true, description: true, significance: true,
} as const;

export const CASE_LIST_SELECT = {
  id: true, name: true, citation: true, year: true, dateDecided: true, significance: true,
  court:               { select: { id: true, name: true, type: true } },
  articlesInterpreted: { select: { id: true, number: true, title: true } },
} as const;

// ─── GET /constitution/articles ──────────────────────────────────────────────

// Citation panel (Story 1.6): explainers for 1-10 article numbers, e.g. ?numbers=74,75.
const ArticlesQuery = z.object({
  numbers: z.string()
    .transform((s) => Array.from(new Set(s.split(","))))
    .pipe(z.array(z.string().regex(/^\d{1,3}[A-Z]{0,2}$/)).min(1).max(10)),
}).strict();

const ARTICLE_SUMMARY_SELECT = { number: true, title: true, explanation: true, isRepealed: true } as const;

// ─── GET /constitution/search ────────────────────────────────────────────────

const ARTICLE_RE = /\bart(?:icle)?\.?\s*(\d+[A-Z]?(?:\(\d+\))?(?:\([a-z]\))?)/gi;

function extractArticleNumbers(query: string): string[] {
  const matches = Array.from(query.matchAll(ARTICLE_RE));
  return matches.map((m) => m[1].toUpperCase().replace(/\s/g, ""));
}

type SearchResult = {
  id: string;
  type: "article" | "doctrine" | "case" | "amendment";
  title: string;
  number?: string;
  snippet: string;
  relevanceScore: number;
  category?: string;
  partNum?: number;
  relatedArticles?: string[];
  caseYear?: number;
};

let fuseArticles: Fuse<ArticleData> | null = null;
let fuseDocs: Fuse<DoctrineData> | null = null;

function getArticleFuse(): Fuse<ArticleData> {
  if (!fuseArticles) {
    fuseArticles = new Fuse(ARTICLES_DATA, {
      keys: [
        { name: "number", weight: 2.5 },
        { name: "title", weight: 2 },
        { name: "keywords", weight: 1.8 },
        { name: "explanation", weight: 1 },
        { name: "text", weight: 0.5 },
      ],
      threshold: 0.45,
      includeScore: true,
      minMatchCharLength: 2,
    });
  }
  return fuseArticles;
}

function getDocFuse(): Fuse<DoctrineData> {
  if (!fuseDocs) {
    fuseDocs = new Fuse(DOCTRINES_DATA, {
      keys: [
        { name: "name", weight: 2.5 },
        { name: "shortName", weight: 2 },
        { name: "keywords", weight: 2 },
        { name: "description", weight: 1 },
        { name: "detail", weight: 0.5 },
        { name: "landmarkCase", weight: 1.5 },
      ],
      threshold: 0.4,
      includeScore: true,
      minMatchCharLength: 3,
    });
  }
  return fuseDocs;
}

// The Next route read these without validation: limit was Math.min(Number(limit || 10), 30).
// A limit above 30 is still clamped to 30; a non-numeric or < 1 limit is now a 400.
const SearchQuery = z.object({
  q:     z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).default(10).transform((n) => Math.min(n, 30)),
});

// ─── POST /constitution/explain ──────────────────────────────────────────────

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";

// Mirrors the old `(body.query || "").trim()`: a falsy query is "", a non-string one is invalid.
const ExplainBody = z.object({
  query: z.preprocess((v) => v || "", z.string().max(500)),
});


// Build a short context snippet for the query
function buildContext(query: string): string {
  const q = query.toLowerCase();
  const parts: string[] = [];

  // Find relevant articles
  const relatedArticles = ARTICLES_DATA.filter(
    (a) =>
      q.includes(`article ${a.number.toLowerCase()}`) ||
      q.includes(`art ${a.number.toLowerCase()}`) ||
      q.includes(`art. ${a.number.toLowerCase()}`) ||
      a.keywords?.some((k) => q.includes(k.toLowerCase())) ||
      a.title.toLowerCase().split(" ").some((w) => w.length > 5 && q.includes(w))
  ).slice(0, 3);

  for (const a of relatedArticles) {
    parts.push(`Article ${a.number} — ${a.title}:\n${a.explanation}`);
  }

  // Find relevant doctrines
  const relatedDoctrines = DOCTRINES_DATA.filter(
    (d) =>
      d.keywords.some((k) => q.includes(k.toLowerCase())) ||
      q.includes(d.shortName?.toLowerCase() || "") ||
      q.includes(d.name.toLowerCase())
  ).slice(0, 2);

  for (const d of relatedDoctrines) {
    parts.push(`${d.name}:\n${d.description}\n${d.detail.slice(0, 500)}`);
  }

  return parts.join("\n\n---\n\n");
}

// Local fallback — structured explanation from static data
function generateLocalExplanation(query: string): string | null {
  const q = query.toLowerCase();

  // Try article number match
  const articleMatch = query.match(/\bart(?:icle)?\.?\s*(\d+[A-Za-z]?)/i);
  if (articleMatch) {
    const num = articleMatch[1].toUpperCase();
    const article = ARTICLES_DATA.find((a) => a.number.toUpperCase() === num);
    if (article) {
      return `**Article ${article.number} — ${article.title}**\n\n${article.explanation}`;
    }
  }

  // Try doctrine match
  const doctrine = DOCTRINES_DATA.find(
    (d) =>
      q.includes(d.name.toLowerCase()) ||
      (d.shortName && q.includes(d.shortName.toLowerCase())) ||
      d.keywords.some((k) => q.includes(k.toLowerCase()))
  );
  if (doctrine) {
    return `**${doctrine.name}**\n\n${doctrine.description}\n\n${doctrine.detail}`;
  }

  return null;
}

function systemPrompt(context: string): string {
  return `You are LokTantra's constitutional AI assistant — an expert on the Indian Constitution. You explain constitutional provisions clearly, accurately, and in a way that is accessible to citizens with varying levels of legal knowledge.

Rules:
- Be accurate and cite specific Articles, Amendments, and landmark Supreme Court cases when relevant
- Explain the practical impact, not just the text
- Keep responses concise (150-300 words)
- Use bullet points for lists
- If asked about something outside the Indian Constitution, say so politely
- Never express personal political opinions or advocate for any political party
- Format key terms in **bold**

${context ? `Reference material (from the Indian Constitution):\n\n${context}` : ""}`;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

export const constitutionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/constitution", { schema: { querystring: ConstitutionQuery } }, async (req) => {
    const { type, q: search, category, limit, offset } = req.query;

    // Parts (25) and writs (5) are fixed sets: bounded by design, not paginated.
    if (type === "parts") {
      const parts = await prisma.constitutionPart.findMany({ orderBy: { number: "asc" } });
      return { data: parts };
    }

    if (type === "amendments") {
      const where = search
        ? { OR: [{ description: { contains: search, mode: "insensitive" as const } }] }
        : {};
      const [amendments, total] = await prisma.$transaction([
        prisma.amendment.findMany({ where, select: AMENDMENT_LIST_SELECT, orderBy: { number: "asc" }, take: limit, skip: offset }),
        prisma.amendment.count({ where }),
      ]);
      return { data: amendments, total, limit, offset };
    }

    if (type === "cases") {
      const where = search
        ? { OR: [
            { name:    { contains: search, mode: "insensitive" as const } },
            { summary: { contains: search, mode: "insensitive" as const } },
          ] }
        : {};
      const [cases, total] = await prisma.$transaction([
        prisma.landmarkCase.findMany({
          where,
          select:  CASE_LIST_SELECT,
          orderBy: { year: "asc" },
          take:    limit,
          skip:    offset,
        }),
        prisma.landmarkCase.count({ where }),
      ]);
      return { data: cases, total, limit, offset };
    }

    if (type === "writs") {
      const writs = await prisma.writ.findMany();
      return { data: writs };
    }

    // Default: articles — select only needed fields to avoid over-fetching full text in lists
    const articleWhere: Record<string, unknown> = {};
    if (category) articleWhere.category = category;

    if (search) {
      const where = {
        ...articleWhere,
        OR: [
          { title:  { contains: search, mode: "insensitive" as const } },
          { text:   { contains: search, mode: "insensitive" as const } },
          { number: { contains: search } },
        ],
      };
      const [articles, total] = await prisma.$transaction([
        prisma.constitutionArticle.findMany({
          where,
          select: {
            id: true, number: true, title: true, category: true, isRepealed: true, partId: true,
            part:       { select: { id: true, number: true, name: true } },
            amendments: { select: { id: true, number: true, year: true, description: true } },
            cases:      { select: { id: true, name: true, year: true, significance: true } },
          },
          orderBy: { number: "asc" },
          take:    limit,
          skip:    offset,
        }),
        prisma.constitutionArticle.count({ where }),
      ]);
      return { data: articles, total, limit, offset };
    }

    const [articles, total] = await prisma.$transaction([
      prisma.constitutionArticle.findMany({
        where: articleWhere,
        select: {
          id: true, number: true, title: true, category: true, isRepealed: true, partId: true,
          part: { select: { id: true, number: true, name: true } },
        },
        orderBy: { number: "asc" },
        take:    limit,
        skip:    offset,
      }),
      prisma.constitutionArticle.count({ where: articleWhere }),
    ]);

    return { data: articles, total, limit, offset };
  });

  app.get("/constitution/articles", { schema: { querystring: ArticlesQuery } }, async (req) => {
    const numbers = req.query.numbers;
    const rows = await prisma.constitutionArticle.findMany({ where: { number: { in: numbers } }, select: ARTICLE_SUMMARY_SELECT });
    const byNumber = new Map(rows.map((r) => [r.number, r]));
    // Requested order; numbers not in the DB are left out (the panel says the explainer is not recorded yet).
    return { data: numbers.flatMap((n) => byNumber.get(n) ?? []) };
  });

  app.get("/constitution/search", { schema: { querystring: SearchQuery } }, async (req) => {
    const q = (req.query.q || "").trim();
    if (!q) return { results: [] };

    const { limit } = req.query;
    const results: SearchResult[] = [];

    // 1. Exact article number matches (highest priority)
    for (const num of extractArticleNumbers(q)) {
      const normalized = num.replace(/[()]/g, "").toUpperCase();
      // Match e.g. "21", "21A", "21(1)"
      const exact = ARTICLES_DATA.filter(
        (a) =>
          a.number.toUpperCase() === normalized ||
          a.number.toUpperCase() === normalized.replace(/\([^)]*\)$/g, "")
      );
      for (const a of exact) {
        results.push({
          id: `article-${a.number}`,
          type: "article",
          title: `Article ${a.number} — ${a.title}`,
          number: a.number,
          snippet: a.explanation.slice(0, 300),
          relevanceScore: 1.0,
          category: a.category,
          partNum: a.partNum,
          relatedArticles: a.relatedArticles,
        });
      }
    }

    // 2. Fuzzy article search
    const existingIds = new Set(results.map((r) => r.id));
    for (const r of getArticleFuse().search(q, { limit: 8 })) {
      const id = `article-${r.item.number}`;
      if (!existingIds.has(id)) {
        results.push({
          id,
          type: "article",
          title: `Article ${r.item.number} — ${r.item.title}`,
          number: r.item.number,
          snippet: r.item.explanation.slice(0, 300),
          relevanceScore: r.score != null ? 1 - r.score : 0.5,
          category: r.item.category,
          partNum: r.item.partNum,
          relatedArticles: r.item.relatedArticles,
        });
        existingIds.add(id);
      }
    }

    // 3. Doctrine fuzzy search
    for (const r of getDocFuse().search(q, { limit: 5 })) {
      const id = `doctrine-${r.item.id}`;
      if (!existingIds.has(id)) {
        results.push({
          id,
          type: "doctrine",
          title: r.item.name,
          snippet: r.item.description,
          relevanceScore: r.score != null ? 1 - r.score : 0.5,
          relatedArticles: r.item.relatedArticles,
          caseYear: r.item.caseYear,
        });
        existingIds.add(id);
      }
    }

    // 4. DB search for amendments and cases (if DB is available)
    try {
      if (q.length >= 3) {
        const [amendments, cases] = await Promise.all([
          prisma.amendment.findMany({
            where: {
              OR: [
                { description: { contains: q, mode: "insensitive" } },
                { significance: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 4,
            select: { id: true, number: true, description: true, year: true, significance: true },
          }),
          prisma.landmarkCase.findMany({
            where: {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { summary: { contains: q, mode: "insensitive" } },
                { significance: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 4,
            select: { id: true, name: true, year: true, summary: true, significance: true },
          }),
        ]);

        for (const a of amendments) {
          const id = `amendment-${a.id}`;
          if (!existingIds.has(id)) {
            results.push({
              id,
              type: "amendment",
              title: `${a.number}th Amendment (${a.year})`,
              snippet: (a.description || a.significance || "").slice(0, 300),
              relevanceScore: 0.7,
            });
            existingIds.add(id);
          }
        }

        for (const c of cases) {
          const id = `case-${c.id}`;
          if (!existingIds.has(id)) {
            results.push({
              id,
              type: "case",
              title: c.name,
              snippet: (c.significance || c.summary || "").slice(0, 300),
              relevanceScore: 0.65,
              caseYear: c.year ?? undefined,
            });
            existingIds.add(id);
          }
        }
      }
    } catch {
      // DB unavailable — static search results are sufficient
    }

    // Sort by relevance, exact matches first
    results.sort((a, b) => b.relevanceScore - a.relevanceScore);

    return { results: results.slice(0, limit), query: q };
  });

  // explain parses its own body so a malformed or empty one gets the old
  // "Invalid request body" 400 instead of Fastify's parser error.
  await app.register(async (scope) => {
    lenientJson(scope);

    scope.post("/constitution/explain", async (req, reply) => {
      const parsed = req.body === INVALID_JSON ? null : ExplainBody.safeParse(req.body);
      if (!parsed?.success) return reply.code(400).send({ error: "Invalid request body" });

      const query = parsed.data.query.trim();
      if (!query) return reply.code(400).send({ error: "Query is required" });

      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        // Graceful fallback: return structured static explanation
        const local = generateLocalExplanation(query);
        return {
          explanation: local || "This concept isn't in our current database. Please check our article and doctrine explorers for related information.",
          source: "local",
          query,
        };
      }

      try {
        const response = await fetch(CLAUDE_API_URL, {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: "claude-haiku-4-5-20251001",
            max_tokens: 600,
            system: systemPrompt(buildContext(query)),
            messages: [{ role: "user", content: query }],
          }),
          signal: AbortSignal.timeout(15000),
        });

        if (!response.ok) {
          throw new Error(`Claude API returned ${response.status}`);
        }

        const data = await response.json();
        const text = data.content?.[0]?.text || "";
        return { explanation: text, source: "claude", query };
      } catch {
        // Claude API failed — fall back to local
        const local = generateLocalExplanation(query);
        return {
          explanation: local || "Unable to generate an explanation at this time. Please browse our Article and Doctrine explorers.",
          source: "local_fallback",
          query,
        };
      }
    });
  });
};
