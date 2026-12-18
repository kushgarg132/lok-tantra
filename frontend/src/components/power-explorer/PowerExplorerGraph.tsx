"use client";

import { useEffect, useRef, useState } from "react";
import type cytoscape from "cytoscape";
import { useTheme } from "@/components/providers/ThemeProvider";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { CANVAS_BG as CANVAS, CONNECTED_H, CONNECTED_W, canvasTheme, centredPan, panelInset, depthLayers, freeSlot, tapThresholdZoom, toElements, type Theme } from "./graph-model";
import { officeNodeStyles } from "./nodes/OfficeNode";
import { personNodeStyles } from "./nodes/PersonNode";
import { stateStyles } from "./nodes/card";
import { CollapseButtons } from "./CollapseButtons";
import { CitationTargets } from "./CitationTargets";
import { AccessibilityCompanionList } from "./AccessibilityCompanionList";
import { profileTarget } from "./profile-model";
import { canvasDate, occupantChanged, resolveGraphAt } from "./scrub-model";
import { REWIND_MS, createRewind, reducedMotion } from "./time-rewind";

const EDGE: Record<Theme, string> = { light: "#64748b", dark: "#94a3b8" };
const MIN_READABLE_ZOOM = 0.85;
const TRAVERSE_MS = 400;
const STATES = "occupied vacant not-established discontinued";
/** How long a card the server corrected stays highlighted (Story 3.5, AC 3). */
const FLASH_MS = 600;

const mdUp = () => window.matchMedia("(min-width: 768px)").matches;

/** Story 4.3: at `md`, an open profile or citation panel covers the canvas's right edge; centring leaves it out. */
function currentInset() {
  const { profile, citation } = usePowerExplorerStore.getState();
  return panelInset(mdUp(), !!(profile || citation));
}

/** The pan that centres `node` at `zoom` in the canvas area a side panel leaves free. */
const panTo = (cy: cytoscape.Core, node: cytoscape.NodeSingular, zoom: number) =>
  centredPan(node.position(), zoom, cy.width(), cy.height(), currentInset());

/** graph-traverse (UX-DR14): one ~400ms camera move onto the node; an instant cut under reduced motion. */
function traverse(cy: cytoscape.Core, node: cytoscape.NodeSingular) {
  cy.stop(true); // a tap mid-animation retargets instead of queueing
  const zoom = Math.max(cy.zoom(), MIN_READABLE_ZOOM);
  const pan = panTo(cy, node, zoom);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cy.zoom(zoom);
    cy.pan(pan);
    return;
  }
  cy.animate({ pan, zoom }, { duration: TRAVERSE_MS, easing: "ease-in-out-cubic" });
}

/** The date the canvas draws from the client: a scrub, or a release the server did not confirm (Story 3.5). */
const clientDate = () => canvasDate(usePowerExplorerStore.getState()).client;

/** Depth layers and the expanding indicator, from the store (after any element change or refocus). */
function applyClasses(cy: cytoscape.Core) {
  const { nodes, edges, focusedNodeId, expandingNodeIds } = usePowerExplorerStore.getState();
  const layers = depthLayers(focusedNodeId, nodes.map((n) => n.id), edges);
  cy.batch(() => {
    cy.nodes().forEach((n) => {
      n.removeClass("focused connected field").addClass(layers.get(n.id()) ?? "field");
      n.toggleClass("expanding", expandingNodeIds.includes(n.id()));
    });
  });
}

/**
 * Place nodes an expansion added in free slots next to the expanded node; existing nodes never move. A search result
 * that was not in the graph (Story 4.2) is its own expansion: it goes next to a loaded neighbour (else the graph's
 * centre) first, then its neighbours go around it.
 */
