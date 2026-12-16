import { personApplier } from "./person";
import { tenureApplier } from "./tenure";
import type { EntityApplier } from "./types";

// Appliers that touch the graph publish Neo4jSyncEvent in afterCommit (Architecture §5.4).
const APPLIERS: Record<string, EntityApplier> = { person: personApplier, tenure: tenureApplier };

export function applierFor(entityType: string): EntityApplier {
  const a = APPLIERS[entityType];
  if (!a) throw new Error(`no applier for entity type "${entityType}"`);
  return a;
}
