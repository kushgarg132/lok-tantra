# Story 1.4: Power Explorer Graph Renderer

Status: ready-for-dev

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 1 (Story 1.4), architecture Decisions 4 and 6, §5.2–§5.6, DESIGN.md and EXPERIENCE.md. Runs after Epic 6 (frontend on the API only). -->

## Story

As a user,
I want to open Power Explorer and see an interactive graph of India's national power structure centered on the PM,
so that I can visually understand who holds power and how offices relate.

**Implements:** FR-1, AR-4, AR-8, AR-10, UX-DR2, UX-DR3, UX-DR4, UX-DR5, UX-DR9, UX-DR12, UX-DR13, UX-DR19, UX-DR20

## Acceptance Criteria

1. `/power-explorer` route created. `/power-structure` redirects (308) to `/power-explorer`.
2. Page shell SSRs (meta tags, skeleton). Cytoscape.js renderer loads via `next/dynamic` with `ssr: false`.
3. `usePowerExplorerStore` (Zustand) created with: `nodes`, `edges`, `focusedNodeId`, `activeDate` (defaults to today), `tenureCache`, `isLoading`.
4. On mount, fetches `GET /api/graph/temporal?date=today&depth=2`, populates store, renders graph.
5. `GraphSkeleton` shimmer displayed during initial fetch (UX-DR12).
6. Person nodes render as circles with saffron register, headline name, party-tag chip (leading dot + abbreviation), Office label, provenance line.
7. Office nodes render as rounded squares with navy register, headline title, occupant inset or state glyph (occupied/vacant/not-established via `state-badge`), provenance line.
8. Edges render as directional lines with arrowhead and relationship-type label. Citation-bearing edges show a chakra-400 dot.
9. Depth-of-field: Focused node at full opacity/scale, Connected nodes at ~85% opacity, Field nodes dimmed with light blur.
10. Dark mode (navy.900 background) is default. Light mode via class-strategy toggle.
11. All nodes enforce 44px minimum tap target. Below-threshold nodes at current zoom are tap-disabled.
12. Graph is pannable and zoomable with touch gestures and mouse wheel.
13. Initial render centers on PM Office node as Focused.
14. `PowerHierarchyExplorer` component and its imports are removed.
15. If the initial fetch fails: the last successfully loaded graph (if any, from the store) stays on screen with an inline notice "Could not load the latest graph." and a retry button; with no prior graph, the skeleton is replaced by the same notice and retry.

## Tasks / Subtasks

- [ ] Task 1: Root id in the temporal response (AC 13)
  - [ ] 1.1 Add `rootId: string | null` to `TemporalGraph` in `shared/src/types/power-explorer.ts`: the id of the start node (the `pm` Institution) for `/graph/temporal`, null when the graph is empty.
  - [ ] 1.2 Set it in `GraphService.getTemporalSubgraph` / `buildTemporalGraph` (`backend/src/lib/services/temporal-graph.ts`, `graph.service.ts`). `subgraphNodesCypher` already pins `start`; return `start.id` with the rows, or look it up from the first query. `expandNode` keeps returning `{ nodes, edges }` only (the route strips the rest).
  - [ ] 1.3 Update `backend/src/routes/__tests__/` and `backend/src/lib/services/__tests__/` cases that build `TemporalGraph` objects; add one asserting `rootId`.
- [ ] Task 2: Frontend test harness + pure graph logic (AC 3, 6–9, 11, 13)
  - [ ] 2.1 `frontend/vitest.config.ts` mirroring `backend/vitest.config.ts` (aliases: `@/types/`, `@/data/` → `../shared/src/...`, `@/` → `./src`; `environment: "node"`). Closes the 6.1 deferral "frontend has no vitest config".
  - [ ] 2.2 `frontend/src/components/power-explorer/graph-model.ts` (pure, no Cytoscape/React import): `assignPartySlots(nodes)` (alphabetical by `partyAbbreviation`, slots 1–6, 0 = overflow, once per load), `depthLayers(focusedId, edges)` → `Map<id, "focused" | "connected" | "field">`, `toElements(graph, slots)` → Cytoscape element definitions (data = the `GraphNodeData`/`GraphEdgeData` object unchanged, plus `partyTagSlot`), `tapThresholdZoom(nodeW, nodeH)` = `44 / min(w, h)`.
  - [ ] 2.3 Tests in `frontend/src/components/power-explorer/__tests__/graph-model.test.ts`: slot order is alphabetical and independent of input order; 7th party → 0; depth layers for root, neighbour, rest; edges mapped 1:1; nodes with identical shape whatever the party.
