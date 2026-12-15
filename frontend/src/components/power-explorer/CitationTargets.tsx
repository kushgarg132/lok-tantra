"use client";

import type cytoscape from "cytoscape";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { useCyFrame } from "./useCyFrame";
import { chipText, referenceList } from "./citation-model";

const HIT = 44; // UX-DR18 minimum tap target
const SIDE_PANEL_W = 400; // Sheet's md+ width

/**
 * Tappable citations for the focused area (Story 1.6 AC 1, Decision 1): a 44px button on the canvas dot of each cited
 * Edge touching the Focused node, and an article chip on the Focused Office card. The canvas draws the dots; these
 * DOM buttons only make them tappable, so a sub-part of a node or edge gets a real hit area.
 */
export function CitationTargets({ cy }: { cy: cytoscape.Core }) {
  useCyFrame(cy);
  const { nodes, edges, focusedNodeId, openCitation, citation, profile } = usePowerExplorerStore();
  if (cy.destroyed() || !focusedNodeId) return null;
  const w = cy.width(), h = cy.height();
  // From md an open panel (citation or profile) covers the canvas's right 400px: targets under it must not stay clickable or focusable.
  const right = (citation || profile) && window.matchMedia("(min-width: 768px)").matches ? w - SIDE_PANEL_W : w;
  const inView = (x: number, y: number) => x >= 0 && y >= 0 && x <= right && y <= h;
  const focused = nodes.find((n) => n.id === focusedNodeId);
  const names = new Map(nodes.map((n) => [n.id, n.label]));
  const nameOf = (id: string) => names.get(id) ?? id;

  const dots = edges
    .filter((e) => e.citationArticles.length > 0 && (e.source === focusedNodeId || e.target === focusedNodeId))
    .flatMap((e) => {
      const el = cy.$id(e.id);
      if (el.empty()) return [];
      const m = el.renderedMidpoint();
      return inView(m.x, m.y) ? [{ e, m }] : [];
    });

  const bb = focused && focused.type === "office" && focused.constitutionalArticles.length > 0 && cy.$id(focused.id).nonempty()
    ? cy.$id(focused.id).renderedBoundingBox({ includeLabels: false }) : null;

  return (
    <>
      {dots.map(({ e, m }) => {
        const label = `${nameOf(e.source)} ${e.label} ${nameOf(e.target)}`;
        return (
        <button
          key={e.id}
          type="button"
          aria-label={`Constitutional basis: ${referenceList(e.citationArticles, e.citationText)}, ${label}`}
          onClick={(ev) => openCitation({ articles: e.citationArticles, text: e.citationText, from: "edge", label, opener: ev.currentTarget })}
          className="group absolute flex items-center justify-center rounded-full focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-saffron-500"
          style={{ left: m.x - HIT / 2, top: m.y - HIT / 2, width: HIT, height: HIT }}
        >
          <span aria-hidden className="h-3 w-3 rounded-full bg-chakra-400 ring-2 ring-chakra-400/30 transition-transform group-hover:scale-125" />
        </button>
        );
      })}
      {focused && bb && inView(bb.x1, bb.y2) && (
        <button
          type="button"
          aria-label={`Constitutional basis of ${focused.label}: ${referenceList(focused.constitutionalArticles, focused.constitutionalBasisText)}`}
          onClick={(ev) => openCitation({
            articles: focused.constitutionalArticles, text: focused.constitutionalBasisText, label: focused.label, from: "office",
            opener: ev.currentTarget,
          })}
          className="absolute flex items-center rounded-full focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-saffron-500"
          // Straddles the card's bottom border at the left, clear of the card text, the × and the party chip.
          style={{ left: bb.x1 + 10, top: bb.y2 - HIT / 2, height: HIT, minWidth: HIT }}
        >
          <span className="rounded-full border border-chakra-400 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-chakra-700 shadow-xs dark:bg-navy-900 dark:text-chakra-300">
            {chipText(focused.constitutionalArticles)}
          </span>
        </button>
      )}
    </>
  );
}
