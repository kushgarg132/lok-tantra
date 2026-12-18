// The Focused node's direct connections as text, for the accessibility companion list (Story 1.7, UX-DR18). Pure.
import type { GraphEdgeData, GraphNodeData } from "@/types/power-explorer";
import { t } from "@/lib/i18n";

export type Rank = "superior" | "peer" | "subordinate";

export interface Connection {
  nodeId: string;
  rank: Rank;
  /** From the Focused node's side, e.g. "appoints" / "appointed by". */
  relation: string;
  name: string;
  typeText: string;
  stateText: string;
}

// Per edge type: which end ranks higher, and the phrase from the source's and from the target's side.
const EDGE: Record<GraphEdgeData["type"], { higher: "source" | "target" | null; fromSource: string; fromTarget: string }> = {
  appoints:     { higher: "source", fromSource: "appoints",     fromTarget: "appointed by" },
  supervises:   { higher: "source", fromSource: "supervises",   fromTarget: "supervised by" },
  reports_to:   { higher: "target", fromSource: "reports to",   fromTarget: "receives reports from" },
  part_of:      { higher: "target", fromSource: "part of",      fromTarget: "includes" }, // the whole ranks above its part
  elected_from: { higher: null,     fromSource: "elected from", fromTarget: "elects" },
};
const ORDER: Record<Rank, number> = { superior: 0, peer: 1, subordinate: 2 };
const TYPE_TEXT: Record<GraphNodeData["type"], string> = { person: "Person", office: "Office", institution: "Institution" };

/** State as words, never a colour (EXPERIENCE.md). An Institution has no holder: "occupied" means it exists. */
export function stateText(n: GraphNodeData): string {
  switch (n.state) {
    case "occupied":
      if (n.type === "institution") return "in existence";
      if (!n.occupantName) return "occupied";
      if (!n.tenureStartDate) return `held by ${n.occupantName}`;
      // Story 3.5 (AC 4): the tenure year; a year-only date says so in words (the card's ≈ is not read out).
      return n.startDateApproximate
        ? `held by ${n.occupantName} since about ${n.tenureStartDate.slice(0, 4)}. ${t("profile.career.approx")}`
        : `held by ${n.occupantName} since ${n.tenureStartDate.slice(0, 4)}`;
    case "vacant": return "vacant";
    case "not-established": return "not yet established";
    case "discontinued": return "discontinued";
    default: return String(n.state); // unknown value from the API: say it, never "undefined"
  }
}

/**
 * Connections of the Focused node, superior -> peer -> subordinate, then by name (structure only, never salience,
 * Architecture §5.5). Two edges between the same pair make one item; the first edge sets the rank.
 */
export function connectionsOf(focusedId: string | null, nodes: GraphNodeData[], edges: GraphEdgeData[]): Connection[] {
  if (!focusedId) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, Connection>();
  for (const e of edges) {
    const fromSource = e.source === focusedId;
    if (!fromSource && e.target !== focusedId) continue;
    const other = byId.get(fromSource ? e.target : e.source);
    if (!other || other.id === focusedId) continue;
    const lbl = e.label || String(e.type).replace(/_/g, " ");
    const t = EDGE[e.type] ?? { higher: null, fromSource: lbl, fromTarget: lbl };
    const relation = fromSource ? t.fromSource : t.fromTarget;
    const prev = out.get(other.id);
    if (prev) {
      if (!prev.relation.split("; ").includes(relation)) prev.relation += `; ${relation}`;
      continue;
    }
    const otherIsHigher = t.higher === null ? null : (t.higher === "source") !== fromSource;
    out.set(other.id, {
      nodeId: other.id,
      rank: otherIsHigher === null ? "peer" : otherIsHigher ? "superior" : "subordinate",
      relation,
      name: other.label,
      typeText: typeText(other),
      stateText: stateText(other),
    });
  }
  return Array.from(out.values()).sort((a, b) => ORDER[a.rank] - ORDER[b.rank] || a.name.localeCompare(b.name));
}

const typeText = (n: GraphNodeData) => TYPE_TEXT[n.type] ?? String(n.type);

const RANK_TEXT: Record<Rank, string> = { superior: "Superior", peer: "Peer", subordinate: "Subordinate" };

/** The button's full accessible text. */
export const connectionText = (c: Connection) => `${RANK_TEXT[c.rank]}: ${c.relation} ${c.name}, ${c.typeText}, ${c.stateText}`;

/** Live-region text when the Focused node changes: label, type, state, connection count (null while loading). */
export const focusAnnouncement = (n: GraphNodeData, count: number | null) =>
  `${n.label}, ${typeText(n)}, ${stateText(n)}. ${count === null ? "Loading connections." : `${count} connection${count === 1 ? "" : "s"}.`}`;
