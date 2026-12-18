import type { ChangeProposal, Prisma } from "@prisma/client";

export type Tx = Prisma.TransactionClient;
export type Fields = Record<string, unknown>;

/**
 * Provenance for a write (Story 8.4). `checkedAt` is the run start of the fetch-and-compare that produced the proposal;
 * null for writes that are not a check (an undo), which leave lastCheckedAt as it is.
 */
/** reviewNote prefix of an undo proposal (undo.ts writes it, apply.ts reads it). */
export const UNDO_NOTE = "undo of ";

/** `sourceUrl`: the document the proposal came from (Story 9.2), kept on Tenure and Vacancy rows. */
export interface ApplyMeta { sourceId: string; checkedAt: Date | null; sourceUrl?: string }

/** One entity type's writes. Runs inside the applier's transaction; never commits on its own. */
export interface EntityApplier {
  /** Current values of the fields this applier owns (plain JSON), or null when the row does not exist. */
  load(tx: Tx, id: string): Promise<Fields | null>;
  /** `after` keys that are inputs, not stored fields (undo ignores them when checking for newer changes). */
  inputKeys?: readonly string[];
  /** Writes the proposal. `afterCommit` runs once the transaction has committed (e.g. Neo4j sync events, §5.4). */
  apply(tx: Tx, p: ChangeProposal, meta: ApplyMeta): Promise<{ entityId: string; afterCommit?: () => void }>;
}
