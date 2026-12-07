import type { Neo4jSyncEvent } from "@/types/power-explorer";

/** Runs one Cypher statement. Injected so the worker, the seed script and tests share one code path. */
export type RunCypher = (cypher: string, params: Record<string, unknown>) => Promise<unknown>;

// Edge identity is the tenure id: a Person who held the same Office twice has two edges.
// If an update moved the tenure to another person/position, the old edge is deleted first.
export const UPSERT_TENURE_CYPHER = `
MERGE (p:Person {id: $personId})
MERGE (pos:Position {id: $positionId})
WITH p, pos
OPTIONAL MATCH ()-[old:HOLDS_POSITION {tenureId: $tenureId}]->()
WITH p, pos, old
FOREACH (_ IN CASE WHEN old IS NOT NULL AND (startNode(old) <> p OR endNode(old) <> pos) THEN [1] ELSE [] END | DELETE old)
MERGE (p)-[r:HOLDS_POSITION {tenureId: $tenureId}]->(pos)
SET r.startDate = date($startDate),
    r.endDate = CASE WHEN $endDate IS NULL THEN null ELSE date($endDate) END,
    r.startDateApproximate = $startDateApproximate,
    r.mechanism = $mechanism
`;

export const DELETE_TENURE_CYPHER = `
MATCH ()-[r:HOLDS_POSITION {tenureId: $tenureId}]->()
DELETE r
`;

/** Apply one sync event to Neo4j. Throws on Neo4j errors so BullMQ retries. */
export async function applyTenureEvent(run: RunCypher, event: Neo4jSyncEvent): Promise<"applied" | "skipped"> {
  if (event.entityType !== "tenure") return "skipped";

  if (event.action === "delete") {
    await run(DELETE_TENURE_CYPHER, { tenureId: event.entityId });
    return "applied";
  }

  const d = event.data ?? {};
  if (typeof d.personId !== "string" || typeof d.positionId !== "string" || typeof d.startDate !== "string") {
    throw new Error(`Tenure upsert ${event.entityId} is missing personId, positionId or startDate`);
  }
  await run(UPSERT_TENURE_CYPHER, {
    tenureId: event.entityId,
    personId: d.personId,
    positionId: d.positionId,
    startDate: d.startDate,
    endDate: typeof d.endDate === "string" ? d.endDate : null,
    startDateApproximate: d.startDateApproximate === true,
    mechanism: typeof d.mechanism === "string" ? d.mechanism : null,
  });
  return "applied";
}