- [ ] Task 3: Store (AC 3, 4, 15)
  - [ ] 3.1 `frontend/src/store/powerExplorerStore.ts`: `usePowerExplorerStore` with `nodes`, `edges`, `rootId`, `focusedNodeId`, `activeDate` (today in Asia/Kolkata, `YYYY-MM-DD`), `tenureCache` (`TenureSummary[]`), `isLoading`, `error: string | null`, and `loadGraph()`.
  - [ ] 3.2 `loadGraph()` calls `apiFetch<{ data: TemporalGraph }>(\`/api/graph/temporal?date=${activeDate}&depth=2\`)` (`frontend/src/lib/api/client.ts`, the first real caller). On success: replace nodes/edges/tenureCache, `focusedNodeId = rootId`. On failure: keep the previous nodes/edges, set `error`.
  - [ ] 3.3 Store tests (node env, `apiFetch` mocked with `vi.mock`): success populates and focuses the root; failure after a success keeps the old graph and sets `error`; failure with no graph leaves it empty with `error`.
- [ ] Task 4: Renderer components (AC 2, 5–12)
  - [ ] 4.1 `GraphSkeleton.tsx`: shimmer placeholder nodes (Tailwind `animate-pulse`, navy.900 canvas), also used as the `next/dynamic` `loading` fallback.
  - [ ] 4.2 `nodes/OfficeNode.ts` and `nodes/PersonNode.ts`: Cytoscape style config per type (see Dev Notes, Node rendering). Institution nodes use the office shape in the chakra register.
  - [ ] 4.3 `PowerExplorerGraph.tsx` (`"use client"`, named export): creates Cytoscape once (dynamic `import("cytoscape")` as in `PoliticalRelationshipMap.tsx`, destroyed on unmount), `breadthfirst` layout rooted at `rootId`, `cy.center(root)` / fit around it, `userZoomingEnabled`/`userPanningEnabled` on, `minZoom`/`maxZoom` set. Applies depth classes from `depthLayers`. Re-styles on `useTheme().resolvedTheme` change. On `zoom`, toggles a `tap-disabled` class (`events: "no"`) when `cy.zoom() < tapThresholdZoom`.
  - [ ] 4.4 `PowerExplorer.tsx` (client wrapper): calls `loadGraph()` on mount, shows `GraphSkeleton` while loading with no graph, the AC 15 notice + retry button (44px, `role="alert"`), and the graph otherwise. Wraps the dynamic import with `ssr: false`.
- [ ] Task 5: Route, redirect, removal (AC 1, 2, 14)
  - [ ] 5.1 `frontend/src/app/power-explorer/page.tsx`: server component with `metadata`, page heading, and `<PowerExplorer />`. No data fetch on the server (the graph is client-fetched), so no `dynamic`/`revalidate` export is needed.
  - [ ] 5.2 `next.config.mjs` `redirects()`: `{ source: "/power-structure", destination: "/power-explorer", permanent: true }` (Next answers 308). Add `power-explorer` to the civic-page Cache-Control source regex (line 74) and drop `power-structure` from it.
  - [ ] 5.3 Update every link to `/power-structure`: `app/page.tsx:47`, `components/home/FeatureGrid.tsx:7`, `components/home/PowerPreview.tsx:131`, `components/layout/Footer.tsx:7`, `lib/constants.ts:12` (label "Power Explorer").
  - [ ] 5.4 Delete `frontend/src/app/power-structure/`, `frontend/src/components/power-structure/PowerHierarchyExplorer.tsx`, and the now-unused view: `backend/src/routes/views/power-structure.ts` (+ its registration in `views/index.ts`), `shared/src/types/views/power-structure.ts`, `backend/src/routes/__tests__/views-power-structure.test.ts`. Grep for leftovers.
