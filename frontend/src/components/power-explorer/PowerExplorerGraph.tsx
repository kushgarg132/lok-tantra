"use client";

import { useEffect, useRef, useState } from "react";
import type cytoscape from "cytoscape";
import { useTheme } from "@/components/providers/ThemeProvider";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { CANVAS_BG as CANVAS, CONNECTED_H, CONNECTED_W, NODE_H, NODE_W, canvasTheme, depthLayers, tapThresholdZoom, toElements, type Theme } from "./graph-model";
import { officeNodeStyles } from "./nodes/OfficeNode";
import { personNodeStyles } from "./nodes/PersonNode";
import { stateStyles } from "./nodes/card";
import { CollapseButtons } from "./CollapseButtons";

const EDGE: Record<Theme, string> = { light: "#64748b", dark: "#94a3b8" };
const MIN_READABLE_ZOOM = 0.85;
const TRAVERSE_MS = 400;

/** graph-traverse (UX-DR14): one ~400ms camera move onto the node; an instant cut under reduced motion. */
function traverse(cy: cytoscape.Core, node: cytoscape.NodeSingular) {
  cy.stop(true); // a tap mid-animation retargets instead of queueing
  const zoom = Math.max(cy.zoom(), MIN_READABLE_ZOOM);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cy.zoom(zoom);
    cy.center(node);
    return;
  }
  cy.animate({ center: { eles: node }, zoom }, { duration: TRAVERSE_MS, easing: "ease-in-out-cubic" });
}

/** Depth layers and the expanding indicator, from the store (after any element change or refocus). */
function applyClasses(cy: cytoscape.Core) {
  const { nodes, edges, focusedNodeId, expandingNodeId } = usePowerExplorerStore.getState();
  const layers = depthLayers(focusedNodeId, nodes.map((n) => n.id), edges);
  cy.batch(() => {
    cy.nodes().forEach((n) => {
      n.removeClass("focused connected field").addClass(layers.get(n.id()) ?? "field");
      n.toggleClass("expanding", n.id() === expandingNodeId);
    });
  });
}

/**
 * Place nodes an expansion added next to the expanded node: each takes the nearest free slot on rings of growing
 * radius, below first (hierarchy reads downward). Existing nodes never move.
 */
function placeAround(cy: cytoscape.Core, added: cytoscape.NodeCollection) {
  const { expansions, focusedNodeId } = usePowerExplorerStore.getState();
  const gap = 24;
  const taken = cy.nodes().not(added).map((n: cytoscape.NodeSingular) => ({ ...n.position() }));
  const free = (x: number, y: number) =>
    taken.every((q) => Math.abs(q.x - x) >= NODE_W + gap || Math.abs(q.y - y) >= NODE_H + gap);
  added.forEach((n) => {
    const anchor = Object.keys(expansions).find((id) => expansions[id].nodeIds.includes(n.id())) ?? focusedNodeId;
    const c = anchor && cy.$id(anchor).nonempty() ? cy.$id(anchor).position() : { x: 0, y: 0 };
    for (let ring = 1; ring <= 8; ring++) {
      const r = ring * (NODE_H + gap) * 1.6;
      const steps = 8 * ring;
      for (let i = 0; i < steps; i++) {
        // 0, +1, -1, +2, -2 … steps away from straight down
        const k = i % 2 ? (i + 1) / 2 : -i / 2;
        const t = Math.PI / 2 + (2 * Math.PI * k) / steps;
        const x = c.x + r * Math.cos(t) * 1.6, y = c.y + r * Math.sin(t);
        if (free(x, y)) { n.position({ x, y }); taken.push({ x, y }); return; }
      }
    }
    n.position({ x: c.x, y: c.y + 8 * (NODE_H + gap) * 1.6 }); // shortcut: crowded beyond 8 rings, stack below
  });
}

