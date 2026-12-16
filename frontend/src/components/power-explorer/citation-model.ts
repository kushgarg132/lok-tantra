// Pure helpers of the citation panel and its targets (Story 1.6).

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Display reference for one article of a citation: "Article 75(1)" when the basis as written gives that article
 * a sub-clause, else "Article 75".
 */
export function articleReference(article: string, basisText: string | null): string {
  const at = String.raw`(?:^|[^\dA-Z])${esc(article)}`;
  // Cited bare anywhere ("Art. 75, 75(2)") means the whole article: don't narrow it to a sub-clause.
  if (basisText && new RegExp(`${at}(?![\\dA-Z(])`).test(basisText)) return `Article ${article}`;
  const sub = basisText?.match(new RegExp(String.raw`${at}((?:\([^)]*\))+)`))?.[1];
  return `Article ${article}${sub ?? ""}`;
}

/** An Office's whole basis in words: "Art. 74-75" → "Articles 74 to 75", "Art. 75(1)" → "Article 75(1)"; other text unchanged. */
export const basisReference = (text: string): string =>
  text.replace(/\bArt\.\s*(\d[\dA-Z]*(?:\([^)]*\))*(?:\s*(?:[-–,]|and|to)\s*\d[\dA-Z]*(?:\([^)]*\))*)*)/g,
    (_, g: string) => `${/[-–,]|and|to/.test(g) ? "Articles" : "Article"} ${g.replace(/\s*[-–]\s*/g, " to ")}`);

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

/** Split into batches of at most `size` (the articles route takes 10 numbers per request). */
export const chunks = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
