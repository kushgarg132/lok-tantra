// Wire (JSON) types of /api/admin/updates (Story 5.3 Review Queue). Dates are ISO strings.

export type ProposalStatus = "PENDING" | "AUTO_APPLIED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED" | "FAILED";

export interface MatchCandidate { personId: string; name: string; score: number }

export interface ReviewProposal {
  id:           string;
  runId:        string;
  source:       string;
  entityType:   string;
  op:           string;
  matchKey:     string;
  entityId:     string | null;
  before:       Record<string, unknown> | null;
  after:        Record<string, unknown>;
  status:       ProposalStatus;
  failedChecks: string[];
  candidates:   MatchCandidate[] | null;
  person:       { system: string; value: string; name: string } | null;
  aiGenerated:  boolean;
  /** An AI field is still to be filled (Story 5.7): approving needs `allowPending`. */
  aiPending:    boolean;
  /** What the model reads, truncated for display; null without AI fields. */
  aiInput:      ReviewAiInput[] | null;
  /** Sent back on approve: 409 when `after` changed since (a late AI fill). */
  afterHash:    string;
  sourceUrl:    string;
  reviewedBy:   string | null;
  reviewNote:   string | null;
  createdAt:    string;
  appliedAt:    string | null;
}

export interface ReviewAiInput { kind: string; text: string; truncated: boolean; done: boolean; gaveUp: boolean }

export interface ProposalListResponse {
  data:    ReviewProposal[];
  total:   number;
  limit:   number;
  offset:  number;
  sources: string[];
}

export type HeldRunProposal = Pick<ReviewProposal, "id" | "entityType" | "op" | "matchKey" | "before" | "after" | "sourceUrl">;

export interface HeldRun {
  id:         string;
  source:     string;
  heldReason: string | null;
  startedAt:  string;
  /** Open guard-held proposals per op, e.g. { close: 12 }. */
  counts:     Record<string, number>;
  /** The first 20 of them. */
  proposals:  HeldRunProposal[];
  groups:     ReviewGroup[];
}

/** Held changes of one kind, approved together after a spot-check (Story 8.10). */
export interface ReviewGroup {
  entityType:  string;
  op:          string;
  /** The adapter's label, e.g. a State or an election; "" when it sends none. */
  reviewGroup: string;
  open:        number;
  /** null until the spot-check is drawn. "blocked": a sampled change was rejected, edited, re-matched or undone. */
  batch:       { id: string; state: "checking" | "passed" | "blocked"; size: number; pending: ReviewProposal[] } | null;
}

/** A bulk approval whose changes still stand. */
export interface AppliedBatch {
  id:          string;
  source:      string;
  entityType:  string;
  op:          string;
  reviewGroup: string;
  approvedBy:  string | null;
  approvedAt:  string | null;
  changes:     number;
}
export interface AppliedBatchListResponse { data: AppliedBatch[]; total: number; limit: number; offset: number }
export interface BatchUndoResult { undone: number; failed: number; reasons: { id: string; matchKey: string; reason: string }[] }

export interface HeldRunListResponse { data: HeldRun[]; total: number; limit: number; offset: number }

/** Error body of a review action: `reason` on 400 and 422. */
export interface ReviewError { error: string; reason?: string }

/** GET /api/admin/updates/report-counts (Story 13.6): open error reports by the reported Person's current party. */
export interface ReportCounts {
  /** `party` null: the Person has no party recorded. Most reports first. */
  data: { party: string | null; open: number }[];
  /** Reports on a Fact that names no Person (a Bill, a Court...), or on a Person since deleted. */
  notAboutPerson: number;
  total: number;
}