- [ ] Task 6: Verify
  - [ ] 6.1 `npm test -w backend`, `npm test -w frontend`, `npm run typecheck` (both), `npm run check:boundaries -w frontend`, `npm run build -w frontend` (no DB/Redis env).
  - [ ] 6.2 Run backend + frontend locally against a seeded Neo4j (Dev Notes, Data reality) and open `/power-explorer` at a 375px mobile viewport and a desktop one, in dark and light: graph renders centered on the PM, pan/pinch/wheel work, stop the backend and retry shows the notice, `/power-structure` answers 308.

## Dev Notes

### What already exists (reuse, don't rebuild)

- **API is done (Story 1.3):** `GET /api/graph/temporal?date=YYYY-MM-DD&depth=1..3` → `{ data: { nodes, edges, resolvedDate, tenures } }` (`backend/src/routes/graph.ts`). Date defaults to today in Asia/Kolkata; invalid date → 400. `GET /api/graph/expand` exists for Story 1.5; don't use it here.
- **Contract:** `GraphNodeData`, `GraphEdgeData`, `TenureSummary`, `TemporalGraph` in `shared/src/types/power-explorer.ts`, imported as `@/types/power-explorer` from both apps. Every key is always present, `null` when not applicable (Story 1.3 AC 9). Feed these objects to Cytoscape as `data` directly: no adapter that reshapes them (Architecture §5.2).
- **Browser fetch:** `apiFetch` (`frontend/src/lib/api/client.ts`) with a relative `/api` path. Next rewrites it to the backend in dev; `vercel.json` in production. It has no callers yet (6.4 review deferral); this story is its first.
- **Cytoscape loading pattern:** `frontend/src/components/graph/PoliticalRelationshipMap.tsx` (dynamic `import("cytoscape")` inside `useEffect`, `destroyed` flag, `cy.destroy()` on unmount). Cytoscape 3.34 is installed and ships its own types (`node_modules/cytoscape/index.d.ts`); no `@types/cytoscape`, no new dependency.
- **Theme:** `useTheme()` from `components/providers/ThemeProvider.tsx` gives `resolvedTheme: "light" | "dark"`; the `dark` class sits on `<html>`. Palette in `frontend/tailwind.config.ts` (saffron, navy, chakra ramps).
- **Today's date helper:** the backend's `todayInIndia()` is in `backend/src/lib/services/temporal-graph.ts`, which the frontend can't import (boundaries). Write the same one-liner in the store: `new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())`.

### Node model: Office Nodes with the occupant inside (Story 1.3, decided by Kush 2026-12-07)

The API emits **no `type: "person"` nodes**. One Node per Office (`type: "office"`, id = positionId); when occupied, the occupant's `occupantName`, `photoUrl`, `partyAbbreviation` and `tenure*` fields sit on that Node. Institutions are `type: "institution"`.

So for AC 6 and AC 7:
- AC 7 is the main path: an Office card shows the title (headline), then the occupant inset (photo or vacancy glyph, `occupantName`, party-tag chip) or the state badge, then the provenance line.
- AC 6: keep a `person` style config (circle, saffron) so the contract's `person` type renders correctly if it ever arrives, but no data exercises it today. The person register appears in the occupant inset (the circular photo with a saffron ring).
- Institution Nodes: rounded square, chakra register (DESIGN.md `node-card-office` allows navy or chakra), no occupant inset; state comes from the existence window.

### Node rendering on canvas (Decision 4)

