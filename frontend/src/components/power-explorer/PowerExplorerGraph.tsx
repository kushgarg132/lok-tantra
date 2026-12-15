"use client";

import { useEffect, useRef } from "react";
import type cytoscape from "cytoscape";
import { useTheme } from "@/components/providers/ThemeProvider";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { CANVAS_BG as CANVAS, canvasTheme, depthLayers, tapThresholdZoom, toElements, type Theme } from "./graph-model";
import { officeNodeStyles } from "./nodes/OfficeNode";
import { personNodeStyles } from "./nodes/PersonNode";
import { stateStyles } from "./nodes/card";

const EDGE: Record<Theme, string> = { light: "#64748b", dark: "#94a3b8" };
const MIN_READABLE_ZOOM = 0.85;

function stylesheet(theme: Theme): cytoscape.StylesheetJson {
  return [
    ...officeNodeStyles(theme),
    ...personNodeStyles(theme),
    // Depth-of-field (UX-DR13). Field is dimmed only, no blur (Kush, 2026-12-15).
    { selector: "node.connected", style: { opacity: 0.85, width: 228, height: 114 } },
    { selector: "node.field", style: { opacity: 0.45, "text-opacity": 0.7 } },
    ...stateStyles(theme),
    { selector: "node.tap-disabled", style: { events: "no" } },
    {
      selector: "edge",
      style: {
        width: 1.5,
        "curve-style": "bezier",
        "line-color": EDGE[theme],
        "target-arrow-shape": "triangle",
        "target-arrow-color": EDGE[theme],
        label: "data(label)",
        "font-family": "Inter, system-ui, sans-serif",
        "font-size": 10,
        color: EDGE[theme],
        "text-margin-y": -10,
        "text-background-color": CANVAS[theme],
        "text-background-opacity": 1,
        "text-background-padding": "2px",
      },
    },
    // Citation-bearing edge: a chakra-400 dot mid-edge (Story 1.6 makes it tappable).
    { selector: "edge.cited", style: { "mid-target-arrow-shape": "circle", "mid-target-arrow-color": "#34d399", "mid-target-arrow-fill": "filled" } },
  ];
}

/** Cytoscape canvas for the Power Graph (Architecture Decision 4). Reads everything from usePowerExplorerStore. */
export function PowerExplorerGraph() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const { theme: themeSetting } = useTheme();
  const { nodes, edges, rootId, focusedNodeId, activeDate, tenureCache } = usePowerExplorerStore();
  const theme = canvasTheme(themeSetting);

  // Rebuild the graph when the data, date or theme changes; the layout is rooted at the PM and centred on the focus.
  useEffect(() => {
    let cancelled = false;
    import("cytoscape").then(({ default: cytoscape }) => {
      if (cancelled || !containerRef.current) return;
      const graph = { nodes, edges, rootId, resolvedDate: activeDate, tenures: tenureCache };
      const elements = toElements(graph, activeDate, theme, focusedNodeId) as unknown as cytoscape.ElementDefinition[];
      let cy = cyRef.current;
      if (!cy) {
        cy = cytoscape({ container: containerRef.current, minZoom: 0.2, maxZoom: 2.5, boxSelectionEnabled: false, autoungrabify: true });
        const threshold = tapThresholdZoom();
        cy.on("zoom", () => cy!.nodes().toggleClass("tap-disabled", cy!.zoom() < threshold));
        cyRef.current = cy;
      }
      cy.style(stylesheet(theme));
      cy.elements().remove();
      cy.add(elements);
      const roots = rootId && cy.$id(rootId).nonempty() ? [rootId] : undefined;
      cy.layout({ name: "breadthfirst", roots, directed: false, spacingFactor: 1.15, avoidOverlap: true, animate: false } as cytoscape.LayoutOptions).run();
      cy.fit(undefined, 32);
      if (cy.zoom() < MIN_READABLE_ZOOM) cy.zoom(MIN_READABLE_ZOOM);
      const focus = focusedNodeId ? cy.$id(focusedNodeId) : cy.collection();
      if (focus.nonempty()) cy.center(focus);
      cy.emit("zoom");
    });
    return () => { cancelled = true; };
    // focusedNodeId is applied by the effect below without a relayout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, rootId, activeDate, tenureCache, theme]);

  // Refocus: recompute the depth layers only.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const layers = depthLayers(focusedNodeId, nodes.map((n) => n.id), edges);
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        n.removeClass("focused connected field").addClass(layers.get(n.id()) ?? "field");
      });
    });
  }, [focusedNodeId, nodes, edges]);

  useEffect(() => () => { cyRef.current?.destroy(); cyRef.current = null; }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Power graph of India's national government, centred on the Prime Minister"
      className="h-full min-h-[480px] w-full touch-none"
      style={{ backgroundColor: CANVAS[theme] }}
    />
  );
}
