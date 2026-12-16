import { getNeo4jDriver } from "../neo4j/driver";
import neo4j from "neo4j-driver";
import { buildTemporalGraph, suppressSubgraph, type RawEdge, type RawNode, type RawTenure } from "./temporal-graph";
import { loadSuppressions } from "@/lib/data/suppression";
import type { TemporalGraph } from "@/types/power-explorer";

// ── Temporal subgraph Cypher (Story 1.3) ─────────────────────────────────────
// Structure only; Office state is resolved in TypeScript by resolveOfficeState so the
// server and the client Time Travel resolver share one implementation.

const STRUCTURAL = "APPOINTS|REPORTS_TO|PART_OF|SUPERVISES";
export const MAX_TEMPORAL_DEPTH = 3;

/**
 * Institutions/Offices within `depth` hops of the start. With `withOffices`, also the Offices PART_OF
 * any reached Institution (the national view shows every seat; expand stays strictly one hop).
 */
const subgraphNodesCypher = (start: "id" | "slug", depth: number, withOffices: boolean) => `
MATCH (start) WHERE ${start === "id" ? "start.id = $start AND (start:Institution OR start:Position)" : "start:Institution AND start.slug = $start"}
WITH start ORDER BY start.id LIMIT 1
MATCH (start)-[:${STRUCTURAL}*0..${depth}]-(n) WHERE n:Institution OR n:Position
WITH collect(DISTINCT n) AS reached
${withOffices ? `UNWIND reached AS r
OPTIONAL MATCH (pos:Position)-[:PART_OF]->(r)
WITH reached, collect(DISTINCT pos) AS positions
UNWIND reached + positions AS n` : "UNWIND reached AS n"}
WITH DISTINCT n
OPTIONAL MATCH (n:Position)-[:PART_OF]->(o:Institution)
WITH n, o ORDER BY o.id
WITH n, head(collect(o)) AS owner
WITH n, CASE WHEN n:Position THEN owner ELSE n END AS w
RETURN n.id AS id,
       CASE WHEN n:Position THEN "office" ELSE "institution" END AS kind,
       coalesce(n.title, n.name, n.id) AS label,
       n.constitutionalBasis AS basis,
       toString(w.establishedOn) AS establishedOn,
       toString(w.abolishedOn) AS abolishedOn,
       n.slug AS slug
`;

const SUBGRAPH_EDGES_CYPHER = `
MATCH (a)-[r:${STRUCTURAL}]->(b)
WHERE (a:Institution OR a:Position) AND (b:Institution OR b:Position) AND a.id IN $ids AND b.id IN $ids
RETURN a.id AS source, type(r) AS rel, b.id AS target, r.basis AS basis
`;

// ponytail: party is the Person's current BELONGS_TO, not party-at-date; add temporal membership when Epic 5 sources it.
const SUBGRAPH_TENURES_CYPHER = `
MATCH (p:Person)-[t:HOLDS_POSITION]->(pos:Position) WHERE pos.id IN $ids AND t.startDate IS NOT NULL
OPTIONAL MATCH (p)-[:BELONGS_TO]->(party:Party)
WITH p, t, pos, party ORDER BY party.abbreviation
WITH p, t, pos, head(collect(party.abbreviation)) AS partyAbbreviation, head(collect(party.id)) AS partyId
RETURN pos.id AS positionId, p.id AS personId, p.name AS personName, p.photoUrl AS photoUrl,
       partyAbbreviation, partyId, t.tenureId AS tenureId, toString(t.startDate) AS startDate, toString(t.endDate) AS endDate,
       coalesce(t.startDateApproximate, false) AS startDateApproximate, t.mechanism AS mechanism
`;

const CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes — graph structure rarely changes
const CACHE_MAX_SIZE = 500;           // LRU cap: evict oldest when exceeded

interface CacheEntry { data: unknown[]; timestamp: number }
const queryCache = new Map<string, CacheEntry>();