function stylesheet(theme: Theme): cytoscape.StylesheetJson {
  return [
    ...officeNodeStyles(theme),
    ...personNodeStyles(theme),
    // Depth-of-field (UX-DR13). Field is dimmed only, no blur (Kush, 2026-12-15).
    { selector: "node.connected", style: { opacity: 0.85, width: CONNECTED_W, height: CONNECTED_H } },
    { selector: "node.field", style: { opacity: 0.45, "text-opacity": 0.7 } },
    ...stateStyles(theme),
    { selector: "node.tap-disabled", style: { events: "no" } },
    // Expansion in flight on this node (AC 7): a soft chakra halo, the graph stays interactive.
    { selector: "node.expanding", style: { "underlay-color": "#34d399", "underlay-opacity": 0.25, "underlay-padding": 6 } },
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
  const { nodes, edges, rootId, focusedNodeId, activeDate, tenureCache, expansions, expandingNodeId, collapse } = usePowerExplorerStore();
  // root|date of the last full layout; anything else is an incremental update (expand/collapse).
  const layoutKeyRef = useRef<string | null>(null);
  const [cyReady, setCyReady] = useState<cytoscape.Core | null>(null);
  const theme = canvasTheme(themeSetting);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  // Whether nodes are currently tap-disabled; null = unknown (forces the next zoom event to apply it).
  const belowRef = useRef<boolean | null>(null);

  // Full layout on a new root/date (rooted at the PM, centred on the focus); otherwise add/remove the difference in place.
  useEffect(() => {
    let cancelled = false;
    import("cytoscape").then(({ default: cytoscape }) => {
      if (cancelled || !containerRef.current) return;
      const graph = { nodes, edges, rootId, resolvedDate: activeDate, tenures: tenureCache };
      const theme = themeRef.current;
      const elements = toElements(graph, activeDate, theme, focusedNodeId) as unknown as cytoscape.ElementDefinition[];
      let cy = cyRef.current;
      if (!cy) {
        cy = cytoscape({ container: containerRef.current, minZoom: 0.2, maxZoom: 2.5, boxSelectionEnabled: false, autoungrabify: true });
        const threshold = tapThresholdZoom();
        // Restyle only when the threshold is crossed, not on every zoom tick.
        cy.on("zoom", () => {
          const below = cy!.zoom() < threshold;
          if (below === belowRef.current) return;
          belowRef.current = below;
          cy!.nodes().toggleClass("tap-disabled", below);
        });
        // Tap rule (AC 9): a non-Focused node traverses to it; the Focused node will open the profile sheet (Story 2.1).
        cy.on("tap", "node", (evt) => {
          const node = evt.target as cytoscape.NodeSingular;
          const store = usePowerExplorerStore.getState();
          if (node.id() === store.focusedNodeId) return;
          void store.focusNode(node.id());
          traverse(cy!, node);
        });
        cyRef.current = cy;
        cy.style(stylesheet(theme));
        setCyReady(cy);
      }
      const key = `${rootId}|${activeDate}`;
      if (layoutKeyRef.current === key && cy.nodes().nonempty()) {
        const want = new Set(elements.map((e) => e.data.id as string));
        cy.batch(() => {
          cy!.elements().filter((el) => !want.has(el.id())).remove();
          const fresh = elements.filter((e) => cy!.$id(e.data.id as string).empty());
          placeAround(cy!, cy!.add(fresh).nodes());
        });
        applyClasses(cy);
        belowRef.current = null;
        cy.emit("zoom");
        return;
      }
      layoutKeyRef.current = key;
      cy.elements().remove();
      cy.add(elements);
      const roots = rootId && cy.$id(rootId).nonempty() ? [rootId] : undefined;
      cy.layout({ name: "breadthfirst", roots, directed: false, spacingFactor: 1.15, avoidOverlap: true, animate: false } as cytoscape.LayoutOptions).run();
      cy.fit(undefined, 32);
      if (cy.zoom() < MIN_READABLE_ZOOM) cy.zoom(MIN_READABLE_ZOOM);
      const focus = focusedNodeId ? cy.$id(focusedNodeId) : cy.collection();
      cy.center(focus.nonempty() ? focus : undefined);
      belowRef.current = null; // new elements: re-apply the tap state
      cy.emit("zoom");
    });
    return () => { cancelled = true; };
    // focusedNodeId is applied by the effect below without a relayout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, rootId, activeDate, tenureCache]);

  // Theme flip: restyle and refresh the themed chip data, without a relayout (pan and zoom stay).
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const graph = { nodes, edges, rootId, resolvedDate: activeDate, tenures: tenureCache };
    cy.batch(() => {
      for (const el of toElements(graph, activeDate, theme, focusedNodeId)) {
        if (el.group === "nodes") cy.$id(el.data.id).data("chip", el.data.chip);
      }
    });
    cy.style(stylesheet(theme));
    // Only the theme triggers this; the data effect already covers the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  // Refocus or expand state change: recompute the depth layers and the loading halo only.
  useEffect(() => {
    if (cyRef.current) applyClasses(cyRef.current);
  }, [focusedNodeId, nodes, edges, expandingNodeId]);

  useEffect(() => () => { cyRef.current?.destroy(); cyRef.current = null; }, []);

  const labels = new Map(nodes.map((n) => [n.id, n.label]));
  return (
    <div className="relative h-full min-h-[480px] w-full">
      <div
        ref={containerRef}
        role="img"
        aria-label="Power graph of India's national government, centred on the Prime Minister"
        className="h-full min-h-[480px] w-full touch-none"
        style={{ backgroundColor: CANVAS[theme] }}
      />
      {cyReady && (
        <CollapseButtons
          cy={cyReady}
          items={Object.entries(expansions).filter(([, e]) => e.nodeIds.length > 0).map(([id]) => ({ id, label: labels.get(id) ?? id }))}
          onCollapse={collapse}
        />
      )}
    </div>
  );
}
