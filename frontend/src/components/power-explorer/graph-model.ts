import type { GraphEdgeData, GraphNodeData, TemporalGraph } from "@/types/power-explorer";
import { SIDE_PANEL_W } from "@/components/ui/sheet-model";

/** Story 4.3: px a side panel takes from the canvas's right edge (only at `md`, only while one is open). */
export const panelInset = (mdUp: boolean, panelOpen: boolean, width = SIDE_PANEL_W) => (mdUp && panelOpen ? width : 0);

/** The pan that puts `pos` (model coordinates) at the centre of the canvas minus a right inset, at `zoom`. */
export const centredPan = (pos: { x: number; y: number }, zoom: number, w: number, h: number, inset = 0) =>
  ({ x: (w - inset) / 2 - pos.x * zoom, y: h / 2 - pos.y * zoom });

// Pure graph logic for the Power Explorer renderer: no Cytoscape or React import, so it runs in tests.

export type Theme = "light" | "dark";
export type DepthLayer = "focused" | "connected" | "field";

/** Dark is the canvas default (UX-DR20); light only when the user picked light. */
export const canvasTheme = (setting: string): Theme => (setting === "light" ? "light" : "dark");
export const CANVAS_BG: Record<Theme, string> = { light: "#eff6ff", dark: "#00002e" };

/** Provenance source for the graph view until Story 5.4 brings per-holder sources (Kush, 2026-12-15). */
export const GRAPH_SOURCE = "Constitution of India; LokTantra records";
export const MIN_TAP_PX = 44;
/** Card size in model units (zoom 1 = these many pixels). */
export const NODE_W = 240;
export const NODE_H = 120;
/** Connected nodes render slightly smaller (depth-of-field); the smallest tappable size sets the tap threshold. */
export const CONNECTED_W = 228;
export const CONNECTED_H = 114;

/** DESIGN.md party-tag-1..6; index 0 is the overflow neutral gray. */
export const PARTY_TAG_COLORS = ["#6b7280", "#62569F", "#76569F", "#89569F", "#9D569F", "#9F568E", "#9F567A"];
const CHIP_INK: Record<Theme, { fill: string; ink: string }> = {
  light: { fill: "#e2e8f0", ink: "#0f172a" },
  dark:  { fill: "#1e293b", ink: "#e2e8f0" },
};

export const STATE_TEXT: Record<GraphNodeData["state"], string> = {
  occupied: "", vacant: "Vacant", "not-established": "Not yet established", discontinued: "Discontinued",
};

/** Party abbreviation → slot 1–6 in alphabetical order, 0 for the 7th party and later. Once per graph load (Architecture §5.5). */
export function assignPartySlots(nodes: GraphNodeData[]): Map<string, number> {
  const parties = Array.from(new Set(nodes.map((n) => n.partyAbbreviation).filter((p): p is string => !!p)));
  parties.sort((a, b) => a.localeCompare(b));
  return new Map(parties.map((p, i) => [p, i < 6 ? i + 1 : 0]));
}

/** Depth-of-field layer per node: the focused node, its direct neighbours, the rest. No focus = nothing dimmed. */
export function depthLayers(focusedId: string | null, nodeIds: string[], edges: GraphEdgeData[]): Map<string, DepthLayer> {
  if (!focusedId) return new Map(nodeIds.map((id) => [id, "connected"]));
  const near = new Set<string>();
  for (const e of edges) {
    if (e.source === focusedId) near.add(e.target);
    if (e.target === focusedId) near.add(e.source);
  }
  return new Map(nodeIds.map((id) => [id, id === focusedId ? "focused" : near.has(id) ? "connected" : "field"]));
}

/** Below this zoom a card's smaller side is under 44px, so nodes stop taking taps. */
export const tapThresholdZoom = (w = CONNECTED_W, h = CONNECTED_H) => MIN_TAP_PX / Math.min(w, h);

/** "since 2014", or "since ≈ 1950" when only the year is recorded (Story 3.5, AC 4). */
export const sinceText = (start: string, approximate: boolean | null) => `since ${approximate ? "≈ " : ""}${start.slice(0, 4)}`;

