// ── Power Explorer Graph Data Contracts ──────────────────────
// These interfaces define the typed contracts for all graph API
// responses.  The Cytoscape renderer maps these directly — no
// adapter layer that could silently reshape the contract.

// Every key is always present (no conditional fields, Architecture §5.5); values that
// don't apply are null. An Office Node carries its occupant (Story 1.3 node model).
export interface GraphNodeData {
  id: string;
  type: "person" | "office" | "institution";
  label: string;
  state: "occupied" | "vacant" | "not-established" | "discontinued";
  // Occupant (set when an Office is occupied)
  personId: string | null;
  occupantName: string | null;
  photoUrl: string | null;
  partyAbbreviation: string | null;
  partyTagSlot: number | null;
  // Office-specific
  positionId: string | null;
  constitutionalBasis: string | null;
  /** Every article number the Office's basis cites ([] = none, e.g. a statute or convention). */
  constitutionalArticles: string[];
  /** The basis as written, e.g. "Art. 75(1)"; null when not recorded. */
  constitutionalBasisText: string | null;
  // Tenure context
  tenureStartDate: string | null;
  tenureEndDate: string | null;
  tenureMechanism: string | null;
  startDateApproximate: boolean | null;
}

export interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  type: "reports_to" | "appoints" | "supervises" | "elected_from" | "part_of";
  label: string;
  citationArticle: string | null;
  /** Every article number the edge's basis cites ([] = none). */
  citationArticles: string[];
  /** The basis as written, e.g. "Art. 74-75"; null when not recorded. */
  citationText: string | null;
  citationId: string | null;
}

/** A Tenure row as preloaded by the client store for Time Travel (Architecture §5.3). */
export interface TenureSummary {
  positionId: string;
  personId: string;
  startDate: string;
  endDate: string | null;
  startDateApproximate: boolean;
}

export interface TemporalGraph {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  resolvedDate: string;
  tenures: TenureSummary[];
  /** The start node (the PM for /graph/temporal), the graph's initial focus; null when the graph is empty. */
  rootId: string | null;
}

// ── Neo4j Sync Event ─────────────────────────────────────────
// Published to BullMQ `neo4j-sync` queue on Tenure create/update/delete.
// Consumed by the sync worker (Story 1.2).

export interface Neo4jSyncEvent {
  action: "upsert" | "delete";
  entityType: "tenure" | "person" | "position" | "institution";
  entityId: string;
  timestamp: string;
  data?: Record<string, unknown>;
}
