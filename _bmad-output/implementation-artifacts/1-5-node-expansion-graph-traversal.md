---
baseline_commit: 3e2ebf6
---

# Story 1.5: Node Expansion & Graph Traversal

Status: review

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 1 (Story 1.5), architecture §5.3, §6.3, §6.5, DESIGN.md Elevation & Depth, EXPERIENCE.md, and the Story 1.4 code and review. -->

## Story

As a user,
I want to tap any Node to expand its connections and navigate through the graph,
so that I can explore the full power structure without losing context.

**Implements:** FR-2, UX-DR14

## Acceptance Criteria

1. Tapping a non-focused Node triggers `graph-traverse` motion: camera pans/zooms to center on the tapped Node (~400ms animation).
2. The tapped Node becomes Focused; depth-of-field layers recalculate.
3. If the Node's direct connections are not yet loaded, `GET /api/graph/expand?nodeId=<id>&date=<activeDate>` is called. New nodes/edges merge into the store (no duplicates).
4. Expanding reveals all direct Edges labeled with relationship type (superior, subordinate, peer).
5. A "collapse" affordance (×) on expanded neighborhoods removes the expanded nodes (except those that were part of the prior subgraph) without full reload.
6. `graph-traverse` animation respects `prefers-reduced-motion` — collapses to instant cut.
7. During expansion fetch, a subtle loading indicator shows on the tapped Node (not a full-screen blocker).
8. Double-tapping does not trigger double expansion — debounced.
9. Tap rule: tapping a non-Focused Node traverses to it (this story); tapping the already-Focused Node opens its profile sheet (Story 2.1). Traversal never opens the sheet.

## Tasks / Subtasks

- [x] Task 1: Pure merge/collapse logic (AC 3, 5)
  - [x] 1.1 In `frontend/src/components/power-explorer/graph-model.ts` (pure, no Cytoscape/React): `mergeNeighborhood(current, added)` → `{ nodes, edges, newNodeIds, newEdgeIds }`. Dedupe by `id`; an id already present keeps its current object (same date, same data).
  - [x] 1.2 `collapseNeighborhood(state, nodeId)` → the node and edge ids to remove: the nodes that expansion added, minus (a) nodes of the base graph (the last `loadGraph` result), (b) nodes still added by another active expansion, (c) the Focused node. Remove the edges that expansion added, plus any edge whose endpoint is removed. Never remove the expanded node itself.
  - [x] 1.3 Tests in `__tests__/graph-model.test.ts`: merge adds only new ids; merge keeps existing objects; collapse spares base nodes, nodes shared with another expansion, and the Focused node; collapse drops dangling edges; collapsing twice is a no-op.