Cytoscape draws to `<canvas>`; there is no DOM inside a node. Use Cytoscape styles only, no HTML-label plugin:
- Card body: `shape: "round-rectangle"` (office/institution) or `"ellipse"` (person), fixed `width`/`height` (around 180×110), `background-color` per register and theme.
- Text: a multi-line `label` built from the node data (`text-wrap: "wrap"`, `text-max-width`, `text-valign: "center"`), `font-family` the display stack. Canvas text uses fonts already loaded by the page.
- Occupant photo: `background-image: data(photoUrl)` on occupied nodes only (selector `node[photoUrl]`), with `background-width`/`background-position-*` placing a small circle-cropped inset (`background-clip: "node"` won't crop to a circle inside a rectangle; use a separate approach if needed, see open question 2). Photos come from external https hosts: set `"background-image-crossorigin": "null"` so hosts without CORS still draw. CSP `img-src` already allows `https:`.
- Party-tag chip: the dot can't sit inside a text label. Draw it with a second background image: a tiny inline SVG data URI of a filled circle in `party-tag-{slot}`, positioned before the abbreviation line. The abbreviation stays in the label in normal ink (DESIGN.md: never the party hue as text or fill).
- State badge (shape + text, never colour alone): occupied = solid border, full opacity; vacant = `state-vacant` outline only, no fill, label line "Vacant"; not-established/discontinued = 20% opacity, `border-style: "dashed"`, label line "Not yet established" / "Discontinued".
- Provenance line: last label line, `Power Graph · <activeDate> · Source: <source>`. One label means one font; accept the display font for the whole card.
- Edges: `curve-style: "bezier"`, `target-arrow-shape: "triangle"`, `label: data(label)`, colour `edge-base` / `edge-base-dark`. Citation dot: edges with `citationArticle` get a mid-edge marker (`mid-target-arrow-shape: "circle"`, colour `#34d399`).

### Depth-of-field (AC 9)

- `depthLayers(focusedNodeId, edges)`: focused = the node; connected = nodes sharing an edge with it; field = the rest. Apply as classes `focused` / `connected` / `field`.
- Focused: opacity 1, scale 1. Connected: `opacity: 0.85`, about 0.95 of the size. Field: dimmed (around `opacity: 0.45`) and smaller text.
- Cytoscape has no per-node blur on canvas. Get the "light defocus" with opacity and lower text contrast; see open question 1 before adding anything heavier. Reduced-motion rules don't apply here: blur and dimming are static (DESIGN.md).

### Tap targets (AC 11)

Nodes have a fixed model size, so there's one threshold zoom: `tapThresholdZoom = 44 / min(width, height)`. On Cytoscape's `zoom` event, add the `tap-disabled` class (style `events: "no"`) to all nodes when `cy.zoom()` drops below it, and remove it above. Story 1.5 adds tap handling; this story only has to make sure disabled nodes ignore taps.

### Layout and centering (AC 12, 13)

- Layout: built-in `breadthfirst` with `roots: [rootId]`, `directed: false`, `spacingFactor` to fit the card size. Hierarchy comes from the structure, never from salience (Architecture §5.5). No layout plugin.
- AC 13: the API didn't return the PM node id. Task 1 adds `rootId`. The PM's start node is the Institution with slug `pm` ("Prime Minister", `backend/prisma/seed.ts:314`).
- After layout: `cy.zoom` to a readable level and `cy.center(cy.$id(rootId))`. No animation in this story (graph-traverse is Story 1.5).

### Error and loading (AC 5, 15)

- `isLoading && nodes.length === 0` → `GraphSkeleton`.
- `error && nodes.length === 0` → notice "Could not load the latest graph." + Retry, in place of the skeleton.
- `error && nodes.length > 0` → the graph stays, notice + Retry over it (top inline banner).
- Retry calls `loadGraph()` again. Don't cache failures.

### Data reality

No Position rows are seeded yet (Story 5.4 backfills them), so today the graph is **Institutions only**, with no occupants or photos, and the PM is an Institution node. That's expected; don't seed fake Positions or holders (neutrality, source-verifiability). The occupant inset, party chip and photo paths are covered by unit tests on `toElements`/styles with fixture nodes, and by fixture data in the local check if you want to look at them (don't commit fixture data to seeds).

Local run: `docker run -d -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/testpassword neo4j:5`, point `backend/.env` `NEO4J_URI` at it, `npx tsx backend/scripts/seed-neo4j.ts` (needs the Postgres seed), `npm run dev -w backend`, `npm run dev -w frontend`. Remove the container afterwards.

### Guardrails

- Neutrality (Architecture §5.5, DESIGN.md Do's/Don'ts): no field, size, colour or position decided by party, popularity or salience. Party slots are alphabetical by abbreviation, assigned once per load on the client (the server sends `partyTagSlot: null`, Story 1.3 review). Every node of a type uses the same template.
- Party colours only as the small dot, never fill or text. Hex values from DESIGN.md front matter (`party-tag-1..6`, overflow `#6b7280`).
- Frontend boundaries (Story 6.4): no server packages, no backend imports. `npm run check:boundaries -w frontend` must stay green.
- Components under `frontend/src/components/power-explorer/` only (Architecture §5.6). Named exports. `@/` aliases.
- Don't touch `/graph` page components (`components/graph/*`); they're a separate demo page.
- Dark is the canvas default: the graph container uses navy.900 in dark and navy.50 in light, following the site's class theme (AC 10 is met by following `resolvedTheme`; don't add a second toggle).

### Project Structure Notes

- New: `frontend/src/app/power-explorer/page.tsx`, `frontend/src/components/power-explorer/{PowerExplorer,PowerExplorerGraph,GraphSkeleton}.tsx`, `frontend/src/components/power-explorer/graph-model.ts`, `frontend/src/components/power-explorer/nodes/{OfficeNode,PersonNode}.ts`, `frontend/src/store/powerExplorerStore.ts`, `frontend/vitest.config.ts`, tests in `__tests__/`.
- Architecture §5.6 names `nodes/*.tsx`; they're style config, not components, so `.ts` is right.
- Modified: `shared/src/types/power-explorer.ts`, `backend/src/lib/services/{temporal-graph,graph.service}.ts` (+ tests), `frontend/next.config.mjs`, the five link sites, `backend/src/routes/views/index.ts`.
- Deleted: `frontend/src/app/power-structure/`, `frontend/src/components/power-structure/`, the power-structure view route, type and test.
- Architecture §6.1 says to modify `app/power-structure/page.tsx`; the epic AC (newer) moves the page to `/power-explorer` with a redirect. Follow the epic.

### Previous story intelligence (1.3, 6.4)

- vitest: `vi.mock` factories need `vi.hoisted`; use a block body in `beforeEach(() => { vi.clearAllMocks(); })`.
- 6.4: pages are `force-dynamic` only when they fetch on the server; this page doesn't. `next build` must not call the backend.
- 6.4 review: `next.config` rewrites only in dev or self-host; a Vercel build without `API_BASE_URL` fails on purpose.
- 1.3 deferrals still open: party is the current `BELONGS_TO`, not party at the date; expand returns no tenures. Neither blocks this story.

### Latest tech notes

- Cytoscape latest is 3.35.1 (2026-12-09); 3.34 is installed and sufficient. Don't upgrade in this story.
- Next 14.2: `redirects()` with `permanent: true` answers 308. `next/dynamic` with `ssr: false` must be called from a client component in the App Router (`PowerExplorer.tsx`), not from the server `page.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.4]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 4, #Decision 6, #5.2, #5.3, #5.5, #5.6, #6.3]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#Colors, #Shapes, #Elevation & Depth, #Components]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#State Patterns, #Accessibility Floor]
- [Source: _bmad-output/implementation-artifacts/1-3-temporal-graph-api.md#Node model, #Data reality check]
- [Source: _bmad-output/implementation-artifacts/6-4-frontend-on-api-only.md]
- [Source: _bmad-output/project-context.md]

### Open questions (answer before or during dev)

1. **Field blur (AC 9):** Cytoscape can't blur single nodes on canvas. Is dim + reduced label contrast acceptable as the "light blur", or should Field nodes render on a second, CSS-blurred Cytoscape layer (more code, double draw cost)?
2. **Occupant photo crop:** a round photo inside a rectangular card needs either a pre-cropped image or a second overlay node per occupied Office. Accept a square inset with rounded border for now?
3. **Provenance source text:** what goes after "Source:" for the graph view? Proposed: "Constitution of India; LokTantra records" until Story 5.4 brings per-holder sources.

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created

### File List

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