function placeAround(cy: cytoscape.Core, added: cytoscape.NodeCollection) {
  const { expansions, focusedNodeId } = usePowerExplorerStore.getState();
  const old = cy.nodes().not(added);
  const taken = old.map((n: cytoscape.NodeSingular) => ({ ...n.position() }));
  const roots = added.filter((n) => !!expansions[n.id()]?.nodeIds.includes(n.id()));
  roots.union(added.not(roots)).forEach((n) => {
    let c: cytoscape.Position;
    if (roots.has(n)) {
      const near = n.neighborhood("node").intersection(old).nodes().first();
      const bb = old.boundingBox();
      c = near.nonempty() ? near.position() : old.nonempty() ? { x: bb.x1 + bb.w / 2, y: bb.y1 + bb.h / 2 } : { x: 0, y: 0 };
    } else {
      const anchor = Object.keys(expansions).find((id) => expansions[id].nodeIds.includes(n.id())) ?? focusedNodeId;
      c = anchor && cy.$id(anchor).nonempty() ? cy.$id(anchor).position() : { x: 0, y: 0 };
    }
    const p = freeSlot(c, taken);
    n.position(p);
    taken.push(p);
  });
}

function stylesheet(theme: Theme): cytoscape.StylesheetJson {
  return [
    ...officeNodeStyles(theme),
    ...personNodeStyles(theme),
    // Depth-of-field (UX-DR13). Field is dimmed only, no blur (Kush, 2026-12-15).
    { selector: "node.connected", style: { opacity: 0.85, width: CONNECTED_W, height: CONNECTED_H } },
    { selector: "node.field", style: { opacity: 0.45, "text-opacity": 0.7 } },
    // Hover preview (Story 4.3, fine pointers only): a glow, and a Field node up to the Connected layer. Class styles
    // apply instantly (no transition), so reduced motion needs nothing. Before stateStyles: `corrected` and
    // `expanding` underlays win, and a not-established or discontinued node keeps its 0.2 (that dimming says the Office
    // does not exist on the date; hover lifts only depth dimming).
    { selector: "node.hovered", style: { "underlay-color": theme === "dark" ? "#93c5fd" : "#000080", "underlay-opacity": 0.3, "underlay-padding": 6 } },
    { selector: "node.field.hovered", style: { opacity: 0.85, "text-opacity": 1 } },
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
    // Time Travel drag (Story 3.3): lite cards, no label or image layers; shape, border and state treatment stay.
    // Last, so it wins over the card styles (decision-3-1-scrub-performance.md).
    { selector: "node.scrubbing", style: { label: "", "background-image": "none" } },
    { selector: "edge.scrubbing", style: { label: "" } },
  ];
}

