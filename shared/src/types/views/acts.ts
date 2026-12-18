/** GET /api/views/acts: the props of frontend/src/app/acts/page.tsx (Story 5.9). Dates are ISO strings. */
export interface ActCard {
  id: string;
  title: string;
  year: number;
  enactedOn: string;
  /** Plain-language summary (AI, reviewed before it was applied), or null. */
  summary: string | null;
  /** From the Act's latest DataProvenance row; null for an Act no Source wrote. */
  source: { url: string; publisher: string; lastUpdated: string } | null;
}

export interface ActsView {
  acts: ActCard[];
  total: number;
  limit: number;
  offset: number;
}
