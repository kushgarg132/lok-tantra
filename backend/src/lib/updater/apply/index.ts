import { personApplier } from "./person";
import type { EntityApplier } from "./types";

// Tenure/Position appliers arrive with Story 5.4 (they must publish Neo4jSyncEvent in afterCommit).
const APPLIERS: Record<string, EntityApplier> = { person: personApplier };

export function applierFor(entityType: string): EntityApplier {
  const a = APPLIERS[entityType];
  if (!a) throw new Error(`no applier for entity type "${entityType}"`);
  return a;
}
