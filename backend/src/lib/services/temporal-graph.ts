import { resolveOfficeState, windowState } from "@/lib/data/tenure-rules";
import type { Suppressions } from "@/lib/data/suppression";
import type { GraphEdgeData, GraphNodeData, TemporalGraph, TenureSummary } from "@/types/power-explorer";

// ── Raw rows from Neo4j (primitives only; dates as YYYY-MM-DD strings) ─────────

export type RawNode = {
  id: string;
  kind: "office" | "institution";
  label: string;
  basis: string | null;
  establishedOn: string | null;
  abolishedOn: string | null;
  slug?: string | null;
  /** An Office's owning Institution (first PART_OF), for suppression (Story 8.5). */
  ownerId?: string | null;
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
  /** HOLDS_POSITION.tenureId and the party's id: for suppression only (Story 8.5). */
  tenureId?: string | null;
  partyId?: string | null;
};
export type RawSubgraph = { nodes: RawNode[]; edges: RawEdge[]; tenures: RawTenure[] };

/**
 * Story 8.5: the subgraph without hidden Facts. Hidden Offices and Institutions drop with their edges, and so do Offices
 * PART_OF a hidden Institution; hidden Tenures and Persons drop their tenure rows (the Office reads vacant); a hidden
 * basis, photo or party is null.
 */
export function suppressSubgraph(s: Suppressions, raw: RawSubgraph): RawSubgraph {
  const entity = (n: RawNode) => (n.kind === "office" ? "Position" : "Institution");
  // The owner comes with the node: a hidden owner is not in the node set, so its PART_OF edge is never returned.
  const hiddenOwner = new Set(raw.edges.filter((e) => e.rel === "PART_OF" && s.has("Institution", e.target)).map((e) => e.source));
  const nodes = raw.nodes
    .filter((n) => !s.has(entity(n), n.id) && !(n.kind === "office" && (hiddenOwner.has(n.id) || (n.ownerId && s.has("Institution", n.ownerId)))))
    .map((n) => (s.has(entity(n), n.id, "constitutionalBasis") ? { ...n, basis: null } : n));
  const ids = new Set(nodes.map((n) => n.id));
  const tenures = raw.tenures
    // Every HOLDS_POSITION carries tenureId (seed constraint, tenure-sync); one without it fails closed once any Tenure is hidden.
    .filter((t) => ids.has(t.positionId) && !(t.tenureId ? s.has("Tenure", t.tenureId) : s.any("Tenure")) && !s.has("Person", t.personId))
    .map((t) => ({
      ...t,
      photoUrl: s.has("Person", t.personId, "photoUrl") ? null : t.photoUrl,
      partyAbbreviation: t.partyId && s.has("PoliticalParty", t.partyId, "abbreviation") ? null : t.partyAbbreviation,
    }));
  return { nodes, edges: raw.edges.filter((e) => ids.has(e.source) && ids.has(e.target)), tenures };
}

// ── Mapping ───────────────────────────────────────────────────────────────────

export const CONVENTION = "convention, not codified";
// One "Art./Article/Arts." group with its list or range, e.g. "Arts. 74, 75 and 78", "Art. 74-75", "Art. 75(1)(a)".
// Word boundary so "Part 12" is not read as Article 12. Article numbers have at most 3 digits and an upper-case
// suffix, and end there: "10th Schedule" and the year in "Art. 75, 1950" are never read as articles.
const NUM = String.raw`\d{1,3}[A-Z]{0,2}(?![\da-z])(?:\([^)]*\))*`;
const PREFIX = String.raw`\b[Aa][Rr][Tt](?:[Ii][Cc][Ll][Ee][Ss]?|[Ss])?\.?`; // "Art.", "Arts.", "Article(s)", any case
const ARTICLE_GROUP = new RegExp(String.raw`${PREFIX}\s*(${NUM}(?:\s*(?:,|and|&|-|–|to)\s*${NUM})*)`, "g");
const RANGE_MAX = 10; // "Art. 74-75" lists both; a wider range names only its ends

const EDGE_TYPES: Record<string, { type: GraphEdgeData["type"]; label: string }> = {
  APPOINTS:   { type: "appoints",   label: "appoints" },
  REPORTS_TO: { type: "reports_to", label: "reports to" },
  PART_OF:    { type: "part_of",    label: "part of" },
  SUPERVISES: { type: "supervises", label: "supervises" },
};

