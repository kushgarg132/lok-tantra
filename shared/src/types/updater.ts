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
  sourceUrl:    string;
  reviewedBy:   string | null;
  reviewNote:   string | null;
  createdAt:    string;
  appliedAt:    string | null;
}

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
}

export interface HeldRunListResponse { data: HeldRun[]; total: number; limit: number; offset: number }

/** Error body of a review action: `reason` on 400 and 422. */
export interface ReviewError { error: string; reason?: string }
