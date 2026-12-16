---
stepsCompleted: [1, 2, 3]
inputDocuments:
  - "prds/prd-lok-tantra-2026-06-08/prd.md"
  - "architecture.md"
  - "ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md"
  - "ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md"
partII:
  name: coverage-expansion
  inputDocuments:
    - "prds/prd-lok-tantra-2026-12-16/prd.md"
    - "architecture.md (Part II)"
    - "../../docs/superpowers/specs/2026-12-15-ui-redesign-design.md"
  stepsCompleted: [1, 2, 3, 4]
  status: complete
  epicsWritten: [8, 9, 10, 11, 12, 13]
---

# lok-tantra - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for lok-tantra's Power Explorer feature, decomposing the requirements from the PRD, UX Design, and Architecture into implementable stories.

## Requirements Inventory

### Functional Requirements

FR-1: A user can open the Power Graph and see the current national-layer structure (President, PM, Union Cabinet & Ministers, central institutions, judiciary apex) centered on the Prime Minister's Office. Initial render completes and is interactive on mobile within the performance budget. Every visible Node displays its current occupant's name and photo (or a clear "vacant"/"unknown" state).

FR-2: A user can tap any Node to expand its directly connected Nodes (superior, subordinate, and peer relationships) without losing their place in the broader graph. Expanding reveals all direct Edges labeled with relationship type. User can collapse back without full reload.

FR-3: A user can see a Person's traced sequence of prior Tenures (Office + date range) in chronological order. Tapping a prior Tenure step navigates Time Travel to that period. Each step displays only Office, dates, and factual mechanism of transition — never narrative framing.

FR-4: A user can see a plain-language description of what an Office can do, sourced from and linked to its Constitutional Citation(s). Every Office displays at least one constitutional grounding or an explicit "convention, not codified" label.

FR-5: A user can see a Person's declared assets, criminal case records, and election history sourced from ADR/MyNeta. Accountability Data displays source and last-updated date. Missing data shown as explicit "not available" state, never silently omitted. Every Person's data renders through the same template regardless of media salience or party.

FR-6: A user can tap a Constitutional Citation attached to an Edge or Office and see a plain-language explanation without leaving the graph view. Opens as overlay preserving graph position. Links to full source text via existing `/constitution` explorer.

FR-7: A user can drag a continuous scrubber to any date from 1947 (or fallback start) to today and the Power Graph re-renders to reflect active Tenures. Each Office resolves to last-known-state. Three states: occupied, vacant, not-yet-established/discontinued. Year-only dates marked as approximate. Re-rendering completes within the interactivity budget.

FR-8: A user can search by Person name, Office title, or party and jump directly to that Node within the current graph view, respecting the selected Time Travel date. Paginated, debounced results.

FR-9: When a national-layer Office changes hands, the change is applied or queued for review within 24 hours, with source link and fetch date. Historical Tenures for mapped Offices are backfilled with a per-Office coverage report.

FR-10: Accountability Data, election results, bills, acts, and Constitution Bench judgments refresh from official sources on a fixed schedule. Each record shows source and last-updated date. A source that stops returning data raises an alert and leaves data untouched.

FR-11: An admin can review, approve, edit, reject, or undo any detected change. Changes failing a rule, unmatched records, and AI-written text are never shown before approval. Mass-change runs are held as a whole. Every review action is logged.

FR-12: A user can ask a plain-language question about Indian governance and get an answer card: a short answer (at most 25 words), one visual block (relation, article, timeline, stat or compare), a Why (at most 3 sentences), citations that each come from a retrieved source, a provenance line and exactly 3 follow-up questions. When no sourced answer exists, the user sees "no sourced answer" with the nearest pages instead. Unsourced or non-neutral text is never shown (redesign spec 2026-12-15).

FR-13: Every answered card has a permanent shareable URL (`/a/<slug>`) and a share image showing the question, the short answer and the provenance line.

FR-14: A user can select text anywhere in the app and tap "Explain this" to get an answer card for it.

### Non-Functional Requirements

