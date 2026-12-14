/** GET /api/views/constitution: the props of the /constitution page (Story 6.4). */

export interface ConstitutionArticleView {
  number: string;
  title: string;
  text: string;
  explanation: string | null;
  category: string;
  partNum: number;
  relatedArticles: string[];
}

export interface ConstitutionAmendmentView {
  id: string;
  number: number;
  year: number;
  /** "42nd Amendment" */
  title: string;
  description: string;
  significance: string;
  /** Article numbers. */
  articlesAmended: string[];
}

export interface ConstitutionCaseView {
  id: string;
  name: string;
  citation: string | null;
  year: number;
  summary: string;
  significance: string;
  impact: string | null;
  /** Article numbers. */
  articlesInterpreted: string[];
}

export interface ConstitutionView {
  articles: ConstitutionArticleView[];
  amendments: ConstitutionAmendmentView[];
  cases: ConstitutionCaseView[];
}
