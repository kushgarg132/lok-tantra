// Admin Hide (Story 8.6): wire shapes of /api/admin/suppressions. Dates are ISO strings.

export interface SuppressionRow {
  id: string;
  /** `Entity.field#id` (P5); field `*` is the whole row. */
  ref: string;
  entityType: string;
  entityId: string;
  field: string;
  reason: string;
  noticeRef: string | null;
  createdBy: string;
  createdAt: string;
}

export interface SuppressionListResponse { data: SuppressionRow[]; total: number; limit: number; offset: number }

/** POST answer: the stored row, and whether a row with that id exists yet (a hide may predate its row); null if unknown. */
export type SuppressionCreated = SuppressionRow & { entityFound: boolean | null };

export interface SuppressionInput { ref: string; reason: string; noticeRef?: string }