- [x] Task 2: Store (AC 2, 3, 5, 7, 8)
  - [x] 2.1 Add to `usePowerExplorerStore` (`frontend/src/store/powerExplorerStore.ts`): `baseNodeIds: string[]` (set by `loadGraph`), `expansions: Record<string, { nodeIds: string[]; edgeIds: string[] }>` (what each expansion added), `expandingNodeId: string | null`, `expandError: string | null`.
  - [x] 2.2 `focusNode(id)`: sets `focusedNodeId`; then, if `id` has no entry in `expansions` and is not the root of the base graph, calls `expandNode(id)`.
  - [x] 2.3 `expandNode(id)`: no-op if `expandingNodeId === id` or `expansions[id]` exists (AC 8). Sets `expandingNodeId`, calls `apiFetch<{ data: { nodes; edges } }>(\`/api/graph/expand?nodeId=${encodeURIComponent(id)}&date=${activeDate}\`)`, merges with `mergeNeighborhood`, records `expansions[id]` (even when nothing new arrived, so it isn't fetched again), clears `expandingNodeId`. On failure: clear `expandingNodeId`, set `expandError: "Could not load connections."`, record nothing (a later tap retries). Drop the result if the graph was reloaded meanwhile (reuse the `loadSeq` guard: capture it before the fetch, compare after).
  - [x] 2.4 `collapse(id)`: apply `collapseNeighborhood`, delete `expansions[id]`.
  - [x] 2.5 `loadGraph()` resets `expansions`, `expandingNodeId`, `expandError` and sets `baseNodeIds` on success.
  - [x] 2.6 Store tests (mock `apiFetch` as in Story 1.4): focus + expand merges and records; second tap on the same node does not refetch; tap while expanding does not refetch; 404/500 sets `expandError`, no record, retry works; collapse removes only added nodes; a `loadGraph` during an expand drops the expand result; root focus never fetches.
- [x] Task 3: Incremental graph updates (AC 1, 2, 5) — the Story 1.4 rebuild effect relayouts everything; expansion must not.
  - [x] 3.1 In `PowerExplorerGraph.tsx`, split the data effect: a **full rebuild** (remove all, add, breadthfirst, fit, centre) only when `rootId`/`activeDate` change or on the first build; otherwise **diff** `cy` against the store: remove elements whose id is gone, add new ones.
  - [x] 3.2 Place new nodes around the expanded node without moving existing ones: run a layout on `newNodes.union(expandedNode)` only, e.g. `concentric` with the expanded node in the centre (or `breadthfirst` with `roots: [expandedId]`) and a `boundingBox` around the expanded node's current position. Existing node positions are never changed by an expansion or a collapse.
  - [x] 3.3 Re-apply depth classes after every diff (new nodes need them) and reset `belowRef` so new nodes get the tap state.
- [x] Task 4: Tap handling and graph-traverse (AC 1, 2, 6, 8, 9)
  - [x] 4.1 `cy.on("tap", "node", …)`: if the node is the Focused one → do nothing in this story (Story 2.1 opens the profile sheet here; leave a one-line comment naming it, no stub component). Otherwise `focusNode(id)` and run graph-traverse. Tap-disabled nodes (`events: "no"`, Story 1.4) never fire.
  - [x] 4.2 graph-traverse: `cy.animate({ center: { eles: node }, zoom: Math.max(cy.zoom(), MIN_READABLE_ZOOM) }, { duration: 400, easing: "ease-in-out-cubic" })`. Stop a running animation first (`cy.stop()`), so rapid taps don't queue. With `window.matchMedia("(prefers-reduced-motion: reduce)").matches` use `cy.center(node)` (and the zoom) with no animation. Read the media query at tap time, not once at mount.
  - [x] 4.3 When new nodes arrive after the camera has moved, don't animate again; the camera stays on the Focused node.
- [x] Task 5: Loading indicator and collapse affordance (AC 5, 7)
  - [x] 5.1 Loading: the node whose id is `expandingNodeId` gets class `expanding`; style it on canvas, e.g. `underlay-color` chakra-400, `underlay-opacity` ~0.25, `underlay-padding` 6. No full-screen blocker, the graph stays interactive. Remove the class when the fetch ends.
  - [x] 5.2 Collapse (×): a DOM `<button>` per entry in `expansions` that added at least one node, absolutely positioned over the canvas at the expanded node's top-right corner (`node.renderedBoundingBox()`), repositioned on Cytoscape `viewport` and `position` events. 44×44px hit area, `aria-label="Collapse connections of <label>"`, visible focus ring. Clicking calls `collapse(id)`. Hide it while the node is off-screen.
  - [x] 5.3 `expandError`: reuse the Story 1.4 banner pattern (`role="alert"`, top of the canvas) with the text "Could not load connections." and a Retry (44px) that calls `expandNode` for the focused node; dismiss on the next successful expand or focus change.
- [x] Task 6: Verify
  - [x] 6.1 `npm test -w backend`, `npm test -w frontend`, `npm run typecheck`, `npm run check:boundaries -w frontend`, `npm run build -w frontend` (no DB/Redis env). No backend changes are expected; if one is needed, it gets its own tests.
  - [x] 6.2 Local run with a fixture Neo4j (Dev Notes, Local check). In headless Chromium: tap a connected node → camera moves and refocuses, `/api/graph/expand` called once, new nodes appear around it, existing nodes don't move; double tap → one request; × removes only the added nodes; reduced motion (`page.emulateMedia({ reducedMotion: "reduce" })`) → instant centre; forced 500 on expand → "Could not load connections." + Retry; tap the Focused node → nothing happens.

## Dev Notes

### What already exists (reuse, don't rebuild)

- **Expand API (Story 1.3):** `GET /api/graph/expand?nodeId=<id>&date=YYYY-MM-DD` → `{ data: { nodes, edges } }`, the one-hop neighbourhood of an Institution or Office, nodes resolved at `date`, the expanded node itself included. 404 `{ error: "Not found" }` for an unknown id; invalid date → 400. It returns **no tenures** (1.3 deferral, handled in Epic 3), so don't merge into `tenureCache`. Edges only between returned nodes (`SUBGRAPH_EDGES_CYPHER` filters by ids), so no dangling edges from the API.
- **Contract:** `GraphNodeData` / `GraphEdgeData` (`shared/src/types/power-explorer.ts`). Edge `type` is `appoints | reports_to | part_of | supervises` with a human `label`; AC 4's "superior/subordinate/peer" is read from edge direction, and the existing edge style already draws the label and arrow (Story 1.4). No new edge fields.
- **Store (Story 1.4):** `usePowerExplorerStore` with `nodes`, `edges`, `rootId`, `focusedNodeId`, `activeDate`, `tenureCache`, `isLoading`, `error`, `loadGraph()`; module-level `loadSeq` drops stale responses; `loadGraph` keeps `error` during a retry. `apiFetch` from `@/lib/api/client`.
- **Graph component (Story 1.4):** `PowerExplorerGraph.tsx` creates Cytoscape once (dynamic import), `themeRef` (theme flips restyle without relayout), `belowRef` (tap-disabled toggles only on crossing; reset to `null` after element changes), `MIN_READABLE_ZOOM = 0.85`, a separate effect re-applying depth classes on focus change, `cy.center(undefined)` when there is no focus.
- **Pure helpers:** `depthLayers`, `toElements`, `tapThresholdZoom`, `canvasTheme` in `graph-model.ts`; style pieces in `nodes/card.ts`.

### Tap rule (AC 9) and Story 2.1

Tap non-Focused → traverse + expand. Tap Focused → profile sheet, which Story 2.1 builds. In this story the Focused tap is a no-op with one comment pointing at 2.1. Don't add a placeholder sheet. Traversal never opens anything.

### Collapse semantics (AC 5)

"Prior subgraph" = the base graph from the last `loadGraph` (`baseNodeIds`). An expansion records exactly the ids it added. Collapse removes those, except base nodes, nodes another active expansion also added, and the Focused node (collapsing must not delete what the camera is on; if the Focused node would be removed, keep it). Expansions don't nest specially: each × collapses only its own additions. After collapse, the depth classes are recomputed from the remaining edges.

### Layout rule

The breadthfirst layout from Story 1.4 runs only on a full load. Expansions place new nodes locally (Task 3.2) and never move existing ones: moving structure under the user breaks "expand without losing your place" (FR-2). Collapse only removes elements.

### Motion (UX-DR14, DESIGN.md Elevation & Depth)

- One camera move, ~400ms, ease-in-out. No parallax layers, so the ±15% layer-speed rule holds trivially.
- `prefers-reduced-motion`: instant `center`, same end state (AC 6). Depth-of-field dimming is static and stays.
- `cy.stop()` before each traverse, so a second tap mid-animation retargets instead of queueing.

### Debounce (AC 8)

The store is the guard: `expandNode` returns early when the node is already expanding or already recorded. Cytoscape emits `tap` per tap; a double tap on a non-Focused node focuses it on the first tap, and the second tap hits the now-Focused node, which is a no-op (AC 9). No timer-based debounce needed.

### Error states

- Expand 404 (node vanished after a data update) or 500: focus still moves (the node is on screen), `expandError` shows the banner, nothing is recorded, so Retry or a later tap fetches again.
- `loadGraph` failure behaviour from Story 1.4 is unchanged.

### Guardrails

- Neutrality: placement and order of new nodes come from the structure and the layout algorithm, never from party, popularity or salience (Architecture §5.5). No `featured`/`weight` fields.
- Frontend boundaries: no server packages, no backend imports (`check:boundaries`).
- Components stay under `frontend/src/components/power-explorer/` (`useGraphExpansion.ts` is named in Architecture §5.6; put the tap/traverse wiring in a `hooks/useGraphExpansion.ts` if `PowerExplorerGraph.tsx` gets long, otherwise keep it in the component).
- Named exports, `@/` aliases.
- No new dependencies (Cytoscape `animate`, `concentric`/`breadthfirst` layouts and `underlay-*` styles are built in).

### Local check (from Story 1.4)

- `docker run -d --name lt-neo4j -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/testpassword neo4j:5`, seed fixture Cypher into the container only (Institutions `pm`, `president`, `council-of-ministers`, `cabinet-secretary`; Positions `PART_OF` them; a couple of `HOLDS_POSITION` tenures). Add one Institution two hops from the PM so an expand actually brings new nodes (depth-2 base graph covers one hop beyond the root's neighbours).
- Backend without Postgres/Redis: a scratch script `buildApp({ rateLimit: "memory" })` + `listen(4000)` run with `npx tsx --tsconfig backend/tsconfig.json` (no top-level await). Frontend: `BACKEND_URL=http://127.0.0.1:4000 npx next dev`.
- Headless Chromium from `~/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome` with Playwright installed in the scratchpad. Scope `getByRole("alert")` with `filter({ hasText })` (Next has its own route-announcer alert).
- Remove the container and stop the servers afterwards. Never commit fixture data.

### Previous story intelligence (1.4)

- Cytoscape multi-image properties need per-layer arrays; a single value only reaches layer 0.
- Don't put `theme` in effects that relayout; theme flips go through `themeRef` + restyle.
- Reset `belowRef` after adding elements, or new nodes miss `tap-disabled`.
- `next dev` + ThemeProvider: a stored `light` reads back as `system` (strict-mode double effect, pre-existing). Use the header toggle in browser checks.
- One full parallel test run crashed vitest natively (exit 134) while dev servers ran; rerun alone.
- vitest: `vi.hoisted` for mock factories; silence expected `console.error` with `vi.spyOn`.

### Deferred items that touch this story

- `loadGraph` resets focus to the root (Story 3.4 Focused-anchor rule). Expansions are also reset on reload by Task 2.5; that's consistent.
- Expand returns no tenures, so expanded Offices can't Time-Travel yet (Epic 3).

### Project Structure Notes

- Modified: `frontend/src/components/power-explorer/{graph-model.ts,PowerExplorerGraph.tsx,PowerExplorer.tsx}`, `frontend/src/store/powerExplorerStore.ts`, their tests. Possibly new: `frontend/src/components/power-explorer/CollapseButtons.tsx`, `hooks/useGraphExpansion.ts`.
- No backend, shared or route changes expected.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.5, #Story 2.1 AC 1]
- [Source: _bmad-output/planning-artifacts/architecture.md#5.3 expand, #6.3 Component Boundary, #6.5 Data Flow: Node Expansion]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#Elevation & Depth]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Component Patterns, #State Patterns, #Accessibility Floor]
- [Source: _bmad-output/implementation-artifacts/1-4-power-explorer-graph-renderer.md#Review Findings, #Debug Log References]
- [Source: _bmad-output/project-context.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Browser check (fixture Neo4j with a 3-hop chain Cabinet Secretary → CBDT → two Income Tax zones, data only in the container; headless Chromium 1280×900): tap CBDT → 1 request `nodeId=inst-cbdt&date=2026-12-15` for a double tap, CBDT focused and centred, 2 nodes added, 0 existing nodes moved; tap on the focused node → no request; × removes exactly the 2 added nodes and disappears; animated traverse: offset -503 px → -441 at 120 ms → 0 at 720 ms; reduced motion: 0 at 120 ms; forced 500 on expand → "Could not load connections." banner, focus moved anyway, Retry loads the nodes. No page errors. The Cytoscape instance was read from `container._cyreg` (no test hook in app code).
- First placement (a plain ring around the expanded node) put a new node on top of an existing card; replaced with nearest-free-slot placement (below first).

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Merge/collapse are pure functions in `graph-model.ts`. Collapse also keeps any node that has its own active expansion (so collapsing a parent never orphans a child's ×) besides base nodes, nodes another expansion added, the focus and the expanded node.
- Store: `focusNode`, `expandNode`, `collapse`, `baseNodeIds`, `expansions`, `expandingNodeId`, `expandError`. The debounce is a per-node in-flight set (several nodes can expand at once); `loadGraph` clears it and the `loadSeq` guard drops expand results from before a reload. The halo only clears if it still points at the finished node.
- Graph: a full breadthfirst layout runs only for a new `rootId|activeDate`; otherwise elements are diffed in place. New nodes take the nearest free slot on growing rings around the expanded node (Task 3.2 named concentric/breadthfirst "e.g."; a layout run on a sub-collection would move the anchor, and the slot search also avoids overlapping existing cards).
- Tap handler reads the store with `getState()`, so it is registered once. graph-traverse: `cy.stop(true)` then `animate` 400 ms ease-in-out-cubic, or an instant zoom+centre when `prefers-reduced-motion` matches at tap time.
- Expand error banner: Retry clears the error at once (expandNode resets it), so the progress shows as the node halo rather than "Retrying…".
- No backend, shared or route changes.

### File List

- frontend/src/components/power-explorer/graph-model.ts (modified: mergeNeighborhood, collapseNeighborhood, Expansions)
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx (modified: incremental updates, placement, tap traverse, expanding halo, collapse buttons)
- frontend/src/components/power-explorer/CollapseButtons.tsx (new)
- frontend/src/components/power-explorer/PowerExplorer.tsx (modified: expand error banner)
- frontend/src/store/powerExplorerStore.ts (modified: focusNode, expandNode, collapse)
- frontend/src/components/power-explorer/__tests__/graph-model.test.ts (modified)
- frontend/src/store/__tests__/powerExplorerStore.test.ts (modified)

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-15: Implemented (bmad-dev-story). Frontend 56 tests, backend 481 passed / 7 skipped, typecheck, boundaries and build green; browser check passed. Status → review.
