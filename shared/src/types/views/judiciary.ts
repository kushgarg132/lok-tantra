/** GET /api/views/judiciary: the props of the /judiciary page (Story 6.4). */

export interface JudiciaryCourtView {
  id: string;
  name: string;
  type: string;
  description: string | null;
  basis: string | null;
  judges: string | null;
  powers: string[];
  courtCount: string | null;
  jurisdiction: string | null;
  // High court fields
  city: string | null;
  states: string[];
  region: string | null;
  benches: string[];
  sanctioned: number | null;
  notable: string | null;
}

export interface JudiciaryCaseView {
  id: string;
  name: string;
  year: number;
  citation: string | null;
  summary: string;
  significance: string;
  impact: string | null;
  articlesInterpreted: { id: string; number: string }[];
  /** Where the updater got it and when (Story 5.11, from DataProvenance); null for seeded cases. */
  source: { url: string; updatedAt: string } | null;
}

export interface JudiciaryWritView {
  id: string;
  name: string;
  meaning: string;
  usage: string;
}

export interface JudiciaryView {
  courts: JudiciaryCourtView[];
  cases: JudiciaryCaseView[];
  writs: JudiciaryWritView[];
}
