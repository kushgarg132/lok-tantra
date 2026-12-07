import { resolveOfficeState } from "@/lib/data/tenure";
import type { GraphEdgeData, GraphNodeData, TemporalGraph, TenureSummary } from "@/types/power-explorer";

// ── Raw rows from Neo4j (primitives only; dates as YYYY-MM-DD strings) ─────────

export type RawNode = {
  id: string;
  kind: "office" | "institution";
  label: string;
  basis: string | null;
  establishedOn: string | null;
  abolishedOn: string | null;
};
export type RawEdge = { source: string; rel: string; target: string; basis: string | null };
export type RawTenure = {
  positionId: string;
  personId: string;
  personName: string;
  photoUrl: string | null;
  partyAbbreviation: string | null;
  startDate: string;
  endDate: string | null;
  startDateApproximate: boolean;
  mechanism: string | null;
};
export type RawSubgraph = { nodes: RawNode[]; edges: RawEdge[]; tenures: RawTenure[] };

// ── Mapping ───────────────────────────────────────────────────────────────────

export const CONVENTION = "convention, not codified";
const ARTICLE = /Art(?:icle)?\.?\s*(\d+[A-Z]*)/i;

const EDGE_TYPES: Record<string, { type: GraphEdgeData["type"]; label: string }> = {
  APPOINTS:   { type: "appoints",   label: "appoints" },
  REPORTS_TO: { type: "reports_to", label: "reports to" },
  PART_OF:    { type: "part_of",    label: "part of" },
  SUPERVISES: { type: "supervises", label: "supervises" },
};

const day = (s: string | null) => (s ? new Date(s) : null);
const articleOf = (basis: string | null) => basis?.match(ARTICLE)?.[1] ?? null;

/** One template for every Node: all keys present, null where not applicable. */
export function emptyNode(id: string, type: GraphNodeData["type"], label: string): GraphNodeData {
  return {
    id, type, label, state: "vacant",
    personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
    positionId: null, constitutionalBasis: null,
    tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
  };
}

/** Party tag slots: alphabetical abbreviations of this response → 1–6, overflow 0 (Architecture §5.5). */
export function partySlots(abbreviations: (string | null)[]): Map<string, number> {
  const sorted = Array.from(new Set(abbreviations.filter((a): a is string => !!a))).sort();
  return new Map(sorted.map((a, i) => [a, i < 6 ? i + 1 : 0]));
}

/** Resolve every Node to its state at `date` and map to the graph contract. Pure. */
export function buildTemporalGraph(raw: RawSubgraph, date: string): TemporalGraph {
  const at = new Date(date);
  const tenures = raw.tenures.map((t) => ({ ...t, startDate: new Date(t.startDate), endDate: day(t.endDate) }));

  const resolved = raw.nodes.map((n) => {
    const window = { establishedOn: day(n.establishedOn), abolishedOn: day(n.abolishedOn) };
    if (n.kind === "institution") {
      const state: GraphNodeData["state"] =
        window.abolishedOn && at > window.abolishedOn ? "discontinued"
        : window.establishedOn && at < window.establishedOn ? "not-established"
        : "occupied";
      return { n, state, tenure: null };
    }
    return { n, ...resolveOfficeState(tenures, n.id, at, window) };
  });

  const slots = partySlots(resolved.map((r) => r.tenure?.partyAbbreviation ?? null));

  const nodes = resolved.map(({ n, state, tenure }) => {
    const node = { ...emptyNode(n.id, n.kind, n.label), state };
    if (n.kind === "office") {
      node.positionId = n.id;
      node.constitutionalBasis = articleOf(n.basis) ?? CONVENTION;
    }
    if (tenure) {
      node.personId = tenure.personId;
      node.occupantName = tenure.personName;
      node.photoUrl = tenure.photoUrl;
      node.partyAbbreviation = tenure.partyAbbreviation;
      node.partyTagSlot = tenure.partyAbbreviation ? slots.get(tenure.partyAbbreviation) ?? 0 : null;
      node.tenureStartDate = tenure.startDate.toISOString().slice(0, 10);
      node.tenureEndDate = tenure.endDate ? tenure.endDate.toISOString().slice(0, 10) : null;
      node.tenureMechanism = tenure.mechanism;
      node.startDateApproximate = tenure.startDateApproximate;
    }
    return node;
  });
  // Structural order, then alphabetical: institutions before offices, never by salience.
  nodes.sort((a, b) => (a.type === b.type ? a.label.localeCompare(b.label) : a.type === "institution" ? -1 : 1));

  const edges: GraphEdgeData[] = [];
  const seen = new Set<string>();
  for (const e of raw.edges) {
    const t = EDGE_TYPES[e.rel];
    if (!t) continue;
    const id = `${t.type}:${e.source}:${e.target}`;
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({ id, source: e.source, target: e.target, type: t.type, label: t.label, citationArticle: articleOf(e.basis), citationId: null });
  }

  const tenureSummaries: TenureSummary[] = raw.tenures.map((t) => ({
    positionId: t.positionId, personId: t.personId, startDate: t.startDate, endDate: t.endDate, startDateApproximate: t.startDateApproximate,
  }));

  return { nodes, edges, resolvedDate: date, tenures: tenureSummaries };
}

// ── Request params ────────────────────────────────────────────────────────────

/** Today's date in India, YYYY-MM-DD. */
export const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

/** A real calendar date as YYYY-MM-DD (rejects 2024-02-30). */
export const isRealIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s).toISOString().slice(0, 10) === s;
