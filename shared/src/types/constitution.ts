/** GET /api/constitution/articles: what the citation panel shows for one article (Story 1.6). */
export interface ConstitutionArticleSummary {
  number: string;
  title: string;
  /** The reviewed plain-language explainer; null when not written yet (the panel says so, never invents one). */
  explanation: string | null;
  isRepealed: boolean;
}
