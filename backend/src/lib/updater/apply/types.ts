import type { ChangeProposal, Prisma } from "@prisma/client";

export type Tx = Prisma.TransactionClient;
export type Fields = Record<string, unknown>;

/** One entity type's writes. Runs inside the applier's transaction; never commits on its own. */
export interface EntityApplier {
  /** Current values of the fields this applier owns (plain JSON), or null when the row does not exist. */
  load(tx: Tx, id: string): Promise<Fields | null>;
  /** `after` keys that are inputs, not stored fields (undo ignores them when checking for newer changes). */
  inputKeys?: readonly string[];
  /** Writes the proposal. `afterCommit` runs once the transaction has committed (e.g. Neo4j sync events, §5.4). */
  apply(tx: Tx, p: ChangeProposal): Promise<{ entityId: string; afterCommit?: () => void }>;
}
