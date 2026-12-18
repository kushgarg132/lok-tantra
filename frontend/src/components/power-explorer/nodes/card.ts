import type cytoscape from "cytoscape";
import { NODE_H, NODE_W, type NodeElement, type Theme } from "../graph-model";

// Shared Cytoscape style pieces for node cards (Office, Institution, Person).

type Card = NodeElement["data"];
export type NodeRegister = { light: string; dark: string };

const BLANK = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')}`;
const PHOTO = 36;
// Square photo inset with a rounded saffron frame (Kush, 2026-12-15: no circle crop).
const FRAME = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${PHOTO + 4}" height="${PHOTO + 4}"><rect x="1" y="1" width="${PHOTO + 2}" height="${PHOTO + 2}" rx="6" fill="none" stroke="#f97316" stroke-width="2"/></svg>`,
)}`;

const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${PHOTO}" height="${PHOTO}" viewBox="0 0 36 36">${body}</svg>`)}`;
// state-badge glyphs for an Office with no occupant (AC 7): a silhouette for vacant, a dashed outline for a seat that doesn't exist yet.
const GLYPH: Record<Theme, { vacant: string; ghost: string }> = {
  light: {
    vacant: svg('<rect x="1" y="1" width="34" height="34" rx="6" fill="none" stroke="#6b7280" stroke-width="2"/><circle cx="18" cy="14" r="5" fill="none" stroke="#6b7280" stroke-width="2"/><path d="M8 30c1-6 5-9 10-9s9 3 10 9" fill="none" stroke="#6b7280" stroke-width="2"/>'),
    ghost: svg('<rect x="1" y="1" width="34" height="34" rx="6" fill="none" stroke="#6b7280" stroke-width="2" stroke-dasharray="4 3"/>'),
  },
  dark: {
    vacant: svg('<rect x="1" y="1" width="34" height="34" rx="6" fill="none" stroke="#9ca3af" stroke-width="2"/><circle cx="18" cy="14" r="5" fill="none" stroke="#9ca3af" stroke-width="2"/><path d="M8 30c1-6 5-9 10-9s9 3 10 9" fill="none" stroke="#9ca3af" stroke-width="2"/>'),
    ghost: svg('<rect x="1" y="1" width="34" height="34" rx="6" fill="none" stroke="#9ca3af" stroke-width="2" stroke-dasharray="4 3"/>'),
  },
};

/** The inset image for a card: the occupant's photo, a state glyph for an Office without one, else nothing. */
export function insetFor(data: Pick<Card, "type" | "state" | "photoUrl">, theme: Theme): string | null {
  if (data.state === "occupied") return data.photoUrl;
  if (data.type !== "office") return null;
  return data.state === "vacant" ? GLYPH[theme].vacant : GLYPH[theme].ghost;
}

const card = (el: cytoscape.NodeSingular) => el.data() as Card;
const hasPhoto = (el: cytoscape.NodeSingular) => card(el).state === "occupied" && !!card(el).photoUrl;

const SURFACE: Record<Theme, { fill: string; ink: string }> = {
  light: { fill: "#ffffff", ink: "#0f172a" },
  dark:  { fill: "#0a0f3d", ink: "#e2e8f0" },
};

/** Base card: fixed size, multi-line label, and three image slots (frame, photo, party chip) kept aligned. */
export function cardStyle(theme: Theme, shape: "round-rectangle" | "ellipse"): cytoscape.Css.Node {
  const inset = (el: cytoscape.NodeSingular) => insetFor(card(el), theme);
  return {
    shape,
    width: NODE_W,
    height: NODE_H,
    "background-color": SURFACE[theme].fill,
    "border-width": 2,
    "border-style": "solid",
    label: (el: cytoscape.NodeSingular) => card(el).cardLabel,
    color: SURFACE[theme].ink,
    "font-family": "Plus Jakarta Sans, Inter, system-ui, sans-serif",
    "font-size": 12,
    "text-wrap": "wrap",
    "text-valign": "center",
    "text-halign": "center",
    "text-max-width": (el: cytoscape.NodeSingular) => `${inset(el) ? NODE_W - 70 : NODE_W - 24}px`,
    "text-margin-x": (el: cytoscape.NodeSingular) => (inset(el) ? 22 : 0),
    "background-image": (el: cytoscape.NodeSingular) => [
      hasPhoto(el) ? FRAME : BLANK,
      inset(el) ?? BLANK,
      card(el).chip ?? BLANK,
    ],
    // Per layer: a single value applies to layer 0 only (Cytoscape falls back to the default for the rest).
    // Photos come from hosts without CORS headers; "null" sets no crossorigin so they still draw.
    "background-image-crossorigin": ["null", "null", "null"] as unknown as Array<"anonymous">,
    "background-fit": ["none", "none", "none"],
    "background-clip": ["none", "none", "none"],
    "background-image-containment": ["over", "over", "over"],
    "background-width": [PHOTO + 4, PHOTO, "auto"],
    "background-height": [PHOTO + 4, PHOTO, "auto"],
    "background-position-x": [8, 10, "94%"],
    "background-position-y": [8, 10, "8%"],
    "background-offset-x": [0, 0, 0],
  } as cytoscape.Css.Node;
}

/** State treatment on top of the register: shape and text carry it, never colour alone (state-badge). */
export function stateStyles(theme: Theme): cytoscape.StylesheetJson {
  return [
    { selector: "node.vacant", style: { "background-opacity": 0, "border-color": theme === "dark" ? "#9ca3af" : "#6b7280" } },
    { selector: "node.not-established, node.discontinued", style: { opacity: 0.2, "border-style": "dashed" } },
    // Story 3.5: resolved on the client, not confirmed by the server yet (AC 1). Shape, not colour: a dotted border.
    { selector: "node.unverified", style: { "border-style": "dotted" } },
    // The server corrected this card at release (AC 3): a chakra underlay for FLASH_MS (the content change is the signal).
    { selector: "node.corrected", style: { "underlay-color": "#34d399", "underlay-opacity": 0.45, "underlay-padding": 8 } },
  ];
}