/** Cytoscape canvas for the Power Graph (Architecture Decision 4). Reads everything from usePowerExplorerStore. */
export function PowerExplorerGraph() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const { theme: themeSetting } = useTheme();
  const { nodes, edges, rootId, focusedNodeId, activeDate, tenureCache, baseNodeIds, expansions, expandingNodeIds, collapse, scrubDate, scrubLite, unverifiedDate, corrected, centreSeq, profile, citation } = usePowerExplorerStore();
  const panelOpen = !!(profile || citation);
  // The base graph of the last full layout; any other change is an incremental update (expand/collapse).
  const layoutBaseRef = useRef<string[] | null>(null);
  // The node the camera is on (set by a full layout or a traverse).
  const centredRef = useRef<string | null>(null);
  const [cyReady, setCyReady] = useState<cytoscape.Core | null>(null);
  const theme = canvasTheme(themeSetting);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  // Whether nodes are currently tap-disabled; null = unknown (forces the next zoom event to apply it).
  const belowRef = useRef<boolean | null>(null);

  // The camera follows focus, whatever changed it (canvas tap, companion list, later Search), Story 1.7 Decision 2.
  // Reads the store, not render values, so it also works from the async data effect once the node has arrived.
  const followFocus = (cy: cytoscape.Core) => {
    const { focusedNodeId: fid, baseNodeIds: base } = usePowerExplorerStore.getState();
    if (!fid || fid === centredRef.current || layoutBaseRef.current !== base) return; // a new base graph: its layout centres
    const node = cy.$id(fid);
    if (node.empty()) return; // not drawn yet: the data effect calls this again when it adds elements
    centredRef.current = fid;
    traverse(cy, node);
  };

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
        // Tap rule (1.5 AC 9): a non-Focused node becomes the focus (the camera follows, see below); the Focused node
        // opens the profile sheet (Story 2.1).
        cy.on("tap", "node", (evt) => {
          const node = evt.target as cytoscape.NodeSingular;
          const store = usePowerExplorerStore.getState();
          if (node.id() === store.focusedNodeId) {
            // Re-expand after its × (Kush, 2026-12-15); with connections loaded this opens the profile sheet.
            const collapsed = node.id() !== store.rootId && !store.expansions[node.id()] && !store.expandingNodeIds.includes(node.id());
            if (collapsed) void store.expandNode(node.id());
            else {
              const data = store.nodes.find((n) => n.id === node.id());
              if (data) store.openProfile(profileTarget(data));
            }
            return;
          }
          void store.focusNode(node.id());
        });
        // Hover preview (Story 4.3): decoration only, never a store write (AC 5, 6).
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
          cy.on("mouseover", "node", (evt) => {
            (evt.target as cytoscape.NodeSingular).addClass("hovered");
            cy!.container()!.style.cursor = "pointer";
          });
          const clear = () => { cy!.nodes(".hovered").removeClass("hovered"); cy!.container()!.style.cursor = ""; };
          cy.on("mouseout", "node", clear);
          // No node mouseout when the pointer leaves onto a DOM overlay (side panel, ×) or the node is removed under it.
          cy.container()!.addEventListener("mouseleave", clear);
          cy.on("remove", "node.hovered", clear);
        }
        cyRef.current = cy;
        cy.style(stylesheet(theme));
        setCyReady(cy);
      }
      // Every loadGraph (new date, or a Retry with the same root) gets a full layout and refocus.
      if (layoutBaseRef.current === baseNodeIds && cy.nodes().nonempty()) {
        const want = new Set(elements.map((e) => e.data.id as string));
        cy.batch(() => {
          cy!.elements().filter((el) => !want.has(el.id())).remove();
          for (const id of Array.from(lastFull.current.keys())) if (!want.has(id)) lastFull.current.delete(id);
          const fresh = elements.filter((e) => cy!.$id(e.data.id as string).empty());
          placeAround(cy!, cy!.add(fresh).nodes());
        });
        applyClasses(cy);
        if (clientDate()) patchScrub(cy);
        belowRef.current = null;
        cy.emit("zoom");
        followFocus(cy);
        return;
      }
      layoutBaseRef.current = baseNodeIds;
      cy.elements().remove();
      lastFull.current.clear();
      cy.add(elements);
      if (clientDate()) patchScrub(cy);
      const roots = rootId && cy.$id(rootId).nonempty() ? [rootId] : undefined;
      cy.layout({ name: "breadthfirst", roots, directed: false, spacingFactor: 1.15, avoidOverlap: true, animate: false } as cytoscape.LayoutOptions).run();
      cy.fit(undefined, mdUp() ? 64 : 32); // more breathing room from md (Story 4.3)
      if (cy.zoom() < MIN_READABLE_ZOOM) cy.zoom(MIN_READABLE_ZOOM);
      // The focus now, not at render: it may have moved while cytoscape was loading.
      const fid = usePowerExplorerStore.getState().focusedNodeId;
      const focus = fid ? cy.$id(fid) : cy.collection();
      cy.stop(true); // a traverse started before this layout no longer applies
      if (focus.nonempty()) cy.pan(panTo(cy, focus as cytoscape.NodeSingular, cy.zoom()));
      else {
        // No focus to centre: the graph's centre, still clear of an open side panel.
        const bb = cy.elements().boundingBox();
        cy.pan(centredPan({ x: bb.x1 + bb.w / 2, y: bb.y1 + bb.h / 2 }, cy.zoom(), cy.width(), cy.height(), currentInset()));
      }
      centredRef.current = focus.nonempty() ? fid : null;
      belowRef.current = null; // new elements: re-apply the tap state
      cy.emit("zoom");
      usePowerExplorerStore.setState({ graphReady: true }); // the scrubber waits for the first drawn layout (Story 3.5, AC 7)
    });
    return () => { cancelled = true; };
    // focusedNodeId is applied by the effect below without a relayout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, rootId, activeDate, tenureCache, baseNodeIds]);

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

  // Focus changes move the camera (see followFocus); a new base graph is centred by its full layout instead.
  // A search choice (centreSeq) recentres even on the node already centred (Story 4.2 review).
  const lastCentreSeq = useRef(centreSeq);
  useEffect(() => {
    if (lastCentreSeq.current !== centreSeq) {
      lastCentreSeq.current = centreSeq;
      centredRef.current = null;
    }
    if (cyRef.current) followFocus(cyRef.current); // followFocus reads the store and refs only
  }, [focusedNodeId, baseNodeIds, centreSeq]);

  // Story 4.3: a side panel opening at md recentres the focus clear of it; closing leaves the camera alone (AC 2). While
  // one is open, crossing 768 px (resize, rotation) turns the sheet into the panel or back: recentre then too. Camera
  // only: the layout switch itself is CSS (AC 9).
  useEffect(() => {
    if (!panelOpen) return;
    const recentre = () => {
      if (!cyRef.current) return;
      cyRef.current.resize(); // on a breakpoint change the canvas has a new size cytoscape has not read yet
      centredRef.current = null;
      followFocus(cyRef.current);
    };
    if (mdUp()) recentre();
    const q = window.matchMedia("(min-width: 768px)");
    q.addEventListener("change", recentre);
    return () => q.removeEventListener("change", recentre);
  }, [panelOpen]);

  // Refocus or expand state change: recompute the depth layers and the loading halo only.
  useEffect(() => {
    if (cyRef.current) applyClasses(cyRef.current);
  }, [focusedNodeId, nodes, edges, expandingNodeIds]);

  // Time Travel (Story 3.3): patch each node's data and state in place at the scrub date, no relayout. While lite,
  // only nodes whose holder, state or party slot changed are touched; at a pause or the end, every card is redrawn.
  // The data effect calls this too, so a redraw during a scrub (an expand, a load landing mid-drag) keeps the scrub date.
  // Full draws run the time-rewind motion (Story 3.4): cards reappear and changed occupants cross-fade; nothing moves.
  const liteRef = useRef(false);
  // State and opacity of each node at its last full draw: a state change found at the next settle fades from there.
  const lastFull = useRef(new Map<string, { state: string; opacity: number }>());
  const [rewind] = useState(() =>
    createRewind((n) => { lastFull.current.set(n.id(), { state: n.data("state"), opacity: n.numericStyle("opacity") }); }),
  );
  const patchScrub = (cy: cytoscape.Core) => {
    if (cy.nodes().empty()) return;
    const s = usePowerExplorerStore.getState();
    // A date the server has not confirmed (a scrub, or a failed verify, Story 3.5) is drawn from the client.
    const { date, client: unconfirmed } = canvasDate(s);
    const list = unconfirmed ? resolveGraphAt(s.nodes, s.tenureCache, date) : s.nodes;
    const graph = { nodes: list, edges: s.edges, rootId: s.rootId, resolvedDate: date, tenures: s.tenureCache };
    const starting = !liteRef.current && s.scrubLite;
    const settling = liteRef.current && !s.scrubLite;
    liteRef.current = s.scrubLite;
    const motion = !s.scrubLite && !reducedMotion();
    const swaps: [cytoscape.NodeSingular, () => void][] = [];
    const drawn: cytoscape.NodeSingular[] = [];
    cy.batch(() => {
      if (starting) cy.nodes().forEach((n) => rewind.settle(n)); // lite draws stay cheap: no fade runs under them
      for (const el of toElements(graph, date, themeRef.current, s.focusedNodeId)) {
        if (el.group !== "nodes") continue;
        const n = cy.$id(el.data.id);
        if (n.empty()) continue;
        const changed = occupantChanged(n.data(), el.data);
        if (s.scrubLite && !changed) continue;
        const apply = () => { n.data(el.data); n.removeClass(STATES).addClass(el.data.state); };
        if (changed && !s.scrubLite && !settling) swaps.push([n, apply]);
        else {
          if (rewind.pending(n)) rewind.settle(n); // drop a swap still fading out to older data
          apply();
          if (!s.scrubLite) drawn.push(n);
        }
      }
      cy.elements().toggleClass("scrubbing", s.scrubLite);
      cy.nodes().toggleClass("unverified", unconfirmed);
    });
    // After the batch, so styles read below are current.
    for (const n of drawn) {
      const prev = lastFull.current.get(n.id());
      if (settling) {
        rewind.reveal(n, prev && prev.state !== n.data("state") ? prev.opacity : null, motion);
      } else if (!n.animated()) {
        // Unchanged: a fade still running (a reveal at release) finishes on its own and records itself.
        lastFull.current.set(n.id(), { state: n.data("state"), opacity: n.numericStyle("opacity") });
      }
    }
    for (const [n, apply] of swaps) rewind.swap(n, apply, motion);
  };

  useEffect(() => {
    if (cyRef.current) patchScrub(cyRef.current); // reads the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrubDate, scrubLite, unverifiedDate]);

  // The server corrected these cards at release (Story 3.5, AC 3): highlight them once their swap has faded in.
  // Ids are looked up when the timer fires (a relayout meanwhile replaces the elements). `queue: false`: the swap's own
  // fades are still queued on these nodes, and stop() would cut them too, so an older flash is outrun by a generation
  // token instead. Every node ever lit loses its bypass at the end, or later flashes and the expanding halo would not
  // show. A remount does not replay the last release: only a seq newer than the one seen at mount flashes.
  const flashTimer = useRef<ReturnType<typeof setTimeout>[]>([]);
  const seenFlash = useRef(usePowerExplorerStore.getState().corrected?.seq ?? 0);
  const litIds = useRef(new Set<string>());
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !corrected || corrected.seq <= seenFlash.current) return;
    const gen = (seenFlash.current = corrected.seq);
    flashTimer.current.forEach(clearTimeout);
    cy.nodes(".corrected").removeClass("corrected");
    const clearAll = () => {
      cy.nodes().filter((n) => litIds.current.has(n.id())).removeClass("corrected").removeStyle("underlay-opacity");
      litIds.current.clear();
    };
    if (!corrected.ids.length) { clearAll(); return; }
    const ids = new Set(corrected.ids);
    const still = reducedMotion();
    const peak = 0.45, up = 150, down = FLASH_MS - up;
    const start = still ? 0 : REWIND_MS;
    flashTimer.current = [
      setTimeout(() => {
        const lit = cy.nodes().filter((n) => ids.has(n.id())).addClass("corrected");
        lit.forEach((n) => { litIds.current.add(n.id()); });
        if (still) return; // a static highlight, removed below
        lit.forEach((n) => {
          n.style("underlay-opacity", 0);
          n.animate({ style: { "underlay-opacity": peak } } as cytoscape.AnimationOptions, {
            duration: up, queue: false,
            complete: () => {
              if (seenFlash.current !== gen) return; // a newer flash owns this node now
              n.animate({ style: { "underlay-opacity": 0 } } as cytoscape.AnimationOptions, { duration: down, easing: "ease-in-cubic", queue: false });
            },
          });
        });
      }, start),
      // After the last tween of this flash (and of any older one it replaced) has ended.
      setTimeout(clearAll, start + FLASH_MS + 50),
    ];
  }, [corrected]);

  useEffect(() => () => {
    flashTimer.current.forEach(clearTimeout);
    cyRef.current?.destroy(); cyRef.current = null; setCyReady(null);
    usePowerExplorerStore.setState({ graphReady: false }); // the store is global: a remount waits for its own first layout
  }, []);

  const labels = new Map(nodes.map((n) => [n.id, n.label]));
  return (
    <div className="relative h-full min-h-[260px] w-full overflow-hidden">
      <div
        ref={containerRef}
        role="img"
        data-sheet-return
        tabIndex={-1}
        aria-label="Power graph of India's national government, centred on the Prime Minister"
        className="h-full min-h-[260px] w-full touch-none"
        style={{ backgroundColor: CANVAS[theme] }}
      />
      {/* Tab order after the canvas: the connections list, then the overlays (Story 1.7 AC 6). */}
      <AccessibilityCompanionList />
      {/* Overlays track node positions every frame: hidden while scrubbing (decision-3-1). */}
      {cyReady && !scrubDate && <CitationTargets cy={cyReady} />}
      {cyReady && !scrubDate && (
        <CollapseButtons
          cy={cyReady}
          items={Object.entries(expansions).filter(([, e]) => e.nodeIds.length > 0).map(([id]) => ({ id, label: labels.get(id) ?? id }))}
          onCollapse={collapse}
        />
      )}
    </div>
  );
}
