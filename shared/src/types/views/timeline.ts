/** GET /api/views/timeline: the props of frontend/src/app/timeline/page.tsx. */
export interface TimelineViewEvent {
  id: string;
  displayDate: string;
  title: string;
  description: string;
  category: string;
  significance: string;
}

export interface TimelineView {
  events: TimelineViewEvent[];
}