NFR-1: Performance — initial graph load and re-render must be interactive on mobile within a budget TBD by performance spike (PRD Open Question #1). Pre-approved fallback: anchored-to-transitions scrubber if continuous scrub can't hit the budget.

NFR-2: Neutrality — visual treatment of any Node is determined structurally/chronologically (constitutional rank, tenure dates, hierarchy position), never editorially curated by party, popularity, or current events (PRD §5).

NFR-3: Source-verifiability — every fact carries provenance inline; source attribution, Time Travel date, and citations render visible on every shareable view (PRD §5, CLAUDE.md).

NFR-4: Accessibility — screen-reader graph traversal via connections list, 44px tap targets, prefers-reduced-motion support, color never the only signal for any state (UX EXPERIENCE.md).

NFR-5: Mobile-first responsive — single codebase, touch and small screens first, larger viewports as scale-up (PRD §6).

NFR-6: Comparative symmetry — every Person and Office at equivalent rank receives identical data depth, fields, and template (PRD §5, FR-5).

NFR-7: Deterministic first, minimal AI — facts (holders, dates, figures, counts, statuses) come only from deterministic parsing. AI is limited to plain-language summaries and fallback PDF field reading, capped per day, and always human-reviewed.

### Additional Requirements

AR-1: Create a new `Tenure` model in Prisma with fields: id, personId, positionId, startDate, endDate, startDateApproximate, mechanism. Includes temporal indexes (Architecture Decision 1).

AR-2: Replace `Position.currentHolderId` unique FK with a derived query via `getActiveTenure(positionId)`. Migrate all existing reads (Architecture Gap #3).

AR-3: Implement PG→Neo4j sync worker via BullMQ Redis event bus. Queue: `neo4j-sync`. Events published on Tenure create/update/delete. Failed events retry 3x then dead-letter to `neo4j-sync-dlq` (Architecture Decision 3).

AR-4: Code-split Cytoscape.js via `next/dynamic` with `ssr: false`. Page shell SSRs; graph renderer loads dynamically (Architecture Decision 6).

AR-5: Scaffold vitest configuration (vitest.config.ts, test script in package.json). Project currently has zero test files (Architecture Gap #1).

AR-6: Implement client-side Tenure resolver with parity testing against Neo4j Cypher temporal queries. Shared test fixture validates both resolvers return identical results (Architecture §5.1).

AR-7: Temporal graph endpoints bypass GraphService LRU cache (Architecture Gap #4). Cache useful only for static structural queries.

AR-8: Fully replace `/power-structure` route and `PowerHierarchyExplorer` component. Handle migration/redirect (PRD §6, Architecture Constraint #7).

AR-9: Extend GraphService with 3 new methods: `getTemporalSubgraph(date, depth)`, `expandNode(nodeId, date)`, `searchGraph(query, date)` (Architecture §5.6).

AR-10: Create `usePowerExplorerStore` Zustand store for graph state, Tenure cache, active date, focused Node (Architecture §6.3).

AR-11: New Prisma models `SourceSnapshot`, `ExternalId`, `UpdateRun`, `ChangeProposal` (Architecture Decision 8).

AR-12: `SourceAdapter` interface and `src/lib/updater/` pipeline: fetch with content hash, deterministic matching, rule functions, run guard, transactional applier with `DataProvenance` + `EntityEvent`, undo (Architecture Decision 8).

AR-13: Single AI wrapper `aiComplete()` → OmniRoute with Redis daily call cap; only summary and fallback PDF-field callers (Architecture Decision 8).

AR-14: Updater Tenure/Person/Position writes publish `Neo4jSyncEvent` through the existing service path (Architecture §5.4).

AR-15: Remove placeholder ingestors in `src/lib/etl/ingestors/` and scheduler entries with no handler; replace with one `source-sync` queue.

AR-16: Separate backend (Fastify, TypeScript) and frontend (Next.js) apps in one repo with a shared types package. The backend owns data access, API, worker and auth (Architecture Decision 9).

### UX Design Requirements

UX-DR1: Implement party-tag color palette — 6 colors in violet→magenta→rose arc (hues 250°–330°, 30% saturation, 48% lightness, 16° intervals) plus overflow neutral gray. Deterministic alphabetical assignment by party abbreviation (DESIGN.md Colors).

UX-DR2: Build `node-card-person` component — circle shape, ink register (Gazette, see UX-DR25; saffron dropped as party-coded), headline typography name, party-tag chip, Office label, persistent provenance line ("Power Graph · [date] · Source: [source]") inside the card frame (DESIGN.md Components).

UX-DR3: Build `node-card-office` component — rounded-square shape (2px corners), ink register (Gazette, see UX-DR25), headline title, occupant inset or state glyph, same provenance line as person card (DESIGN.md Components).

UX-DR4: Build `edge` component — directional line/arc with arrowhead, relationship-type label, optional citation dot in the citation accent `--color-cite` (Gazette vermilion, see UX-DR25).

UX-DR5: Build `party-tag-chip` component — rounded-full, neutral surface fill, party color renders only as small leading dot beside data-font abbreviation (DESIGN.md Components).

UX-DR6: Build `citation-panel` component — overlay sheet with a `--color-cite` accent rule (Gazette, see UX-DR25), data-font Article reference, body-font plain-language explainer, link to `/constitution` (DESIGN.md Components).

UX-DR7: Build `time-travel-scrubber` component — continuous track/fill/thumb, data-font date readout, approximate-date glyph for year-only records (DESIGN.md Components).

UX-DR8: Build `accountability-block` component — data-font figures, source+last-updated footer, explicit "not available" state. Takes only data as input; no props/flags can change fields per-Person (DESIGN.md Components).

UX-DR9: Build `state-badge` component — shape + text label for occupied/vacant/not-yet-established, never color alone (DESIGN.md Components).

UX-DR10: Build `profile-sheet` component — bottom-sheet overlay with rounded top, headline name header, photo/glyph, fixed-order sections (career path → Office powers → Accountability Data), provenance footer. Same anatomy for every Person/Office (DESIGN.md Components).

UX-DR11: Build `search-overlay` component — full-bleed overlay, body-font search input with focus ring, compact node-card result rows, data-font metadata per result. Results respect active Time Travel date (DESIGN.md Components).

UX-DR12: Build `GraphSkeleton` loading placeholder — skeleton/shimmer Nodes for cold-open while initial fetch resolves (EXPERIENCE.md State Patterns).

UX-DR13: Implement depth-of-field focus system — Focused (full opacity/scale/sharp), Connected (~85% opacity, slightly scaled), Field (dimmed, light blur). Camera-metaphor depth, not material shadows (DESIGN.md Elevation & Depth).

UX-DR14: Implement `graph-traverse` motion — pan/zoom/refocus animation reading as camera movement through the graph toward new focal point. ~400ms budget (DESIGN.md Elevation & Depth).

UX-DR15: Implement `time-rewind` motion — Nodes settle into place at new date, ghosts fade in/out for not-yet-established, occupants change underneath stable Office positions. ~400ms budget (DESIGN.md Elevation & Depth).

UX-DR16: Enforce Focused-anchor rule during time-rewind — camera stays anchored on the Office/position, never follows the occupant. New occupants enter at Connected/Field depth (DESIGN.md Elevation & Depth).

UX-DR17: Implement `prefers-reduced-motion` support — graph-traverse and time-rewind collapse to instant cuts; content changes remain identical. Field blur is not removed (it's a static treatment, not animation) (DESIGN.md, EXPERIENCE.md).

UX-DR18: Build `AccessibilityCompanionList` — hidden DOM list mirroring focused Node's connections in hierarchy-rank order. Each item announces relationship type, target name, type, and state. Activating triggers graph-traverse (EXPERIENCE.md Accessibility Floor).

UX-DR19: Enforce 44px minimum tap target at all zoom levels. Below-threshold Nodes become tap-disabled but reachable via Search and connections list (DESIGN.md Layout, EXPERIENCE.md).

UX-DR20: Light mode (Gazette paper `#FBFAF6`) is the default canvas when the user has made no choice. Dark mode (`#121110`) is fully designed and available through the class-strategy toggle. Changed 2026-12-15 by the owner with the redesign; previously dark navy.900 by default.

UX-DR21: Bottom-sheet snap points — peek (120px) / half (50vh) / full (92vh). Swipe-down to step through snap points. Graph visible and interactive at peek/half (EXPERIENCE.md Component Patterns).

UX-DR22: Responsive scale-up for ≥md viewports — canvas gains breathing room, profile/citation may render as side panels rather than bottom sheets [ASSUMPTION] (EXPERIENCE.md Responsive).

UX-DR23: Hover progressive enhancement for pointer input — light preview highlight on hover, never a required interaction path (EXPERIENCE.md Responsive).

UX-DR24: Global shell — bottom tabs below 768 px, top navigation at 768 px and above, a pinned Ask bar on phones (hidden on the home page), and a Ctrl/⌘K command dialog that asks questions and lists suggested ones (redesign spec 2026-12-15).

UX-DR25: Gazette visual direction — tokens (colour, type, radius, motion) as Tailwind 4 `@theme` variables with designed dark values; Fraunces display, Source Sans 3 body, Noto Serif/Sans Devanagari partners; 2px corners; rules instead of shadows; one vermilion accent. Exact values: "Chosen direction" in `docs/superpowers/plans/2026-12-15-ui-redesign-foundation-ask.md`.

### FR Coverage Map

| Requirement | Epic | Description |
|---|---|---|
| FR-1 | Epic 1 | View the national power graph |
| FR-2 | Epic 1 | Drill through Node connections |
| FR-3 | Epic 2 | View Person's career path |
| FR-4 | Epic 2 | View Office powers & responsibilities |
| FR-5 | Epic 2 | View Person's Accountability Data |
| FR-6 | Epic 1 | Inspect constitutional citation inline |
| FR-7 | Epic 3 | Time Travel scrubber |
| FR-8 | Epic 4 | Search the power graph |
| AR-1..AR-5, AR-7..AR-10 | Epic 1 | Architecture foundation requirements |
| AR-6 | Epic 3 | Client-side Tenure resolver + parity testing |
| AR-9 (searchGraph) | Epic 4 | GraphService search extension |
| UX-DR2..6, 9, 12..14, 18..20 | Epic 1 | Graph renderer, node cards, depth-of-field, accessibility |
| UX-DR7 (stub), 8, 10, 21 | Epic 2 | Profile sheet, accountability block, snap points |
| UX-DR1, 7 (full), 15..17 | Epic 3 | Party palette, scrubber, time-rewind, reduced motion |
| UX-DR11, 22, 23 | Epic 4 | Search overlay, responsive polish, hover |
| NFR-1..6 | Cross-cutting | Addressed incrementally across all epics |
| FR-9, FR-10, FR-11 | Epic 5 | Continuous data updates and Review Queue |
| AR-11..AR-15 | Epic 5 | Data Updater pipeline |
| NFR-7 | Epic 5 | Deterministic first, minimal AI |
| FR-12, FR-13, FR-14 | Epic 7 | Ask, answer cards, share pages, Explain this |
| UX-DR24, UX-DR25 | Epic 7 | Global shell and Gazette design system |

## Epic List

### Epic 1: Power Graph Foundation & Navigation
A user can open Power Explorer, see the current national power graph centered on the PM, drill into any Node's connections, and inspect constitutional citations inline — the complete "browse the living machine" experience.
**FRs covered:** FR-1, FR-2, FR-6
**ARs covered:** AR-1, AR-2, AR-3, AR-4, AR-5, AR-7, AR-8, AR-9 (getTemporalSubgraph, expandNode), AR-10
**UX-DRs covered:** UX-DR2, UX-DR3, UX-DR4, UX-DR5, UX-DR6, UX-DR9, UX-DR12, UX-DR13, UX-DR14, UX-DR18, UX-DR19, UX-DR20

### Epic 2: Person & Office Profiles
A user can tap any Person or Office Node and see a full profile — career path across Tenures, Office powers with constitutional grounding, and Accountability Data — completing the "understand where she sits in the machine" moment.
**FRs covered:** FR-3, FR-4, FR-5
**UX-DRs covered:** UX-DR7 (stub), UX-DR8, UX-DR10, UX-DR21

### Epic 3: Time Travel
A user can drag the Time Travel scrubber and watch the Power Graph reorganize across 1947–present — the "Constitution in motion" experience.
**FRs covered:** FR-7
**ARs covered:** AR-6
**UX-DRs covered:** UX-DR1, UX-DR7, UX-DR15, UX-DR16, UX-DR17

### Epic 4: Search & Discovery
A user can search by Person name, Office title, or party and jump directly to that Node in the graph, respecting the active Time Travel date.
**FRs covered:** FR-8
**ARs covered:** AR-9 (searchGraph)
**UX-DRs covered:** UX-DR11, UX-DR22, UX-DR23

### Epic 5: Continuous Data Updater
LokTantra's data stays current on its own: office holders (with historical backfill), Accountability Data, elections, bills, acts, and Constitution Bench judgments are refreshed from official sources by deterministic code, with an admin Review Queue for anything uncertain and AI used only for reviewed plain-language summaries.
**FRs covered:** FR-9, FR-10, FR-11
**ARs covered:** AR-11, AR-12, AR-13, AR-14, AR-15
**NFRs covered:** NFR-7

**Sequencing:** Stories 5.1–5.5 run after Epic 2 and before Epic 3 (Time Travel needs the historical backfill). Stories 5.6–5.11 run after Epic 4.

### Epic 6: Backend/Frontend Split
LokTantra runs as two apps in one repo: a Fastify backend that owns data, API, worker and auth, and a Next.js frontend that only renders and calls the API.
**ARs covered:** AR-16 (new)
**Sequencing:** Runs immediately after Story 1.3 and before Story 1.4.

### Epic 7: Ask and Answer Cards (UI redesign, part 1)
A user can ask any question about how India is governed and get a short, sourced, neutral answer card they can share, from a new Ask-first home and global shell in the Gazette design. Epics 2–4 are then built in the same design: the later "Power hub" plan is written from their stories, not as a separate rebuild.
**FRs covered:** FR-12, FR-13, FR-14
**UX-DRs covered:** UX-DR24, UX-DR25 (and the restyled UX-DR2, 3, 4, 6, 20)
**Spec and plan:** `docs/superpowers/specs/2026-12-15-ui-redesign-design.md`, `docs/superpowers/plans/2026-12-15-ui-redesign-foundation-ask.md` (plan tasks named per story below).
**Sequencing:** Runs now, before Epic 2. Restyling the finished Epic 1 graph is part of the Power hub plan.

**Path note for all later stories:** files named `src/app/api/...` are Fastify routes in `backend/src/routes/`. `src/components/`, `src/app/<page>` and `src/store/` live in `frontend/src/`. `src/lib/data`, `src/lib/services`, `src/lib/neo4j`, `src/worker` and `src/lib/updater` live in `backend/src/`. Shared types live in `shared/`.

---

## Stories

### Epic 1: Power Graph Foundation & Navigation

#### Story 1.1 — Tenure Data Model & Test Harness

**As a** developer,
**I want** the Tenure data model in place with a working test harness,
**so that** all downstream features (graph rendering, Time Travel, profiles) can rely on a single temporal backbone.

**Implements:** AR-1, AR-2, AR-5

##### Acceptance Criteria

1. New `Tenure` model added to `prisma/schema.prisma` with fields: `id` (cuid), `personId`, `positionId`, `startDate` (DateTime), `endDate` (DateTime?), `startDateApproximate` (Boolean, default false), `mechanism` (String?).
2. Relations: `person` → Person (onDelete: Cascade), `position` → Position (onDelete: Restrict).
3. Indexes: `[personId]`, `[positionId]`, `[positionId, startDate, endDate]`, `[personId, startDate]`.
4. `Position.currentHolderId` unique FK is removed. All existing reads of `currentHolderId` across `src/lib/data/` and API routes are migrated to a `getActiveTenure(positionId, date?)` utility that queries the Tenure table (defaults to today).
5. `getActiveTenure` implements the 5 temporal resolution rules: (a) startDate inclusive, (b) endDate inclusive, (c) no match = vacant, (d) before earliest = not-yet-established, (e) overlapping = latest startDate wins.
6. Vitest scaffolded: `vitest.config.ts` created, `test` script added to `package.json`, sample test passes.
7. Seed script (`prisma/seed.ts`) updated to create Tenure records for existing Person→Position relationships.
8. At least 10 test cases covering: single active tenure, vacant position, overlapping tenures, approximate dates, not-yet-established state, migration parity (old `currentHolderId` matches new `getActiveTenure` result for all seeded data).

---

#### Story 1.2 — Neo4j Sync Worker

**As a** developer,
**I want** Tenure changes in PostgreSQL to automatically propagate to Neo4j,
**so that** graph queries always reflect the latest temporal data without manual sync.

**Implements:** AR-3

##### Acceptance Criteria

1. BullMQ queue `neo4j-sync` created with Redis connection from existing config.
2. On Tenure create/update/delete, a `Neo4jSyncEvent` (`{ action: 'upsert' | 'delete', entityType: 'tenure', entityId, timestamp, data }`) is published to the queue.
3. Worker consumes events and upserts/deletes `HOLDS_POSITION` temporal edges in Neo4j with `startDate`, `endDate`, `mechanism` properties.
4. Failed events retry 3× with exponential backoff, then move to `neo4j-sync-dlq`.
5. Dead-letter queue is consumable for manual inspection (no auto-retry from DLQ).
6. Worker logs every processed event at `info` level and every DLQ move at `error` level.
7. Vitest coverage: successful sync, retry on transient Neo4j failure, DLQ after 3 failures, idempotent upsert (processing same event twice produces same state).

---

#### Story 1.3 — Temporal Graph API

**As a** Power Explorer client,
**I want** API endpoints that return time-aware graph data,
**so that** the frontend can render the power structure at any date.

**Implements:** AR-9 (getTemporalSubgraph, expandNode), AR-7, AR-10 (partial — store contract)

##### Acceptance Criteria

1. `GraphService.getTemporalSubgraph(date, depth)` returns the national-layer graph (PM-centered, depth=2 default) with all Nodes resolved to their state at `date`. Returns typed `GraphNodeData[]` and `GraphEdgeData[]`.
2. `GraphService.expandNode(nodeId, date)` returns directly connected Nodes (superior, subordinate, peer) at `date` with labeled Edges.
3. `GET /api/graph/temporal?date=<ISO>&depth=<n>` — Zod-validated, returns `{ nodes: GraphNodeData[], edges: GraphEdgeData[] }`.
4. `GET /api/graph/expand?nodeId=<id>&date=<ISO>` — Zod-validated, returns same shape scoped to the expanded neighborhood.
5. Both endpoints bypass GraphService LRU cache (AR-7) — temporal queries always hit Neo4j.
6. Every `GraphNodeData` includes `state` field resolved per the 5 temporal rules.
7. Person nodes include `photoUrl`, `partyAbbreviation`, `tenureStartDate`, `tenureEndDate`, `tenureMechanism`, `startDateApproximate`.
8. Office nodes include `constitutionalBasis` (first citation article number or "convention, not codified").
9. Response shape is identical regardless of party, person, or office — no conditional fields.
10. Vitest coverage: current-date subgraph, historical-date subgraph, expand with vacant neighbor, expand non-existent nodeId returns 404.
11. Story 1.1 deferred API fix lands here: the institutions route calls the data layer instead of re-implementing the current-holder mapping. (404s and batched Tenure resolution were done in Story 1.1's review, 2026-12-07.)

---

#### Story 1.4 — Power Explorer Graph Renderer

**As a** user,
**I want to** open Power Explorer and see an interactive graph of India's national power structure centered on the PM,
**so that** I can visually understand who holds power and how offices relate.

**Implements:** FR-1, AR-4, AR-8, AR-10, UX-DR2, UX-DR3, UX-DR4, UX-DR5, UX-DR9, UX-DR12, UX-DR13, UX-DR19, UX-DR20

##### Acceptance Criteria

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

---

#### Story 1.5 — Node Expansion & Graph Traversal

**As a** user,
**I want to** tap any Node to expand its connections and navigate through the graph,
**so that** I can explore the full power structure without losing context.

**Implements:** FR-2, UX-DR14

##### Acceptance Criteria

1. Tapping a non-focused Node triggers `graph-traverse` motion: camera pans/zooms to center on the tapped Node (~400ms animation).
2. The tapped Node becomes Focused; depth-of-field layers recalculate.
3. If the Node's direct connections are not yet loaded, `GET /api/graph/expand?nodeId=<id>&date=<activeDate>` is called. New nodes/edges merge into the store (no duplicates).
4. Expanding reveals all direct Edges labeled with relationship type (superior, subordinate, peer).
5. A "collapse" affordance (×) on expanded neighborhoods removes the expanded nodes (except those that were part of the prior subgraph) without full reload.
6. `graph-traverse` animation respects `prefers-reduced-motion` — collapses to instant cut.
7. During expansion fetch, a subtle loading indicator shows on the tapped Node (not a full-screen blocker).
8. Double-tapping does not trigger double expansion — debounced.
9. Tap rule: tapping a non-Focused Node traverses to it (this story); tapping the already-Focused Node opens its profile sheet (Story 2.1). Traversal never opens the sheet.

---

#### Story 1.6 — Citation Panel

**As a** user,
**I want to** tap a constitutional citation on an Edge or Office and see a plain-language explanation,
**so that** I understand the legal basis of power relationships without leaving the graph.

**Implements:** FR-6, UX-DR6

##### Acceptance Criteria

1. Citation dots (chakra-400) on Edges and constitutional basis labels on Office nodes are tappable (44px target).
2. Tapping opens the `citation-panel` as a bottom-sheet overlay (below `md`) or side panel (≥`md`).
3. Panel displays: chakra accent rule at top, data-font Article reference (e.g., "Article 75(1)"), body-font plain-language explainer of what the article establishes.
4. Panel includes a link to the full article in `/constitution` explorer — opens in same tab, preserving browser back-navigation to Power Explorer.
5. Graph remains visible and interactive behind the panel at peek/half snap points.
6. Closing the panel (swipe-down or × button) returns focus to the graph without repositioning.
7. If the citation references multiple articles, each is listed as a separate block within the panel.
8. Provenance line at bottom: "Power Graph · [active date] · Source: Constitution of India".
9. A citation opened from inside a profile sheet stacks one level on top of that sheet; dismissing it returns to the sheet at its prior snap point and scroll position (wired once Story 2.1 exists).

---

#### Story 1.7 — Accessibility Companion List

**As a** screen-reader user,
**I want** a DOM list that mirrors the focused Node's connections,
**so that** I can traverse the power graph using my assistive technology.

**Implements:** UX-DR18, NFR-4

##### Acceptance Criteria

1. `AccessibilityCompanionList` renders as a hidden `<ul>` (visually hidden, not `display:none`) that updates whenever `focusedNodeId` changes in the store.
2. List items ordered by constitutional hierarchy rank (superior first, then peers, then subordinates).
3. Each `<li>` announces: relationship type ("reports to", "supervises", etc.), target name, target type (Person/Office), and state (occupied/vacant/not-established).
4. Each `<li>` is a `<button>` — activating it triggers `graph-traverse` to that Node and updates Focused state.
5. The Focused Node itself is announced as a live region (`aria-live="polite"`) when it changes — reading the Node's label, type, and state.
6. List is reachable via keyboard tab order (positioned after the graph canvas in DOM order).
7. Tested with NVDA or VoiceOver — all items are announced correctly and activation navigates the graph.

---

### Epic 2: Person & Office Profiles

#### Story 2.1 — Profile Sheet Component

**As a** user,
**I want to** tap the Focused Person or Office Node and see a profile sheet,
**so that** I can view all details about that entity without navigating away from the graph.

**Implements:** UX-DR10, UX-DR21

##### Acceptance Criteria

1. Tapping the already-Focused Node opens the `profile-sheet` (tap rule, Story 1.5 AC9). It renders as a bottom-sheet overlay with rounded top corners on mobile (<`md`) with three snap points: peek (120px), half (50vh), full (92vh), and opens at half.
2. Swipe-down steps through snap points; swipe past peek dismisses.
3. Graph remains visible and interactive at peek and half snap points.
4. Sheet header: headline-font name/title, photo (Person) or type glyph (Office), provenance line.
5. Sheet body sections render in fixed order: Career Path → Office Powers → Accountability Data. Sections not applicable to the entity type are omitted (an Office has no Career Path or Accountability Data; a Person's Office Powers section shows the powers of the Office they currently hold, per Story 2.3).
6. Same anatomy for every Person and every Office — no conditional layout based on party, popularity, or any editorial factor.
7. Opening a profile sheet while another is open replaces it (no stacking).
8. Keyboard: `Escape` dismisses the sheet.
9. Header data comes from the store's Focused Node. Section data comes from `GET /api/graph/person/:id` (all Tenures ordered by start date, Accountability Data with source and last-updated date, provenance) or `GET /api/graph/office/:id` (powers and citations), fetched when the sheet opens. Sections show skeleton rows while loading and an inline "Could not load [section]." with retry on failure; the sheet stays open. Both routes: Zod-validated, try/catch, 404 for unknown ids.
10. Time-travel scrubber stub (non-functional visual placeholder) renders in the sheet footer — functional implementation deferred to Epic 3.

---

#### Story 2.2 — Career Path

**As a** user,
**I want to** see a Person's sequence of prior Tenures in chronological order,
**so that** I can understand their political trajectory and how they reached their current position.

**Implements:** FR-3

##### Acceptance Criteria

1. Career Path section in the profile sheet displays all of the Person's Tenures ordered chronologically (earliest first).
2. Each step shows: Office title (linked to that Office node), start date — end date (or "present"), and mechanism of transition (e.g., "General Election", "Appointed", "Resigned").
3. Year-only dates display an approximate glyph (≈) per UX-DR7 stub.
4. Tapping a prior Tenure step: (a) sets the Time Travel date to that Tenure's start date in the store, (b) navigates the graph to center on that Office, (c) closes or minimizes the profile sheet. (Full time-rewind animation deferred to Epic 3 — for now, the graph simply re-fetches at the new date.)
5. Each step displays only factual data — no narrative framing, no editorial descriptions of why someone moved.
6. Data sourced from `GET /api/graph/person/:id` (Story 2.1 AC9), which returns all Tenures for that Person.
7. If the Person has only one Tenure (current), the section displays it with a "Current and only recorded position" note.
8. Provenance line per step: "Source: [mechanism source]" or "Source: Official records" if mechanism source is unspecified.

---

#### Story 2.3 — Office Powers & Constitutional Grounding

**As a** user,
**I want to** see what an Office can do and which constitutional articles grant those powers,
**so that** I understand the structural authority of the position, not just who holds it.

**Implements:** FR-4

##### Acceptance Criteria

1. Office Powers section renders in the profile sheet for Office-type nodes and for Person nodes (showing the powers of the Office they currently hold).
2. Displays a plain-language description of the Office's constitutional powers and responsibilities.
3. Every power statement is linked to at least one Constitutional Citation (Article number). Tapping the citation opens the `citation-panel` (Story 1.6).
4. Offices without a codified constitutional basis display an explicit label: "Convention, not codified" — never blank or omitted.
5. Powers descriptions are stored as structured data on the Position model (or a linked model) — not hardcoded in the component.
6. Content is identical across all Offices of equivalent constitutional rank — no editorial amplification or suppression.
7. Section header: "Powers & Responsibilities" with a body-font subheader citing the primary constitutional article.

---

#### Story 2.4 — Accountability Data

**As a** user,
**I want to** see a Person's declared assets, criminal case records, and election history,
**so that** I can evaluate their public accountability record using verified data.

**Implements:** FR-5, UX-DR8, NFR-6

##### Acceptance Criteria

1. `accountability-block` component renders in the profile sheet's Accountability Data section for Person nodes.
2. Displays three data groups: Declared Assets (₹ figure + source year), Criminal Cases (count + brief summary per case), Election History (constituency, year, result per election).
3. Data sourced from ADR/MyNeta fields on the Person model. Component takes only data as input — no props or flags that can change which fields render per Person.
4. Every data group shows source attribution ("Source: ADR/MyNeta") and last-updated date.
5. Missing data for any group displays explicit "Not available" state with the text "Data not available from [source]" — never silently omitted, never blank.
6. Figures render in data-font. Source+date footer in data-font at reduced weight.
7. Template is identical for every Person regardless of party, media salience, or any other factor.
8. Vitest coverage: fully populated data, partially missing data, all-missing data. All three render the same structural template.

---

### Epic 3: Time Travel

#### Story 3.1 — Continuous Scrub Performance Spike

**As a** developer,
**I want to** benchmark continuous scrub rendering on target mobile devices,
**so that** we can decide whether to ship continuous scrub or fall back to anchored-to-transitions mode.

**Implements:** NFR-1

##### Acceptance Criteria

1. Spike builds a minimal prototype: Cytoscape.js canvas with 30 nodes + 40 edges, a `<input type="range">` scrubber, and the client-side Tenure resolver (Story 3.2 can be stubbed with a mock resolver for the spike).
2. Prototype measures: (a) time from `input` event to all nodes visually updated (frame budget), (b) total JS main-thread time per scrub tick, (c) FPS during continuous drag on a throttled Chrome DevTools "Mid-tier mobile" profile.
3. Benchmark on at least 2 real devices or DevTools throttle profiles: low-end (4× CPU slowdown) and mid-range (2× slowdown).
4. Pass threshold: ≤16ms frame budget (60fps) on mid-range, ≤33ms (30fps) on low-end.
5. If continuous scrub passes: document results, proceed with continuous implementation.
6. If continuous scrub fails: document results, switch to anchored-to-transitions scrubber (snaps to known Tenure transition dates instead of arbitrary dates).
7. Spike results written as a decision record in the architecture doc or as a markdown file in `_bmad-output/planning-artifacts/`.
8. Spike is timeboxed to 1 dev-day. No production code ships from the spike — it informs the approach for Stories 3.3–3.5.

---

#### Story 3.2 — Client-Side Tenure Resolver

**As a** Power Explorer client,
**I want** a client-side function that resolves all Offices to their occupants at any given date using preloaded Tenure data,
**so that** the scrubber can re-render at 60fps without server round-trips.

**Implements:** AR-6

##### Acceptance Criteria

1. `resolveTenuresAtDate(tenures: Tenure[], date: Date): Map<positionId, ResolvedTenure | null>` implemented as a pure function in `src/lib/power-explorer/tenure-resolver.ts`.
2. Implements the same 5 temporal resolution rules as `getActiveTenure` (Story 1.1).
3. Tenure table preloaded into `usePowerExplorerStore.tenureCache` on Power Explorer mount — expected size ~300-400 rows (~50KB).
4. Shared test fixture (`src/lib/power-explorer/__fixtures__/tenure-test-data.ts`) with at least 15 scenarios covering all 5 resolution rules, overlapping tenures, approximate dates, and edge boundaries.
5. Parity test: both `resolveTenuresAtDate` (client) and a Neo4j Cypher temporal query (server) run against the shared fixture and produce identical results.
6. Resolver benchmarked: ≤2ms for 400 tenures on mid-range device (single `performance.now()` measurement in test).
7. Returns `null` for positions with no matching tenure (vacant state), and a `'not-established'` sentinel for positions whose earliest tenure is after the query date.

---

#### Story 3.3 — Time Travel Scrubber & Party-Tag Palette

**As a** user,
**I want to** drag a scrubber to any date from 1947 to today and see the power graph reorganize,
**so that** I can explore how India's power structure evolved over time.

**Implements:** FR-7, UX-DR1, UX-DR7

##### Acceptance Criteria

1. `time-travel-scrubber` component renders as a continuous (or anchored, per spike result) track with thumb, positioned below the graph canvas.
2. Track range: the start date chosen from the Story 5.4 coverage report (target 1947-08-15) to today. Data-font date readout updates in real-time as thumb is dragged.
3. Year-only dates display approximate glyph (≈).
4. During drag (continuous mode): client-side Tenure resolver re-renders node occupants optimistically at ~60fps. No server call during drag.
5. On drag release: `GET /api/graph/temporal?date=<selectedDate>` validates and replaces the optimistic state.
6. `usePowerExplorerStore.activeDate` updated on both drag (optimistic) and release (validated).
7. Party-tag color palette implemented: 6 hues at 250°, 266°, 282°, 298°, 314°, 330° (all 30% saturation, 48% lightness) plus overflow neutral gray.
8. Party-tag slot assignment: deterministic alphabetical sort by party abbreviation → assign slots 0–5, remaining parties get slot 6 (gray).
9. Party-tag colors re-assigned when the set of visible parties changes (e.g., after time travel).
10. Anchored fallback (if spike chose it): thumb snaps to known Tenure transition dates; dates between transitions show the prior state.

---

#### Story 3.4 — Time-Rewind Motion & Focused-Anchor Rule

**As a** user,
**I want** the graph to animate smoothly when the date changes — offices stay put while occupants swap underneath,
**so that** I perceive the Constitution as the stable machine and people as transient occupants.

**Implements:** UX-DR15, UX-DR16, UX-DR17

##### Acceptance Criteria

1. `time-rewind` motion triggers on scrub release (or anchored-snap): Office nodes remain spatially fixed; Person data (name, photo, party-tag) cross-fades to the new occupant within ~400ms.
2. Offices becoming `not-yet-established` at the new date fade to ghost state (reduced opacity + dashed border). Offices transitioning from ghost to established fade in.
3. Offices becoming `vacant` show the vacant state badge; the prior person data fades out.
4. Focused-anchor rule: camera stays anchored on the currently Focused Office/position during time-rewind. The Focused Office does not move. If the Focused node was a Person, the focus transfers to their Office.
5. New occupants entering at the Focused Office appear at Connected depth, then can be tapped to become Focused.
6. `prefers-reduced-motion`: all time-rewind animations collapse to instant cuts. Content changes (occupant swaps, state changes) are identical. Ghost blur (static treatment) is preserved.
7. Motion performance: all transitions complete within 400ms budget on mid-range device.

---

#### Story 3.5 — Scrub-in-Progress & Edge States

**As a** user,
**I want** the graph to remain useful during and after time travel, even when data is loading or dates are approximate,
**so that** I never see broken or misleading states.

**Implements:** FR-7 (edge cases), NFR-3

##### Acceptance Criteria

1. During scrub drag (before release): graph renders an "unvalidated" visual indicator — subtle border treatment on nodes indicating client-side resolution, not server-confirmed.
2. On scrub release: unvalidated indicator clears once server response arrives and is applied.
3. If server response differs from client-side resolution (mismatch): nodes update to server state with a brief highlight flash to draw attention to the correction.
4. Approximate dates (year-only Tenures): node displays ≈ glyph next to the tenure date. Tooltip/accessible label: "Date is approximate (year only)".
5. Network error during validation: graph retains client-side state, displays a non-blocking toast: "Unable to verify — showing approximate data", with a retry button.
6. Provenance line on all nodes updates to reflect the active Time Travel date: "Power Graph · [active date] · Source: [source]".
7. Scrubber is disabled during initial graph load (Story 1.4 loading state) — enabled once first render completes.

---

### Epic 4: Search & Discovery

#### Story 4.1 — Graph Search API

**As a** Power Explorer user,
**I want to** search the power graph by Person name, Office title, or party,
**so that** I can jump directly to a Node without manual graph traversal.

**Implements:** FR-8, AR-9 (searchGraph)

##### Acceptance Criteria

1. `GraphService.searchGraph(query, date, { limit, offset })` queries Neo4j for Persons, Offices, and Institutions matching the search term, filtered to Tenures active at `date`.
2. Search is case-insensitive and supports partial matching (prefix + substring).
3. Results include `nodeId`, `type` ('person' | 'office' | 'institution'), `label`, `state`, `partyAbbreviation` (if Person), `matchField` (which field matched), and `tenureStartDate`/`tenureEndDate` when applicable.
4. Response shape matches the existing API envelope (`{ data, meta: { total, limit, offset } }`).
5. `GET /api/graph/search?q=<query>&date=<ISO>&limit=<n>&offset=<n>` route wired with Zod validation — `q` min 2 chars, `limit` max 50, `date` defaults to today.
6. Temporal graph search bypasses GraphService LRU cache (AR-7).
7. Results with no active Tenure at `date` return `state: 'vacant'` or `'not-established'` as appropriate — never silently omitted.
8. Empty query or below-min-length returns 400, not an empty 200.
9. Vitest coverage: partial match, exact match, date-filtered results, no-match returns empty array, pagination offset.

---

#### Story 4.2 — Search Overlay UI

**As a** Power Explorer user,
**I want to** open a search overlay, type a query, and see matching results that respect the active Time Travel date,
**so that** I can quickly find and navigate to any Node in the graph.

**Implements:** FR-8, UX-DR11

##### Acceptance Criteria

1. Search trigger button rendered in the Power Explorer toolbar — magnifying glass icon, meets 44px tap target.
2. Tapping trigger opens a full-bleed overlay (`search-overlay` component) with body-font input field and visible focus ring.
3. Input is debounced (300ms) before firing `GET /api/graph/search` with the active Time Travel date from `usePowerExplorerStore`.
4. Results render as compact `node-card` rows — each showing: type icon (person circle / office rounded-square), label (headline font), and data-font metadata (party abbreviation, state badge, matched field).
5. Tapping a result: (a) closes the overlay, (b) navigates the graph to center on that Node using `graph-traverse` motion, (c) sets it as the Focused Node in the store.
6. If the result Node is not in the currently loaded subgraph, the graph fetches the Node's neighborhood via `expandNode` before centering.
7. Empty-state: "No matches for '[query]'." (EXPERIENCE copy) with the active date shown in the provenance line, data-font.
8. Loading state: skeleton shimmer on result rows while fetch is in-flight.
9. Keyboard: `Escape` closes overlay, `↑`/`↓` navigate results, `Enter` selects highlighted result.
10. Overlay preserves graph position underneath — closing without selection returns to previous view.
11. Provenance line on each result: "Power Graph · [active date] · Search".

---

#### Story 4.3 — Responsive Scale-Up & Hover Enhancement

**As a** Power Explorer user on a larger viewport,
**I want** the layout to use available space effectively and show hover previews on pointer devices,
**so that** the desktop experience feels native rather than a stretched mobile layout.

**Implements:** UX-DR22, UX-DR23

##### Acceptance Criteria

1. At `≥md` breakpoint (768px): graph canvas gains increased padding/breathing room, profile sheet and citation panel render as side panels (right-docked, ~380px width) instead of bottom sheets.
2. Side panels are dismissible and do not occlude the Focused Node — graph viewport adjusts its effective bounds when a panel is open.
3. Search overlay at `≥md` renders as a centered modal (max-width 600px) rather than full-bleed, with backdrop blur.
4. Bottom-sheet snap points (peek/half/full) remain active only below `md` breakpoint.
5. Hover progressive enhancement (pointer devices only, detected via `@media (hover: hover)`): hovering a Node shows a light preview highlight (border glow at Connected-layer opacity) — never changes Focused state.
6. Hover is purely visual enhancement — no information is gated behind hover. All hover-revealed content is reachable via tap/click or keyboard.
7. `prefers-reduced-motion`: hover highlight appears instantly (no fade transition) but is still shown.
8. Responsive behavior tested at 375px (mobile), 768px (tablet), 1280px (desktop) viewport widths.
9. No layout shift or content reflow when transitioning between breakpoints (CSS-only, no JS viewport listeners for layout switching).

---

### Epic 5: Continuous Data Updater

#### Story 5.1 — Updater Core Pipeline & Data Model

**As a** developer,
**I want** a staged change pipeline that any source adapter plugs into,
**so that** every feed shares one set of checks, one audit trail and one undo path.

**Implements:** AR-11, AR-12

##### Acceptance Criteria

1. Prisma models `SourceSnapshot` (unique `[source, key]`), `ExternalId` (unique `[system, value]`), `UpdateRun`, `ChangeProposal` added as in Architecture Decision 8; migration applies cleanly.
2. `SourceAdapter` interface in `src/lib/updater/types.ts`: `id`, `scraperSource`, `schedule`, `expectsItems`, `fetch()`, `parse(doc)`.
3. `fetch.ts` stores a content hash per document; a document whose hash is unchanged is not parsed.
4. `match.ts` resolves a person by `ExternalId`, then by exact normalized name (honorifics stripped) plus one agreeing field (DOB, state code, constituency); otherwise the proposal is `NEEDS_REVIEW` with failed check `unmatched` and the 3 closest candidates by trigram similarity. No AI.
5. Rules are pure functions `(proposal, context) => failedCheckCode | null`; any failed check sets `NEEDS_REVIEW`.
6. Run guard holds the whole run (`UpdateRun.status = held`) when `close` proposals exceed max(3, 10%) of the source's active records or `update` proposals exceed 25%.
7. Applier applies all passing proposals in one `prisma.$transaction`; a proposal that throws is marked `FAILED` and the rest still apply. Each applied proposal writes `DataProvenance` and `EntityEvent` (with before/after).
8. Undo creates and applies a reverse proposal through the same path.
9. `run.ts` runs one adapter end to end (fetch → parse → match → validate → apply/queue) and is callable directly (no queue yet).
10. Vitest: hash skip, each match path, guard thresholds, applier partial failure, undo round-trip — using a test adapter.

---

#### Story 5.2 — Updater Worker, Scheduler & Legacy Ingestor Removal

**As a** developer,
**I want** every adapter to run on a schedule through one worker queue,
**so that** updates happen on their own and broken sources are caught.

**Implements:** AR-12, AR-15

##### Acceptance Criteria

1. Worker has one `source-sync` queue whose handler calls `run.ts` for the adapter named in the job; the scheduler registers one repeatable job per registered adapter from its `schedule`.
2. Fetch failures retry 3× with exponential backoff, then go to the existing `dlq`; each run writes a `ScraperRun`.
3. Zero parsed items when the previous run had items (`expectsItems`) fails the run, raises an `AlertEvent`, and changes no data.
4. Placeholder ingestors in `src/lib/etl/ingestors/` and the five scheduler entries without handlers (`adr-myneta-sync`, `prs-mp-track-sync`, `india-code-poll`, `supreme-court-weekly`, `reconciliation-pipeline`) are removed; media ingestion jobs are unchanged.
5. Vitest: job routes to the named adapter, unknown adapter fails, zero-item failure raises an alert and leaves data unchanged.

---

#### Story 5.3 — Review Queue & Alerts

**As an** admin,
**I want** one screen to review every held change,
**so that** uncertain or AI-written data never reaches users unchecked.

**Implements:** FR-11

##### Acceptance Criteria

1. `/admin/updates` (ADMIN only via existing middleware) lists `NEEDS_REVIEW` proposals, filterable by source and entity type, paginated.
2. Each item shows before/after, source link, failed checks, and an "AI-generated" label when `aiGenerated`.
3. Actions: approve, reject, edit-then-approve (text fields), pick a match candidate (saves an `ExternalId`), undo an applied proposal.
4. A held run appears as one item with approve-all / reject-all.
5. Every action writes an `AuditLog` row.
6. API routes under `/api/admin/updates` follow the repo rules: try/catch, Zod, pagination.
7. `AlertEvent` raised when a review item is older than 7 days; updater alerts appear in `/admin/observability`.
8. Vitest: approve, reject, edit-approve, candidate pick creates `ExternalId`, held-run approve-all.

---

#### Story 5.4 — Office Holders Feed with Historical Backfill

**As a** user,
**I want** the Power Graph to show who holds each Office now and in the past,
**so that** the graph and Time Travel reflect real, current, sourced data.

**Implements:** FR-9, AR-14

##### Acceptance Criteria

1. `prisma/seed-external-ids.ts` maps every national-layer Position to its Wikidata QID.
2. Adapter `wikidata-offices` queries Wikidata SPARQL for `P39` (position held) with `P580` start and `P582` end for mapped Offices only; runs every 6 hours.
3. Proposals: Tenure create, Tenure close, new Person (name, DOB, Wikidata photo URL); `ExternalId` system `wikidata` stored for each Person.
4. Rules: start ≤ end; start not in the future; no two open Tenures on a single-holder Office; a close requires Wikidata's end date on the previous holder. Year-only dates set `startDateApproximate = true` on 1 January.
5. First run backfills all recorded Tenures for mapped Offices; a coverage report (per Office: earliest Tenure, gaps > 30 days, count) is written to `_bmad-output/implementation-artifacts/tenure-coverage-report.md`.
6. Tenure, Person and Position writes go through the service functions that publish `Neo4jSyncEvent` (no-op until Story 1.2 is deployed).
7. Vitest with saved SPARQL responses: new appointment, resignation closing a Tenure, overlap rejected, year-only date, unmatched person to review.

---

#### Story 5.5 — Deploy LokTantra and the Updater on the VM

**As** Kush,
**I want** the app and updater running on the VM,
**so that** data updates happen continuously in production.

**Implements:** FR-9 (operational)

##### Acceptance Criteria

1. Deployed per `/home/ubuntu/docs/host/adding-a-backend.md` and `nginx-tls.md`. The Compose services are `postgres`, `redis` (no host port), `neo4j` (no host port, persistent volume), `backend` (Fastify API, host port chosen after `docker ps -a`) and `worker` (including the `neo4j-sync` consumer). There is no Next.js container on the VM.
2. Nginx site `loktantra.161.118.167.148.nip.io` with a Let's Encrypt certificate.
3. The frontend (`frontend/`) is on Vercel with `/api/*` rewritten to the VM. `API_BASE_URL` points at the VM for server-side fetches. `AUTH_JWT_SECRET` and `GOOGLE_CLIENT_ID` are set where each app needs them.
4. Worker joins `ai-gateway` to reach OmniRoute; secrets only in the deploy clone's gitignored `.env`.
5. `GET /api/health` returns 200 both directly and through the Vercel URL. One `wikidata-offices` run completes in production and its `ScraperRun` shows `success`.
6. Root `CLAUDE.md` "Currently deployed" table updated.
7. Neo4j is seeded from PostgreSQL (`scripts/seed-neo4j.ts`) before the first app start; `GET /api/graph/temporal?date=<today>` returns a non-empty graph through the public URL.

---

#### Story 5.6 — Accountability Feed (MyNeta)

**As a** user,
**I want** a Person's declared assets and criminal cases to stay current,
**so that** Accountability Data reflects the latest affidavit.

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `myneta` first reads MyNeta's winners lists for the current Lok Sabha and Rajya Sabha, matches each winner to a Person via `match.ts` (exact rules only; unmatched go to review with candidates) and stores an `ExternalId` (system `myneta`); it then fetches the candidate page for every Person with a `myneta` ExternalId. Weekly.
2. Proposes `Person.assets` and `Person.criminalCases` with affidavit year and source URL.
3. Rules: numeric totals; case counts ≥ 0; affidavit year ≥ stored year.
4. Unmatched MyNeta candidates go to review with candidates.
5. Vitest with saved pages: full record, record with no cases, malformed figure rejected.

---

#### Story 5.7 — AI Wrapper & Plain-Language Summaries

**As a** developer,
**I want** one capped entry point for AI,
**so that** AI use stays minimal, swappable and always reviewed.

**Implements:** AR-13, NFR-7

##### Acceptance Criteria

1. `src/lib/updater/ai.ts` exports `aiComplete({ purpose, prompt, maxTokens })` calling OmniRoute (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL`).
2. Redis counter per date enforces `AI_DAILY_CALL_CAP` (default 50); at cap or on error it returns `null` and logs.
3. `summarize(kind, sourceText)` and `readJudgmentFields(pdfText)` are the only callers; the summary prompt requires plain language, no opinion, no characterization beyond the source.
4. A proposal whose AI field could not be filled is created with `aiPending = true`; a later run fills it.
5. Every proposal with AI output has `aiGenerated = true` and status `NEEDS_REVIEW`.
6. Vitest with stubbed fetch: success, cap reached, provider error, pending fill on next run.

---

#### Story 5.8 — Bills Feed

**As a** user,
**I want** new bills and bill status changes to appear on their own,
**so that** the bills pages stay current.

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `prs-bills` reads the PRS bill tracker and sansad.in bill pages; daily.
2. Proposes new Bill and Bill status changes; new Bills get an AI summary via Story 5.7 (reviewed).
3. Rules: status moves only forward in the defined order; non-empty title.
4. Vitest with saved pages: new bill, status advance, backward status rejected.
5. The existing bills page shows each record's source link and last-updated date, read from `DataProvenance`.

---

#### Story 5.9 — Acts Feed

**As a** user,
**I want** newly enacted Acts to appear on their own,
**so that** the legislation pages stay current.

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `india-code` reads the India Code act listing; weekly.
2. Proposes new Act; links to a Bill on exact normalized title match; AI summary (reviewed).
3. Rule: `year` equals the year of `enactedOn`.
4. Vitest with saved listing: new act, act linked to bill, year mismatch rejected.
5. The existing acts page shows each record's source link and last-updated date, read from `DataProvenance`.

---

#### Story 5.10 — Elections Feed

**As a** user,
**I want** official results to appear after each election,
**so that** election pages and Accountability election history stay current.

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `eci-results` checks the ECI statistical reports index weekly and imports new XLS/CSV reports.
2. Proposes `ElectionResult` and `ElectionCandidate` rows; candidates matched to Persons via `match.ts`.
3. Rules: per-constituency votes sum to the reported total; exactly one winner; seat count equals the Election's `totalSeats`.
4. Vitest with a saved report: clean import, sum mismatch rejected, two-winner rejected.
5. The existing elections page shows each record's source link and last-updated date, read from `DataProvenance`.

---

#### Story 5.11 — Constitution Bench Judgments Feed

**As a** user,
**I want** new Constitution Bench judgments to appear after review,
**so that** the judiciary pages reflect the latest constitutional rulings.

**Implements:** FR-10, NFR-7

##### Acceptance Criteria

1. Adapter `sci-judgments` reads the Supreme Court judgments listing daily.
2. Only judgments with bench size ≥ 5 become `LandmarkCase` proposals; always `NEEDS_REVIEW`.
3. Bench size and date come from listing metadata; only when missing, `readJudgmentFields` (Story 5.7) reads them from the PDF text, and the proposal is marked `aiGenerated`.
4. AI summary (reviewed); PDF URL required.
5. Vitest with saved listing: 5-judge bench included, 2-judge bench excluded, missing metadata uses fallback.
6. The existing judiciary page shows each record's source link and last-updated date, read from `DataProvenance`.

---

### Epic 6: Backend/Frontend Split

#### Story 6.1 — Workspaces and Backend Skeleton

**As a** developer,
**I want** the repo split into `backend/`, `frontend/` and `shared/` workspaces with a running Fastify backend,
**so that** all later work lands in the right app.

**Implements:** AR-16

##### Acceptance Criteria
1. Root `package.json` declares npm workspaces `backend`, `frontend` and `shared`. `npm install` at the root installs all three.
2. Code moves:
   - Pages, components, stores and the UI libs go to `frontend/`.
   - `prisma/`, `src/lib/{db,data,neo4j,services,etl,observability,search,rag,security,media,audit,moderation}`, `src/worker` and `scripts/` go to `backend/`.
   - `src/types/power-explorer.ts` and other cross-app types go to `shared/`.
   - Git history is kept (`git mv`).
3. The backend is a Fastify 5 app:
   - Zod validation via a type provider.
   - The error envelope `{ error }` with a 500 that hides internals.
   - `GET /api/health`.
   - Graceful shutdown on SIGINT and SIGTERM.
4. `GET /api/graph/temporal` and `GET /api/graph/expand` are served by Fastify with Story 1.3's behaviour, and their route tests pass via `app.inject`.
5. The Redis-backed rate limiter has the same route classes and limits as `src/middleware.ts`. The frontend middleware keeps the CSP and security headers only.
6. `npm test` passes in `backend/` (all existing unit tests) and in `frontend/`. Integration tests are still gated by `NEO4J_TEST_URI`.
7. Docs are updated for the new layout and commands: `CLAUDE.md`, `project-context.md`, `README.md`. `infra/k8s`, `infra/terraform` and the root `Dockerfile` are marked legacy.
8. `backend/Dockerfile` (API) and `backend/Dockerfile.worker` build.

#### Story 6.2 — Port All API Routes to the Backend

**As a** frontend developer,
**I want** every existing `/api/*` endpoint served by the backend with the same contract,
**so that** the frontend can drop its API routes.

**Implements:** AR-16

##### Acceptance Criteria
1. Every route under `src/app/api/` except `auth/*` (Story 6.3) has a Fastify route with the same path, method, Zod params, pagination and response envelope.
2. Bull Board is served via `@bull-board/fastify` at the same path, behind the ADMIN guard.
3. Each route group has a parity test (`app.inject`) covering the happy path, a 400 for invalid params, and a 404 where applicable. Groups: constitution, elections, parties, institutions, representatives, search, judiciary, timeline, learn, simulator, citizen-action, sources, media, graph, assistant, moderation, admin.
4. `frontend/src/app/api/` is deleted: no Next route handlers remain (auth goes with Story 6.3).
5. The CLAUDE.md API rules (try/catch, Zod `safeParse`, pagination with max 100, selective `select`) hold for every ported route.

#### Story 6.3 — Backend-Owned Auth

**As a** user,
**I want** to sign in with email/password or Google against the backend,
**so that** auth works without NextAuth and the backend controls access.

**Implements:** AR-16

##### Acceptance Criteria
1. Backend endpoints:
   - `POST /api/auth/register` (Zod, bcrypt, existing rules);
   - `POST /api/auth/login`;
   - `POST /api/auth/google` (body: a Google ID token, verified with `google-auth-library` against `GOOGLE_CLIENT_ID`, user linked or created by verified email);
   - `POST /api/auth/logout`;
   - `GET /api/auth/me`.
2. On success the backend sets the `lt_session` cookie: a JWT (HS256, `AUTH_JWT_SECRET`, 30-day expiry) with `sub`, `role` and `email`. The cookie is httpOnly, Secure in production, SameSite=Lax and Path=/. Logout clears it.
3. A `requireRole("ADMIN")` / `requireRole("MODERATOR","ADMIN")` guard protects `/api/admin/*` and `/api/moderation/queue`. With no or an invalid token it returns 401; with the wrong role it returns 403.
4. The frontend sign-in page calls these endpoints; Google uses Google Identity Services and sends the ID token. Frontend middleware verifies `lt_session` with `jose` to gate `/admin` pages (redirect to sign-in).
5. NextAuth and `@next-auth/prisma-adapter` are removed from `frontend/`. Existing users and password hashes keep working.
6. Tests cover: a valid login, a wrong password, register with an existing email, expired and tampered JWTs, role 401 and 403, Google token audience mismatch, and cookie flags. Login and register reuse the `auth` rate-limit class (15/min).

#### Story 6.4 — Frontend on the API Only

**As a** developer,
**I want** the frontend to get all data through the backend API,
**so that** it builds and deploys with no database access.

**Implements:** AR-16

##### Acceptance Criteria
1. A typed API client in `frontend/src/lib/api/`: server-side it uses `API_BASE_URL`; client-side it uses relative `/api`. Response types come from `shared/`.
2. The 10 pages that queried Prisma now call the backend. Missing read endpoints are added to the backend (with Zod, pagination and selective fields).
3. `frontend/` has no dependency on `@prisma/client`, `ioredis`, `bullmq`, `neo4j-driver` or `@elastic/elasticsearch`. A CI-free check script (`npm run check:boundaries`) fails if one is imported.
4. `next build` in `frontend/` succeeds with no database or Redis env vars set and no connection attempts in its logs.
5. `next.config` rewrites `/api/:path*` to `BACKEND_URL` in development. `vercel.json` (or `vercel.ts`) rewrites `/api/:path*` to the VM in production.
6. Public civic pages keep or add `revalidate` caching, so a page view is not one backend call per request.

### Epic 7: Ask and Answer Cards

#### Story 7.1 — Stack Upgrade
**As a** developer, **I want** Next 16, React 19, Tailwind 4 and `motion`, **so that** the redesign can use view transitions and CSS-first tokens.
**Implements:** UX-DR25 (prerequisite). **Plan tasks:** 1, 2, 3.
##### Acceptance Criteria
1. Each upgrade is its own commit with no visual change; existing tests, typecheck, build and `check:boundaries` pass after each.

#### Story 7.2 — Answer Engine API
**As** Aman, **I want** my question answered from LokTantra's sources, **so that** I can trust the answer.
**Implements:** FR-12, FR-13 (API). **Plan tasks:** 4, 5, 6, 7.
##### Acceptance Criteria
1. `POST /api/ask` returns an answered card or `no_sourced_answer`; every citation comes from a retrieved chunk; the neutrality check runs before the card is stored or returned.
2. `GET /api/answers/:slug` serves stored cards; the same question asked twice at once yields one card.

#### Story 7.3 — Gazette Design System
**As** a user, **I want** a consistent, readable, neutral look in light and dark, **so that** the app feels like one trustworthy publication.
**Implements:** UX-DR20, UX-DR25. **Plan tasks:** 9, 10, 11.
##### Acceptance Criteria
1. Tokens, fonts, `t()` strings, primitives and the AnswerCard with its five block renderers exist; WCAG AA contrast in both themes; 44 px targets; reduced motion turns transitions into cuts.

#### Story 7.4 — Global Shell
**As** Aman on a phone, **I want** one-thumb navigation and a question box everywhere, **so that** I can ask from any page.
**Implements:** UX-DR24, UX-DR20 (light default). **Plan task:** 13.
##### Acceptance Criteria
1. Bottom tabs below 768 px, top nav above; pinned Ask bar; Ctrl/⌘K dialog; the theme is light when the user has not chosen one.

#### Story 7.5 — Ask Home and Shareable Answers
**As** Aman, **I want** to ask, read and share in under two minutes, **so that** I can pass on what I learned.
**Implements:** FR-12, FR-13. **Plan tasks:** 12, 14.
##### Acceptance Criteria
1. The home asks and shows the card, then the URL becomes `/a/<slug>`; that page and its share image render; unknown slugs give a 404 page and a generic image; errors show Retry and keep the question.

#### Story 7.6 — Explain This
**As** a reader, **I want** to select a phrase and have it explained, **so that** jargon never stops me.
**Implements:** FR-14. **Plan task:** 15.
##### Acceptance Criteria
1. Selecting 3–300 characters outside an input shows "Explain this"; tapping it opens the answer card in a sheet.

#### Story 7.7 — Quality Gates, Deploy and First User Test
**As** the owner, **I want** the flow tested, measured and in front of real users, **so that** I know it works.
**Implements:** NFR-1, NFR-3, NFR-4. **Plan tasks:** 16, 17.
##### Acceptance Criteria
1. Playwright flow and axe checks pass; Lighthouse budgets (LCP < 2.5 s, JS < 200 KB, CLS < 0.1) pass; production smoke test passes; findings from 5 users are written up.

---

# Part II: Coverage Expansion (2026-12-16)

**Inputs:** `prds/prd-lok-tantra-2026-12-16/prd.md` (CV-PRD), `architecture.md` Part II (D10–D39, P1–P12, II-6, II-7 V1–V8), `docs/superpowers/specs/2026-12-15-ui-redesign-design.md`. Epics continue from Epic 8. Glossary terms are CV-PRD §3's.

## II Requirements Inventory

### Functional Requirements

- CV-FR-1: Jurisdiction hierarchy India → States/UTs → Districts, plus all Lok Sabha and Assembly Constituencies, with LGD/ECI codes, validity dates (splits and delimitation close, never delete) and searchable place aliases.
- CV-FR-2: Office catalogue per Layer and Tier (Union, Parliament, State, District), each Office linked to one Institution, Jurisdiction, Layer and Tier; dated portfolios; Constitutional Citation where one exists; counts reported per Layer and Tier.
- CV-FR-3: Place lookup by State → District → Constituency picker or place-name search; PIN helper returns approximate candidates the user confirms; PIN source named.
- CV-FR-4: Union Layer holders; Tier A ≥ 99% Coverage; President/VP/PM/CJI changes within 48 h, ministers and portfolios within 7 days; hand entry of breaking changes.
- CV-FR-5: Parliament holders back to the 1st Lok Sabha; LS and RS ≥ 99% Coverage; RS seeded-roster fallback when unreachable; personal contact fields never stored.
- CV-FR-6: State Layer holders; Tier A ≥ 98% per State; CM/Governor within 48 h, State Ministers within 7 days; Tier B Coverage published.
- CV-FR-7: District Layer (beta): DM, SP/Commissioner, Principal District Judge; Source Updated + Last Checked shown; §6.3 thresholds (flag 60 d, hide 180 d); beta label everywhere; shown only after the State's sample audit passes.
- CV-FR-8: Time Travel extended to State and District Jurisdictions with PE-PRD rules (last known state, approximate marks, `?on=`); "no record before {year}"; history depth: all Lok Sabhas, CMs/Governors as Sources allow, assemblies from 2004.
- CV-FR-9: Person page: name and spellings (incl. Hindi), licensed photo with attribution, Tenures, party history, Candidate Records, Affidavits, Activity Data; provenance visible without a tap; missing data shown as "not available".
- CV-FR-10: Affidavit display for all candidates: assets, liabilities, education, declared criminal cases verbatim with "Declared in affidavit of {year}; later outcome not tracked by LokTantra" and a link; no ADR "serious" tag; no labels; family not named; any case/asset field hideable at once.
- CV-FR-11: Activity Data for MPs (and MLAs where published): attendance, questions, debates, private member bills per session, linked; "not published by this legislature" where absent.
- CV-FR-12: Identity matching across Sources in updater order (ExternalId → name + one field → review candidates); uncertain matches never auto-merge; public fields only; undoable merges.
- CV-FR-13: Ask answers from stored Facts only via structured query; LLM may interpret and phrase connecting text only; checker blocks unmatched names/dates/numbers; disambiguation prompt.
- CV-FR-14: Honest gaps: "No sourced answer found" naming the missing Layer/Office, Gap logged; neutral decline for opinion/prediction; fixed template for "Is {Person} corrupt/a criminal?".
- CV-FR-15: Group views: protocol or alphabetical default (stated); sort by name, party, Constituency, Tenure length, declared assets, attendance; no criminal-case column, sort or export; CSV export with Source column.
- CV-FR-16: Source Updated and Last Checked on every Fact; Last Checked changes only on a real compare; Derived Facts show "computed from {field}".
- CV-FR-17: Public coverage page per Layer, Tier and State, oldest Last Checked per Layer, Local Body "not covered", own refresh time, at least daily; equal prominence for Tier B and District.
- CV-FR-18: Feed health: alert and hold on failure, shape change or < 80% of previous rows; stale-source alert past cadence.
- CV-FR-19: Report an error on any Fact without login: field, value, link, note; becomes a `ChangeProposal`; no email; private status link; report text never published; rate limit and per-Fact cap; volume per party visible to Kush.
- CV-FR-20: Terms, Privacy (DPDP notice), grievance contact, takedown/correction process live and footer-linked before launch; a legal notice hides the Fact at once in API and Ask, on cached pages within 10 minutes; written legal sign-off before launch.
- CV-FR-21: Review Queue: deterministic rule-passing changes auto-apply except first-import criminal-case fields; edit-then-approve; candidate pick saves ExternalId; spot-checked bulk approve; hide any Fact; hand entry with Source URL; every change undoable and logged.
- CV-FR-22: Maps and boundaries use only the official Government of India outline; boundary source shown; PoK/Gilgit-Baltistan seats as officially listed.

### Non-Functional Requirements

- CV-NFR-1: Neutrality: one template per Office rank, no party colours, no rankings or scores, stated default orders, equal Tier prominence.
- CV-NFR-2: Accuracy audit: monthly 30 current Office Holders per Layer against an independent Source; result and error margin published; Tier A ≥ 98%.
- CV-NFR-3: Performance: Person and Jurisdiction pages meet redesign §10 gates on mid-tier Android over 4G; cache-first so election-day traffic is served by Vercel.
- CV-NFR-4: Scale: ~15,000 current Offices, ~500,000 Candidate Records, ~200,000 Persons without breaking page gates; every list endpoint paginated.
- CV-NFR-5: Search covers English and Hindi spellings and aliases for Persons and places.
- CV-NFR-6: Daily backup copied off the VM; quarterly restore test.
- CV-NFR-7: Ask cost and abuse: per-IP rate limit, daily LLM cap; past the cap, structured answers without generated text.
- CV-NFR-8: Accessibility WCAG 2.1 AA; English UI, i18n-ready.
- CV-NFR-9: Privacy: adapter allow-lists enforced by test; no phone, address, email, ID numbers or relatives' names; `Person.contact` removed; DOB only from official profiles where a rule needs it.
- CV-NFR-10: DPDP: grievance process handles removal requests from Persons who never held office.
- CV-NFR-11: Defamation: no Fact without a Source; criminal-case data per Person only, quoted, dated, linked; legal notices acknowledged within 72 h, field hidden on receipt.
- CV-NFR-12: Freshness thresholds per CV-PRD §6.3 (Tier A daily/14 d flag; Tier B weekly/30 d flag; District weekly/60 d flag/180 d hide).
- CV-NFR-13: Source terms: register of licence, attribution, permission, fallback; commercial-reuse Sources only; TCPD excluded without permission; ADR permission before MyNeta bulk use; robots.txt and rate limits respected; no proxies.
- CV-NFR-14: Operations: one reviewer; per-Source review budget; new States enter automatic updates only while the Review Queue has < 50 open items; < ~30 min/day outside election weeks.

### Additional Requirements (Architecture Part II)

- **Migrations first (D13):** baseline the live schema as migration 0 (`prisma migrate diff`, `migrate resolve --applied`), then `prisma migrate deploy` in every deploy (D37, update `docs/deployment.md` and the host CLAUDE.md deploy line). First real migration drops `Person.contact` (D18).
- **Jurisdiction spine (D10):** `Jurisdiction` + `JurisdictionAlias`; `StateUT`/`District`/`Constituency` reference it; `Position.jurisdictionId/layer/tier`; codes per P7.
- **Provenance (D11, P1):** `sourceId/sourceUpdatedAt/lastCheckedAt` on fact rows; `Source` register; `Person.fieldProvenance` (incl. photo licence/author, V8).
- **Candidate Record and Affidavit (D12):** replace `ElectionCandidate`, `Person.assets`, `Person.criminalCases`; group view without case columns.
- **Election (V1):** `jurisdictionId`, `status`, `kind`; unique `(jurisdictionId, year, type, kind)`.
- **Vacancy (V2)** and **`Position.historyFrom` (V6)**.
- **Suppression (D14, P3):** `withSuppression()` in every `lib/data` reader; Suppression emits `EntityEvent`.
- **Search (D15):** `pg_trgm` GIN on Person/place aliases; `match.ts` scoring in SQL.
- **Neo4j (D16):** Tier A only.
- **Allow-lists (D17):** strict Zod per adapter; `privacy-allowlist.test.ts` CI gate.
- **Reports (D19):** `POST /api/reports`, rate class `report` 5/min/IP, honeypot, 20 open per Fact, hashed token, `kind: error_report`.
- **Per-field policy (D20, P5):** `rules/policy.ts`; Affidavit cases/assets review on first import per election.
- **Admin (D21):** hide, hand entry, bulk approve, manual file import; `requireRole("ADMIN")`, applier, `auditEvent`.
- **Structured Ask (D23–D25, D28, P10):** `route-intent.ts`, `intents/*`, `check.ts`, `cap.ts`; `holder` and `table` blocks; `sources[]` dates; `choices`; `Gap`; cards store `entityRefs` and go stale on `EntityEvent`.
- **Endpoints (D26):** views person/office/jurisdiction, places lookup, groups (+ CSV ≤ 5,000), coverage, reports; project API rules.
- **Caching (D27):** revalidate 600 s pages, 3,600 s coverage.
- **Adapters (D34):** `sansad-ls`, `rajya-sabha`, `eci-results`, `affidavits`, `state-rosters` (+ per-State configs), `judges`, `district-officers`, `activity`, `lgd`, `wikidata-offices` extended; manual file import (`updater/import.ts`); `fetch.ts` ≤ 1 req/s/host, robots.txt cache, User-Agent.
- **Guard (D35, V5):** election mode from `Election.status`; < 80% row-count hold.
- **Worker (D36, V4):** daily `CoverageSnapshot`; monthly `AuditSample`.
- **Derived Facts (V7):** `lib/data/derived.ts`.
- **Backup (D38):** `scripts/backup-offsite.sh` → OCI Object Storage, 14 days, quarterly restore drill.
- **Monitoring (D39):** observability page; LokTantra health in deskpet `CHECKS`.
- **Mandatory tests (P12):** adapter fixture tests, `app.inject` per endpoint, suppression, allow-list and no-case-column gates.
- **Before the adapter epic:** reachability spike (Rajya Sabha, ECI, State sites) and ADR permission request (CV-PRD §11).

### UX Design Requirements

- UX-DR26: `ProvenanceLine`: Source, "source updated", "we checked", always visible on every shareable surface (redesign §3 principle 4).
- UX-DR27: `BetaBadge` and `StaleFlag` driven by `shared/freshness.ts`; "may be outdated" wording from the shared copy file.
- UX-DR28: `PersonTemplate`: one layout per Office rank, identical across parties; "not available" placeholders, never omitted sections.
- UX-DR29: `DataTable`: URL-driven sort/page, allow-listed sort keys, stated default order, CSV link, no criminal-case column.
- UX-DR30: `AffidavitCases`: per-case fixed disclaimer line, filing link, verbatim text.
- UX-DR31: `ReportError` bottom sheet on every Fact; `/report/[token]` status page.
- UX-DR32: `PlacePicker` on `/me`: State → District → Constituency; PIN helper with "approximate" candidates.
- UX-DR33: `/coverage` page: per Layer/Tier/State, equal prominence, own refresh time, Local Body "not covered", audit result with error margin.
- UX-DR34: Maps: `LokSabhaMap` uses the official outline and shows its boundary source, or is removed.

### II FR Coverage Map

- CV-FR-1: Epic 8 (States, Lok Sabha Constituencies), Epic 10 (Assembly Constituencies), Epic 11 (Districts)
- CV-FR-2: Epic 9 — Office catalogue, Tiers, portfolios
- CV-FR-3: Epic 8 (picker), Epic 12 (PIN helper, place search)
- CV-FR-4: Epic 9 — Union holders
- CV-FR-5: Epic 8 — Parliament holders
- CV-FR-6: Epic 9 (Governors, CMs, ministers, Speakers, HC, Chief Secretary, DGP, SEC), Epic 10 (MLAs, MLCs)
- CV-FR-7: Epic 11 — District beta
- CV-FR-8: Epic 9 — Time Travel for State and District Jurisdictions
- CV-FR-9: Epic 8 — Person page
- CV-FR-10: Epic 10 — Affidavit display
- CV-FR-11: Epic 8 — Activity Data
- CV-FR-12: Epic 8 (basic matching), Epic 10 (cross-source matching, merge log)
- CV-FR-13: Epic 12 — structured Ask
- CV-FR-14: Epic 12 — gaps and declines
- CV-FR-15: Epic 12 — group views
- CV-FR-16: Epic 8 — provenance on every Fact
- CV-FR-17: Epic 13 — coverage page
- CV-FR-18: Epic 10 (row-count hold), Epic 13 (alerts)
- CV-FR-19: Epic 13 — error reports
- CV-FR-20: Epic 13 — legal pages and notices
- CV-FR-21: Epic 13 — Review Queue powers
- CV-FR-22: Epic 13 — boundaries

## II Epic List

### Epic 8: Find your MPs
Aman or Neha picks a State and Lok Sabha Constituency and sees their current MP; all Rajya Sabha members are listed; each Person page shows Tenures, party history and Activity Data with an always-visible Source and Last Checked. Carries the Part II foundation: migrations baseline and contact purge, Jurisdiction spine, Source register and provenance, Vacancy and `historyFrom`, Suppression in the data layer, the allow-list test harness, polite fetch and manual import.
**FRs covered:** CV-FR-1 (States, PCs), CV-FR-3 (picker), CV-FR-5, CV-FR-9, CV-FR-11, CV-FR-12 (basic), CV-FR-16
**Adapters:** `sansad-ls`, `rajya-sabha`, `activity`

### Epic 9: Who governs India and every State
Anyone sees the Union government (PM, ministers with dated portfolios, President's office, heads of constitutional bodies, secretaries) and every State's Governor, CM, ministers, Speaker, High Court, Chief Secretary, DGP and SEC; Office pages; Time Travel for States.
**FRs covered:** CV-FR-2, CV-FR-4, CV-FR-6 (non-MLA), CV-FR-8
**Adapters:** `wikidata-offices` (extended), `state-rosters`, `judges`; Derived Facts (V7)

### Epic 10: Elections, MLAs and affidavits
Neha finds her Assembly Constituency and MLA and every candidate's results and Affidavit, cases verbatim, dated and linked; Kush runs a results week through election mode without drowning.
**FRs covered:** CV-FR-1 (ACs), CV-FR-6 (MLAs, MLCs), CV-FR-10, CV-FR-12 (full), CV-FR-18 (row-count hold)
**Adapters:** `eci-results`, `affidavits`; Election model (V1), Candidate Record/Affidavit (D12), per-field policy (D20), election mode (D35)
**Prerequisite:** ADR permission requested; ECI reachability checked (CV-PRD §11).

### Epic 11: Districts (beta)
Aman sees his District's DM, SP and Principal District Judge, labelled beta, flagged and hidden per CV-PRD §6.3; a State's Districts appear only after its sample audit passes.
**FRs covered:** CV-FR-1 (Districts), CV-FR-7
**Adapters:** `lgd`, `district-officers`

### Epic 12: Ask about anyone in power
Ask answers people-and-office questions from stored Facts only, with `holder` and `table` blocks, disambiguation, Gaps, the fixed "Is X corrupt?" answer, the LLM cap and stale-on-change cards; group pages with sort, CSV and no case column; Person and place search incl. Hindi and aliases; PIN helper.
**FRs covered:** CV-FR-3 (PIN, search), CV-FR-13, CV-FR-14, CV-FR-15

### Epic 13: Trust, corrections and launch gates
Readers see Coverage and freshness, report errors and read legal pages; Kush has the coverage snapshots, accuracy-audit tool, feed alerts, hide/hand-entry/bulk-approve powers, boundary check, off-VM backup with restore drill and the deskpet health check. Launch gate.
**FRs covered:** CV-FR-17, CV-FR-18 (alerts), CV-FR-19, CV-FR-20, CV-FR-21, CV-FR-22

**Dependencies:** each Epic builds only on earlier ones. 9 and 10 build on 8, not on each other. 11 can start after 8; 12 after 8–10. 13 is the launch gate; its coverage page and error reports can start after 8.

## II Stories

**Path note:** as for Epics 1–7: backend paths are under `backend/src/`, pages and components under `frontend/src/`, shared types and helpers under `shared/src/`. Every new endpoint follows the project API rules (Zod, error envelope, pagination, selective `select`, `app.inject` tests).

### Epic 8: Find your MPs

#### Story 8.1 — Migrations Baseline and Contact Purge
**As** Kush, **I want** every schema change to be a reviewed migration, **so that** a deploy never silently drops live data.
**Implements:** D13, D18, D37; CV-NFR-9.
##### Acceptance Criteria
1. Migration `0_init` is generated from the live `loktantra` schema (`prisma migrate diff`) and marked applied (`prisma migrate resolve --applied`); afterwards `prisma migrate diff` against the live DB reports no changes.
2. Migration `<ts>_drop_person_contact` drops `Person.contact`; seeds no longer write it.
3. `docs/deployment.md` and the LokTantra direct-deploy line in `/home/ubuntu/CLAUDE.md` run `prisma migrate deploy` before `docker compose ... up -d backend worker`.
4. `prisma migrate deploy` on an empty database yields the same schema as the live one (CI or local check).

#### Story 8.2 — Sources and Provenance
**As** Aman, **I want** to see where every fact comes from and when it was checked, **so that** I can trust it without cross-checking.
**Implements:** CV-FR-16, CV-NFR-12; D11, P1, P2, P11; UX-DR26 (data side).
##### Acceptance Criteria
1. `Source` register table (publisher, URL pattern, licence, attribution text, permission status, fallback). `Tenure` gains `sourceId`, `sourceUpdatedAt`, `lastCheckedAt`; `Person` gains `fieldProvenance` (JSON). All via migration.
2. Existing `wikidata-offices` Tenures are backfilled with a Wikidata `Source` and their last run time as `lastCheckedAt`.
3. `shared/src/types/provenance.ts` (P1), `shared/src/freshness.ts` with the CV-PRD §6.3 thresholds (P2) and `shared/src/copy.ts` (P11) exist with unit tests; `freshness()` returns `fresh | flagged | hidden` per Layer and Tier.
4. The updater applier sets `lastCheckedAt` only when a Source was fetched and the Fact compared; unchanged Facts bump `lastCheckedAt` without a new `ChangeProposal`.
5. Existing views that return Tenures include `provenance` built by `lib/data/provenance.ts`.

#### Story 8.3 — Jurisdictions for States and Lok Sabha Constituencies
**As** Neha, **I want** every State and Lok Sabha Constituency to exist with official codes, **so that** I can find mine.
**Implements:** CV-FR-1 (States, PCs), CV-FR-2 (link fields); D10, P7, V2, V6.
##### Acceptance Criteria
1. `Jurisdiction` (kind, code, parentId, validFrom, validTo) and `JurisdictionAlias` (name, lang, script) tables; codes follow P7 (`IN`, `IN-RJ`, `PC-IN-RJ-<no>`).
2. Seeded with India, 36 States/UTs and all 543 Lok Sabha Constituencies with SC/ST reservation; the PC list loads through the manual import path or a committed ECI file with its `Source`.
3. `StateUT` and `Constituency` reference `Jurisdiction`; `Position` gains `jurisdictionId`, `layer`, `tier`, `historyFrom`; existing Positions are backfilled.
4. `Vacancy` table (positionId, from, to, provenance columns).
5. Closing a Jurisdiction sets `validTo`; no delete path exists for Jurisdictions.

#### Story 8.4 — Suppression in the Data Layer
**As** Kush, **I want** any Fact to be hideable in one place, **so that** a legal notice can take it off every surface.
**Implements:** CV-FR-20 (mechanism), CV-NFR-11; D14, P3.
##### Acceptance Criteria
1. `Suppression` table (entityType, entityId, field or `*`, reason, noticeRef, createdBy, createdAt) via migration.
2. `withSuppression()` in `lib/data/suppression.ts` is applied by every `lib/data` reader that returns Facts; a suppressed field is returned as absent, never as its value.
3. A shared test helper asserts that a suppressed Fact is absent from every view endpoint and from `/api/ask` results; the helper runs in CI.
4. Creating or removing a Suppression writes an `EntityEvent` for the entity.

#### Story 8.5 — Adapter Safety Harness
**As** Kush, **I want** every Source to pass through one safe, polite, privacy-checked path, **so that** no personal data leaks in and no site is hammered.
**Implements:** CV-NFR-9, CV-NFR-13; D17, D34 (fetch, import), P4, P12.
##### Acceptance Criteria
1. Adapter contract per P4 (`id`, `cadence`, `.strict()` Zod `schema`, `fetch`, `parse`); `wikidata-offices` is migrated to it with no behaviour change.
2. `adapters/__tests__/privacy-allowlist.test.ts` runs every adapter's `parse()` on its `__fixtures__/<id>/` and fails on keys or values matching phone, email, postal address, Aadhaar or PAN patterns; it gates CI.
3. `fetch.ts` enforces ≤ 1 request/s per host, checks a cached robots.txt, and sends a `User-Agent` naming LokTantra and its site.
4. `updater/import.ts` plus an ADMIN-only upload endpoint run an uploaded file through the named adapter's `parse()`; the resulting proposals record the upload as their `Source` retrieval.

#### Story 8.6 — Lok Sabha Members Feed
**As** Neha, **I want** every Lok Sabha member, current and past, on record, **so that** I can see my MP and their history.
**Implements:** CV-FR-5 (LS), CV-FR-12 (basic); D34 `sansad-ls`.
##### Acceptance Criteria
1. Adapter `sansad-ls` reads `https://sansad.in/api_ls/member`, proposing Persons, Tenures (seat, party, Lok Sabha number) and `ExternalId`s; matching runs ExternalId → normalised name + Constituency → review candidates.
2. Phone, address and email fields are not in the adapter schema (fixture test proves they are dropped).
3. After the first full run, 18th Lok Sabha Coverage is ≥ 99% of 543 seats minus open Vacancies; vacant seats have `Vacancy` rows with a Source.
4. Runs daily; unchanged members only bump `lastCheckedAt`.

#### Story 8.7 — Rajya Sabha Members
**As** Aman, **I want** the Rajya Sabha members of my State listed, **so that** I know who represents my State in Parliament's upper house.
**Implements:** CV-FR-5 (RS); D34 `rajya-sabha`.
##### Acceptance Criteria
1. A reachability check of the Rajya Sabha member sources from the VM is run and its result recorded in the story file.
2. If reachable: adapter `rajya-sabha` runs weekly. If not: a 245-row roster with its Source loads through manual import, and the coverage data marks the Source as "seeded".
3. Rajya Sabha Coverage ≥ 99%; nominated members are linked to the Union Jurisdiction.

#### Story 8.8 — Person Page
**As** Aman, **I want** one clear page per Person, **so that** I see their offices and party history with sources.
**Implements:** CV-FR-9; UX-DR26, UX-DR28; CV-NFR-1, CV-NFR-3, CV-NFR-8.
##### Acceptance Criteria
1. `GET /api/views/person/:id` returns Person, Tenures, party history and `provenance` per Fact, via `lib/data/person.ts` (suppression applied).
2. Page `/p/[id]-[slug]` uses `PersonTemplate` (one layout per Office rank) with `ProvenanceLine` visible without a tap on every Fact block.
3. Missing sections render the "not available" copy, never disappear.
4. Names in Hindi render with `lang="hi"`; the page meets the redesign §10 performance and axe gates.

#### Story 8.9 — Find Your MP
**As** Neha, **I want** to pick my State and Lok Sabha Constituency, **so that** I see my MP and my State's Rajya Sabha members.
**Implements:** CV-FR-3 (picker), CV-FR-5; UX-DR32 (picker).
##### Acceptance Criteria
1. `/me` shows `PlacePicker`: State → Lok Sabha Constituency.
2. `GET /api/views/jurisdiction/:code` and `/place/[code]`: a State shows its Lok Sabha MPs and Rajya Sabha members; a PC shows its MP or "Vacant since {date}".
3. Pages revalidate every 600 s (D27).
4. Codes in the URL follow P7; an unknown code returns 404.

#### Story 8.10 — MP Activity
**As** Ravi, **I want** each MP's attendance, questions, debates and private member bills, **so that** I can report on their work from the record.
**Implements:** CV-FR-11; D34 `activity`.
##### Acceptance Criteria
1. Adapter `activity` (weekly) proposes `ActivityRecord` rows per MP per session from sansad.in and PRS, each with `sourceId`.
2. The Person page shows an Activity section; each figure links to its Source.
3. Where a legislature publishes nothing, the section shows "not published by this legislature", never zero.

### Epic 9: Who governs India and every State

#### Story 9.1 — Office Catalogue
**As** Aman, **I want** every public Office to exist even before its holder is known, **so that** gaps are visible rather than hidden.
**Implements:** CV-FR-2; D10.
##### Acceptance Criteria
1. Every Union and State Office in CV-FR-2 exists as a `Position` for all 36 States/UTs, each with `jurisdictionId`, `layer`, `tier` and Constitutional Citation where one exists.
2. `Portfolio` model (positionId or tenureId, ministry name, from, to, provenance columns) via migration.
3. An ADMIN report lists Office counts per Layer and Tier.

#### Story 9.2 — CMs and Governors from Wikidata
**As** Aman, **I want** every State's CM and Governor current within two days, **so that** headline changes show up quickly.
**Implements:** CV-FR-6 (CM, Governor/LG), CV-FR-8 (history).
##### Acceptance Criteria
1. `wikidata-offices` covers the 36 CM and 36 Governor/LG Positions with full Tenure history; it runs every 6 h.
2. An open-ended Wikidata statement is never treated as current by itself: if a later holder is already recorded, the proposal goes to review.
3. CM and Governor Tier A Coverage ≥ 98% per State after the first run.

#### Story 9.3 — Union Council of Ministers and Portfolios
**As** Ravi, **I want** every Union Minister and Minister of State with dated portfolios, **so that** I can see a reshuffle as it happened.
**Implements:** CV-FR-4 (ministers), CV-FR-2 (portfolios).
##### Acceptance Criteria
1. An adapter reads the official Council of Ministers list weekly (pmindia.gov.in or Cabinet Secretariat), with manual import as fallback.
2. A reshuffle closes old `Portfolio` rows and opens new ones; nothing is overwritten.
3. Minister and portfolio changes are reflected within 7 days of the official list changing.

#### Story 9.4 — State Councils of Ministers
**As** Ravi, **I want** each State's council of ministers with portfolios, **so that** I can report on any State cabinet.
**Implements:** CV-FR-6 (State Ministers); D34 `state-rosters`; CV-NFR-14.
##### Acceptance Criteria
1. `state-rosters` is one generic HTML-table scraper driven by `adapters/state-rosters/<IN-xx>.json` selector configs; each config has a fixture test.
2. Coverage of State Ministers is reported per State (Tier B, no target).
3. A new State's config is enabled only while the Review Queue has < 50 open items; the guard enforces it.

#### Story 9.5 — Constitutional Bodies and Union Secretaries
**As** Aman, **I want** the heads of constitutional and key statutory bodies and the senior civil service named, **so that** I know who runs the institutions.
**Implements:** CV-FR-4 (constitutional bodies, Cabinet Secretary, Union Secretaries).
##### Acceptance Criteria
1. Current holders and history for CAG, CEC and ECs, UPSC, Finance Commission, NHRC, CVC, CIC, RBI Governor, Cabinet Secretary and Union Secretaries, from official sources or manual import.
2. A regression fixture checks the five Offices empty on 2026-12-16 (CJI, CEC, Cabinet Secretary, RS Deputy Chairman, CAG) have sourced holders.

#### Story 9.6 — Judges
**As** Priya, **I want** Supreme Court and High Court judges with their tenures, **so that** I can show who sits on each court.
**Implements:** CV-FR-4 (SC), CV-FR-6 (HC); D34 `judges`; V7.
##### Acceptance Criteria
1. Adapter `judges` (weekly) reads sci.gov.in and High Court sites: SC judges and CJI, HC Chief Justices (Tier A) and judges (Tier B).
2. DOB is stored only from official profiles, with provenance.
3. Retirement dates come from `lib/data/derived.ts` and display as "computed from date of birth, {65/62}-year rule".

#### Story 9.7 — Other State Office Holders
**As** Aman, **I want** each State's Speaker, Chief Secretary, DGP and State Election Commissioner, **so that** the State page is complete.
**Implements:** CV-FR-6 (Speaker, Deputy Speaker, Chief Secretary, DGP, SEC).
##### Acceptance Criteria
1. Holders arrive via `state-rosters` configs or manual import, each with a Source.
2. These are Tier B; an Office without a holder or Vacancy is counted as a Gap and shows "not available".

#### Story 9.8 — Office Page
**As** Aman, **I want** a page per Office, **so that** I see what it does and who has held it.
**Implements:** CV-FR-2, CV-FR-8; Part I Office rules.
##### Acceptance Criteria
1. `GET /api/views/office/:id` and `/o/[id]`: powers, Constitutional Citation, current holder or "Vacant since {date}", past holders with provenance.
2. Dates before `Position.historyFrom` show "no record before {year}".

#### Story 9.9 — State Page and Time Travel
**As** Priya, **I want** to see a State's leadership on any past date, **so that** I can show how it changed.
**Implements:** CV-FR-8; CV-UJ-4.
##### Acceptance Criteria
1. `/place/IN-xx` lists Governor, CM, ministers with portfolios, Speaker, HC Chief Justice, Chief Secretary and DGP.
2. `?on=YYYY-MM-DD` shows holders on that date using Part I's last-known-state and approximate-date rules.
3. Maharashtra on 2019-06-01 shows the CM and Governor of that date (CV-UJ-4 acceptance).

### Epic 10: Elections, MLAs and affidavits

**Prerequisite (before Stories 10.4 and 10.6):** ECI reachability check done and ADR permission requested (CV-PRD §11).

#### Story 10.1 — State Elections and Assembly Constituencies
**As** Neha, **I want** my Assembly Constituency and its elections on record, **so that** I can find my MLA.
**Implements:** CV-FR-1 (ACs); V1, P7.
##### Acceptance Criteria
1. Migration: `Election` gains `jurisdictionId`, `status` (`scheduled | counting | declared`) and `kind` (`general | bye`); uniqueness becomes `(jurisdictionId, year, type, kind)`; existing rows are backfilled.
2. All current Assembly Constituencies are seeded as `AC-IN-xx-<no>` Jurisdictions with SC/ST reservation and validity dates, via a committed ECI file or manual import, with Source.

#### Story 10.2 — Candidate Record and Affidavit Model
**As** Neha, **I want** each candidacy and its affidavit kept per election, **so that** later filings never erase earlier ones.
**Implements:** CV-FR-10 (model); D12, P6.
##### Acceptance Criteria
1. Migration adds `CandidateRecord`, `Affidavit`, `AffidavitCase` with provenance columns; `ElectionCandidate` rows migrate into `CandidateRecord`, then `ElectionCandidate` is dropped.
2. `Person.assets` and `Person.criminalCases` move into `Affidavit`/`AffidavitCase` where their Source and election are known; otherwise they are dropped, recorded in the migration notes; both columns are removed.
3. A group database view exposes candidate and holder fields with no case columns.
4. A P6 test fails if any group, table, CSV or Answer Card column key refers to cases; `AffidavitCase` is read only in `lib/data/affidavit.ts`.

#### Story 10.3 — Per-Field Policy and Election Mode
**As** Kush, **I want** results weeks handled by rules instead of one giant held run, **so that** I review only what needs a human.
**Implements:** CV-FR-18 (holds), CV-FR-21 (policy); D20, D35, V5, P5.
##### Acceptance Criteria
1. `updater/rules/policy.ts` maps `Entity.field` keys to `auto | review`; `AffidavitCase.*` and Affidavit asset fields are `review` on first import per election; identical re-fetches only bump `lastCheckedAt`.
2. While a State's `Election.status` is `counting` or `declared`, the guard's expected turnover equals that State's seat count; the run is held only for zero items or more proposals than seats.
3. Any run returning < 80% of the previous run's rows for the same query is held.

#### Story 10.4 — Election Results Feed
**As** Neha, **I want** results and new MLAs and MPs to appear as they are declared, **so that** the record is current on results day.
**Implements:** CV-FR-6 (MLAs), CV-FR-5 (bye-elections); D34 `eci-results`; CV-UJ-5.
##### Acceptance Criteria
1. Adapter `eci-results` runs every 15 min while an `Election` is `counting`, otherwise on manual trigger; manual import of the results file is the fallback.
2. It proposes `CandidateRecord`s (party, votes, vote share, result) and Tenures for winners.
3. Matched sitting members apply automatically; new Persons go to the Review Queue grouped by Constituency with the source row beside each.

#### Story 10.5 — Historical Results
**As** Priya, **I want** past results and MLAs on record, **so that** Time Travel works for assemblies.
**Implements:** CV-FR-8 (history depth), CV-FR-6.
##### Acceptance Criteria
1. All Lok Sabha general election results and Assembly results from 2004 load from ECI statistical reports through manual import.
2. MLA Tenures are created from winners; each Assembly seat's `Position.historyFrom` is set to the earliest imported election.

#### Story 10.6 — Affidavits Feed
**As** Neha, **I want** each candidate's declared assets, education and cases, **so that** I can check before I vote.
**Implements:** CV-FR-10 (data); D34 `affidavits`; CV-NFR-11, CV-NFR-13.
##### Acceptance Criteria
1. Adapter `affidavits` reads ECI affidavit filings (MyNeta only once ADR permission is recorded in the `Source` register); runs per election, then monthly.
2. Case text is stored verbatim with sections and status as filed; ADR's "serious" classification is not stored; family members are not named.
3. First-import case and asset fields land in the Review Queue (policy from 10.3).

#### Story 10.7 — Identity Matching Across Sources
**As** Kush, **I want** one Person per human across all Sources, **so that** pages never split or merge people wrongly.
**Implements:** CV-FR-12; D15 (matching part).
##### Acceptance Criteria
1. Migration enables `pg_trgm` and GIN indexes on `PersonAlias`; `match.ts` scoring runs in SQL.
2. `MergeLog` records every merge; Kush can undo a merge from the Review Queue with no data loss.
3. Matching uses only public fields (name, Constituency, party, election year, declared age); a relative's name is never a key.

#### Story 10.8 — Find Your MLA and See Affidavits
**As** Neha, **I want** my MLA, the candidates and their affidavits, **so that** I know who I am voting for.
**Implements:** CV-FR-10 (display), CV-FR-3 (AC picker); UX-DR30; CV-UJ-2.
##### Acceptance Criteria
1. `/me` picker extends to Assembly Constituency; `/place/AC-…` shows the MLA (or Vacancy) and candidates with results.
2. The Person page gains an Affidavit section per election; `AffidavitCases` shows "Declared in affidavit of {year}; later outcome not tracked by LokTantra", sections and status as filed, and the filing link.
3. A Suppression on any case or asset field removes it from the page and Ask (suppression test extended).

#### Story 10.9 — Members of Legislative Councils
**As** Aman, **I want** MLCs listed for States with a Council, **so that** the legislature is complete.
**Implements:** CV-FR-6 (MLCs).
##### Acceptance Criteria
1. Council seats and current members for the six States with Legislative Councils, via State sites or manual import, with Source.
2. MLC Tier A Coverage ≥ 98% per such State.

### Epic 11: Districts (beta)

#### Story 11.1 — District Import
**As** Aman, **I want** every District on record with its official code, **so that** I can find mine.
**Implements:** CV-FR-1 (Districts); D34 `lgd`; P7.
##### Acceptance Criteria
1. Adapter `lgd` parses an LGD District file uploaded through manual import (the site is captcha-gated); the import date is stored on the `Source` retrieval.
2. Districts become `LGD-<code>` Jurisdictions under their State; a split closes the old District (`validTo`) and opens the new ones.
3. District aliases (e.g. Aurangabad / Chhatrapati Sambhajinagar) are stored in `JurisdictionAlias` and searchable.

#### Story 11.2 — District Officers Feed
**As** Aman, **I want** each District's DM, SP and Principal District Judge, **so that** I know who runs my District.
**Implements:** CV-FR-7 (data); D34 `district-officers`; CV-NFR-14.
##### Acceptance Criteria
1. Adapter `district-officers` uses one selector config per State over the District NIC sites, weekly, each config with a fixture test.
2. All three Offices are Tier B; `sourceUpdatedAt` is stored where the page shows a date.
3. A State's config is enabled only while the Review Queue has < 50 open items.

#### Story 11.3 — District Audit Gate
**As** Kush, **I want** a State's District entries shown only after a sample check, **so that** wrong names do not go public.
**Implements:** CV-FR-7 (audit gate); V4 (model).
##### Acceptance Criteria
1. `AuditSample` model (layer, jurisdiction, holder, second Source, verdict, checkedBy, checkedAt) via migration.
2. An ADMIN action draws a sample of a State's District holders; Kush records each verdict against a second Source.
3. District holders of a State are returned by `lib/data` only after that State's sample passes (pass mark ≥ 90% `[ASSUMPTION]`); before that, District Offices show "not available".

#### Story 11.4 — District Page
**As** Aman, **I want** a District page that is honest about freshness, **so that** I know how far to trust it.
**Implements:** CV-FR-7 (display), CV-FR-3 (District picker), CV-NFR-12; UX-DR27; CV-UJ-1.
##### Acceptance Criteria
1. `/place/LGD-…` shows DM, SP and Principal District Judge with `BetaBadge`, the District's MLAs and MP, and the State government; `/me` picker extends to District.
2. `StaleFlag` "may be outdated" appears after 60 days without re-confirmation; the entry is hidden after 180 days (via `freshness()`).
3. Any Answer Card citing a District Fact carries the beta label.

### Epic 12: Ask about anyone in power

Builds on Epics 8–10 (cabinet groups need Epic 9; asset sorting and the "Is X corrupt?" template need Epic 10's Affidavit model). Where Epic 11 District data is absent, answers show "not available".

#### Story 12.1 — Search People and Places
**As** Aman, **I want** to find any Person or place by any common spelling, **so that** I reach the right page.
**Implements:** CV-FR-3 (search); D15; CV-NFR-5.
##### Acceptance Criteria
1. Migration ensures `pg_trgm` (`CREATE EXTENSION IF NOT EXISTS`) and GIN indexes on `PersonAlias` and `JurisdictionAlias`.
2. `GET /api/search/people-places?q=&limit=&offset=` returns ranked Persons and Jurisdictions; English and Hindi spellings both match.

#### Story 12.2 — Structured Ask: Intents and Holder Cards
**As** Aman, **I want** "Who is the CM of Bihar?" answered from the record, **so that** the answer is checkable.
**Implements:** CV-FR-13; D23, D24, P10.
##### Acceptance Criteria
1. `AskIntent` enum in `shared/`; `lib/answer/route-intent.ts` resolves patterns plus alias lookup; otherwise the LLM returns `{intent, slots}` JSON only.
2. Intent files `intents/office-holder.ts`, `my-reps.ts`, `person.ts`, `place.ts`, each `{ patterns, slots, query, template }`.
3. Cards are built from query rows by templates with a `holder` block; `sources[]` carries `sourceUpdated` and `lastChecked`.
4. Constitution and civics questions still use the existing RAG path.

#### Story 12.3 — Output Checker and LLM Cap
**As** Kush, **I want** no unsourced name, number or date ever shown, and LLM spend capped, **so that** Ask stays trustworthy and affordable.
**Implements:** CV-FR-13 (checker), CV-NFR-7; D23 step 4, D28.
##### Acceptance Criteria
1. `lib/answer/check.ts` runs once in the route: any name, number or date in card text not present in the result rows causes the card to ship with template text only; a test covers it.
2. `lib/answer/cap.ts`: Redis daily LLM call counter; past the cap, routing is pattern-only and card text template-only.

#### Story 12.4 — Disambiguation, Gaps and Declines
**As** Aman, **I want** Ask to say when it is unsure or has no data, **so that** I am never misled.
**Implements:** CV-FR-14; D24 (`choices`, `Gap`).
##### Acceptance Criteria
1. When a name or place matches more than one record, `AskResult` returns `choices`; picking one answers.
2. Unanswered questions return "No sourced answer found", name the missing Office or Layer, and write a `Gap` row.
3. Opinion and prediction questions get a neutral decline with related factual questions.
4. "Is {Person} corrupt / a criminal?" returns the fixed template: declared cases with year and link, or "not available"; never yes or no.

#### Story 12.5 — Fresh Answer Cards
**As** Aman, **I want** a shared card to reflect changes, **so that** I never share a stale answer.
**Implements:** D25.
##### Acceptance Criteria
1. Stored cards record `entityRefs[]`.
2. An `EntityEvent` (including a Suppression) on a referenced entity marks the card stale; the next request rebuilds it.

#### Story 12.6 — Group Pages and Table Cards
**As** Ravi, **I want** a cabinet or assembly as a sortable table, **so that** I can compare on public-record facts.
**Implements:** CV-FR-15, CV-NFR-4; UX-DR29; P6; CV-UJ-3.
##### Acceptance Criteria
1. `GET /api/groups/:kind/:id?sort=&limit=&offset=` (limit ≤ 100, sort allow-list: name, party, Constituency, Tenure length, declared assets, attendance) and `/groups/[kind]/[id]` with `DataTable`.
2. Default order is protocol order where defined, else alphabetical; the page states which.
3. Ask returns a `table` block for group questions; no criminal-case column, sort or field anywhere (P6 test extended).

#### Story 12.7 — CSV Export
**As** Ravi, **I want** to export a group table with sources, **so that** I can work with it offline.
**Implements:** CV-FR-15 (export).
##### Acceptance Criteria
1. `GET /api/groups/:kind/:id.csv` streams up to 5,000 rows with a Source column.
2. Suppressed and case fields never appear in the export.

#### Story 12.8 — PIN Code Helper
**As** Neha, **I want** to type my PIN code, **so that** I find my constituencies faster.
**Implements:** CV-FR-3 (PIN); UX-DR32 (PIN helper).
##### Acceptance Criteria
1. First task: choose and record the PIN-to-Constituency Source (CV-PRD §11 Q1) in the `Source` register.
2. `PinCodeConstituency` (many-to-many) via migration; `GET /api/places/lookup?pin=` returns candidate Districts and Constituencies marked approximate.
3. `/me` PIN helper shows the candidates; the user confirms one.

### Epic 13: Trust, corrections and launch gates

Launch gate. Stories 13.1 and 13.4 can start once Epic 8 is done.

#### Story 13.1 — Coverage Page
**As** Aman, **I want** to see how complete and fresh the record is, **so that** I know what LokTantra can and cannot tell me.
**Implements:** CV-FR-17; D36; UX-DR33.
##### Acceptance Criteria
1. Daily worker job writes `CoverageSnapshot` (Coverage = holders ÷ (Offices − open Vacancies), per Layer, Tier and State; oldest `lastCheckedAt` per Layer).
2. `GET /api/coverage` (revalidate 3,600 s) and `/coverage`: all Tiers and District shown with equal prominence; Local Body shown as "not covered"; the page shows its refresh time.

#### Story 13.2 — Monthly Accuracy Audit
**As** Kush, **I want** a monthly independent check, **so that** accuracy is measured, not assumed.
**Implements:** CV-NFR-2; V4.
##### Acceptance Criteria
1. `AuditSample` (created in 11.3; created here if absent) gets a monthly worker job drawing 30 current Office Holders per Layer.
2. Kush records each verdict against a second Source in admin.
3. `/coverage` shows the latest result per Layer with its error margin; Tier A target ≥ 98%.

#### Story 13.3 — Feed Health Alerts
**As** Kush, **I want** to know at once when a Source breaks, **so that** stale or wrong data does not pile up.
**Implements:** CV-FR-18 (alerts); D39.
##### Acceptance Criteria
1. Source failure, schema mismatch, held run and a Source silent past its cadence each raise an alert on the admin observability page.
2. LokTantra API health is added to deskpet `CHECKS` (`/home/ubuntu/deskpet/status.py`).

#### Story 13.4 — Report an Error
**As** a reader, **I want** to report a wrong Fact in a few taps, **so that** it gets fixed.
**Implements:** CV-FR-19; D19; UX-DR31; CV-UJ-6.
##### Acceptance Criteria
1. `POST /api/reports`: Zod body, JSON content-type only, Redis rate class `report` (5/min/IP), honeypot field, ≤ 20 open reports per Fact; no email or IP stored; the status token is stored hashed.
2. Each report becomes a held `ChangeProposal` (`kind: error_report`) applied only through the applier.
3. `ReportError` sheet on every Fact; `/report/[token]` shows status; report text is never published.

#### Story 13.5 — Review Queue Powers
**As** Kush, **I want** to hide, hand-enter and bulk-approve safely, **so that** I can run the record alone.
**Implements:** CV-FR-21, CV-FR-4 (hand entry); D21; CV-NFR-14.
##### Acceptance Criteria
1. ADMIN actions: hide any Fact (creates a `Suppression`), hand entry of a breaking change (Source URL required), bulk approve of one run's group after a spot-check.
2. Each goes through the applier, is undoable and writes `auditEvent`.
3. The queue shows Error Report counts grouped by the reported Person's party.

#### Story 13.6 — Legal Pages and Notices
**As** Kush, **I want** the legal basics live before launch, **so that** LokTantra can name real people safely.
**Implements:** CV-FR-20; D22, V3; CV-NFR-10, CV-NFR-11.
##### Acceptance Criteria
1. `/terms`, `/privacy` (DPDP notice, grievance contact, removal requests from Persons who never held office) and `/takedown`, linked from every page footer.
2. A legal notice is entered as a `Suppression` with `noticeRef`; the takedown page states that cached pages clear within 10 minutes.
3. Written legal sign-off is recorded in this story's file before launch.

#### Story 13.7 — Map Boundary Check
**As** Kush, **I want** every map to use India's official outline, **so that** LokTantra stays within the law and neutral.
**Implements:** CV-FR-22; D32; UX-DR34.
##### Acceptance Criteria
1. `LokSabhaMap` uses only the Government of India outline, with its Source shown beside the map.
2. If no official outline file can be used, the map is removed and the Elections hub works without it.

#### Story 13.8 — Off-VM Backup and Restore Drill
**As** Kush, **I want** LokTantra's data copied off the VM and restorable, **so that** a disk failure is not fatal.
**Implements:** CV-NFR-6; D38.
##### Acceptance Criteria
1. `backend/scripts/backup-offsite.sh` runs nightly: `pg_dump` of `loktantra` plus a Neo4j export, pushed to OCI Object Storage; 14 days kept.
2. A first restore into a scratch database is done and recorded; the quarterly drill is documented in `docs/deployment.md`.
