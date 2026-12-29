/** GET /api/views/constitution/parts: what the reader lists; the texts come one at a time (redesign phase 4b). */
export interface ArticleRef { number: string; title: string }
export interface ConstitutionPartView {
  /** "IVA" */
  number: string;
  name: string;
  articles: (ArticleRef & { repealed: boolean })[];
}
export interface AmendmentNote { number: number; year: number; description: string }
export interface CaseNote { id: string; name: string; year: number; citation: string | null; summary: string }

export interface ConstitutionView {
  parts: ConstitutionPartView[];
  /** `articles`: Article numbers. */
  amendments: (AmendmentNote & { articles: string[] })[];
  cases: (CaseNote & { articles: string[] })[];
}

/** GET /api/views/constitution/article/:number */
export interface ConstitutionArticleView extends ArticleRef {
  /** One paragraph a line; tabs at its start say how deep a list item stands. */
  text: string;
  /** Ours, not part of the Constitution. */
  explanation: string | null;
  repealed: boolean;
  amendments: AmendmentNote[];
  cases: CaseNote[];
  related: ArticleRef[];
}
