"use client";

import { useEffect, useReducer } from "react";
import type cytoscape from "cytoscape";

const HIT = 44; // UX-DR18 minimum tap target

/** The × on each expanded neighbourhood (Story 1.5 AC 5): DOM buttons pinned to the node's top-right corner. */
export function CollapseButtons({ cy, items, onCollapse }: {
  cy: cytoscape.Core;
  items: Array<{ id: string; label: string }>;
  onCollapse: (id: string) => void;
}) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    // Follow pan, zoom, element, size and style changes; at most one rerender per frame.
    const EVENTS = "viewport add remove position resize style";
    let frame = 0;
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; rerender(); }); };
    cy.on(EVENTS, schedule);
    return () => { cancelAnimationFrame(frame); if (!cy.destroyed()) cy.off(EVENTS, schedule); };
  }, [cy]);

  if (cy.destroyed()) return null;
  const w = cy.width(), h = cy.height();
  return (
    <>
      {items.map(({ id, label }) => {
        const node = cy.$id(id);
        if (node.empty()) return null;
        const bb = node.renderedBoundingBox({ includeLabels: false });
        if (bb.x2 < 0 || bb.y2 < 0 || bb.x1 > w || bb.y1 > h) return null; // off-screen
        return (
          <button
            key={id}
            type="button"
            aria-label={`Collapse connections of ${label}`}
            onClick={() => onCollapse(id)}
            className="absolute flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saffron-500"
            style={{ left: bb.x2 - HIT / 2, top: bb.y1 - HIT / 2, width: HIT, height: HIT }}
          >
            <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-navy-700 text-sm leading-none text-white shadow ring-1 ring-white/40 dark:bg-navy-200 dark:text-navy-900">
              ×
            </span>
          </button>
        );
      })}
    </>
  );
}