function cacheSet(key: string, data: unknown[]): void {
  if (queryCache.size >= CACHE_MAX_SIZE) {
    // Evict the oldest entry (Map preserves insertion order)
    queryCache.delete(queryCache.keys().next().value as string);
  }
  queryCache.set(key, { data, timestamp: Date.now() });
}

interface GraphQueryOptions {
  depth?: number;
  maxHops?: number;
  direction?: "OUTGOING" | "INCOMING" | "BOTH";
  skipCache?: boolean;
}

export class GraphService {
  /**
   * Executes a raw Cypher query with caching support.
   */
  static async executeQuery<T>(
    cypher: string,
    params: Record<string, any> = {},
    skipCache = false
  ): Promise<T[]> {
    const cacheKey = JSON.stringify({ cypher, params });

    if (!skipCache && queryCache.has(cacheKey)) {
      const cached = queryCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return cached.data as T[];
      }
      queryCache.delete(cacheKey); // expired — remove before re-fetching
    }

    const driver = getNeo4jDriver();
    const session = driver.session({ defaultAccessMode: neo4j.session.READ });

    try {
      const result = await session.run(cypher, params);
      // Serialize Neo4j nodes/edges to simple objects
      const serialized = result.records.map((record) => {
        const obj: any = {};
        record.keys.forEach((key) => {
          const value = record.get(key);
          // Handle Neo4j Node/Relationship objects
          if (value && typeof value === 'object' && value.properties) {
             obj[key] = {
               labels: value.labels || [value.type],
               ...value.properties
             };
          } else {
             obj[key] = value;
          }
        });
        return obj;
      });

      if (!skipCache) cacheSet(cacheKey, serialized);
      return serialized as T[];
    } catch (error) {
      console.error("Graph query failed:", error);
      throw new Error("Failed to execute graph query");
    } finally {
      await session.close();
    }
  }

  /**
   * Institutional Hierarchy Graph
   * Returns the REPORTS_TO and PART_OF tree up to a certain depth.
   */
  static async getInstitutionalHierarchy(institutionId: string, options: GraphQueryOptions = {}) {
    const depth = options.depth || 3;
    const cypher = `
      MATCH path = (child)-[:REPORTS_TO|PART_OF*1..${depth}]->(parent:Institution {id: $id})
      RETURN path
    `;
    return this.executeQuery(cypher, { id: institutionId }, options.skipCache);
  }

  /**
   * Political Relationship Graph
   * Traces BELONGS_TO, ALLIED_WITH, and ELECTED_FROM relationships.
   */
  static async getPoliticalNetwork(personId: string, options: GraphQueryOptions = {}) {
    const cypher = `
      MATCH (p:Person {id: $id})
      OPTIONAL MATCH (p)-[membership:BELONGS_TO]->(party:Party)
      OPTIONAL MATCH (p)-[election:ELECTED_FROM]->(constituency:Constituency)
      OPTIONAL MATCH (party)-[alliance:ALLIED_WITH]-(alliedParty:Party)
      RETURN p, membership, party, election, constituency, alliance, alliedParty
    `;
    return this.executeQuery(cypher, { id: personId }, options.skipCache);
  }

  /**
   * Constitutional Authority Graph
   * Explores the APPOINTS, REMOVES, SUPERVISES, and CONSTITUTIONAL_AUTHORITY_OVER edges.
   */
  static async getConstitutionalAuthority(positionId: string, options: GraphQueryOptions = {}) {
    const cypher = `
      MATCH (pos:Position {id: $id})
      OPTIONAL MATCH (pos)-[appoints:APPOINTS]->(targetPos:Position)
      OPTIONAL MATCH (pos)-[removes:REMOVES]->(targetRem:Position)
      OPTIONAL MATCH (pos)-[supervises:SUPERVISES]->(targetSup:Position)
      RETURN pos, appoints, targetPos, removes, targetRem, supervises, targetSup
    `;
    return this.executeQuery(cypher, { id: positionId }, options.skipCache);
  }

  /**
   * Administrative Hierarchy Graph
   * Specialized for Bureaucracy (GOVERNS, ADMINISTRATIVE_CONTROL_OVER).
   */
  static async getAdministrativeHierarchy(ministryId: string, options: GraphQueryOptions = {}) {
    const cypher = `
      MATCH (m:Ministry {id: $id})-[admin:ADMINISTRATIVE_CONTROL_OVER]->(d:Department)
      OPTIONAL MATCH (d)-[governs:GOVERNS]->(entity)
      RETURN m, admin, d, governs, entity
    `;
    return this.executeQuery(cypher, { id: ministryId }, options.skipCache);
  }

  /**
   * Judicial Review Network
   * Explores STRUCK_DOWN and INTERPRETED relationships for a case or court.
   */
  static async getJudicialImpact(caseId: string, options: GraphQueryOptions = {}) {
    const cypher = `
      MATCH (c:Case {id: $id})
      OPTIONAL MATCH (c)-[interprets:INTERPRETED]->(article:Article)
      OPTIONAL MATCH (c)-[struck_down:STRUCK_DOWN]->(act:Act)
      RETURN c, interprets, article, struck_down, act
    `;
    return this.executeQuery(cypher, { id: caseId }, options.skipCache);
  }

  /**
   * Shortest Path Pathfinding
   * maxHops defaults to 6 — prevents unbounded traversal across the full graph.
   */
  static async getShortestPath(startId: string, endId: string, options: GraphQueryOptions = {}) {
    const maxHops = Math.min(options.maxHops ?? 6, 10); // hard ceiling of 10
    const cypher = `
      MATCH (start {id: $startId}), (end {id: $endId})
      MATCH path = shortestPath((start)-[*..${maxHops}]-(end))
      RETURN path
    `;
    return this.executeQuery(cypher, { startId, endId }, options.skipCache);
  }

  // ── Temporal (Story 1.3): never cached, always read Neo4j (AR-7) ──────────

  private static async loadSubgraph(by: "id" | "slug", start: string, depth: number, withOffices: boolean, date: string) {
    // Interpolated into Cypher: must be a small integer whatever the caller passes.
    const d = Number.isFinite(depth) ? Math.max(0, Math.min(Math.trunc(depth), MAX_TEMPORAL_DEPTH)) : 2;
    const nodes = await this.executeQuery<RawNode>(subgraphNodesCypher(by, d, withOffices), { start }, true);
    if (nodes.length === 0) return null;
    const ids = nodes.map((n) => n.id);
    const [edges, tenures] = await Promise.all([
      this.executeQuery<RawEdge>(SUBGRAPH_EDGES_CYPHER, { ids }, true),
      this.executeQuery<RawTenure>(SUBGRAPH_TENURES_CYPHER, { ids: nodes.filter((n) => n.kind === "office").map((n) => n.id) }, true),
    ]);
    const rootId = by === "id" ? start : nodes.find((n) => n.kind === "institution" && n.slug === start)?.id ?? null;
    // Story 8.5: filtered here, after any query cache, so a hide applies at once. A hidden root is a missing node.
    const s = await loadSuppressions(["Institution", "Position", "Tenure", "Person", "PoliticalParty"]);
    const raw = suppressSubgraph(s, { nodes, edges, tenures });
    if (rootId && !raw.nodes.some((n) => n.id === rootId)) return null;
    return buildTemporalGraph(raw, date, rootId);
  }

  /** National-layer graph centered on the PM, resolved at `date` (YYYY-MM-DD). Empty if the PM node is missing. */
  static async getTemporalSubgraph(date: string, depth = 2): Promise<TemporalGraph> {
    const graph = await this.loadSubgraph("slug", "pm", depth, true, date);
    if (graph) return graph;
    console.warn("[GraphService] No visible Institution with slug 'pm' (missing in Neo4j, or hidden); returning an empty graph.");
    return { nodes: [], edges: [], resolvedDate: date, tenures: [], rootId: null };
  }

  /** One-hop neighborhood of an Institution or Office at `date`; null if the node does not exist. */
  static async expandNode(nodeId: string, date: string): Promise<TemporalGraph | null> {
    return this.loadSubgraph("id", nodeId, 1, false, date);
  }
}
