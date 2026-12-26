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
  revision: 2
  revisedAt: 2026-12-16
  revisedFor: "implementation-readiness-report-2026-12-16.md, review-epics-part2-quality.md"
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

*(Superseded 2026-12-18 by Story 10.7: both define adapter `eci-results`; election results are built once, on the Epic 10 model, after spike S2. Not built.)*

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

- CV-FR-1: Epic 8 (States, PCs: 8.3), Epic 10 (ACs: 10.2), Epic 11 (Districts: 11.1)
- CV-FR-2: Epic 8 (seats: 8.3), Epic 9 (Office catalogue, portfolios: 9.1, 9.11)
- CV-FR-3: Epic 8 (picker: 8.15), Epic 10 (AC picker: 10.11), Epic 11 (District picker: 11.6), Epic 12 (search, PIN: 12.1, 12.10)
- CV-FR-4: Epic 9 (9.2, 9.4, 9.7, 9.8), Epic 13 (breaking-change hand entry: 13.6)
- CV-FR-5: Epic 8 (8.11, 8.12, 8.13, 8.15), Epic 10 (bye-elections: 10.7)
- CV-FR-6: Epic 9 (9.3, 9.5, 9.6, 9.9, 9.10), Epic 10 (MLAs, MLCs: 10.7, 10.9, 10.12)
- CV-FR-7: Epic 11 (11.2–11.6)
- CV-FR-8: Epic 8 (LS history: 8.12), Epic 9 (9.3, 9.11, 9.12), Epic 10 (10.8, 10.9), Epic 11 (11.6)
- CV-FR-9: Epic 8 (Person page, photos: 8.14), Epic 10 (Candidate Records on the Person page: 10.11)
- CV-FR-10: Epic 10 (10.3, 10.4, 10.10, 10.11)
- CV-FR-11: Epic 8 (8.16)
- CV-FR-12: Epic 8 (basic: 8.11), Epic 10 (at scale, merge log: 10.6)
- CV-FR-13: Epic 12 (12.2–12.5)
- CV-FR-14: Epic 12 (12.6, incl. Gap counts view)
- CV-FR-15: Epic 12 (12.8, 12.9)
- CV-FR-16: Epic 8 (8.4, 8.14)
- CV-FR-17: Epic 8 (computation: 8.9), Epic 13 (page: 13.1)
- CV-FR-18: Epic 8 (row-count hold, queue pause: 8.8), Epic 10 (election mode: 10.5), Epic 13 (alerts: 13.3)
- CV-FR-19: Epic 13 (13.4, 13.5, 13.6)
- CV-FR-20: Epic 8 (Suppression mechanism: 8.5), Epic 13 (legal pages, notices: 13.7)
- CV-FR-21: Epic 8 (hide: 8.6; bulk approve: 8.10), Epic 10 (per-field policy: 10.5), Epic 13 (hand entry: 13.6)
- CV-FR-22: Epic 13 (13.8)

## II Epic List

### Epic 8: Find your MPs
Aman or Neha picks a State and Lok Sabha Constituency and sees their current MP; all Rajya Sabha members are listed; each Person page shows Tenures, party history and Activity Data with an always-visible Source and Last Checked. Carries the Part II foundation: migrations with backups, contact purge, Jurisdiction spine with seat Positions, Source register, provenance and aliases, Suppression with admin hide, the adapter harness with run guards, the Coverage query, and bulk approve with spot-check.
**FRs covered:** CV-FR-1 (States, PCs), CV-FR-2 (seats), CV-FR-3 (picker), CV-FR-5, CV-FR-9, CV-FR-11, CV-FR-12 (basic), CV-FR-16, CV-FR-17 (computation), CV-FR-18 (holds), CV-FR-20 (mechanism), CV-FR-21 (hide, bulk approve)
**Adapters:** `sansad-ls`, `rajya-sabha`, `activity`
**Prerequisite:** spike S1 (Rajya Sabha) before 8.13.

### Epic 9: Who governs India and every State
Anyone sees the Union government (top constitutional offices within 48 h, ministers with dated portfolios, heads of constitutional bodies, secretaries, Supreme Court) and every State's Governor, CM, ministers, Speaker, High Court, Chief Secretary, DGP and SEC; Office pages; Time Travel for States.
**FRs covered:** CV-FR-2, CV-FR-4, CV-FR-6 (non-MLA), CV-FR-8
**Adapters:** `wikidata-offices` (extended), `union-ministers`, `union-bodies`, `state-rosters`, `judges`; Derived Facts (V7)

### Epic 10: Elections, MLAs and affidavits
Neha finds her Assembly Constituency and MLA and every candidate's results and Affidavit, cases verbatim, dated and linked; Kush runs a results week through election mode without drowning.
**FRs covered:** CV-FR-1 (ACs), CV-FR-6 (MLAs, MLCs), CV-FR-8 (results history), CV-FR-10, CV-FR-12 (at scale), CV-FR-18 (election mode), CV-FR-21 (per-field policy)
**Adapters:** `eci-results`, `affidavits`; Election model (V1), Candidate Record/Affidavit (D12), per-field policy (D20), election mode (D35)
**Prerequisite:** spike S2 (ECI reachability; ADR permission requested, CV-PRD §11).

### Epic 11: Districts (beta)
Aman sees his District's DM, SP and Principal District Judge, labelled beta, flagged and hidden per CV-PRD §6.3, plus the District's MLAs and MP; a State's Districts appear only after its sample audit passes.
**FRs covered:** CV-FR-1 (Districts), CV-FR-3 (District picker), CV-FR-7, CV-FR-8 (District)
**Adapters:** `lgd`, `district-officers`
**Prerequisite:** spike S4 (District-to-Constituency mapping).

### Epic 12: Ask about anyone in power
Ask answers people-and-office questions from stored Facts only, with `holder` and `table` blocks, disambiguation, Gaps, the fixed "Is X corrupt?" answer, the LLM cap and stale-on-change cards; group pages with sort, CSV and no case column; Person and place search incl. Hindi and aliases; PIN helper.
**FRs covered:** CV-FR-3 (PIN, search), CV-FR-13, CV-FR-14, CV-FR-15
**Prerequisite:** spike S3 (PIN source) before 12.10.

### Epic 13: Trust, corrections and launch gates
Readers see Coverage and freshness, report errors and read legal pages; Kush has coverage snapshots, the monthly accuracy audit, feed alerts, hand entry, the boundary check, and off-VM backup with a restore drill. 13.10 turns on public people pages.
**FRs covered:** CV-FR-17 (page), CV-FR-18 (alerts), CV-FR-19, CV-FR-20 (legal), CV-FR-21 (hand entry), CV-FR-22

