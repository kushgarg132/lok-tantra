import type { z } from "zod";
import type { ScraperSource } from "@/types/observability";

// Staged change pipeline (Architecture Decision 8, Story 5.1).

export type ProposalOp = "create" | "update" | "close" | "delete"; // "delete" only from undo of a create
export type ProposalStatus = "PENDING" | "AUTO_APPLIED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED" | "FAILED";
export type RunStatus = "running" | "applied" | "held" | "failed" | "rejected"; // "rejected": a held run rejected in review (5.3)

export interface RawDoc { key: string; url: string; body: string; contentType: string }

/** Identifies a person in a source, for match.ts. Dates are YYYY-MM-DD. */
export interface PersonHint {
  system: string;
  value: string;
  name: string;
  dateOfBirth?: string;
  stateCode?: string;
  constituency?: string;
}

/** What an adapter's parse() returns. `after` is plain JSON (dates as YYYY-MM-DD). */
export interface Proposal {
  entityType: string;
  op: ProposalOp;
  matchKey: string;
  entityId?: string;
  person?: PersonHint;
  after: Record<string, unknown>;
  sourceUrl: string;
}

/** Other spellings an adapter may send for a person (Story 8.4; `after.aliases` on person proposals, wired into the adapter contract by 8.7). */
export interface ProposalAlias { name: string; lang: string; script: string }

export interface MatchCandidate { personId: string; name: string; score: number }

/** `extra[entityType]`: data a rule set loaded once for the run (rules/index.ts `prepareRules`). */
export interface RuleContext { now: Date; extra?: Record<string, unknown> }

/** A pure check: the failed-check code, or null when the proposal passes. */
export type Rule = (proposal: Proposal, ctx: RuleContext) => string | null;

export interface SourceAdapter {
  id: string;
  scraperSource: ScraperSource;
  /** Cron pattern (registered by Story 5.2). */
  cadence: string;
  /** Strict Zod schema of what parse() returns; the runner rejects any proposal outside it (Story 8.7, D17). */
  schema: z.ZodTypeAny;
  /** Top-level `after` keys holding free text: not scanned by the privacy test, always passed through redactPII() (Story 8.7). */
  freeTextFields?: readonly string[];
  /** Zero parsed items is a failure when the previous run had items (checked by Story 5.2). */
  expectsItems: boolean;
  /** HTTP only; no DB writes, no AI. */
  fetch(): Promise<RawDoc[]>;
  parse(doc: RawDoc): Promise<Proposal[]>;
  /** Source items in a doc, for the zero-items check, when proposals are only emitted for changes (default: valid proposals). */
  countItems?(doc: RawDoc): number;
  /** Records this source maintains, for the run guard: `active` (e.g. open Tenures) and `total`. */
  recordCounts(): Promise<{ active: number; total: number }>;
  /**
   * Story 8.4 (AC 7): the stored rows a fetched doc confirms, with the matchKey a proposal about each would carry.
   * After a run, rows of checked docs get lastCheckedAt = run start, unless a proposal about them is still open.
   */
  checkedScope?(doc: RawDoc): Promise<{ entityType: "tenure"; rows: { id: string; matchKey: string }[] }>;
}