/** Card text: title, then the occupant (with the tenure year) or a text state (never colour alone), then the provenance line. */
export function cardLabel(node: GraphNodeData, date: string): string {
  const holder = node.occupantName && node.tenureStartDate ? `${node.occupantName} · ${sinceText(node.tenureStartDate, node.startDateApproximate)}` : node.occupantName;
  const middle = node.state === "occupied" ? holder : STATE_TEXT[node.state];
  return [node.label, middle, `Power Graph · ${date} · Source: ${GRAPH_SOURCE}`].filter(Boolean).join("\n");
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** party-tag-chip as an SVG image: neutral pill, party colour only as the leading dot, abbreviation in normal ink. */
export function chipSvg(abbreviation: string, slot: number, theme: Theme): string {
  const { fill, ink } = CHIP_INK[theme];
  const w = 26 + abbreviation.length * 8;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" viewBox="0 0 ${w} 20">` +
    `<rect width="${w}" height="20" rx="10" fill="${fill}"/>` +
    `<circle cx="11" cy="10" r="4" fill="${PARTY_TAG_COLORS[slot] ?? PARTY_TAG_COLORS[0]}"/>` +
    `<text x="20" y="14" font-family="ui-monospace, monospace" font-size="11" fill="${ink}">${xml(abbreviation)}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export type NodeElement = {
  group: "nodes";
  data: GraphNodeData & { cardLabel: string; chip: string | null };
  classes: string;
};
export type EdgeElement = { group: "edges"; data: GraphEdgeData; classes: string };

/** Cytoscape elements. Node data is the GraphNodeData unchanged (plus the client-assigned party slot and two render fields). */
export function toElements(graph: TemporalGraph, date: string, theme: Theme, focusedId = graph.rootId): (NodeElement | EdgeElement)[] {
  const slots = assignPartySlots(graph.nodes);
  const layers = depthLayers(focusedId, graph.nodes.map((n) => n.id), graph.edges);
  const nodes: NodeElement[] = graph.nodes.map((n) => {
    const partyTagSlot = n.partyAbbreviation ? slots.get(n.partyAbbreviation) ?? 0 : null;
    const chip = n.state === "occupied" && n.partyAbbreviation && partyTagSlot !== null ? chipSvg(n.partyAbbreviation, partyTagSlot, theme) : null;
    return {
      group: "nodes",
      data: { ...n, partyTagSlot, cardLabel: cardLabel(n, date), chip },
      classes: `${n.type} ${n.state} ${layers.get(n.id)}`,
    };
  });
  const edges: EdgeElement[] = graph.edges.map((e) => ({ group: "edges", data: e, classes: e.citationArticle ? "cited" : "" }));
  return [...nodes, ...edges];
}

// ── Expansion (Story 1.5) ──────────────────────────────────────────────────────

type Neighborhood = { nodes: GraphNodeData[]; edges: GraphEdgeData[] };
/** Per expanded node: the ids it added (what its collapse removes) and every node id its response returned. */
export type Expansions = Record<string, { nodeIds: string[]; edgeIds: string[]; seenIds: string[] }>;

/** Merge an expanded neighbourhood in, deduped by id (an id already present keeps its object). */
export function mergeNeighborhood(current: Neighborhood, added: Neighborhood) {
  const nodeIds = new Set(current.nodes.map((n) => n.id));
  const edgeIds = new Set(current.edges.map((e) => e.id));
  const newNodes = added.nodes.filter((n) => !nodeIds.has(n.id) && nodeIds.add(n.id));
  const newEdges = added.edges.filter((e) => !edgeIds.has(e.id) && edgeIds.add(e.id));
  return {
    nodes: [...current.nodes, ...newNodes],
    edges: [...current.edges, ...newEdges],
    newNodeIds: newNodes.map((n) => n.id),
    newEdgeIds: newEdges.map((e) => e.id),
  };
}

/**
 * What collapsing `nodeId`'s expansion removes: the nodes it added, except base-graph nodes, nodes another
 * active expansion returned or anchors, the focused node and the expanded node itself; and every edge touching a
 * removed node. Edges between remaining nodes stay, even ones this expansion added: they are still true relations.
 */
export function collapseNeighborhood(
  state: Neighborhood & { baseNodeIds: string[]; expansions: Expansions; focusedNodeId: string | null },
  nodeId: string,
) {
  const own = state.expansions[nodeId];
  if (!own) return { removeNodeIds: [] as string[], removeEdgeIds: [] as string[] };
  const keep = new Set([...state.baseNodeIds, nodeId, ...(state.focusedNodeId ? [state.focusedNodeId] : [])]);
  for (const [id, exp] of Object.entries(state.expansions)) {
    if (id === nodeId) continue;
    keep.add(id); // another expanded node anchors its own neighbourhood
    exp.seenIds.forEach((n) => keep.add(n)); // …which includes neighbours that were already on screen
  }
  const removeNodeIds = own.nodeIds.filter((id) => !keep.has(id));
  const gone = new Set(removeNodeIds);
  const removeEdgeIds = state.edges.filter((e) => gone.has(e.source) || gone.has(e.target)).map((e) => e.id);
  return { removeNodeIds, removeEdgeIds };
}

type Point = { x: number; y: number };

/**
 * Nearest free slot for a new node around `center`: rings of growing radius, straight below first (hierarchy reads
 * downward), alternating sides. A slot is free when its card does not overlap any card in `taken`.
 */
export function freeSlot(center: Point, taken: Point[], w = NODE_W, h = NODE_H, gap = 24, maxRings = 8): Point {
  const free = (p: Point) => taken.every((q) => Math.abs(q.x - p.x) >= w + gap || Math.abs(q.y - p.y) >= h + gap);
  for (let ring = 1; ring <= maxRings; ring++) {
    const r = ring * (h + gap) * 1.6;
    const steps = 8 * ring;
    for (let i = 0; i < steps; i++) {
      const k = i % 2 ? (i + 1) / 2 : -i / 2; // 0, +1, -1, +2, -2 … steps from straight down
      const t = Math.PI / 2 + (2 * Math.PI * k) / steps;
      const p = { x: center.x + r * Math.cos(t) * 1.6, y: center.y + r * Math.sin(t) };
      if (free(p)) return p;
    }
  }
  return { x: center.x, y: center.y + (maxRings + 1) * (h + gap) * 1.6 }; // shortcut: crowded beyond 8 rings, may overlap
}