**Dependencies:** each Epic builds only on earlier ones. 9 and 10 build on 8, not on each other (10.10's review budget uses 8.10). 11 builds on 8 and on 10.2 (AC Jurisdictions for the mapping). 12 builds on 8–11. 13 builds on all; 13.1 needs 9.1 (full Office catalogue); 13.10 is the launch gate. Within Epic 10, identity matching (10.6) comes before every bulk load (10.7–10.10).

## II Stories

**Revision 2 (2026-12-16)** after the readiness check (`implementation-readiness-report-2026-12-16.md`, `review-epics-part2-quality.md`): fixes C1–C5 and M1–M21, and most minor items.

**Path note:** as for Epics 1–7: backend paths are under `backend/src/` (Prisma under `backend/prisma/`), pages and components under `frontend/src/`, shared types and helpers under `shared/src/`.

**Definition of Done (every Part II story):** lint, `tsc` and tests green in both workspaces; every new endpoint follows the project API rules (Zod, error envelope, pagination ≤ 100, selective `select`, `app.inject` test); every new page passes the redesign §10 performance and axe gates; every new Fact reader or endpoint is added to the suppression test (P3); schema changes ship as migrations (from 8.1 on).

**Exposure rule (M18, N1):** one flag, `COVERAGE_PUBLIC`, set in both `backend/.env` and the Vercel project, built in Story 8.14. While it is off: the new pages (`/p`, `/o`, `/place`, `/me`, `/groups`) return 404 except for an ADMIN session and send `noindex`; the new backend surfaces (`/api/views/person|office|jurisdiction`, `/api/groups`, the `people` result type of `/api/search`, `/api/places/lookup`, and the new Ask intents) return 404 or omit the data for non-ADMIN callers. Story 13.10 turns it on.

**Pre-epic spikes** (decisions recorded in the epic intro before the dependent story starts): S1 Rajya Sabha reachability (before 8.13); S2 ECI results and affidavit reachability plus the ADR permission request (before Epic 10); S3 PIN-to-Constituency source (before 12.10); S4 District-to-Constituency mapping source (before 11.2).

### Epic 8: Find your MPs

Stories 8.1–8.10 are brownfield foundations the rest of Part II stands on; the first user-visible pages are 8.14–8.16.

#### Story 8.1 — Migrations Baseline, CI and Pre-Migration Backups
**As** Kush, **I want** every schema change to be a reviewed migration with a backup in front of it, **so that** a deploy never silently drops live data.
**Implements:** D13, D37; CV-NFR-6 (local part).
##### Acceptance Criteria
1. Migration `0_init` is generated from the live `loktantra` schema (`prisma migrate diff`) and marked applied (`prisma migrate resolve --applied 0_init`); afterwards `prisma migrate diff` against the live DB reports no changes.
2. `.github/workflows/ci.yml` runs `prisma migrate deploy` on an empty database instead of `db push`, and the resulting schema equals `schema.prisma` (`migrate diff --exit-code`).
3. The backend image can run `prisma migrate deploy` (Prisma CLI available at runtime or in a migrate stage); `docs/deployment.md` runs it before `docker compose ... up -d backend worker`; `db:push` is not on any deploy path.
4. `backend/scripts/backup-db.sh` writes a `pg_dump -Fc` of `loktantra` to `~/backups/loktantra/` and verifies it with `pg_restore --list`; `docs/deployment.md` requires it before any migration that drops or rewrites data.
5. Manual task (outside the repo, not an AC for the dev agent): update the LokTantra deploy line in `/home/ubuntu/CLAUDE.md`.

#### Story 8.2 — Contact Purge
**As** Kush, **I want** no personal contact data stored, **so that** LokTantra holds only public-role data.
**Implements:** D18; CV-NFR-9.
##### Acceptance Criteria
1. A verified backup (8.1) is taken first.
2. Every reader of `Person.contact` is migrated or removed: `routes/representatives.ts`, `services/discovery.service.ts`, the fake-Prisma test helpers, and any other hit of `grep -rn "contact" backend/src frontend/src shared/src` on Person data.
3. Migration `<ts>_drop_person_contact` drops the column; seeds no longer write it; the Definition of Done passes.

#### Story 8.3 — Jurisdictions and Parliament Seats
**As** Neha, **I want** every State and Lok Sabha Constituency, and every seat in Parliament, to exist with official codes, **so that** I can find mine and gaps are visible.
**Implements:** CV-FR-1 (States, PCs), CV-FR-2 (seats); D10, P7, V2, V6; M1.
##### Acceptance Criteria
1. `Jurisdiction` (kind, code, parentId, validFrom, validTo) and `JurisdictionAlias` (name, lang, script) tables; codes per P7 (`IN`, `IN-RJ`, `PC-IN-RJ-<no>`).
2. Seeded from a committed ECI file with its Source: India, 36 States/UTs, 543 current Lok Sabha Constituencies with SC/ST reservation (count asserted by test).
3. Existing `StateUT` and `Constituency` rows reference `Jurisdiction` (backfilled); `Position` gains `jurisdictionId`, `layer`, `tier`, `historyFrom`, existing Positions backfilled.
4. Seat Positions created: 543 Lok Sabha seats and 245 Rajya Sabha seats (233 by State per the Fourth Schedule, 12 nominated under India), Tier A, counts asserted.
5. `Vacancy` table (positionId, from, to, provenance columns). Jurisdictions have no delete path; closing sets `validTo`.

#### Story 8.4 — Sources, Provenance, Aliases and Freshness
**As** Aman, **I want** every Fact to carry where it came from and when it was checked, **so that** I can trust it without cross-checking.
**Implements:** CV-FR-16, CV-NFR-12; D11, P1, P2, P11; UX-DR26 (data); M2, C3.
##### Acceptance Criteria
1. The existing `DataSource` table is extended into the `Source` register (publisher, URL pattern, licence, attribution text, permission status, fallback) by migration, keeping its rows; `DataProvenance` stays for entity-level legacy data and is marked deprecated in the schema comment; its consumers (`data/accountability.ts`, updater apply) are listed in the story file.
2. `Tenure` gains `sourceId`, `sourceUpdatedAt`, `lastCheckedAt`; `Person` gains `fieldProvenance` (JSON, incl. `photo: { licence, author, url }`, V8).
3. `PersonAlias` (personId, name, lang, script, sourceId) by migration; the adapter contract (8.7) lets adapters emit aliases.
4. Existing `wikidata-offices` Tenures are backfilled with the Wikidata Source and their last run time as `lastCheckedAt`.
5. `shared/src/types/provenance.ts` (P1), `shared/src/freshness.ts` (P2, `freshness(layer, tier, lastChecked, now)` with the CV-PRD §6.3 thresholds) and `shared/src/copy.ts` (P11), each unit-tested.
6. `lib/data/provenance.ts` builds `Provenance` objects and applies `freshness()` using the Position's Layer and Tier (8.3).
7. The applier sets `lastCheckedAt` only after a fetch-and-compare; unchanged Facts bump it without a `ChangeProposal`.

#### Story 8.5 — Suppression in the Data Layer
**As** Kush, **I want** a hidden Fact to vanish from every reader, **so that** a legal notice or a serious error never leaks through a side route.
**Implements:** CV-FR-20 (mechanism), CV-NFR-11; D14, P3; C4.
##### Acceptance Criteria
1. `Suppression` table (entityType, entityId, field or `*`, reason, noticeRef, createdBy, createdAt) by migration.
2. `withSuppression()` (`lib/data/suppression.ts`) wraps every Fact-returning reader in `lib/data/` (at least `profiles`, `representatives`, `tenure`, `institutions`, `elections`, `parties`, `judiciary`, `timeline`, `accountability`, `power-statements`).
3. Routes that query Fact tables with Prisma directly (`representatives`, `elections`, `judiciary`, `search`) are moved onto `lib/data` readers; their existing tests stay green.
4. A CI test enumerates every `lib/data/*` export that returns Facts and asserts a suppressed fixture Fact is absent; existing view endpoints and `/api/ask` are covered now; later stories extend it (Definition of Done).

#### Story 8.6 — Admin Hide
**As** Kush, **I want** to hide any Fact everywhere in one action, **so that** I can act on a notice at once.
**Implements:** CV-FR-21 (hide); D14; M18.
##### Acceptance Criteria
1. ADMIN `POST /api/admin/suppressions` and `DELETE /api/admin/suppressions/:id` (Zod; 401/403 per `requireRole`); deleting is the undo.
2. Each action writes `auditEvent` and an `EntityEvent`.
3. A minimal admin screen lists Suppressions and creates one from a Fact reference `Entity.field#id`.

#### Story 8.7 — Adapter Contract, Privacy Test and Polite Fetch
**As** Kush, **I want** every Source to pass through one safe, polite, privacy-checked path, **so that** no personal data leaks in and no site is hammered.
**Implements:** CV-NFR-9, CV-NFR-13; D17, D34 (fetch), P4; M3.
##### Acceptance Criteria
1. Adapter contract per P4 (`id`, `cadence`, `.strict()` Zod `schema`, `fetch`, `parse`, optional `aliases`, optional `freeTextFields`) in `lib/updater/`; `wikidata-offices` migrated with its existing tests unchanged and green.
2. `privacy-allowlist.test.ts` runs every adapter's `parse()` on its fixtures and fails on structured keys or values matching phone, email, postal address, Aadhaar or PAN; fields listed in `freeTextFields` instead pass through `redactPII()`, tested with a PII fixture that must come out masked.
3. `lib/updater/fetch.ts`: ≤ 1 request/s per host, cached robots.txt, identifying `User-Agent`; tests with a fake host.

#### Story 8.8 — Manual Import and Run Guards
**As** Kush, **I want** to load a file by hand and have bad runs held, **so that** unreachable Sources still get in and no bad run lands.
**Implements:** CV-NFR-14, CV-FR-18 (holds); D34 (import), V5; M3, M7.
##### Acceptance Criteria
1. Manual import: ADMIN `POST /api/admin/imports` (multipart, ≤ 20 MB, MIME csv, json, html, pdf, xlsx) runs the named adapter's `parse()`; malformed file → 400, too large → 413; each import writes `auditEvent` and a `Source` retrieval record.
2. Guard (`lib/updater/guard.ts`): a run returning < 80% of the previous run's rows for the same query is held.
3. Adapters marked `expansion` (new State or District configs) are paused while the Review Queue has ≥ 50 open items (`REVIEW_QUEUE_PAUSE_AT`, default 50).

#### Story 8.9 — Coverage Query and Admin Report
**As** Kush, **I want** Coverage computed from day one, **so that** every feed's target can be checked as it lands.
**Implements:** CV-FR-17 (computation); C1.
##### Acceptance Criteria
1. `lib/data/coverage.ts` (new; the existing `lib/updater/coverage.ts` gap helper for `report:tenures` stays) computes Coverage = Positions with a sourced open Tenure ÷ (Positions − open Vacancies), per Layer, Tier and State, plus the oldest `lastCheckedAt` per Layer.
2. ADMIN `GET /api/admin/coverage` returns it; fixture tests cover vacancies, closed Tenures and missing Sources.

#### Story 8.10 — Bulk Approve with Spot-Check
**As** Kush, **I want** to approve a large reviewed batch safely, **so that** first imports do not take weeks.
**Implements:** CV-FR-21 (bulk approve); M8, M19.
##### Acceptance Criteria
1. In the Review Queue, Kush can bulk-approve one run's group (e.g. one State, one election) only after a spot-check: the system draws 10 random proposals from the group (all if fewer), Kush approves each individually, and any rejection blocks the bulk action.
2. Bulk-applied proposals go through the applier, are undoable as one batch, and write one `auditEvent` listing the count.

#### Story 8.11 — Current Lok Sabha Members
**As** Neha, **I want** every sitting Lok Sabha member on record, **so that** I can see my MP.
**Implements:** CV-FR-5 (18th LS), CV-FR-12 (basic); D34 `sansad-ls`; M4.
##### Acceptance Criteria
1. Adapter `sansad-ls` reads `https://sansad.in/api_ls/member` and proposes Persons, aliases (Hindi name fields where present), Tenures (seat, party, Lok Sabha number) and `ExternalId`s; matching runs ExternalId → normalised name + Constituency → review candidates.
2. Persons already in the database from `seed-political` match by ExternalId or name + Constituency; a test query asserts zero duplicate Persons for the 18th Lok Sabha after the run.
3. Phone, address and email are absent from the adapter schema (fixture test).
4. 18th Lok Sabha Coverage (8.9) ≥ 99%; vacant seats have `Vacancy` rows with a Source.
5. Runs daily; unchanged members only bump `lastCheckedAt`. The first import may be bulk-approved (8.10).

#### Story 8.12 — Lok Sabha History
**As** Priya, **I want** every Lok Sabha since the 1st on record, **so that** I can show how Parliament changed.
**Implements:** CV-FR-5 (history), CV-FR-8 (LS depth); M4.
##### Acceptance Criteria
*(Changed 2026-12-17: sansad.in repeats a member's latest seat and party in every earlier House, so closed Tenures, closed Constituencies and `historyFrom` moved to 10.8.)*
1. Adapter `sansad-ls-history` loads the members of the 1st–17th Lok Sabha as Persons with the numbers of the Lok Sabhas they sat in (`Person.lokSabhaTerms`), without seat or party.
2. No wrong seat, party or date is stored or shown; former members without an Office stay out of the representatives list.
3. No Person has two sansad.in ids; namesakes wait for review.

#### Story 8.13 — Rajya Sabha Members
**As** Aman, **I want** my State's Rajya Sabha members listed, **so that** I know who represents my State in the upper house.
**Implements:** CV-FR-5 (RS); D34 `rajya-sabha`.
##### Acceptance Criteria
*(S1, 2026-12-17: `sansad.in/api_rs/member/sitting-members` is open and complete, so the adapter is used.)*
1. Uses spike S1's decision: either adapter `rajya-sabha` (weekly) or a seeded 245-row roster loaded through manual import with its Source marked "seeded".
2. Members link to the 245 seat Positions from 8.3; nominated members sit under India.
3. Rajya Sabha Coverage (8.9) ≥ 99%.

#### Story 8.14 — Person Page
**As** Aman, **I want** one clear page per Person, **so that** I see their offices and party history with sources.
**Implements:** CV-FR-9, CV-NFR-1, CV-NFR-3, CV-NFR-8; UX-DR26, UX-DR27, UX-DR28; V8; C4.
##### Acceptance Criteria
1. `GET /api/views/person/:id` returns Person, aliases, `lokSabhaTerms` (shown as the Lok Sabhas the person sat in, 8.12), Tenures, party history and `provenance` per Fact via `lib/data/person.ts`.
2. Route `/p/[slug]` (supersedes D29's `/p/[id]-[slug]`, same URLs) where `slug` = `<id>-<name>` (the id is parsed from the slug; a wrong name part redirects to the canonical slug).
3. `PersonTemplate` (one layout per Office rank), `ProvenanceLine` on every Fact block without a tap, and `BetaBadge` and `StaleFlag` driven by `freshness()`.
4. A photo shows only when `fieldProvenance.photo` has a licence, with author and licence shown beside it; otherwise a neutral placeholder.
5. Hindi aliases render with `lang="hi"`; missing sections show the "not available" copy.
6. Builds the `COVERAGE_PUBLIC` flag: `shared/src/flags.ts` reads it on both sides; a backend `requireCoveragePublic` pre-handler (ADMIN bypass) and a frontend page guard; tests for flag off (non-admin 404, admin 200, `noindex` header) and flag on.
7. Suppression test extended.

#### Story 8.15 — Find Your MP
**As** Neha, **I want** to pick my State and Lok Sabha Constituency, **so that** I see my MP and my State's Rajya Sabha members.
**Implements:** CV-FR-3 (picker), CV-FR-5; UX-DR32 (picker); M21.
##### Acceptance Criteria
1. `/me` shows `PlacePicker`: State → Lok Sabha Constituency.
2. `GET /api/views/jurisdiction/:code` and `/place/[code]`: a State shows its Lok Sabha MPs and Rajya Sabha members; a PC shows its MP or "Vacant since {date}"; unknown code → 404.
3. Pages revalidate every 600 s (D27).
4. `/representatives` redirects to `/me` once `COVERAGE_PUBLIC` is on (until then it is unchanged); navigation links follow the same flag; the `RepresentativeDiscovery` tests are migrated or retired with the page.
5. Behind `COVERAGE_PUBLIC`; suppression test extended.

#### Story 8.16 — MP Activity
**As** Ravi, **I want** each MP's attendance, questions, debates and private member bills, **so that** I can report on their work from the record.
**Implements:** CV-FR-11; D34 `activity`.
##### Acceptance Criteria
1. `ActivityRecord` (personId, legislature, session, kind, value, provenance columns) by migration.
2. Adapter `activity` (weekly) reads sansad.in and PRS; both are in the `Source` register with licence and attribution; PRS records match MPs by name + Constituency + Lok Sabha number, unmatched rows go to review.
3. The Person page shows an Activity section with each figure linked to its Source; where a legislature publishes nothing it shows "not published by this legislature".

### Epic 9: Who governs India and every State

#### Story 9.1 — Office Catalogue
**As** Aman, **I want** every public Office to exist before its holder is known, **so that** gaps are visible rather than hidden.
**Implements:** CV-FR-2; D10.
##### Acceptance Criteria
1. `backend/prisma/data/office-catalogue.json` enumerates every Union and State Office in CV-FR-2 (per State/UT where applicable), each with Layer, Tier and Constitutional Citation where one exists.
2. A seed step creates the Positions from it, idempotently; a test asserts the per-Layer and per-Tier counts in the file.
3. `Portfolio` (tenureId, ministry name, from, to, provenance columns) by migration.
4. The 8.9 admin report includes the new Positions.

#### Story 9.2 — Top Constitutional Offices
**As** Aman, **I want** the President, Vice President, PM, presiding officers and Leaders of Opposition current within two days, **so that** the most-asked answers are always right.
**Implements:** CV-FR-4 (48 h offices); M5.
##### Acceptance Criteria
1. `wikidata-offices` (every 6 h) covers President, Vice President (Rajya Sabha Chairman), PM, Lok Sabha Speaker and Deputy Speaker, Rajya Sabha Deputy Chairman, and the Leaders of Opposition in both Houses, with full history.
2. A fixture of a change of holder is applied in one run; manual import is the documented fallback.
3. Regression fixture: the Rajya Sabha Deputy Chairman (empty on 2026-12-16) has a sourced holder.

#### Story 9.3 — CMs and Governors
**As** Aman, **I want** every State's CM and Governor current within two days, **so that** headline changes show quickly.
**Implements:** CV-FR-6 (CM, Governor/LG), CV-FR-8 (history).
##### Acceptance Criteria
1. `wikidata-offices` covers the 31 CM and 36 Governor/LG/Administrator Positions with full history, every 6 h. *(9.1: only 28 States + Delhi, J&K and Puducherry have a CM.)*
2. An open-ended Wikidata statement is never treated as current on its own: if a later holder is already recorded, the proposal goes to review.
3. CM and Governor Coverage (8.9) ≥ 98% per State.

#### Story 9.4 — Union Council of Ministers
**As** Ravi, **I want** every Union Minister and Minister of State with dated portfolios, **so that** I can see a reshuffle as it happened.
**Implements:** CV-FR-4 (ministers), CV-FR-2 (portfolios).
##### Acceptance Criteria
1. Adapter `union-ministers` reads the official Council of Ministers list (pmindia.gov.in or Cabinet Secretariat) at least daily, with fixture tests; manual import is the fallback.
2. A reshuffle fixture closes the old `Portfolio` rows and opens new ones; nothing is overwritten.

#### Story 9.5 — State Roster Engine and Pilot States
**As** Ravi, **I want** State councils of ministers from official sites, **so that** I can report on any State cabinet.
**Implements:** CV-FR-6 (State Ministers); D34 `state-rosters`; M6.
##### Acceptance Criteria
1. `state-rosters` is one generic HTML-table scraper driven by `adapters/state-rosters/<IN-xx>.json` selector configs.
2. Three pilot States (chosen from those reachable in spike S1/S2 notes) have configs and fixture tests and load ministers with portfolios.
3. Configs are `expansion` adapters, so the queue-size pause (8.8) applies.

#### Story 9.6 — State Rosters for Remaining States
**As** Ravi, **I want** every State's ministers, **so that** no State is missing.
**Implements:** CV-FR-6 (State Ministers); M6.
##### Acceptance Criteria
1. Remaining States are added in batches of up to 8, each batch a checklist with one config and fixture per State.
2. A State whose site cannot be scraped is loaded by manual import and listed as such in the story file.
3. State Minister Coverage per State appears in the 8.9 report (Tier B, no target).

#### Story 9.7 — Constitutional Bodies and Union Secretaries
**As** Aman, **I want** the heads of constitutional and key statutory bodies and the senior civil service named, **so that** I know who runs the institutions.
**Implements:** CV-FR-4 (bodies, Cabinet Secretary, Union Secretaries); M6.
##### Acceptance Criteria
1. Adapter `union-bodies` (weekly, official sites) or manual import covers CAG, CEC and ECs, UPSC, Finance Commission, NHRC, CVC, CIC, RBI Governor, Cabinet Secretary and Union Secretaries; each body names its path in the story file.
2. Regression fixture: CAG, CEC and Cabinet Secretary (empty on 2026-12-16) have sourced holders.

#### Story 9.8 — Supreme Court Judges
**As** Priya, **I want** the Supreme Court bench and the CJI with tenures, **so that** I can show who sits on the court.
**Implements:** CV-FR-4 (SC, CJI); D34 `judges`; V7.
##### Acceptance Criteria
1. Adapter `judges` (weekly) reads sci.gov.in for SC judges; the CJI is also kept by `wikidata-offices` every 6 h for the 48 h target.
2. DOB is stored only from official profiles, with provenance; retirement dates come from `lib/data/derived.ts` and show as "computed from date of birth, 65-year rule".
3. Regression fixture: the CJI (empty on 2026-12-16) has a sourced holder.

#### Story 9.9 — High Court Judges
**As** Priya, **I want** every High Court's Chief Justice and judges, **so that** State courts are covered.
**Implements:** CV-FR-6 (HC); M6.
##### Acceptance Criteria
1. `judges` gains per-court configs: three pilot High Courts first, then the rest in batches, each with a fixture.
2. HC Chief Justices are Tier A (Coverage ≥ 98%); judges are Tier B; retirement uses the 62-year rule.

#### Story 9.10 — Other State Office Holders
**As** Aman, **I want** each State's Speaker, Chief Secretary, DGP and State Election Commissioner, **so that** the State page is complete.
**Implements:** CV-FR-6 (Speaker, Deputy Speaker, Chief Secretary, DGP, SEC).
##### Acceptance Criteria
1. Holders arrive via `state-rosters` configs or manual import, each with a Source.
2. Tier B, except the Speaker, who is Tier A (CV-PRD Glossary; 9.1 D-3). Offices without a holder or Vacancy are reported as a coverage shortfall in the 8.9 report and show "not available". Each UT Office in the 9.1 catalogue is confirmed against an official source when its holder is loaded (9.1 review).

#### Story 9.11 — Office Page
**As** Aman, **I want** a page per Office, **so that** I see what it does and who has held it.
**Implements:** CV-FR-2, CV-FR-8.
##### Acceptance Criteria
1. `GET /api/views/office/:id` and `/o/[id]`: powers, Constitutional Citation, current holder or "Vacant since {date}", past holders with provenance.
2. Dates before `historyFrom` show "no record before {year}".
3. Behind `COVERAGE_PUBLIC`; suppression test extended.

#### Story 9.12 — State Page and Time Travel
**As** Priya, **I want** a State's leadership on any past date, **so that** I can show how it changed.
**Implements:** CV-FR-8; CV-UJ-4.
##### Acceptance Criteria
1. `/place/IN-xx` adds Governor, CM, ministers with portfolios, Speaker, HC Chief Justice, Chief Secretary and DGP. *(9.1 D-5: a High Court's Positions sit under its principal seat only, so Goa, Punjab, Haryana and the North-East States need a court-to-States mapping to show their HC.)*
2. `?on=YYYY-MM-DD` shows holders on that date using Part I's last-known-state and approximate-date rules.
3. Maharashtra on 2019-06-01 shows that date's CM and Governor.
4. Suppression test extended.

### Epic 10: Elections, MLAs and affidavits

**Prerequisite:** spike S2 (ECI reachability; ADR permission requested).

#### Story 10.1 — Election Model and Existing Election Data
**As** Kush, **I want** elections modelled per State without breaking today's election pages, **so that** results can be tracked safely.
**Implements:** V1; M10, M11.
##### Acceptance Criteria
1. A verified backup (8.1) is taken first. Migration: `Election` gains `jurisdictionId`, `status` (`scheduled | counting | declared`) and `kind` (`general | bye`); uniqueness becomes `(jurisdictionId, year, type, kind)`.
2. Backfill: existing Lok Sabha rows → `IN`, `general`, `declared`; State rows derived from `StateAssemblyElection` → that State's Jurisdiction.
3. `ElectionResult`, `ElectionSummary`, `PartyElectionResult`, `StateElectionResult` and `StateAssemblyElection` stay unchanged; `routes/elections.ts`, `lib/data/elections.ts` and the Elections hub keep working (existing tests green).
4. ADMIN action to set an Election's `status`, writing `auditEvent`.
5. Rollback note in the migration folder.

#### Story 10.2 — Assembly Constituencies and Seats
**As** Neha, **I want** my Assembly Constituency and its seat on record, **so that** I can find my MLA.
**Implements:** CV-FR-1 (ACs); P7; M1.
##### Acceptance Criteria
1. From a committed ECI file with its Source: every current Assembly Constituency as `AC-IN-xx-<no>` with reservation and validity dates; count asserted (about 4,120).
2. One Tier A seat Position per AC, count asserted; seats listed for areas such as PoK follow the official listing.

#### Story 10.3 — Candidate Records
**As** Neha, **I want** each candidacy kept per election, **so that** later elections never erase earlier ones.
**Implements:** CV-FR-10 (model, results); D12; C2.
##### Acceptance Criteria
1. A verified backup (8.1) is taken first. Migration adds `CandidateRecord` (person, election, constituency, party, votes, vote share, result, provenance columns).
2. `ElectionCandidate` rows migrate into `CandidateRecord`; every consumer (`grep -rn ElectionCandidate backend/src frontend/src shared/src`, incl. `lib/data/elections.ts`) moves to `CandidateRecord`; then `ElectionCandidate` is dropped.
3. Definition of Done passes.

#### Story 10.4 — Affidavit Model and the No-Case View
**As** Neha, **I want** each affidavit kept per election, **so that** I can compare filings over time.
**Implements:** CV-FR-10 (model); D12, P6; C2.
##### Acceptance Criteria
1. A verified backup (8.1) is taken first. Migration adds `Affidavit` and `AffidavitCase` with provenance columns.
2. `Person.assets` and `Person.criminalCases` move into them where Source and election are known; the rest is exported to a CSV in `~/backups/loktantra/` (path in the story file) and both columns are dropped.
3. Every consumer moves to `lib/data/affidavit.ts`: `lib/data/profiles.ts`, `lib/data/accountability.ts`, `services/discovery.service.ts`, `lib/updater/apply/person.ts`, `lib/updater/rules/person.ts`, `AffidavitPanel.tsx`, `RepresentativeDiscovery.tsx`, `accountability-model.ts`, plus any other `grep` hit.
4. A group database view exposes holder and candidate fields with no case columns; a P6 test fails if any group, table, CSV or Answer Card column key refers to cases.

#### Story 10.5 — Per-Field Policy and Election Mode
**As** Kush, **I want** results weeks handled by rules, **so that** I review only what needs a human.
**Implements:** CV-FR-21 (policy); D20, D35, P5.
##### Acceptance Criteria
1. `lib/updater/rules/policy.ts` maps `Entity.field` keys to `auto | review`; `AffidavitCase.*` and Affidavit asset fields are `review` on first import per election; identical re-fetches only bump `lastCheckedAt`.
2. While a State's `Election.status` is `counting` or `declared`, the guard's expected turnover is that State's seat count; the run is held only for zero items or more proposals than seats.

#### Story 10.6 — Identity Matching at Scale
**As** Kush, **I want** one Person per human across all Sources before bulk imports, **so that** pages never split or merge people wrongly.
**Implements:** CV-FR-12; D15 (matching); C3, C5.
##### Acceptance Criteria
1. Migration enables `pg_trgm` and adds a GIN index on `PersonAlias.name` (table from 8.4); `lib/updater/match.ts` scoring runs in SQL with the same thresholds; existing match tests green.
2. `MergeLog` by migration; Kush can undo a merge from the Review Queue with no data loss.
3. Matching uses public fields only (name, Constituency, party, election year, declared age); a relative's name is never a key.
4. A duplicate-rate query (same normalised name + birth year or same ExternalId on two Persons) is added to the 8.9 admin report.

#### Story 10.7 — Election Results Feed
**As** Neha, **I want** results and new MLAs and MPs to appear as declared, **so that** the record is current on results day.
**Implements:** CV-FR-6 (MLAs), CV-FR-5 (bye-elections); D34 `eci-results`; CV-UJ-5; M11.
##### Acceptance Criteria
1. Adapter `eci-results` runs every 15 min while an Election is `counting` (set by the 10.1 admin action), otherwise on manual trigger; manual import is the fallback.
2. It proposes `CandidateRecord`s and winner Tenures; a winner's Tenure closes the predecessor's Tenure on the result date.
3. Edge cases with fixtures: NOTA is stored as a result row, not a Person; withdrawn and rejected nominations are recorded as such; a tie follows the declared result; a re-poll supersedes the earlier count.
4. A source outage mid-count fails the run with no partial apply.
5. Matched sitting members auto-apply; new Persons go to review grouped by Constituency and may be bulk-approved (8.10).

#### Story 10.8 — Lok Sabha Results History
**As** Priya, **I want** every Lok Sabha election's results, **so that** history has votes, not just winners.
**Implements:** CV-FR-8, CV-FR-10 (results); C5.
##### Acceptance Criteria
1. Adapter `eci-stats` (manual import only) parses the ECI statistical report formats (constituency-wise detailed results, xlsx and PDF tables; the format per year is listed in the story file) with one fixture per format; candidate names and parties go through the allow-list and privacy test.
2. All Lok Sabha general election results load through it, matched with 10.6.
3. A 30-row sample is checked against the source and recorded; the duplicate-rate query does not rise.
4. *(From 8.12.)* Winners of the 1st–17th Lok Sabha become closed Tenures with seat, party and `termNo`, checked against `Person.lokSabhaTerms`. *(From the 8.12 review.)* The people of 8.12 have no State or seat and often no birth date, so a name plus the House number in `lokSabhaTerms` is a matching key; `LISTED` (the public list) is revisited, because every former member then has a Tenure.
5. *(From 8.12.)* Constituencies that no longer exist (pre-2008 delimitation) become closed PC Jurisdictions and seat Positions with `validTo`; each PC seat Position's `historyFrom` is the earliest Lok Sabha loaded for it.

#### Story 10.9 — Assembly Results History
**As** Priya, **I want** Assembly results and MLAs since 2004, **so that** Time Travel works for assemblies.
**Implements:** CV-FR-6 (MLAs), CV-FR-8; C5.
##### Acceptance Criteria
1. Assembly results from 2004 load through `eci-stats` (10.8), matched with 10.6, in batches of up to 8 States; each batch is a checklist in the story file and may be its own dev session.
2. Each batch records a 30-row sample check and a duplicate-rate check; winners become MLA Tenures; each seat's `historyFrom` is set.
3. MLA Coverage (8.9) ≥ 98% per State after its latest election is loaded.

#### Story 10.10 — Affidavits Feed
**As** Neha, **I want** each candidate's declared assets, education and cases, **so that** I can check before I vote.
**Implements:** CV-FR-10 (data); D34 `affidavits`; CV-NFR-11, CV-NFR-13; M8, M9.
##### Acceptance Criteria
1. Parse path: structured MyNeta data only once ADR permission is recorded in the `Source` register, else structured ECI fields; scanned PDFs are not OCR'd and come in by manual import only.
2. Case text is a `freeTextFields` entry passed through `redactPII()`; a PII fixture (phone, PAN, address, a relative's name) must come out masked; ADR's "serious" tag is not stored.
3. Review budget per election: 30 random first-import affidavits are reviewed individually, the rest bulk-approved via 8.10; the queue-size pause applies.

#### Story 10.11 — Find Your MLA and See Affidavits
**As** Neha, **I want** my MLA, the candidates, their results and affidavits, **so that** I know who I am voting for.
**Implements:** CV-FR-9 (results), CV-FR-10 (display), CV-FR-3 (AC picker); UX-DR30; CV-UJ-2.
##### Acceptance Criteria
1. `/me` picker extends to Assembly Constituency; `/place/AC-…` shows the MLA (or Vacancy) and candidates with votes and vote share.
2. The Person page lists Candidate Records (votes, vote share, result) and an Affidavit section per election; `AffidavitCases` shows "Declared in affidavit of {year}; later outcome not tracked by LokTantra", sections and status as filed, and the filing link.
3. A Suppression on any case or asset field removes it from the page and Ask; suppression test extended; behind `COVERAGE_PUBLIC`.

#### Story 10.12 — Members of Legislative Councils
**As** Aman, **I want** MLCs listed for States with a Council, **so that** the legislature is complete.
**Implements:** CV-FR-6 (MLCs); M1.
##### Acceptance Criteria
1. Council seat Positions for the six States with Legislative Councils, counts asserted.
2. Current members via State sites or manual import, with Source; MLC Coverage (8.9) ≥ 98% per such State.

### Epic 11: Districts (beta)

**Prerequisite:** spike S4 (District-to-Constituency mapping source).

#### Story 11.1 — District Import and Linking
**As** Aman, **I want** every District on record with its official code, **so that** I can find mine.
**Implements:** CV-FR-1 (Districts); D34 `lgd`; P7; M1, M12.
##### Acceptance Criteria
1. Adapter `lgd` parses an LGD District file uploaded by manual import; the import date is on the Source retrieval.
2. Districts become `LGD-<code>` Jurisdictions under their State; existing `District` rows and `PinCode.districtId` are linked to them (backfill, unmatched rows listed in the story file).
3. A split closes the old District (`validTo`) and opens the new ones; aliases (e.g. Aurangabad / Chhatrapati Sambhajinagar) go to `JurisdictionAlias`.
4. Three Tier B Positions per District (DM/Collector, SP or Commissioner, Principal District Judge), count asserted.

#### Story 11.2 — District to Constituency Mapping
**As** Aman, **I want** my District page to list its MLAs and MP, **so that** I see all my representatives in one place.
**Implements:** CV-FR-7 (District page links); M12.
##### Acceptance Criteria
1. `DistrictConstituency` (many-to-many, with Source per spike S4) by migration, loaded by manual import.
2. Every current AC and PC maps to at least one District; exceptions are listed.

#### Story 11.3 — District Audit Gate
**As** Kush, **I want** a State's District entries shown only after a sample check, **so that** wrong names do not go public.
**Implements:** CV-FR-7 (audit gate); V4.
##### Acceptance Criteria
1. `AuditSample` (layer, jurisdiction, holder, second Source, verdict, checkedBy, checkedAt) by migration; this story owns the model.
2. An ADMIN action draws 30 of a State's District holders (all if fewer); Kush records each verdict against a second Source; the result shows with its Wilson 95% interval.
3. `lib/data` returns a State's District holders only after its sample passes (≥ 90% correct `[ASSUMPTION]`); before that District Offices show "not available".

#### Story 11.4 — District Officers Engine and Pilot States
**As** Aman, **I want** District officers from official sites, **so that** I know who runs my District.
**Implements:** CV-FR-7 (data); D34 `district-officers`; M6.
##### Acceptance Criteria
1. Adapter `district-officers` uses one selector config per State over District NIC sites, weekly; configs are `expansion` adapters (queue-size pause).
2. Three pilot States have configs and fixtures; `sourceUpdatedAt` is stored where the page shows a date.

#### Story 11.5 — District Officers for Remaining States
**As** Aman, **I want** every State's Districts covered, **so that** no District is missing.
**Implements:** CV-FR-7 (data); M6.
##### Acceptance Criteria
1. Remaining States in batches of up to 8, one config and fixture per State; unscrapable States listed and loaded by manual import where possible.
2. District Coverage per State appears in the 8.9 report.

#### Story 11.6 — District Page
**As** Aman, **I want** a District page that is honest about freshness, **so that** I know how far to trust it.
**Implements:** CV-FR-7 (display), CV-FR-8 (District Time Travel), CV-FR-3 (District picker), CV-NFR-12; UX-DR27; CV-UJ-1; M13.
##### Acceptance Criteria
1. `/place/LGD-…` shows DM, SP and Principal District Judge with `BetaBadge`, the District's MLAs and MP (11.2), and the State government; `/me` picker extends to District.
2. `StaleFlag` after 60 days without re-confirmation; hidden after 180 days (via `freshness()`).
3. `?on=` works for District pages with Part I rules.
4. Behind `COVERAGE_PUBLIC`; suppression test extended.

### Epic 12: Ask about anyone in power

Builds on Epics 8–11. **Prerequisite for 12.10:** spike S3 (PIN source). Decided 2026-12-26: data.gov.in PIN areas laid over constituency maps, see `12-10-pin-code-helper.md`.

#### Story 12.1 — Search People and Places
**As** Aman, **I want** to find any Person or place by any common spelling, **so that** I reach the right page.
**Implements:** CV-FR-3 (search), CV-NFR-5; D15, D26; M14.
##### Acceptance Criteria
1. GIN trigram index on `JurisdictionAlias.name` (the `PersonAlias` index exists from 10.6).
2. People: the existing `/api/search` gains a `people` result type. Places: `GET /api/places/lookup?q=` (D26). `q` 2–100 chars, `limit` ≤ 100.
3. Tests: ranking order on a fixture, Hindi and English spellings, a transliteration variant, empty and too-short queries (400).

#### Story 12.2 — Ask Router and the Office-Holder Intent
**As** Aman, **I want** "Who is the CM of Bihar?" answered from the record, **so that** the answer is checkable.
**Implements:** CV-FR-13; D23, D24, P10; M13, M15.
##### Acceptance Criteria
1. `AskIntent` enum in `shared/`; `lib/answer/route-intent.ts` resolves patterns plus alias lookup; otherwise the LLM returns `{intent, slots}`; invalid or unknown LLM output falls through to the existing RAG path, and if that finds nothing, a Gap (12.6).
2. `intents/office-holder.ts` end to end: query, template, `holder` block (with `beta: true` for District Facts), `sources[]` with `sourceUpdated` and `lastChecked`.
3. The frontend Answer Card renders the `holder` block with `ProvenanceLine`.
4. Backward compatibility: stored cards without the new fields still render; Part I Ask tests stay green; Constitution and civics questions keep the RAG path.
5. While `COVERAGE_PUBLIC` is off, people-and-office intents serve non-ADMIN callers from the existing RAG path only.
6. Suppression test extended to the new intent.

#### Story 12.3 — More Intents: My Representatives, Person, Place
**As** Neha, **I want** "Who is my MLA?" and "Tell me about {Person}" answered, **so that** Ask covers the common questions.
**Implements:** CV-FR-13.
##### Acceptance Criteria
1. `intents/my-reps.ts`, `person.ts`, `place.ts`, each `{ patterns, slots, query, template }` with fixture tests.
2. Suppression test extended.

#### Story 12.4 — Output Checker
**As** Kush, **I want** no unsourced name, number or date shown, **so that** Ask stays trustworthy.
**Implements:** CV-FR-13 (checker); D23 step 4; M16.
##### Acceptance Criteria
1. `lib/answer/check.ts` runs once in the route. Normalisation: dates to ISO; numbers to digits incl. lakh/crore and Indian grouping; names via `normalizeName()` matched against the row's names and aliases.
2. A table-driven test set of at least 20 accept and 20 reject cases.
3. A failing card ships with template text only; the failure is logged.

#### Story 12.5 — LLM Daily Cap
**As** Kush, **I want** LLM spend capped without breaking answers, **so that** Ask stays affordable.
**Implements:** CV-NFR-7; D28; M16.
##### Acceptance Criteria
1. `lib/answer/cap.ts`: Redis counter, limit `ASK_LLM_DAILY_CAP` (default 1000), reset at IST midnight; covers intent parsing, the `why` line and RAG generation.
2. Past the cap, or if Redis is unavailable, no LLM call is made: routing is pattern-only and card text template-only; answers keep working (tests for both).

#### Story 12.6 — Disambiguation, Gaps and Declines
**As** Aman, **I want** Ask to say when it is unsure or has no data, **so that** I am never misled.
**Implements:** CV-FR-14; D24; M15.
##### Acceptance Criteria
1. Multiple matches return `choices`, rendered as buttons; picking one answers.
2. Unanswered questions return "No sourced answer found", name the missing Office or Layer, and write a `Gap` row (intent, slots, question text kept 90 days, no IP).
3. ADMIN Gap view: counts by Office and Layer.
4. Opinion and prediction questions get a neutral decline with related factual questions; "Is {Person} corrupt / a criminal?" returns the fixed template (declared cases with year and link, or "not available"), never yes or no.

#### Story 12.7 — Fresh Answer Cards
**As** Aman, **I want** a shared card to reflect changes, **so that** I never share a stale answer.
**Implements:** D25; M15.
##### Acceptance Criteria
1. `AnswerCard` gains an `entityRefs` column by migration; new cards record it.
2. An `EntityEvent` (including a Suppression) on a referenced entity marks the card stale; the next request rebuilds it.
3. Cards stored before this migration (incl. `offline:` keys) are rebuilt on their next request.

#### Story 12.8 — Group Pages and Table Cards
**As** Ravi, **I want** a cabinet or assembly as a sortable table, **so that** I can compare on public-record facts.
**Implements:** CV-FR-15, CV-NFR-4; UX-DR29; P6; CV-UJ-3.
##### Acceptance Criteria
1. `GET /api/groups/:kind/:id?sort=&limit=&offset=` (limit ≤ 100; sort allow-list: name, party, Constituency, Tenure length, declared assets, attendance; other keys → 400) and `/groups/[kind]/[id]` with `DataTable`.
2. Default order is protocol order where defined, else alphabetical; the page states which.
3. Ask returns a `table` block for group questions, rendered by the Answer Card; no criminal-case column, sort or field anywhere (P6 test extended).
4. Behind `COVERAGE_PUBLIC`; suppression test extended.

#### Story 12.9 — CSV Export
**As** Ravi, **I want** to export a group table with sources, **so that** I can work with it offline.
**Implements:** CV-FR-15 (export).
##### Acceptance Criteria
1. `GET /api/groups/:kind/:id.csv` streams UTF-8 with BOM, a Source column, and cells starting with `= + - @` escaped against formula injection.
2. Over 5,000 rows: the first 5,000 are sent with header `X-Truncated: true` and a final note row.
3. Suppressed and case fields never appear (tests).

#### Story 12.10 — PIN Code Helper
**As** Neha, **I want** to type my PIN code, **so that** I find my constituencies faster.
**Implements:** CV-FR-3 (PIN); UX-DR32 (PIN helper); M14.
##### Acceptance Criteria
1. Spike S3's source is in the `Source` register. A verified backup (8.1) is taken first. Migration adds `PinCodeConstituency` (many-to-many) and moves data off `PinCode.constituencyId`, whose consumers are migrated; `PinCode` stays as the PIN entity.
2. `GET /api/places/lookup?pin=` returns candidate Districts and Constituencies marked approximate; a malformed PIN → 400; an unknown PIN → empty result with a message.
3. `/me` PIN helper shows the candidates and the Source name; the user confirms one.

### Epic 13: Trust, corrections and launch gates

Depends on all earlier epics. 13.10 is the launch gate.

#### Story 13.1 — Coverage Snapshots and Page
**As** Aman, **I want** to see how complete and fresh the record is, **so that** I know what LokTantra can and cannot tell me.
**Implements:** CV-FR-17; D36; UX-DR33.
##### Acceptance Criteria
1. Daily worker job writes `CoverageSnapshot` from `lib/data/coverage.ts` (8.9).
2. `GET /api/coverage` (revalidate 3,600 s) and `/coverage`: every Tier and District with equal prominence; Local Body "not covered"; the page shows its refresh time.

#### Story 13.2 — Monthly Accuracy Audit
**As** Kush, **I want** a monthly independent check, **so that** accuracy is measured, not assumed.
**Implements:** CV-NFR-2; V4.
##### Acceptance Criteria
1. A monthly worker job draws 30 current Office Holders per Layer into `AuditSample` (from 11.3).
2. Kush records each verdict against a second Source; `/coverage` shows the latest result per Layer with its Wilson 95% interval; Tier A target ≥ 98%.

#### Story 13.3 — Feed Health Alerts
**As** Kush, **I want** to know at once when a Source breaks, **so that** stale or wrong data does not pile up.
**Implements:** CV-FR-18 (alerts); D39.
##### Acceptance Criteria
1. Alerts on the admin observability page for: a failed run, a schema mismatch, a held run, and a Source silent for more than twice its cadence.
2. Manual task (outside the repo): add LokTantra API health to deskpet `CHECKS`.

#### Story 13.4 — Error Report Intake
**As** a reader, **I want** my error report to reach the reviewer reliably, **so that** it gets fixed.
**Implements:** CV-FR-19 (backend); D19; M17.
##### Acceptance Criteria
1. Migration: `ChangeProposal` gains `kind` (`source | error_report | hand_entry`, default `source` for existing rows); error reports attach to a daily synthetic `UpdateRun` named `error-reports`.
2. Fact reference format `Entity.field#id` (P5), validated by Zod.
3. `POST /api/reports`: JSON only, rate class `report` (5/min/IP), honeypot (filled → 204, dropped), the 21st open report on one Fact → 409; no email or IP stored; status token stored hashed; `GET /api/reports/:token`.

#### Story 13.5 — Report an Error UI
**As** a reader, **I want** to report a wrong Fact in a few taps, **so that** it gets fixed.
**Implements:** CV-FR-19 (UI); UX-DR31; CV-UJ-6.
##### Acceptance Criteria
1. `ReportError` sheet on every Fact block of `/p`, `/o`, `/place`, `/groups` and the Answer Card `holder` and `table` blocks.
2. `/report/[token]` shows status; report text is never published.

#### Story 13.6 — Hand Entry and Report Counts
**As** Kush, **I want** to enter a breaking change by hand and see report patterns, **so that** I can act fast and spot campaigns.
**Implements:** CV-FR-21 (hand entry), CV-FR-4 (breaking change), CV-FR-19 (per-party counts); D21; M19.
##### Acceptance Criteria
1. ADMIN hand entry creates a `ChangeProposal` (`kind: hand_entry`, Source URL required) applied through the applier; undoable; `auditEvent`.
2. The Review Queue shows Error Report counts grouped by the reported Person's party.

#### Story 13.7 — Legal Pages and Notices
**As** Kush, **I want** the legal basics live, **so that** LokTantra can name real people safely.
**Implements:** CV-FR-20; D22, V3; CV-NFR-10, CV-NFR-11.
##### Acceptance Criteria
1. `/terms`, `/privacy` (DPDP notice, grievance contact, removal requests from Persons who never held office) and `/takedown`, linked from every page footer.
2. A legal notice is entered as a `Suppression` with `noticeRef` (8.6); the takedown page states that cached pages clear within 10 minutes.
3. A header test asserts `s-maxage` plus `stale-while-revalidate` ≤ 600 s on people and place pages.

#### Story 13.8 — Map Boundary Check
**As** Kush, **I want** every map to use India's official outline, **so that** LokTantra stays within the law and neutral.
**Implements:** CV-FR-22; D32; UX-DR34.
##### Acceptance Criteria
1. `LokSabhaMap` uses only the Government of India outline, with its Source shown beside the map.
2. If no usable official outline exists, the map is removed and the Elections hub works without it.

#### Story 13.9 — Off-VM Backup and Restore Drill
**As** Kush, **I want** LokTantra's data copied off the VM, encrypted, and restorable, **so that** a disk failure is not fatal.
**Implements:** CV-NFR-6; D38.
##### Acceptance Criteria
1. `backend/scripts/backup-offsite.sh` runs nightly: the 8.1 `pg_dump` plus a Neo4j `neo4j-admin database dump` (short stop window), encrypted before upload, pushed to OCI Object Storage with credentials from env; 14 days kept.
2. A first restore into a scratch database is done and recorded; the quarterly drill is in `docs/deployment.md`.

#### Story 13.10 — Launch Gate: Go Public
**As** Kush, **I want** people pages public only when the launch gates pass, **so that** LokTantra launches safely.
**Implements:** CV-PRD §8.1 launch gates; M18.
##### Acceptance Criteria
1. Checklist recorded in the story file: Tier A Coverage meets CV-SM-1 (8.9 report); written legal sign-off recorded (13.7); District shown only for States that passed 11.3.
2. Then `COVERAGE_PUBLIC` is turned on, `noindex` removed from the new pages, navigation links shown, and `/representatives` redirects to `/me`.
