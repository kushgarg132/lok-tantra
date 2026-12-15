// Pure helpers of the citation panel and its targets (Story 1.6).

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Display reference for one article of a citation: "Article 75(1)" when the basis as written gives that article
 * a sub-clause, else "Article 75".
 */
export function articleReference(article: string, basisText: string | null): string {
  const sub = basisText?.match(new RegExp(String.raw`(?:^|[^\dA-Z])${esc(article)}((?:\([^)]*\))+)`))?.[1];
  return `Article ${article}${sub ?? ""}`;
}

/** Short chip text on the Office card: "Art. 75", or "Art. 74 +1" when it cites more. */
export const chipText = (articles: string[]) =>
  `Art. ${articles[0]}${articles.length > 1 ? ` +${articles.length - 1}` : ""}`;

/** "Article 75(1)" / "Articles 74 and 75" for accessible names. */
export function referenceList(articles: string[], basisText: string | null): string {
  const refs = articles.map((a) => articleReference(a, basisText));
  if (refs.length === 1) return refs[0];
  return `Articles ${refs.map((r) => r.replace(/^Article /, "")).join(", ").replace(/, ([^,]*)$/, " and $1")}`;
}

export const citationProvenance = (date: string) => `Power Graph · ${date} · Source: Constitution of India`;
