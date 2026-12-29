import type { OfficeId } from "@/data/office-cards";
import type { Photo } from "@/types/photo";
import type { PowerStatement } from "@/types/power-explorer";

/** GET /api/views/power: the twelve offices of the Power board, and the dated events of its slider. Dates are YYYY-MM-DD. */
export interface PowerTerm {
  /** The Tenure, for "Report an error". */
  id: string;
  name: string;
  photo: Photo | null;
  /** The party this term was held for, as the term's Source writes it; null for offices held without one. */
  party: string | null;
  startDate: string;
  startDateApproximate: boolean;
  endDate: string | null;
  /** Only for a term with no end date: the list is long, and only the current holder shows its source. */
  sourceUrl: string | null;
}
export interface PowerOffice {
  id: OfficeId;
  /** The slug and database ids an old ?focus= link may carry. */
  focusIds: string[];
  /** Set only from an open Vacancy, with nobody in office today. */
  vacantSince: string | null;
  powers: PowerStatement[];
  /** Oldest first. */
  terms: PowerTerm[];
}
export interface PowerEvent { date: string; displayDate: string; title: string; description: string }
export interface PowerView { offices: PowerOffice[]; events: PowerEvent[] }
