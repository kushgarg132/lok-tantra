/** GET /api/views/citizen-action: the props of frontend/src/app/citizen-action/page.tsx. */
export interface CitizenActionGuide {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon: string;
  difficulty: string;
  cost: string;
  timeline: string;
  legalBasis: string;
  template: string | null;
  steps: string[];
}

export interface CitizenActionView {
  actions: CitizenActionGuide[];
}
