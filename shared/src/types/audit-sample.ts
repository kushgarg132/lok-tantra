import type { PositionLayer, PositionTier } from "./provenance";

// Accuracy audit (Story 13.2): wire shapes of /api/admin/audit-samples. Dates are ISO strings.

export const AUDIT_VERDICTS = ["CORRECT", "WRONG", "UNVERIFIED"] as const;
export type AuditVerdict = (typeof AUDIT_VERDICTS)[number];

export interface AuditSampleRow {
  id: string;
  /** "2026-12" */
  month: string;
  layer: PositionLayer;
  tier: PositionTier;
  verdict: AuditVerdict | null;
  checkedAt: string | null;
  /** What was shown at the draw, and the check; null when the holder or Office was hidden or deleted since. */
  claim: {
    holderName: string;
    office: string;
    officeId: string;
    startDate: string;
    startDateApproximate: boolean;
    /** Null when an admin hid the Source link since. */
    sourceUrl: string | null;
    secondSourceUrl: string | null;
    note: string | null;
  } | null;
}

/** `open`: samples of any month without a verdict. */
export interface AuditSampleList { data: AuditSampleRow[]; total: number; open: number; limit: number; offset: number }

export interface AuditVerdictInput { verdict: AuditVerdict; secondSourceUrl?: string; note?: string }
