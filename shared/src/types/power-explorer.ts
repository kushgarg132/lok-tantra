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
  /** Existence window (YYYY-MM-DD) of an Office or Institution, for client-side resolution (Story 3.2); null = unknown. */
  establishedOn: string | null;
  abolishedOn: string | null;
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
/** Every recorded Tenure of the loaded Offices (not only active ones): the client Time Travel cache (Story 3.2). */
export interface TenureSummary {
  positionId: string;
  personId: string;
  personName: string;
  photoUrl: string | null;
  partyAbbreviation: string | null;
  startDate: string;
  endDate: string | null;
  startDateApproximate: boolean;
  mechanism: string | null;
}

export interface TemporalGraph {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  resolvedDate: string;
  tenures: TenureSummary[];
  /** The start node (the PM for /graph/temporal), the graph's initial focus; null when the graph is empty. */
  rootId: string | null;
}

// ── Graph search (Story 4.1) ─────────────────────────────────
/**
 * One result of GET /api/graph/search: a graph Node and its state at the search date. A person or party match is the
 * Office that person holds at the date (the graph has no Person nodes), with `matchField` saying why it matched.
 */
export interface GraphSearchResult {
  nodeId: string;
  type: "office" | "institution";
  label: string;
  state: GraphNodeData["state"];
  occupantName: string | null;
  partyAbbreviation: string | null;
  matchField: "title" | "name" | "person" | "party";
  tenureStartDate: string | null;
  tenureEndDate: string | null;
  startDateApproximate: boolean | null;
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

// ── Profile sheet (Story 2.1) ────────────────────────────────
// GET /api/graph/office/:id and /api/graph/person/:id. Every key is always present; values that don't apply are
// null or []. Dates are YYYY-MM-DD strings.

export interface ProfileHolder {
  personId: string;
  name: string;
  photoUrl: string | null;
  partyAbbreviation: string | null;
  tenureStartDate: string;
  startDateApproximate: boolean;
}

/** One power of an Office (Story 2.3), stored in `powerStatements` on Institution and Position. */
export interface PowerStatement {
  /** One short factual sentence. */
  text: string;
  /** Bare Article numbers as in ConstitutionArticle.number ("75", "243G"); empty unless basis is "constitution". */
  articles: string[];
  basis: "constitution" | "statute" | "convention";
  /** The law, rules or reference a non-constitutional power comes from; null for "constitution". */
  source: string | null;
}

export interface OfficeProfile {
  /** The Position id (kind "office") or the Institution id (kind "institution"). */
  id: string;
  kind: "office" | "institution";
  title: string;
  /** The Institution an Office belongs to; null for an Institution. */
  institutionName: string | null;
  /** The basis as written, e.g. "Art. 75(1)"; null when the Office has no constitutional article. */
  constitutionalBasisText: string | null;
  constitutionalArticles: string[];
  powers: PowerStatement[];
  appointedBy: string | null;
  removableBy: string | null;
  /** Who holds the Office on the requested date; always null for an Institution. */
  holder: ProfileHolder | null;
  source: string;
}

export interface ProfileTenure {
  positionId: string;
  positionTitle: string;
  institutionName: string;
  startDate: string;
  endDate: string | null;
  startDateApproximate: boolean;
  mechanism: string | null;
}

export interface ProfileElection {
  constituency: string;
  year: number;
  result: "won" | "lost";
}

/** Declared assets from the latest affidavit (Story 2.4), as stored in `Person.assets`. */
export interface DeclaredAssets {
  /** Rupees, integer, as declared. */
  total: number;
  affidavitYear: number;
  sourceUrl: string | null;
  /** YYYY-MM-DD, when LokTantra read it (the "Last updated" date). */
  fetchedAt: string;
}

/** Declared criminal cases from the latest affidavit (Story 2.4), as stored in `Person.criminalCases`. */
export interface CriminalCases {
  count: number;
  /** One short line per case as declared (charges, sections); at most `count`. */
  cases: { summary: string }[];
  affidavitYear: number;
  sourceUrl: string | null;
  fetchedAt: string;
}

export interface PersonProfile {
  id: string;
  name: string;
  photoUrl: string | null;
  partyAbbreviation: string | null;
  /** All Tenures, earliest start first. */
  tenures: ProfileTenure[];
  /** Every Office held on the requested date, earliest start first; [] when none (a PM is also an MP). */
  currentOffices: OfficeProfile[];
  accountability: {
    /** null when not recorded or not valid: "not available", never omitted. */
    assets: DeclaredAssets | null;
    criminalCases: CriminalCases | null;
    /** Latest year first; [] when none recorded. */
    elections: ProfileElection[];
    /** Latest update of the election rows (YYYY-MM-DD); null when there are none. */
    electionsUpdatedAt: string | null;
    /** Source of assets and criminal cases. */
    source: string;
    /** Source of the election history. */
    electionsSource: string;
  };
  source: string;
}
