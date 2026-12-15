"use client";

import { useEffect, useReducer } from "react";
import type cytoscape from "cytoscape";

const EVENTS = "viewport add remove position resize style";

/** Rerender a DOM overlay when the canvas moves, resizes or restyles: at most once per frame. */
export function useCyFrame(cy: cytoscape.Core) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let frame = 0;
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; rerender(); }); };
    cy.on(EVENTS, schedule);
    return () => { cancelAnimationFrame(frame); if (!cy.destroyed()) cy.off(EVENTS, schedule); };
  }, [cy]);
}