const day = (s: string | null) => (s ? new Date(s) : null);
/** Every article number a basis cites, in order, deduped; sub-clauses dropped ("75(1)" -> "75"). */
export function articlesOf(basis: string | null): string[] {
  const out: string[] = [];
  for (const [, group] of Array.from((basis ?? "").matchAll(ARTICLE_GROUP))) {
    const tokens = Array.from(group.replace(/\([^)]*\)/g, "").matchAll(/(\d+)([A-Z]{0,2})|(-|–|to)/g));
    tokens.forEach((t, i) => {
      if (t[3]) return;
      const prev = tokens[i - 1], from = tokens[i - 2];
      if (prev?.[3] && from && !from[2] && !t[2]) {
        const a = Number(from[1]), b = Number(t[1]);
        if (b > a && b - a <= RANGE_MAX) for (let n = a + 1; n < b; n++) out.push(String(n));
      }
      out.push(t[1] + t[2]);
    });
  }
  return Array.from(new Set(out));
}
const articleOf = (basis: string | null) => articlesOf(basis)[0] ?? null;

/**
 * Office grounding shown on the node: the article number, else the source text as written
 * (e.g. a statute), else null = not recorded. "convention, not codified" only when the source says so.
 */
export function basisLabel(basis: string | null): string | null {
  const text = basis?.trim();
  if (!text) return null;
  return articleOf(text) ?? (/\bconvention/i.test(text) ? CONVENTION : text);
}

/** One template for every Node: all keys present, null where not applicable. */
export function emptyNode(id: string, type: GraphNodeData["type"], label: string): GraphNodeData {
  return {
    id, type, label, state: "vacant",
    personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
    positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
    tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null,
    establishedOn: null, abolishedOn: null,
  };
}

/** Resolve every Node to its state at `date` and map to the graph contract. Pure. `rootId` = the start node. */
export function buildTemporalGraph(raw: RawSubgraph, date: string, rootId: string | null = null): TemporalGraph {
  const at = new Date(date);
  const tenures = raw.tenures.map((t) => ({ ...t, startDate: new Date(t.startDate), endDate: day(t.endDate) }));

  // One node per id, even if Cypher returned a node twice.
  const unique = Array.from(new Map(raw.nodes.map((n) => [n.id, n])).values());

  const resolved = unique.map((n) => {
    const window = { establishedOn: day(n.establishedOn), abolishedOn: day(n.abolishedOn) };
    if (n.kind === "institution") {
      // An Institution has no holder: it is "occupied" while it exists (the contract has no "exists" state).
      return { n, state: (windowState(window, at) ?? "occupied") as GraphNodeData["state"], tenure: null };
    }
    return { n, ...resolveOfficeState(tenures, n.id, at, window) };
  });

  const nodes = resolved.map(({ n, state, tenure }) => {
    const node = { ...emptyNode(n.id, n.kind, n.label), state, establishedOn: n.establishedOn ?? null, abolishedOn: n.abolishedOn ?? null };
    if (n.kind === "office") {
      node.positionId = n.id;
      node.constitutionalBasis = basisLabel(n.basis);
      node.constitutionalArticles = articlesOf(n.basis);
      node.constitutionalBasisText = n.basis?.trim() || null;
    }
    if (tenure) {
      node.personId = tenure.personId;
      node.occupantName = tenure.personName;
      node.photoUrl = tenure.photoUrl;
      node.partyAbbreviation = tenure.partyAbbreviation;
      // partyTagSlot stays null: the client assigns slots once per graph load (Architecture §5.5).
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
    edges.push({ id, source: e.source, target: e.target, type: t.type, label: t.label,
      citationArticle: articleOf(e.basis), citationArticles: articlesOf(e.basis), citationText: e.basis?.trim() || null, citationId: null });
  }

  const tenureSummaries: TenureSummary[] = raw.tenures.map((t) => ({
    positionId: t.positionId, personId: t.personId, personName: t.personName, photoUrl: t.photoUrl, partyAbbreviation: t.partyAbbreviation,
    startDate: t.startDate, endDate: t.endDate, startDateApproximate: t.startDateApproximate, mechanism: t.mechanism,
  }));

  return { nodes, edges, resolvedDate: date, tenures: tenureSummaries, rootId: rootId && nodes.some((n) => n.id === rootId) ? rootId : null };
}

// ── Request params ────────────────────────────────────────────────────────────

/** Today's date in India, YYYY-MM-DD. */
export const todayInIndia = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

/** A real calendar date as YYYY-MM-DD (rejects 2024-02-30). */
export const isRealIsoDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
