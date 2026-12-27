import type { NameIndex } from "./similar";
import type { z } from "zod";
import type { ImportType } from "@/types/import";
import type { ScraperSource } from "@/types/observability";

// Staged change pipeline (Architecture Decision 8, Story 5.1).

export type ProposalOp = "create" | "update" | "close" | "delete"; // "delete" only from undo of a create
export type ProposalStatus = "PENDING" | "AUTO_APPLIED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED" | "FAILED";
export type RunStatus = "running" | "applied" | "held" | "failed" | "rejected"; // "rejected": a held run rejected in review (5.3)

/** `bytes` only for binary documents (pdf, xlsx; Story 8.8), whose `body` is "". */
export interface RawDoc { key: string; url: string; body: string; contentType: string; bytes?: Uint8Array }

export type RunTrigger = "schedule" | "import"; // Story 8.8

/** Identifies a person in a source, for match.ts. Dates are YYYY-MM-DD. */
export interface PersonHint {
  system: string;
  value: string;
  name: string;
  dateOfBirth?: string;
  stateCode?: string;
  constituency?: string;
  /** Number of the Lok Sabha the person was elected to (Story 10.8): former members have no State or seat on record, but their Houses. */
  lokSabhaTerm?: number;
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
  /** What a bulk approval may cover together, e.g. a State or an election (Story 8.10). */
  group?: string;
  /** Fields the runner fills with AI (Story 5.7); the proposal then always goes to review. */
  ai?: AiRequest[];
}

export type SummaryKind = "bill" | "act" | "case";

/** Set by the runner on stored requests (`ChangeProposal.aiInput`); adapters leave them out. */
interface AiRequestState { done?: boolean; tries?: number; gaveUp?: boolean }

/**
 * An AI field of a proposal (Story 5.7). `text` is what the model reads (the official text). A summary request writes a
 * plain-language string to `after.summary` (no other field may take AI text); a `judgment` request fills
 * `after.benchSize` / `after.dateDecided` where null or absent.
 */
export type AiRequest =
  | ({ kind: SummaryKind; field: "summary"; text: string } & AiRequestState)
  | ({ kind: "judgment"; text: string } & AiRequestState);

/** Other spellings an adapter may send for a person (Story 8.4; `after.aliases` on person proposals, wired into the adapter contract by 8.7). */
export interface ProposalAlias { name: string; lang: string; script: string }

export interface MatchCandidate { personId: string; name: string; score: number }

/** `extra[entityType]`: data a rule set loaded once for the run (rules/index.ts `prepareRules`). */
/** `newIdsWait`: the adapter has reviewNewIds, so a person with a new id waits for review and cannot resolve this run (Story 9.5). */
export interface RuleContext { now: Date; extra?: Record<string, unknown>; newIdsWait?: boolean; index?: NameIndex }

/** `index`: the name scores of the run's hints (Story 10.6). */
/** A pure check: the failed-check code, or null when the proposal passes. */
export type Rule = (proposal: Proposal, ctx: RuleContext) => string | null;

/** Unique key of an Election row; `jurisdiction` is a code, e.g. "IN-BR", or "IN" for the Lok Sabha. */
export interface ElectionRef { jurisdiction: string; type: string; year: number; kind: "general" | "bye" }

export interface SourceAdapter {
  id: string;
  scraperSource: ScraperSource;
  /** Cron pattern (registered by Story 5.2). */
  cadence: string;
  /** Takes manual imports only: no scheduled run is registered (hand-entry, Story 9.2). */
  importOnly?: boolean;
  /** No scheduled run: queued by hand only (`scripts/source-job.ts run <id>`), e.g. a parser not yet checked against live pages (Story 5.9). */
  manualOnly?: boolean;
  /** Strict Zod schema of what parse() returns; the runner rejects any proposal outside it (Story 8.7, D17). */
  schema: z.ZodTypeAny;
  /** Top-level `after` keys holding free text (a string, or a list of rows of strings): always passed through redactPII() (Story 8.7). */
  freeTextFields?: readonly string[];
  /** A manual import is refused while the Review Queue is full (CV-NFR-14, Story 10.10): each file brings many first imports to review. */
  pauseImports?: boolean;
  /** Zero parsed items is a failure when the previous run had items (checked by Story 5.2). */
  expectsItems: boolean;
  /** Bulk use needs the publisher's permission (CV-NFR-13): no run, scheduled or imported, until the Source row says "granted" (Story 5.6). */
  requiresPermission?: boolean;
  /** Every proposal whose person hint has no ExternalId yet goes to review (`new_mapping`), never auto-applied (Story 5.6). */
  reviewNewIds?: boolean;
  /** A new person waits for review without a failed check, so its group can be spot-checked and bulk-approved (Story 10.7). */
  reviewNewPeople?: boolean;
  /** Whether a scheduled run has anything to do (Story 10.7): false skips it without a run. A run queued by hand always runs. */
  due?(): Promise<boolean>;
  /** A 429 fails the run once with a fetch-refused alert and no retries (Story 9.7: WDQS kept answering 429 to every retry). Others retry after Retry-After. */
  finalOn429?: boolean;
  /** New State or District configs: paused while the Review Queue is full (CV-NFR-14, Story 8.8). */
  expansion?: boolean;
  /** Updates allowed in one run, as a share of `recordCounts().total` (default MAX_UPDATE_RATIO in guard.ts). */
  maxUpdateRatio?: number;
  /**
   * The Election a doc brings the results of (Story 10.5): while it is `counting` or `declared`, the doc's proposals are limited by
   * its seats instead of the ratios above. Only for a results Source: any other feed keeps the normal guard, whatever was declared.
   */
  electionOf?(doc: RawDoc): ElectionRef | null;
  /** File types a manual import of this source may have; without it the adapter takes no imports (Story 8.8). */
  importTypes?: readonly ImportType[];
  /** An import's text before it is parsed or stored: keeps only what parse() may read. Throws when the file is not this Source's. */
  importBody?(body: string): string | Promise<string>;
  /**
   * The newest proposal about an item replaces its open ones (figures to date, Story 8.16): a held run is superseded by the
   * next, so approving last week's file cannot follow this week's. Off: only re-checkable holds are replaced.
   */
  latestWins?: boolean;
  /** What the document key of an import is, when parse() depends on it: the `key` field is then required. */
  importKey?: string;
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
  checkedScope?(doc: RawDoc): Promise<{ entityType: "tenure" | "activity" | "affidavit" | "candidateRecord"; rows: { id: string; matchKey: string; /** Tenures: the Source's own change date, YYYY-MM-DD (Story 11.4). */ sourceUpdatedAt?: string }[] }>; // activity: Person ids; affidavit: CandidateRecord ids
}
