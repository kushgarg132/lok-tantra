import type { Neo4jSyncEvent } from "@/types/power-explorer";

/** Runs one Cypher statement. Injected so the worker, the seed script and tests share one code path. */
export type RunCypher = (cypher: string, params: Record<string, unknown>) => Promise<unknown>;

/** A Tenure row as read from Postgres, with the names copied onto the graph nodes. */
export type TenureRow = {
  id: string;
  personId: string;
  positionId: string;
  startDate: Date;
  endDate: Date | null;
  startDateApproximate: boolean;
  mechanism: string | null;
  person: { name: string; photoUrl: string | null };
  position: { title: string; constitutionalBasis: string | null };
};

/** Prisma `include` that produces a TenureRow. */
export const TENURE_ROW_INCLUDE = { person: { select: { name: true, photoUrl: true } }, position: { select: { title: true, constitutionalBasis: true } } } as const;

/** District data stays in Postgres (D16): its terms never reach the graph. */
export const SYNCED_TENURE = { position: { layer: { not: "DISTRICT" } } } as const;

// Edge identity is the tenure id: a Person who held the same Office twice has two edges.
// If an update moved the tenure to another person/position, the old edge is deleted first.
// Node names are set from Postgres so a tenure synced before its Person/Position never leaves a bare stub.
export const UPSERT_TENURE_CYPHER = `
MERGE (p:Person {id: $personId})
SET p.name = $personName, p.photoUrl = $personPhotoUrl
MERGE (pos:Position {id: $positionId})
SET pos.title = $positionTitle, pos.constitutionalBasis = $positionBasis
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

/** Removes tenure edges whose Tenure row no longer exists in Postgres. */
export const DELETE_STALE_TENURES_CYPHER = `
MATCH (:Person)-[r:HOLDS_POSITION]->(:Position)
WHERE NOT r.tenureId IN $tenureIds
DELETE r
`;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export async function upsertTenureEdge(run: RunCypher, t: TenureRow): Promise<void> {
  await run(UPSERT_TENURE_CYPHER, {
    tenureId: t.id,
    personId: t.personId,
    personName: t.person.name,
    personPhotoUrl: t.person.photoUrl,
    positionId: t.positionId,
    positionTitle: t.position.title,
    positionBasis: t.position.constitutionalBasis,
    startDate: isoDate(t.startDate),
    endDate: t.endDate ? isoDate(t.endDate) : null,
    startDateApproximate: t.startDateApproximate,
    mechanism: t.mechanism,
  });
}

/**
 * Apply one sync event to Neo4j. The event only names the tenure: the current row is re-read from
 * Postgres, and a missing row deletes the edge. A retried or reordered event therefore cannot bring
 * back a deleted edge or overwrite newer data. Throws on Neo4j errors so BullMQ retries.
 */
export async function applyTenureEvent(
  run: RunCypher,
  event: Neo4jSyncEvent,
  loadTenure: (id: string) => Promise<TenureRow | null>,
): Promise<"applied" | "skipped"> {
  if (event.entityType !== "tenure") return "skipped";
  const row = await loadTenure(event.entityId);
  if (row) await upsertTenureEdge(run, row);
  else await run(DELETE_TENURE_CYPHER, { tenureId: event.entityId });
  return "applied";
}

/** Full rebuild: upsert every tenure, then drop edges with no Tenure row. Recovers from lost events. */
export async function reconcileTenures(run: RunCypher, rows: TenureRow[]): Promise<void> {
  for (const row of rows) await upsertTenureEdge(run, row);
  await run(DELETE_STALE_TENURES_CYPHER, { tenureIds: rows.map((r) => r.id) });
}
