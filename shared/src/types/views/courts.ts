import type { Photo } from "@/types/photo";

export interface CourtChief { name: string; photo: Photo | null; since: string; sourceUrl: string | null }
/** GET /api/views/courts: who heads each court today. The courts themselves are in shared/src/data/courts.ts. */
export interface CourtsView {
  supreme: CourtChief | null;
  /** `judges`: how many judges are on record today; null when that court's list was never loaded. */
  high: { key: string; chief: CourtChief | null; judges: number | null }[];
}
