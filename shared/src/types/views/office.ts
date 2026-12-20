import type { PowerStatement } from "../power-explorer";
import type { PositionLayer, PositionTier, Provenance } from "../provenance";

/** One term of one holder of an Office. */
export type OfficeHolder = {
  tenureId: string;
  person: { id: string; name: string; slug: string }; // slug: canonical /p/<slug>
  party: string | null;
  startDate: string; // YYYY-MM-DD
  startDateApproximate: boolean;
  endDate: string | null; // null = in office
  /** Open portfolios of a current holder (Story 9.4: ministries; 9.7: a Secretary's department); empty for past terms. */
  portfolios: string[];
  stale: boolean; // in office, but not confirmed within the limits of shared/freshness.ts; always false for an ended term
  provenance: Provenance | null;
};

/** GET /api/views/office/:id (Story 9.11): the props of frontend/src/app/o/[id]/page.tsx. */
export type OfficeView = {
  id: string;
  title: string;
  institution: { name: string; slug: string };
  jurisdiction: { code: string; name: string } | null;
  layer: PositionLayer;
  tier: PositionTier;
  multiHolder: boolean; // many holders at once (judges of a court, Union Secretaries, Cabinet Ministers)
  /** The Constitutional Citation as written ("Art. 52-62"): the Office's own, else its Institution's; null when none. */
  citation: string | null;
  powers: PowerStatement[];
  /** Whose powers `powers` are: the Office's own, or its Institution's (shown as "Powers of the {institution}"). */
  powersOf: "office" | "institution";
  appointedBy: string | null;
  removableBy: string | null;
  current: OfficeHolder[]; // in office today, latest start first
  /** An open Vacancy row (only that makes an Office vacant, as for seats in Story 8.15); null while anyone holds it. */
  vacancy: { since: string; stale: boolean; provenance: Provenance | null } | null;
  past: OfficeHolder[]; // ended terms, latest start first, at most PAST_LIMIT
  pastTruncated: boolean; // more ended terms exist than `past` lists
  historyFrom: number | null; // year our records start (V6); null = not yet recorded
};
