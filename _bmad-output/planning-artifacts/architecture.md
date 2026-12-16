---
stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8]
lastStep: 8
status: 'complete'
completedAt: '2026-06-09'
inputDocuments:
  - "_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-06-08/prd.md"
  - "_bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md"
  - "_bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md"
  - "_bmad-output/project-context.md"
  - "docs/database-schema.md"
  - "docs/graph-ontology.md"
  - "docs/api-reference.md"
  - "docs/etl-pipelines.md"
  - "docs/ai-rag-system.md"
  - "docs/deployment.md"
partII:
  name: coverage-expansion
  prd: "_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md"
  inputDocuments:
    - "_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md"
    - "_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/research-data-sources.md"
    - "docs/superpowers/specs/2026-12-15-ui-redesign-design.md"
    - "docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md"
    - "backend/prisma/schema.prisma"
  stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8]
  lastStep: 8
  status: 'complete'
  completedAt: '2026-12-16'
workflowType: 'architecture'
project_name: 'lok-tantra'
user_name: 'Kush'
date: '2026-06-09'
---

# Architecture Decision Document

_This document builds collaboratively through step-by-step discovery. Sections are appended as we work through each architectural decision together._

---

## 2. Project Context Analysis

### 2.1 Functional Requirements → Architectural Components

| FR | Capability | Primary Components | Key Architectural Implications |
|---|---|---|---|
| **FR-1** View national power graph | Initial graph load, centered on PM Office | Graph data API (Neo4j temporal query → JSON subgraph), Cytoscape.js renderer, layout engine | First load must fetch and lay out 50–100+ Nodes — no precedent in this codebase for a Cytoscape graph of this density. Layout algorithm choice (force-directed vs. hierarchical vs. pre-computed) is load-bearing. |
| **FR-2** Drill through connections | Expand a Node's neighbors in place | Client-side graph expansion, incremental data fetch, Cytoscape `graph-traverse` animation | Needs a lazy-expansion API: given a Node ID + date, return its 1-hop neighbors with edges. Must merge into the client-side graph without re-fetching the whole subgraph. |
| **FR-3** Person's career path | Chronological Tenure sequence | Tenure query (all Tenures for a PersonId, ordered by startDate), profile-sheet UI | Requires a **Tenure** concept in the data model — `PersonRole` is close but `Position.currentHolderId` (singular unique FK) contradicts multi-holder-over-time. See §2.4 Constraint #1. |
| **FR-4** Office powers & responsibilities | Constitutional grounding per Office | Position → ConstitutionArticle link, plain-language explainer | Relatively simple join; the `/api/constitution/explain` Claude-backed route already exists. Need a FK from `Position` to one or more `ConstitutionArticle` records (or Edge in Neo4j). |
| **FR-5** Accountability Data | ADR/MyNeta per Person | Person profile enrichment, source attribution | Data already partially modeled (`Person.criminalCases`, `Person.declaredAssets` as JSON). Template-enforced symmetry (§5 Neutrality) is a UI concern, but the API must return identical field shapes regardless of Person. |
| **FR-6** Constitutional citation inline | Tap citation → overlay explainer | Citation panel component, `ConstitutionArticle` fetch, links to `/constitution` | Low architectural risk — piggybacks on existing `/api/constitution` route. |
| **FR-7** Time Travel scrubber | Re-render full graph for any date 1947–present | **Temporal graph resolution engine** — the single hardest architectural problem. Must resolve, for every Office visible in the current viewport, which Tenure is active on the selected date. Three Office states: occupied, vacant, not-yet-established. | Drives the Tenure data model, the Neo4j temporal query pattern (§3.6 in graph-ontology.md already demonstrates this with `HOLDS_POSITION`), and the rendering performance budget. See §2.4 Constraints #1–#3. |
| **FR-8** Search the power graph | Jump to a Node by Person/Office/party, respecting Time Travel date | Graph-aware search API | Not a reuse of `/api/search` (which does BM25+KNN document retrieval). Needs a new endpoint: text query → candidate Node IDs → filter by temporal validity on the active date → return Node positions for graph centering. |

### 2.2 Non-Functional Requirements

| NFR | Source | Target | Architectural Impact |
|---|---|---|---|
| **Performance — initial load** | FR-1, Open Question #1 | Interactive on mobile within "existing performance expectations" (TBD via spike) | Graph data payload size, SSR vs. CSR strategy for the graph canvas, code-splitting Cytoscape.js (~400KB gzipped). |
| **Performance — continuous scrub** | FR-7, Open Question #1 | Re-render keeps pace with drag gesture (~16ms frame budget for 60fps, realistically ~400ms motion budget per the UX spec) | Three options: (A) full Neo4j round-trip per scrub tick — almost certainly too slow; (B) prefetch a temporal snapshot array on initial load — trades memory for latency; (C) client-side Tenure resolution from a preloaded Tenure table — fastest scrub but largest initial payload and duplicates resolution logic. |
| **Neutrality** | §5, SM-C2 | Structural/chronological treatment only; no editorial prominence | Enforced primarily at the data/template layer — API must never sort by popularity/trending; UI templates must be Person-agnostic. Architectural surface: the graph layout algorithm must not inadvertently give more visual space to one party's members. |
| **Source-verifiability** | §5, CLAUDE.md | Every fact carries provenance inline | `DataProvenance` model exists. API responses must include source + lastUpdated per field, not just per entity. |
| **Accessibility** | UX EXPERIENCE.md | Connections list (screen-reader graph traversal), 44px tap targets, reduced-motion support | Connections list needs a DOM structure that coexists with Cytoscape's `<canvas>` — either a live-region, ARIA tree, or companion list panel. Architectural because it shapes the rendering approach (pure canvas vs. canvas+DOM hybrid). |

### 2.3 Scale & Complexity Assessment

**Complexity: HIGH** — full-stack, touches every layer.

- **Data model**: Requires a new temporal concept (Tenure) that doesn't exist yet, plus rethinking `Position.currentHolderId`.
- **Dual database**: PostgreSQL as source of truth, Neo4j as derived graph projection — with no automated sync today (manual seed only). Power Explorer can't ship without a reliable PG→Neo4j sync path for Tenure data.
- **Frontend**: Cytoscape.js at a density and interactivity level never attempted in this codebase. Continuous re-rendering during scrub is an open research question for this stack.
- **New API surface**: At minimum 3 new endpoints (graph subgraph with temporal resolution, Node expansion, graph-aware search). Existing `/api/graph/hierarchy` and `/api/graph/path` are starting points but don't handle temporal resolution.
- **Historical data**: MVP scope hinges on Open Question #3 (1947 vs. ~1990 start date) — a multi-month sourcing effort, not a build task.

### 2.4 Technical Constraints

| # | Constraint | Source | Impact |
|---|---|---|---|
| 1 | **No `Tenure` model exists** in Prisma. `PersonRole(validFrom, validTo)` is the closest analog, but `Position.currentHolderId` is a unique FK — only one Person can hold a Position at a time, which structurally prevents historical Tenure tracking in PG. | `database-schema.md` §1.6–1.7 | Must either: (a) create a dedicated `Tenure` model, or (b) repurpose `PersonRole` + drop/rethink `Position.currentHolderId`. Option (b) is cleaner if `PersonRole` already carries the right fields — but it conflates "held a role" (generic) with "occupied a constitutional Office" (specific, tied to the graph). |
| 2 | **Neo4j `HOLDS_POSITION` edge already supports temporal queries** (§3.6 in graph-ontology.md). The Cypher pattern for point-in-time resolution exists. But Neo4j is manually seeded — no automated PG→Neo4j sync. | `graph-ontology.md` §6 | Power Explorer's Time Travel can query Neo4j for temporal resolution *if* the data is there. The sync gap is the real constraint — not the query capability. |
| 3 | **No continuous-scrub rendering precedent.** The only Cytoscape.js usage is `PoliticalRelationshipMap` — a small, static graph. Continuous re-rendering of 50–100+ Nodes during a drag gesture is uncharted territory. | PRD Open Question #1 | Requires a performance spike *before* architecture can commit to a rendering strategy. The PRD pre-approves a fallback: anchored-to-known-transitions scrubber instead of continuous. |
| 4 | **GraphService LRU cache (500 entries, 30-min TTL)** is in-memory — works for a single server pod but breaks under horizontal scaling. | `CLAUDE.md` Known Gaps, `graph-ontology.md` §5 | Power Explorer will hammer this cache with temporal queries. Must evaluate: is the cache even useful for temporal queries (where the date parameter changes continuously), or does it need a different caching strategy? |
| 5 | **Search infrastructure is document-oriented.** `/api/search` uses Elasticsearch BM25+KNN over text content. "Jump to a Node by name while preserving the active Time Travel date" is a temporal graph-resolution query — a different problem shape. | PRD Open Question #4, `api-reference.md` | New search endpoint needed. Can reuse ES for the text-matching step, then resolve temporal validity against Neo4j or PG. |
| 6 | **ETL ingestors lack `$transaction()` wrapping** — partial-ingest risk. No dead-letter queue handler. | `CLAUDE.md` Known Gaps | Tenure data ingestion (a new ingestor or extension of ADR/ECI) inherits this risk. Historical data is particularly sensitive to partial ingest — a half-loaded decade would silently produce wrong Time Travel results. |
| 7 | **`/power-structure` must be retired** — Power Explorer fully replaces it. Migration/redirect mechanics are an architecture concern. | PRD §6, Open Question #2 | Route redirect + component cleanup. Low risk but must be planned. |
| 8 | **Cytoscape.js is ~400KB gzipped.** Currently tree-shaken to near-zero because only `PoliticalRelationshipMap` uses it minimally. Power Explorer will be its first heavy consumer. | `CLAUDE.md` Known Gaps (lists Cytoscape as having minimal active imports) | Code-splitting strategy needed — Cytoscape should load only on the Power Explorer route, not bloat the global bundle. |

### 2.5 Cross-Cutting Concerns

| Concern | Surfaces In | Architectural Decision Needed |
|---|---|---|
| **Temporal resolution consistency** | FR-3, FR-7, FR-8 | Where does date→Tenure resolution happen? One canonical engine (Neo4j Cypher? PG query? Client-side JS?) — or does it differ by context (scrub = client, profile = server)? Inconsistent resolution across surfaces = different answers for the same date. |
| **PG↔Neo4j synchronization** | FR-1, FR-2, FR-7, data integrity | Automated sync path. Options: (a) write-through on Prisma mutations, (b) Redis event bus (planned Phase 3 per graph-ontology.md §6), (c) scheduled batch sync. Power Explorer can't tolerate stale graph data — a Person's Tenure ends in PG but Neo4j still shows them as incumbent = visually wrong graph. |
| **Accessibility DOM strategy** | FR-2 (screen-reader traversal), NFR-Accessibility | Cytoscape renders to `<canvas>` — inherently inaccessible. The UX spec's connections list needs a parallel DOM structure. Options: (a) ARIA live-region updated on focus change, (b) hidden companion `<ul>` synced with canvas state, (c) hybrid renderer (canvas for edges, DOM for Nodes). This shapes the entire rendering architecture. |
| **Neutrality at the data layer** | §5, FR-5 | API contracts must enforce template symmetry — same fields, same depth, same response shape for every Person regardless of who they are. No "featured" or "trending" sort. Layout algorithm must not cluster by party. These are API-design and algorithm-design constraints, not just UI rules. |
| **Caching strategy for temporal queries** | FR-7, NFR-Performance | The existing LRU cache keys on query string. Continuous scrubbing generates a unique date per frame — cache hit rate ≈ 0%. Need either: date-bucketing (round to nearest transition), preloaded temporal snapshots, or client-side resolution that avoids the cache entirely. |

---

## 3. Starter Template Evaluation

### Primary Technology Domain

Full-stack web application — existing, not new. Power Explorer is a feature addition to a production Next.js 14 App Router codebase.

### Starter Options Considered

| Option | Verdict |
|---|---|
| **New `create-next-app` project** | Rejected — Power Explorer inherits the existing auth, layout, design system, API conventions, DB connections, and ETL pipeline. Extracting it into a separate app would duplicate infrastructure. |
| **Monorepo extraction (Turborepo/Nx)** | Rejected — premature. Power Explorer shares pages, components, lib, and the Prisma client with the rest of the platform. No isolation boundary justifies the overhead. |
| **Build within existing `src/`** | ✅ Selected — Power Explorer lives at `src/app/power-structure/` (replacing the existing route), with feature-scoped components under `src/components/power-explorer/`, new API routes under `src/app/api/graph/`, and data-model changes in `prisma/schema.prisma`. |

### Selected Starter: Existing LokTantra Codebase

**Rationale:** Every architectural decision a starter template normally makes — language, framework, styling, routing, auth, database, API patterns, deployment — is already made and running. Power Explorer extends this stack.

**Architectural Decisions Locked by the Existing Stack:**

| Category | Decision | Source |
|---|---|---|
| Language & Runtime | TypeScript (strict), Node.js ≥ 18 | `tsconfig.json`, `package.json` |
| Framework | Next.js 14, App Router | `next.config.js` |
| Styling | Tailwind CSS + custom design tokens (saffron/navy/chakra), Framer Motion | `tailwind.config.ts`, UX DESIGN.md |
| State Management | Zustand | `src/store/` |
| Database (relational) | PostgreSQL + Prisma ORM | `prisma/schema.prisma` |
| Database (graph) | Neo4j + custom GraphService | `src/lib/services/graph.service.ts` |
| Search | Elasticsearch 9 (BM25+KNN) + Fuse.js fallback | `src/lib/search/` |
| Auth | NextAuth.js v4 (Google OAuth + email/password) | `src/lib/auth/` |
| API conventions | REST, Zod validation, try-catch, pagination (limit/offset, max 100) | `CLAUDE.md` audit rules |
| Graph visualization | Cytoscape.js (existing but minimal usage) | `src/components/graph/` |
| ETL / Queue | BullMQ + Redis | `src/worker/`, `src/lib/etl/` |
| Deployment | Docker Compose (local), Kubernetes (prod) | `infra/k8s/`, `infra/terraform/` |

**Decisions NOT yet made (Power Explorer–specific):**

| Category | Open Question |
|---|---|
| Tenure data model | New `Tenure` model vs. extended `PersonRole` |
| Temporal resolution engine | Neo4j vs. PG vs. client-side |
| PG→Neo4j sync strategy | Write-through vs. event bus vs. batch |
| Cytoscape.js rendering strategy | Pure canvas vs. canvas+DOM hybrid |
| Scrub rendering approach | Continuous vs. anchored-to-transitions |
| Graph-aware search | New endpoint shape |
| Code-splitting for Cytoscape | Dynamic import strategy |

**Note:** There is no initialization command — the project is already initialized. The first implementation story should be the data-model migration (Tenure), not scaffolding.

---

## 4. Core Architectural Decisions

### Decision Priority Analysis

**Critical Decisions (Block Implementation):**
1. Tenure data model shape (Decision 1)
2. Temporal resolution engine (Decision 2)
3. PG→Neo4j synchronization (Decision 3)
4. Cytoscape.js rendering strategy (Decision 4)
5. Scrub rendering approach (Decision 5)

**Important Decisions (Shape Architecture):**
6. Code-splitting for Cytoscape.js (Decision 6)
7. Graph-aware search (Decision 7)
8. Continuous data updates (Decision 8)
9. Separate backend and frontend apps (Decision 9)

**Deferred Decisions (Post-MVP):**
- Redis-backed rate limiter migration (existing Known Gap — not Power Explorer–specific)
- OpenTelemetry tracing integration (planned per AUDIT.md)
- State-level / MP-MLA graph expansion (PRD §8.2 — expansion wave 2–3)
- Elasticsearch on the production VM (Power Explorer search uses the Neo4j fulltext index, Decision 7). Neo4j is deployed with the app in Story 5.5.
- Alert delivery beyond the admin dashboard (email/Telegram)

### Data Architecture

#### Decision 1: Tenure Data Model — New `Tenure` Model ✅

**Decision:** Create a dedicated `Tenure` model in Prisma rather than extending `PersonRole`.

**Schema:**
```prisma
model Tenure {
  id                   String    @id @default(cuid())
  personId             String
  positionId           String
  startDate            DateTime
  endDate              DateTime?
  startDateApproximate Boolean   @default(false)
  mechanism            String?   // "elected", "appointed", "succeeded", "reshuffled"
  
  person               Person    @relation(fields: [personId], references: [id], onDelete: Cascade)
  position             Position  @relation(fields: [positionId], references: [id], onDelete: Restrict)
  
  @@index([personId])
  @@index([positionId])
  @@index([positionId, startDate, endDate])  // temporal resolution index
  @@index([personId, startDate])             // career path index
}
```

**Rationale:** Tenure is the backbone of Time Travel (FR-7) and career paths (FR-3) — it deserves its own model with dedicated temporal indexes rather than being overloaded onto `PersonRole` (which also covers committee memberships, bureaucratic postings, and other non-constitutional roles). `Position.currentHolderId` (the existing unique FK) becomes a derived query: `SELECT * FROM Tenure WHERE positionId = X AND endDate IS NULL`.

**Affects:** Prisma schema migration, Neo4j `HOLDS_POSITION` sync, ETL ingestor for historical data, all Power Explorer API routes.

#### Decision 2: Temporal Resolution Engine — Hybrid (Client Optimistic + Server Authoritative) ✅

**Decision:** Preload the Tenure table to the client for continuous scrub rendering; validate against Neo4j on scrub release and for all server-rendered surfaces.

**How it works:**
- **Initial load:** Fetch all Tenures for visible Offices (national layer ≈ 60–80 Offices × avg 5 Tenures ≈ 300–400 rows, ~50KB payload). Client stores this in a Zustand slice.
- **During scrub (drag):** Client-side JS resolves `date → active Tenure` per Office. Cytoscape re-renders locally at 60fps. No server round-trips.
- **On scrub release:** Fire a server validation request. Neo4j runs the §3.6 Cypher pattern and returns the authoritative subgraph. Client corrects any discrepancies (covered by the `time-rewind` motion).
- **Profile sheets, career paths:** Always server-resolved via Neo4j for full accuracy.

**Rationale:** Continuous scrub at 60fps is the UX's emotional payload — can't sacrifice it to server round-trips (~50–200ms each). But duplicating resolution logic without validation is a consistency risk. The hybrid makes the client optimistic and the server authoritative. The Tenure payload is trivially small.

**Consistency contract:** The client resolver must implement the exact same rules as Neo4j's Cypher: startDate inclusive, last-known-state for gaps, three Office states (occupied/vacant/not-yet-established). Tests must prove parity.

**Affects:** New Zustand store slice (`useTenureStore`), client-side resolver module, `/api/graph/temporal` endpoint, profile-sheet data fetching.

#### Decision 3: PG→Neo4j Synchronization — Redis Event Bus (Async) ✅

**Decision:** Prisma write → publish event to Redis → sync worker consumes and updates Neo4j.

**How it works:**
- Every Tenure create/update/delete in Prisma publishes a `tenure:changed` event to a BullMQ queue.
- A new sync worker (`src/worker/neo4j-sync.ts`) consumes these events and runs Cypher `MERGE` statements to upsert `HOLDS_POSITION` edges.
- Same pattern extends to other entity changes (Person, Position, Institution) as needed.

**Rationale:** The BullMQ/Redis infrastructure already exists. Seconds-level eventual consistency is fine — Tenure data changes infrequently (cabinet reshuffles, not real-time events). Write-through would couple every write to Neo4j availability. Batch sync is too slow for demo workflows.

**Failure handling:** Failed sync events retry via BullMQ's built-in retry mechanism. After exhausted retries, events land in a dead-letter queue (addresses the existing Known Gap about missing DLQ handling). Admin dashboard shows sync lag.

**Affects:** New BullMQ queue (`neo4j-sync`), new worker file, Prisma middleware or service-layer hook to publish events, admin observability for sync health.

### Frontend Architecture

#### Decision 4: Cytoscape.js Rendering — Pure Canvas + Hidden Companion DOM List ✅

**Decision:** Cytoscape.js renders the graph to `<canvas>` (its native mode). A hidden companion `<ul>` provides screen-reader accessibility.

**How it works:**
- Cytoscape handles all visual rendering on `<canvas>` — Nodes, Edges, layout, zoom, pan.
- A hidden (visually off-screen, not `display: none`) `<ul>` element mirrors the currently focused Node's connections. Updated via Cytoscape `tap`/`select` events.
- Screen readers navigate the list; activating an item triggers the same `graph-traverse` a sighted tap does.
- ARIA live-region announces state changes (date change, Node expansion) without requiring the user to navigate to the list.

**Rationale:** Canvas is Cytoscape's performant path — DOM overlay for 50–100+ Nodes during continuous scrub would cause layout thrashing. The companion list pattern is the standard accessibility approach for canvas visualizations. Resolves the UX spec's `[ASSUMPTION — open for architecture]` on DOM structure.

**Affects:** `PowerExplorerGraph` component, `AccessibilityCompanionList` component, Cytoscape event wiring.

#### Decision 5: Scrub Rendering — Continuous with Anchored Fallback ✅

**Decision:** Build for continuous scrub rendering. If the performance spike shows mobile can't sustain the ~400ms motion budget, degrade to anchored-to-transitions.

**Continuous mode:** Client-side Tenure resolution (Decision 2) + Cytoscape `ele.data()` batch updates per animation frame. Node positions held stable by layout; only occupant data (name, photo, party tag, state badge) changes.

**Anchored fallback:** Extract transition dates from the preloaded Tenure table. Scrubber snaps to these dates. Graph updates only on snap — server round-trip is acceptable at this lower frequency.

**Rationale:** The PRD pre-approves this exact fallback (Open Question #1). The architecture supports both modes from the same data (preloaded Tenures). The spike determines which ships; no architectural rework needed either way.

**Affects:** `TimeTravel` component, `useTenureStore` (transition date extraction for fallback), performance spike story.

#### Decision 6: Code-Splitting — `next/dynamic` with `ssr: false` ✅

**Decision:** Dynamic import of the Power Explorer graph renderer with `ssr: false`.

```typescript
const PowerExplorerGraph = dynamic(
  () => import('@/components/power-explorer/PowerExplorerGraph'),
  { ssr: false, loading: () => <GraphSkeleton /> }
);
```

**Rationale:** Cytoscape.js requires `window`/DOM APIs — cannot SSR. `next/dynamic` with `ssr: false` gives both SSR safety and bundle isolation. The page shell (metadata, layout chrome, Time Travel scrubber) can still SSR. `<GraphSkeleton>` provides the cold-open shimmer treatment from the UX spec.

**Affects:** `src/app/power-structure/page.tsx`, `PowerExplorerGraph` component.

### API & Search

#### Decision 7: Graph-Aware Search — Neo4j Fulltext Index ✅

**Decision:** Use Neo4j's existing `entity_names` fulltext index for Power Explorer search, with temporal filtering in the same Cypher query.

**Query pattern:**
```cypher
CALL db.index.fulltext.queryNodes('entity_names', $query) YIELD node, score
WHERE node:Person OR node:Position OR node:Party
OPTIONAL MATCH (node)-[hp:HOLDS_POSITION]->(pos:Position)
WHERE hp.startDate <= date($selectedDate)
  AND (hp.endDate IS NULL OR hp.endDate >= date($selectedDate))
RETURN node, score, pos
ORDER BY score DESC
LIMIT 20
```

**Rationale:** Power Explorer search is name/title lookup, not document retrieval. Neo4j's fulltext index is adequate. Single database hop. No sync complexity. Temporal filtering is a natural `WHERE` clause. Reserve ES for the platform's broader `/api/search`.

**New endpoint:** `GET /api/graph/search?q=<query>&date=<ISO-date>&limit=20`

**Affects:** New API route, `GraphService` method, search-overlay component.

### Data Freshness

#### Decision 8: Continuous Data Updater — Staged Change Pipeline ✅

**Choice:** Source adapters never write domain tables. Each adapter fetches and parses with deterministic code and emits `ChangeProposal` rows; fixed rule functions and a run-level guard decide whether a proposal is applied automatically or held in the Review Queue; one applier writes domain tables inside a transaction with provenance and an event record.

**Rationale:** One audit trail, one review surface and one undo path for six heterogeneous sources. A broken source page cannot silently overwrite data, because zero-item runs fail and mass changes are held.

**Pipeline:** cron (BullMQ repeatable job per adapter, queue `source-sync`) → fetch (content hash per document; unchanged → stop) → parse → match (ExternalId → exact normalized name + one agreeing field → review with candidates) → validate (per-entity rules + run guard) → apply or queue.

**AI:** one wrapper, `src/lib/updater/ai.ts`, calling OmniRoute's OpenAI-compatible API with a Redis daily call cap. Only two callers: plain-language summaries (Bill, Act, Constitution Bench case) and fallback judgment-PDF field reading. All AI output is `aiGenerated` and always reviewed.

**Run guard:** hold the whole run if `close` proposals exceed max(3, 10%) of the source's active records, or `update` proposals exceed 25% of its records.

**Affects:** Prisma schema (4 new models), worker, scheduler, admin routes, removal of `src/lib/etl/ingestors/*` placeholders.

**Full design:** `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`.

### Platform Split

#### Decision 9: Separate Backend and Frontend Apps ✅

**Decision:** One repository with npm workspaces: `backend/` (Node + Fastify, TypeScript), `frontend/` (Next.js 14, pages and components only), and `shared/` (TypeScript types and Zod schemas used by both).

**How it works:**
- The backend owns all data access (Prisma, Neo4j, Redis, Elasticsearch), all `/api/*` routes, the BullMQ worker, scripts and auth.
- The frontend never imports Prisma or other database clients.
  - Server components call the backend at `API_BASE_URL`.
  - Client components call relative `/api/*`. Vercel rewrites `/api/*` to the backend in production; `next.config` does the same to `localhost` in development. Requests are therefore same-origin and the session cookie flows without CORS.
- **Auth:** the backend issues a signed JWT (HS256, `AUTH_JWT_SECRET`) in an httpOnly, Secure, SameSite=Lax cookie `lt_session` (30 days).
  - Sign-in is email/password (bcrypt, existing `User.password`) or Google sign-in. With Google, the frontend obtains a Google ID token, and the backend verifies it with `google-auth-library` and links by email.
  - The backend enforces roles (`ADMIN`, `MODERATOR`) on every protected route.
  - The frontend middleware verifies the same cookie only to gate `/admin` pages (UX); the backend check is the security boundary.
- **Rate limiting** runs in the backend on Redis (`@fastify/rate-limit`), with the same route classes and limits as today's middleware.
- **Frontend middleware** keeps the security headers and CSP.

**Rationale:** Kush's call, 2026-12-07.
- The split separates deploy targets (Vercel vs. VM).
- It keeps database clients out of the frontend bundle and build.
- It lets the backend scale and restart independently.
- Fastify keeps the existing TypeScript code and tests.

**Affects:** project structure (§6), every API route (ported), auth, middleware, Story 5.5 deploy.

### Decision Impact Analysis

**Implementation Sequence:**
1. **Tenure model migration** (Decision 1) — everything else depends on this
2. **Neo4j sync worker** (Decision 3) — Tenure data must flow to Neo4j before the graph can render
3. **Temporal graph API** (Decision 2, server side) — `/api/graph/temporal` endpoint
4. **Graph renderer** (Decision 4) — Cytoscape canvas + companion list
5. **Client-side Tenure resolution** (Decision 2, client side) — preloaded Tenures + resolver
6. **Time Travel scrubber** (Decision 5) — continuous mode, spike to validate
7. **Graph search** (Decision 7) — Neo4j fulltext query
8. **Code-splitting** (Decision 6) — applied during component assembly

**Cross-Component Dependencies:**
- Decision 2 (hybrid resolution) depends on Decision 1 (Tenure model) for its data shape and Decision 3 (sync) for Neo4j data freshness.
- Decision 5 (scrub rendering) depends on Decision 2 (client-side resolution) and Decision 4 (canvas renderer).
- Decision 7 (search) depends on Decision 3 (sync) to ensure Neo4j has current data to search against.
- Decision 4 (canvas + companion list) is independent of data-layer decisions and can be built in parallel.

---

## 5. Implementation Patterns & Consistency Rules

_These patterns supplement the project-wide rules in `project-context.md` (44 rules). They apply specifically to the Power Explorer feature and exist because multiple agents working on different stories (data model, graph renderer, search, Time Travel) could otherwise make incompatible choices._

### 5.1 Temporal Data Contracts

**The core consistency risk:** Three surfaces resolve Tenure data (client scrubber, server graph API, profile sheet). If their date handling doesn't match exactly, the graph and the profile sheet show different occupants for the same date.

**Date format in APIs:** ISO 8601 date strings (`YYYY-MM-DD`), no time component. Tenure start/end dates are date-precision, not timestamp-precision.

```typescript
// ✅ Correct
{ startDate: "1991-06-21", endDate: "1996-05-16" }

// ❌ Wrong — timestamp precision invites timezone bugs
{ startDate: "1991-06-21T00:00:00.000Z", endDate: "1996-05-16T23:59:59.999Z" }
```

**Approximate dates:** The `startDateApproximate: boolean` flag on the Tenure model is the *only* signal. When `true`, the date is a convention (January 1 of that year). Never invent an `approximateDate` string field or a `~` prefix — the flag is the contract.

**Resolution rules (must be identical in client JS and server Cypher):**
1. Start date is **inclusive** — on the exact start date, the new Tenure is active.
2. End date is **inclusive** — on the exact end date, the outgoing Tenure is still active (the successor starts the next day).
3. If no Tenure resolves for an Office on a given date, the Office is **vacant**.
4. If the date falls before the Office's earliest Tenure *and* no "established" date exists, the Office is **not-yet-established**.
5. If multiple Tenures overlap (data error), the one with the latest `startDate` wins.

**Parity testing:** Any PR that modifies either the client resolver or the Neo4j Cypher temporal query must include a shared test fixture: a JSON file of `{ date, positionId, expectedPersonId, expectedState }` tuples that both resolvers are validated against.

### 5.2 Graph Element Data Contracts

**Cytoscape Node data shape** — every Node element passed to Cytoscape must conform to this interface:

```typescript
interface GraphNodeData {
  id: string;                          // CUID from PG
  type: 'person' | 'office' | 'institution';
  label: string;                       // display name
  state: 'occupied' | 'vacant' | 'not-established' | 'discontinued';
  // Person-specific (present only when type === 'person')
  personId?: string;
  photoUrl?: string;
  partyAbbreviation?: string;          // maps to party-tag-* color
  partyTagSlot?: number;               // 1–6, or 0 for overflow
  // Office-specific
  positionId?: string;
  constitutionalBasis?: string;        // article number or "convention"
  // Tenure context (present when temporal resolution has run)
  tenureStartDate?: string;            // ISO date
  tenureEndDate?: string | null;
  tenureMechanism?: string;
  startDateApproximate?: boolean;
}
```

**Cytoscape Edge data shape:**

```typescript
interface GraphEdgeData {
  id: string;
  source: string;                      // source Node id
  target: string;                      // target Node id
  type: 'reports_to' | 'appoints' | 'supervises' | 'elected_from' | 'part_of';
  label: string;                       // human-readable relationship
  citationArticle?: string;            // constitutional article number
  citationId?: string;                 // ConstitutionArticle CUID for fetch
}
```

**Rule:** All graph API responses return `{ nodes: GraphNodeData[], edges: GraphEdgeData[] }`. The Cytoscape renderer maps these directly — no adapter layer that could silently reshape the contract.

### 5.3 API Response Shapes (Power Explorer endpoints)

All new endpoints follow the existing `{ data, total, limit, offset }` envelope for lists and `{ data }` for single resources. Power Explorer–specific additions:

**`GET /api/graph/temporal?date=YYYY-MM-DD&depth=2`**
```json
{
  "data": {
    "nodes": ["GraphNodeData[]"],
    "edges": ["GraphEdgeData[]"],
    "resolvedDate": "2014-05-26",
    "tenures": [{ "positionId": "...", "personId": "...", "startDate": "...", "endDate": "..." }]
  }
}
```
The `tenures` array is the preloadable Tenure table for client-side resolution (Decision 2). It's returned alongside the graph so the client can hydrate its Zustand store in one fetch.

**`GET /api/graph/expand?nodeId=<id>&date=YYYY-MM-DD`**
```json
{
  "data": {
    "nodes": ["GraphNodeData[]"],
    "edges": ["GraphEdgeData[]"]
  }
}
```
Returns only the 1-hop neighbors of the specified Node. Client merges into existing Cytoscape graph — duplicates (by `id`) are ignored.

**`GET /api/graph/search?q=<query>&date=YYYY-MM-DD&limit=20`**
```json
{
  "data": [{ "nodeId": "...", "label": "...", "type": "person|office|party", "score": 0.95 }],
  "total": 3
}
```

### 5.4 Neo4j Sync Event Contract

**Queue name:** `neo4j-sync`

**Event payload:**

```typescript
interface Neo4jSyncEvent {
  action: 'upsert' | 'delete';
  entityType: 'tenure' | 'person' | 'position' | 'institution';
  entityId: string;                    // PG CUID
  timestamp: string;                   // ISO 8601 with time
  data?: Record<string, unknown>;      // full entity fields for upsert
}
```

**Rules:**
- Events are fire-and-forget from the Prisma service layer — never `await` the BullMQ `.add()` in the request path.
- The sync worker is idempotent — `MERGE` in Cypher, never `CREATE`. Duplicate events produce the same result.
- Failed events retry 3 times with exponential backoff (BullMQ defaults), then dead-letter to `neo4j-sync-dlq`.
- The Data Updater's applier is a producer: every Tenure, Person or Position it creates, updates or closes is written through the same service functions that publish `Neo4jSyncEvent`, after the transaction commits. Until Story 1.2 lands, publishing is a no-op.

### 5.5 Neutrality Enforcement Patterns

**API-layer rules (agents implementing any Person/Office endpoint must follow):**

- **No sort by popularity, trending, or recency of media mentions.** Default sort for Person lists is alphabetical by `label`. Default graph layout is hierarchical by constitutional rank.
- **Identical response shape per entity type.** A `GraphNodeData` for PM has exactly the same fields as one for a junior minister. No `featured`, `highlight`, `importance`, or `weight` fields — ever.
- **Party-tag slot assignment is deterministic.** Alphabetical order of party abbreviation → slots 1–6. Slot 0 = overflow (7th+ party). This runs once per graph load. Agents must not hardcode party→slot mappings.
- **Accountability Data response shape is fixed.** Every Person response includes `{ criminalCases: number | null, declaredAssets: object | null, electionHistory: object[] | null, source: string, lastUpdated: string }` — `null` means "not available," never omitted.

### 5.6 Component Organization & Naming

**File structure for Power Explorer:**

```
src/components/power-explorer/
  PowerExplorerGraph.tsx          # Cytoscape canvas wrapper (client component)
  AccessibilityCompanionList.tsx  # Hidden <ul> for screen readers
  TimeTravel.tsx                  # Scrubber component
  ProfileSheet.tsx                # Bottom-sheet for Person/Office details
  CitationPanel.tsx               # Constitutional citation overlay
  SearchOverlay.tsx               # Graph-aware search UI
  GraphSkeleton.tsx               # Loading placeholder for dynamic import
  nodes/
    PersonNode.tsx                # Cytoscape node renderer config for Person
    OfficeNode.tsx                # Cytoscape node renderer config for Office
  hooks/
    useTenureResolver.ts          # Client-side date→Tenure resolution
    useGraphExpansion.ts          # Lazy-load Node neighbors
    useTimeTravel.ts              # Scrubber state + debounced server validation
```

**Naming conventions (Power Explorer–specific):**
- Zustand store: `usePowerExplorerStore` in `src/store/powerExplorerStore.ts` — one store for graph state, Tenure cache, active date, focused Node.
- Data-access functions: `src/lib/data/tenure.ts` — `getTenuresForPosition()`, `getTenuresForPerson()`, `getActiveTenure()`. Named exports, camelCase verbs, typed return values.
- GraphService extensions: new methods on the existing `GraphService` class — `getTemporalSubgraph(date, depth)`, `expandNode(nodeId, date)`, `searchGraph(query, date)`. Not new service classes.

### Enforcement Summary

**All AI agents implementing Power Explorer stories MUST:**
1. Use `GraphNodeData` / `GraphEdgeData` interfaces for all graph data — no ad-hoc shapes.
2. Follow the 5 temporal resolution rules exactly — in both client and server code.
3. Return ISO date strings (`YYYY-MM-DD`) for all Tenure dates — no timestamps.
4. Use the `neo4j-sync` event contract for all PG→Neo4j sync — no direct Neo4j writes from API routes.
5. Never add `featured`, `trending`, `weight`, `importance`, or any editorial-sort field to graph data.
6. Place Power Explorer components under `src/components/power-explorer/` — not scattered across other feature directories.

---

## 6. Project Structure & Boundaries

### 6.1 New Files & Directories (Power Explorer Delta)

Since Decision 9, the repo has three workspaces: `backend/src/` (`routes/`, `lib/`, `services/`, `worker/`, `auth/`), `frontend/src/` (`app/`, `components/`, `store/`, `lib/api/`), and `shared/src/` (types, Zod schemas). In the tree below, `src/app/api/<x>/route.ts` means `backend/src/routes/<x>.ts`. `src/components/` and `src/app/<page>` mean `frontend/src/...`. `src/lib/` means `backend/src/lib/`.

Power Explorer adds:

```
prisma/
  schema.prisma                          # ← MODIFIED: add Tenure model
  migrations/
    YYYYMMDDHHMMSS_add_tenure_model/     # ← NEW: Tenure migration

src/
  app/
    power-structure/
      page.tsx                           # ← MODIFIED: replace PowerHierarchyExplorer with PowerExplorer
      loading.tsx                        # ← NEW: Suspense fallback (GraphSkeleton)
    api/
      graph/
        temporal/
          route.ts                       # ← NEW: GET /api/graph/temporal (FR-1, FR-7)
        expand/
          route.ts                       # ← NEW: GET /api/graph/expand (FR-2)
        search/
          route.ts                       # ← NEW: GET /api/graph/search (FR-8)

  components/
    power-explorer/                      # ← NEW directory (entire feature)
      PowerExplorerGraph.tsx             # Cytoscape canvas wrapper ("use client", ssr: false)
      AccessibilityCompanionList.tsx     # Hidden <ul> for screen-reader traversal
      TimeTravel.tsx                     # Scrubber component + date state
      ProfileSheet.tsx                   # Bottom-sheet: Person/Office details (FR-3, FR-4, FR-5)
      CitationPanel.tsx                  # Constitutional citation overlay (FR-6)
      SearchOverlay.tsx                  # Graph-aware search UI (FR-8)
      GraphSkeleton.tsx                  # Loading placeholder for dynamic import
      AccountabilityBlock.tsx            # Templatized accountability data (FR-5, §5)
      nodes/
        PersonNode.tsx                   # Cytoscape style config for Person nodes
        OfficeNode.tsx                   # Cytoscape style config for Office/Institution nodes
      hooks/
        useTenureResolver.ts             # Client-side date→Tenure resolution
        useGraphExpansion.ts             # Lazy-load 1-hop neighbors
        useTimeTravel.ts                 # Scrubber state + debounced server validation

  lib/
    data/
      tenure.ts                          # ← NEW: Prisma queries for Tenure model
    services/
      graph.service.ts                   # ← MODIFIED: add getTemporalSubgraph, expandNode, searchGraph

  store/
    powerExplorerStore.ts                # ← NEW: Zustand store for graph/Tenure/date state

  types/
    power-explorer.ts                    # ← NEW: GraphNodeData, GraphEdgeData, Neo4jSyncEvent interfaces

  worker/
    neo4j-sync.ts                        # ← NEW: BullMQ consumer for PG→Neo4j sync events
```

**Data Updater (Epic 5, Decision 8):**

```
src/lib/updater/
  types.ts            SourceAdapter, RawDoc, Proposal
  fetch.ts            HTTP fetch + SourceSnapshot hash check
  match.ts            person/office matching (no AI)
  rules/              per-entity rule functions
  guard.ts            run-level change limits
  apply/              per-entity apply + undo
  ai.ts               OmniRoute wrapper, daily cap
  run.ts              one adapter run
  adapters/           wikidata-offices, myneta, eci-results, prs-bills, india-code, sci-judgments
src/app/admin/updates/        Review Queue page
src/app/api/admin/updates/    Review Queue API
prisma/seed-external-ids.ts   Position ↔ Wikidata QID mapping
```

### 6.2 FR → File Mapping

| FR | Primary Files | Secondary Files |
|---|---|---|
| **FR-1** View power graph | `api/graph/temporal/route.ts`, `PowerExplorerGraph.tsx`, `graph.service.ts` | `powerExplorerStore.ts`, `GraphSkeleton.tsx` |
| **FR-2** Drill through connections | `api/graph/expand/route.ts`, `useGraphExpansion.ts`, `graph.service.ts` | `AccessibilityCompanionList.tsx` |
| **FR-3** Career path | `ProfileSheet.tsx`, `tenure.ts` | `useTimeTravel.ts` (tap career step → scrub) |
| **FR-4** Office powers | `ProfileSheet.tsx`, `CitationPanel.tsx` | Existing `/api/constitution` route |
| **FR-5** Accountability Data | `AccountabilityBlock.tsx`, `ProfileSheet.tsx` | `tenure.ts` (Person query includes accountability) |
| **FR-6** Citation inline | `CitationPanel.tsx` | Existing `/api/constitution/explain` route |
| **FR-7** Time Travel | `TimeTravel.tsx`, `useTenureResolver.ts`, `useTimeTravel.ts`, `api/graph/temporal/route.ts` | `powerExplorerStore.ts`, `neo4j-sync.ts` |
| **FR-8** Search | `SearchOverlay.tsx`, `api/graph/search/route.ts`, `graph.service.ts` | `powerExplorerStore.ts` |

### 6.3 Architectural Boundaries

**API Boundary (server ↔ client):**

```
Client (browser)                          Server (Next.js API routes)
─────────────────                         ──────────────────────────
PowerExplorerGraph.tsx ──GET──→  /api/graph/temporal   → GraphService.getTemporalSubgraph()
useGraphExpansion.ts   ──GET──→  /api/graph/expand     → GraphService.expandNode()
SearchOverlay.tsx      ──GET──→  /api/graph/search     → GraphService.searchGraph()
ProfileSheet.tsx       ──GET──→  /api/representatives  → existing Prisma queries
CitationPanel.tsx      ──GET──→  /api/constitution     → existing Prisma queries
useTimeTravel.ts       ──GET──→  /api/graph/temporal   → validation on scrub release
```

All three new API routes follow the project convention: Zod validation, try-catch, pagination where applicable.

**Service Boundary (API routes ↔ data):**

```
API Routes                     Service Layer                Data Layer
──────────                     ─────────────                ──────────
/api/graph/temporal  ────→  GraphService (Neo4j)  ←────  Neo4j HOLDS_POSITION edges
/api/graph/expand    ────→  GraphService (Neo4j)  ←────  Neo4j neighbor traversal
/api/graph/search    ────→  GraphService (Neo4j)  ←────  Neo4j fulltext index
/api/representatives ────→  tenure.ts (Prisma)    ←────  PG Tenure + Person tables
                            ↑
                            │ sync events
                            │
neo4j-sync.ts worker ←── BullMQ queue ←── tenure.ts (on write)
```

API routes never call Neo4j or Prisma directly — they go through `GraphService` (for graph queries) or `src/lib/data/tenure.ts` (for relational queries).

**Data Boundary (PG ↔ Neo4j):**

```
PostgreSQL (source of truth)              Neo4j (derived projection)
────────────────────────────              ────────────────────────────
Tenure model (new)              ──sync──→  HOLDS_POSITION edges (existing)
Person model (existing)         ──sync──→  Person nodes (existing)
Position model (existing)       ──sync──→  Position nodes (existing)
Institution model (existing)    ──sync──→  Institution nodes (existing)
```

Sync direction is one-way: PG → Neo4j only. Neo4j is never written to directly from application code — only via the `neo4j-sync` worker.

**Component Boundary (frontend):**

```
PowerExplorerGraph (canvas)
  ├── reads from: usePowerExplorerStore (graph state, active date, focused node)
  ├── writes to: usePowerExplorerStore (on node tap, graph expansion)
  ├── emits Cytoscape events to: AccessibilityCompanionList
  └── triggers: useGraphExpansion (lazy load)

TimeTravel (scrubber)
  ├── reads from: usePowerExplorerStore (active date, tenure cache)
  ├── writes to: usePowerExplorerStore (date changes)
  ├── calls: useTenureResolver (client-side resolution during drag)
  └── calls: useTimeTravel (server validation on release)

ProfileSheet / CitationPanel / SearchOverlay
  ├── reads from: usePowerExplorerStore (focused node, active date)
  ├── fetches independently from: API routes (not through the store)
  └── writes to: usePowerExplorerStore (search result selection → graph centering)
```

All components share state through `usePowerExplorerStore`. Each component owns its own fetch lifecycle.

### 6.4 Data Flow: Time Travel Scrub (end-to-end)

```
1. User drags scrubber          → TimeTravel.tsx updates date in usePowerExplorerStore
2. Store date change            → useTenureResolver.ts resolves Tenure per Office (client-side)
3. Resolved tenures             → PowerExplorerGraph.tsx batch-updates Cytoscape node data
4. Cytoscape re-renders         → canvas updates at 60fps
5. User releases scrubber       → useTimeTravel.ts fires GET /api/graph/temporal?date=YYYY-MM-DD
6. Server responds              → usePowerExplorerStore updates with authoritative graph
7. Any discrepancies            → Cytoscape corrects (covered by time-rewind animation)
8. AccessibilityCompanionList   → re-reads focused node's connections from updated store
```

### 6.5 Data Flow: Node Expansion (end-to-end)

```
1. User taps a Node             → PowerExplorerGraph.tsx sets focusedNodeId in store
2. useGraphExpansion fires      → GET /api/graph/expand?nodeId=X&date=YYYY-MM-DD
3. Server returns neighbors     → { nodes: GraphNodeData[], edges: GraphEdgeData[] }
4. Store merges new elements    → usePowerExplorerStore adds nodes/edges (dedup by id)
5. Cytoscape re-renders         → graph-traverse animation to new focal node
6. CompanionList updates        → new focused node's connections announced to screen reader
7. ProfileSheet opens           → fetches Person/Office detail from /api/representatives
```

---

## 7. Architecture Validation Results

### 7.1 Coherence Validation ✅

**Decision Compatibility:**
- Tenure model (D1) ↔ Hybrid resolution (D2): Compatible — Prisma model is the data source; client receives a serialized subset with identical fields/types.
- Hybrid resolution (D2) ↔ Redis sync (D3): Compatible — client snapshot loaded at init; Neo4j kept current by sync worker for server validation on scrub release. Seconds-level eventual consistency acceptable for cabinet-level data.
- Canvas renderer (D4) ↔ Continuous scrub (D5): Compatible — canvas is the only path fast enough for batch `ele.data()` updates at 60fps.
- Neo4j search (D7) ↔ Redis sync (D3): Compatible — search queries Neo4j, kept current by sync worker.
- No contradictory decisions found.

**Pattern Consistency:**
- Temporal resolution rules (§5.1) specified as identical across client/server with parity testing requirement.
- `GraphNodeData`/`GraphEdgeData` (§5.2) are the single data contract for all graph surfaces.
- Naming conventions (§5.6) align with project-context.md (PascalCase components, camelCase functions, `@/*` imports).
- API response shapes (§5.3) follow existing `{ data }` envelope convention.

**Structure Alignment:**
- File structure (§6.1) places all files in convention-matching locations.
- Component boundaries (§6.3) use `usePowerExplorerStore` as single shared-state surface.
- Service boundary follows existing pattern: API routes → `GraphService`/`tenure.ts` → databases.

### 7.2 Requirements Coverage ✅

| FR | Supported | Decision(s) | Implementation |
|---|---|---|---|
| FR-1 View graph | ✅ | D1, D2, D4 | `/api/graph/temporal` + Cytoscape canvas |
| FR-2 Drill connections | ✅ | D4 | `/api/graph/expand` + `useGraphExpansion` |
| FR-3 Career path | ✅ | D1 | `tenure.ts` queries, `ProfileSheet.tsx` |
| FR-4 Office powers | ✅ | — | Existing `/api/constitution` reused |
| FR-5 Accountability | ✅ | — | `AccountabilityBlock.tsx`, fixed response shape (§5.5) |
| FR-6 Citation inline | ✅ | — | `CitationPanel.tsx`, existing `/api/constitution/explain` |
| FR-7 Time Travel | ✅ | D1, D2, D3, D5 | End-to-end data flow (§6.4) |
| FR-8 Search | ✅ | D7 | `/api/graph/search` + Neo4j fulltext |

| NFR | Addressed | How |
|---|---|---|
| Performance (load) | ✅ | Code-splitting (D6), SSR shell + dynamic graph |
| Performance (scrub) | ✅ | Client resolution (D2), canvas (D4), fallback (D5) |
| Neutrality | ✅ | API enforcement (§5.5), deterministic party-tag slots |
| Source-verifiability | ✅ | Accountability response includes `source` + `lastUpdated` |
| Accessibility | ✅ | Companion DOM list (D4), ARIA live-region, 44px targets |

### 7.3 Gap Analysis

**Critical Gaps: NONE**

**Important Gaps (non-blocking):**

| # | Gap | Recommendation |
|---|---|---|
| 1 | No test harness exists (vitest unconfigured, zero test files). Parity testing for Tenure resolver has no infrastructure to land in. | First implementation story includes vitest config scaffolding. |
| 2 | Historical Tenure dataset doesn't exist (PRD OQ#3 unresolved). Architecture supports both 1947 and ~1990 start dates. | Resolved by Decision 8: the wikidata-offices adapter (Story 5.4) backfills historical Tenures and reports coverage per Office. Architecture stays data-agnostic; the Time Travel start date is set from the coverage report. |
| 3 | `Position.currentHolderId` migration path not specified. Existing code reads this FK; removing it requires a migration story. | Add story: replace `currentHolderId` reads with `getActiveTenure()`, then drop FK. |
| 4 | Cache invalidation for temporal queries unspecified. GraphService LRU is useless for continuous scrub (unique date per frame). | Pattern rule: temporal endpoints bypass LRU cache. Cache useful only for static structural queries. |

### 7.4 Architecture Completeness Checklist

**Requirements Analysis**
- [x] Project context thoroughly analyzed
- [x] Scale and complexity assessed
- [x] Technical constraints identified
- [x] Cross-cutting concerns mapped

**Architectural Decisions**
- [x] Critical decisions documented with versions
- [x] Technology stack fully specified
- [x] Integration patterns defined
- [x] Performance considerations addressed

**Implementation Patterns**
- [x] Naming conventions established
- [x] Structure patterns defined
- [x] Communication patterns specified
- [x] Process patterns documented

**Project Structure**
- [x] Complete directory structure defined
- [x] Component boundaries established
- [x] Integration points mapped
- [x] Requirements to structure mapping complete

### 7.5 Readiness Assessment

**Overall Status: READY FOR IMPLEMENTATION**

All 16 checklist items checked. No critical gaps. 4 important gaps identified — none block implementation.

**Confidence Level: HIGH**

**Key Strengths:**
- Hybrid temporal resolution (D2) makes continuous scrub physically possible while maintaining server-authoritative consistency.
- One-way PG→Neo4j sync (D3) uses existing BullMQ infrastructure with clear failure/retry path.
- Companion DOM list (D4) solves accessibility without compromising canvas performance.
- Implementation sequence (§4) gives agents a dependency-aware build order.

**Areas for Future Enhancement:**
- Redis-backed GraphService cache (needed before horizontal scaling, not for demo)
- Streaming for profile-sheet data (reduces perceived latency for long career paths)
- State-level graph expansion (PRD §8.2 — architecture supports it, not specified here)

### Implementation Handoff

**AI Agent Guidelines:**
- Follow all architectural decisions (§4) exactly as documented
- Use `GraphNodeData`/`GraphEdgeData` interfaces (§5.2) for all graph data
- Follow the 5 temporal resolution rules (§5.1) in both client and server code
- Place all Power Explorer files in the structure defined in §6.1
- Temporal graph endpoints bypass the GraphService LRU cache

**First Implementation Priority:**
1. Scaffold vitest config (project-wide gap)
2. Add `Tenure` model to `prisma/schema.prisma` + migration
3. Replace `Position.currentHolderId` reads with `getActiveTenure()`
4. Implement `neo4j-sync` worker for Tenure events

---

# Part II: Coverage Expansion (2026-12-16)

*Input: `prds/prd-lok-tantra-2026-12-16/prd.md` (CV-PRD) with its research, reviews and decision log. Part I decisions stay in force; changes to them are flagged here.*

## II-2. Project Context Analysis

### Requirements Overview

**Functional Requirements:** 22 (CV-FR-1 to CV-FR-22) in 7 groups.

| Group | FRs | Architectural meaning |
|---|---|---|
| Registry | 1–3 | New Jurisdiction tree (LGD/ECI codes, validity dates, aliases); every `Position` gets Jurisdiction, Layer, Tier; PIN to Constituency many-to-many. |
| Holder coverage | 4–8 | ~15k Offices fed by many new adapters; Time Travel extended to State/District; per-Tier SLAs (48 h / 7 d / best-effort). |
| Person record | 9–12 | Candidate Record + Affidavit per election (~500k rows); Activity Data; identity matching across 5+ sources at ~200k Persons. |
| Ask | 13–15 | Ask moves to structured query first (today RAG + LLM generation in `lib/answer/generate.ts`); output checker gate; group tables with pagination and export. |
| Freshness | 16–18 | Source Updated + Last Checked per Fact (today `DataProvenance` is per entity); daily coverage snapshots; feed-health alerts. |
| Corrections / legal | 19–21 | Error Report as `ChangeProposal`; instant hide of any field; hand entry; bulk approve; extends the Story 5.3 Review Queue. |
| Boundaries | 22 | Official outline only; boundary source recorded. |

**Non-Functional Requirements that drive architecture:**
- Privacy by design: per-adapter field allow-lists enforced by test; `Person.contact` removed.
- Neutrality in data: criminal-case counts never a sort key, column or export field.
- Freshness table (CV-PRD §6.3): per-Layer check cadence, flag and hide thresholds.
- Cache-first pages: election-day traffic served from Vercel's cache, not the VM.
- Ask cost cap with structured fallback (no generated text past the cap).
- Search over English and Hindi aliases at ~200k Persons.
- Off-VM backup and restore drill.

**Scale & Complexity:**
- Primary domain: full-stack, weighted to data integration (multi-source, identity resolution, temporal).
- Complexity level: high (10+ heterogeneous sources incl. scrape/PDF, ~500k Candidate Records, per-field provenance, legal exposure, single operator).
- Estimated new or changed components: ~12 (Jurisdiction registry, Office catalogue with Tier, per-Fact provenance, Candidate Record/Affidavit store, Activity store, identity resolver, ~8 adapters, updater election mode + per-field policy, structured Ask + checker, coverage service, error intake, legal hide switch).

### Technical Constraints & Dependencies
- Single Oracle VM hosts Postgres, Redis, Neo4j (1 GB heap), API and worker; frontend on Vercel; API stays on nip.io (owner decision).
- Reachability: Rajya Sabha, ECI and some State sites did not respond from the VM; each needs a fallback or seeded data; no proxies to get around blocks.
- Licensing: commercial-reuse sources only; TCPD excluded; MyNeta depends on ADR permission, ECI filings as fallback.
- Updater pipeline fixed by Part I Decision 8 (adapters propose, one applier writes); its run guard (close > 10%, update > 25%) needs an election mode.
- Schema is applied with `prisma db push` (no migrations); the new models make a move to real migrations a step-4 decision.
- Already landed: Review Queue (Story 5.3, in review), `wikidata-offices` adapter, Ask API and cards (Stories 7.2, 7.5).

### Cross-Cutting Concerns Identified
1. Per-Fact provenance (Source, Source Updated, Last Checked) on every displayed value.
2. Temporal correctness: validity dates on Jurisdictions, Tenures, portfolios and Candidate Records, all read by Time Travel.
3. Identity resolution: one Person across sources, with undoable merges.
4. Privacy and legal enforcement: allow-lists, hide switch, criminal-case fields never auto-applied, no ranking.
5. Review load: election mode, per-source budget, pause new States above 50 open items.
6. Cache invalidation: Next data cache, Neo4j LRU and stored Answer Cards must invalidate on applier writes.
7. Neutrality: one template per rank, protocol or alphabetical ordering, equal prominence for every Tier.

## II-3. Starter

Unchanged: the existing LokTantra codebase (Part I §3, Decision 9 workspaces).

## II-4. Core Architectural Decisions

Decision numbers continue from Part I (Decisions 1–9). No new technology is introduced: Prisma 5.15, Postgres 16 (`pg_trgm` is bundled), Redis/BullMQ, Neo4j 5, Fastify 5, Next.js and the existing Ask LLM client.

### Decision Priority Analysis

**Critical (block implementation):** D13 migrations, D10 Jurisdiction, D11 provenance, D12 Candidate Record/Affidavit, D17 allow-lists, D20 per-field policy, D35 election mode, D23 structured Ask.

**Important (shape the architecture):** D14 Suppression, D15 search, D19 reports, D24–D27 card contract, endpoints, caching, D29–D31 frontend, D34 adapters, D38 backup.

**Deferred (post-MVP):** Local Body Jurisdictions (kind reserved, no data); constituency maps (D32); on-demand cache revalidation (D27); a real domain (CV-PRD §11).

### Data Architecture

- **D10 — Jurisdiction spine.** One self-referencing `Jurisdiction` table: `kind` (india | state | district | ac | pc; `local` reserved), `code` (LGD for state/district, ECI number for ac/pc), `parentId`, `validFrom`, `validTo`, plus `JurisdictionAlias`. `StateUT`, `District`, `Constituency` keep their detail columns and reference it. `Position` gains `jurisdictionId`, `layer`, `tier`. Coverage and Time Travel walk one tree.
- **D11 — Row-level provenance.** Every fact-bearing table (Tenure, Portfolio, CandidateRecord, Affidavit, AffidavitCase, ActivityRecord) carries `sourceId`, `sourceUpdatedAt`, `lastCheckedAt`. `Source` becomes a register: publisher, URL pattern, licence, attribution text, permission status, fallback. Person scalar fields (name, DOB, photo) keep provenance in `Person.fieldProvenance` (JSON). Rejected: a per-field fact table (~5M rows, a join on every read).
- **D12 — Candidate Record and Affidavit.** `CandidateRecord` (person, election, constituency, party, votes, vote share, result) 1:1 `Affidavit` (declared totals, education, filing URL) 1:N `AffidavitCase` (verbatim text, sections, status as filed). Replaces `ElectionCandidate`, `Person.assets`, `Person.criminalCases`. Group tables read a database view with no case columns, so the no-ranking rule is enforced by the schema.
- **D13 — Prisma migrations.** Leave `db push`. Baseline the live schema as migration 0 (`prisma migrate diff`, then `migrate resolve --applied`); every later change is a reviewed migration applied by `prisma migrate deploy` before the backend starts.
- **D14 — Suppression.** One `Suppression` table (entityType, entityId, field or `*`, reason, noticeRef, createdBy, createdAt). The data layer (`backend/src/lib/data/*`) filters it, so a hidden Fact never reaches a page, Ask or an export.
- **D15 — Search and matching in Postgres.** `pg_trgm` GIN indexes on Person and place alias tables (English and Hindi). `updater/match.ts` moves its trigram scoring from JS to SQL. No Elasticsearch on the VM.
- **D16 — Neo4j scope.** Neo4j stays a projection; only Tier A Offices and their holders sync (Power graph). District and candidate data stay in Postgres.

### Authentication & Security

Login and roles are unchanged (Part I Decision 9: `lt_session`, `requireRole`).

- **D17 — Adapter field allow-lists.** Every adapter's output passes a `.strict()` Zod schema; unknown fields fail the run. A shared test runs all adapters on their `__fixtures__` and fails on keys or values that look like phone numbers, emails, addresses, Aadhaar or PAN.
- **D18 — Contact purge.** A migration drops `Person.contact`; seeds are cleaned. DOB kept only from official profiles, with provenance.
- **D19 — Error report intake.** `POST /api/reports`: Zod body, JSON content-type only, Redis rate-limit class `report` (5/min/IP), honeypot field, max 20 open reports per Fact. No email or IP stored; the status link uses a random token stored hashed. Each report is a held `ChangeProposal` (`kind: error_report`); the queue shows counts by the reported Person's party.
- **D20 — Per-field apply policy.** A rules table states auto vs review per entity and field. `AffidavitCase` and Affidavit asset fields always wait for review on first import per election; identical re-fetches only bump `lastCheckedAt`.
- **D21 — Admin powers.** Hide, hand entry (Source URL required) and bulk approve are `requireRole("ADMIN")`, go through the applier (undoable) and write `auditEvent`.
- **D22 — Legal pages.** Terms, Privacy, Takedown as static frontend pages linked from the footer; a legal notice becomes a `Suppression` row with `noticeRef`.

### API & Communication Patterns

- **D23 — Structured-first Ask.** (1) Route: deterministic patterns plus alias lookup (office-of-place, my MLA/MP, PIN, person name, group); otherwise the LLM returns `{intent, slots}` JSON only. (2) Query: a fixed data-layer query per intent. (3) Build: templates fill the card; the LLM may write only the `why` line, from the given rows. (4) Check: every name, number and date in card text must appear in the rows, else the card ships without generated text. Constitution and civics questions keep the current RAG path. The LLM client in `lib/answer/generate.ts` is unchanged.
- **D24 — Card contract.** New blocks `holder` (office, person, since, beta) and `table` (columns, rows, allowed sort keys; no criminal-case column). `sources[]` gains `sourceUpdated`, `lastChecked`. `AskResult` gains a `choices` variant for disambiguation. Unanswered questions write a `Gap` row (intent, slots, missing Office or Layer).
- **D25 — Card freshness.** Stored cards record `entityRefs[]`; an `EntityEvent` on a referenced entity marks the card stale and it is rebuilt on next request.
- **D26 — Endpoints.** `GET /api/views/person/:id`, `/api/views/office/:id`, `/api/views/jurisdiction/:code` (`?on=`); `GET /api/places/lookup?q=|pin=`; `GET /api/groups/:kind/:id?sort=&limit=&offset=` (limit ≤ 100, sort allow-list); `GET /api/groups/:kind/:id.csv` (streamed, ≤ 5,000 rows, Source column); `GET /api/coverage`; `POST /api/reports`, `GET /api/reports/:token`. All follow the project API rules (Zod, error envelope, pagination, selective `select`, `app.inject` tests).
- **D27 — Caching.** `apiGetOr` revalidate: 600 s for Person, Office, Jurisdiction; 3,600 s for coverage. Vercel's cache absorbs election-day load. No on-demand revalidation (Next has no API routes since Story 6.4).
- **D28 — Ask cost cap.** Redis daily counter on LLM calls; past the cap, routing is pattern-only and card text template-only. The `ai` rate-limit class stays.

### Frontend Architecture

- **D29 — Routes.** `/p/[id]-[slug]` Person; `/o/[id]` Office; `/place/[code]` any Jurisdiction (My Representatives hub); `/me` picker (State → District → Constituency, PIN helper marked approximate); `/groups/[kind]/[id]`; `/coverage`, `/terms`, `/privacy`, `/takedown`, `/report/[token]`.
- **D30 — Shared components.** `ProvenanceLine` (always visible), `BetaBadge`, `StaleFlag`, `PersonTemplate` (one per rank), `DataTable` (URL-driven sort/page, allow-listed keys, CSV link), `AffidavitCases` (fixed disclaimer line), `ReportError` sheet; Time Travel keeps `?on=`.
- **D31 — State.** Server components fetch views; sort, page and date live in the URL; Zustand for UI-only state.
- **D32 — Maps.** No new maps. `LokSabhaMap` must use the official outline and show its source, or it is removed. Constituency maps deferred.
- **D33 — Names and language.** Hindi spellings render with `lang="hi"` and are searchable; UI strings through the redesign i18n setup; English UI only.

### Infrastructure & Deployment

- **D34 — Adapters.** `sansad-ls` (daily), `rajya-sabha` (weekly; seeded 245-row roster fallback), `eci-results` (15 min during counting, else manual trigger), `affidavits` (ECI portal; MyNeta after ADR permission; per election then monthly), `wikidata-offices` (exists, 6 h), `state-rosters` (weekly; one generic HTML-table scraper with per-State selector config), `judges` (weekly), `district-officers` (weekly, beta), `activity` (weekly), `lgd` (quarterly). Every blocked or captcha source has a **manual file import**: the owner uploads the file in admin and the same adapter parses it. `fetch.ts` adds ≤ 1 request/s per host, cached robots.txt checks and an identifying `User-Agent`; no proxies.
- **D35 — Election mode.** When a State's `Election` is counting or declared, the run guard's expected turnover is that State's seat count; the run is held only for zero items or more proposals than seats. Matched sitting members auto-apply; new Persons go to review grouped by Constituency.
- **D36 — Worker.** One worker container; `source-sync` concurrency 2; a daily `CoverageSnapshot` job. Fresh, flagged and hidden states are computed at read time from `lastCheckedAt`.
- **D37 — Deploy.** `prisma migrate deploy` runs before the new backend starts; `docs/deployment.md` and the host CLAUDE.md deploy line are updated.
- **D38 — Off-VM backup.** Nightly `pg_dump` of `loktantra` and a Neo4j export pushed to OCI Object Storage (free tier), 14 days kept; quarterly restore drill into a scratch database.
- **D39 — Monitoring.** Feed failures, row-count drops and stale sources on the admin observability page; LokTantra API health added to deskpet `CHECKS`.

### Decision Impact Analysis

**Implementation sequence:**
1. D13 migrations baseline, then D18 contact purge (first real migration).
2. D10 Jurisdiction + D11 provenance + `Source` register; LGD and ECI constituency import (D34 `lgd`, manual import).
3. D12 Candidate Record/Affidavit + D14 Suppression + D17 allow-list test harness + D20 per-field policy.
4. D35 election mode + `fetch.ts` politeness + manual import path; then adapters in source-reliability order: `sansad-ls`, `wikidata-offices` extension (CMs, Governors), `eci-results`, `affidavits`, `rajya-sabha`, `state-rosters`, `judges`, `activity`, `district-officers`.
5. D15 search in Postgres; D26 view and group endpoints; D19 reports.
6. D23–D25, D28 structured Ask.
7. D29–D33 frontend pages and components.
8. D36 coverage snapshots, D38 backups, D39 monitoring, D22 legal pages (launch gate).

**Cross-component dependencies:**
- D11 provenance is read by D24 (card `sources[]`), D30 `ProvenanceLine`, D36 coverage and the §6.3 thresholds.
- D14 Suppression must sit in the data layer before any D26 endpoint or D23 Ask query ships.
- D12's no-case view is what D26 groups and D30 `DataTable` read; D24 `table` blocks inherit the same restriction.
- D35 and D20 both live in the updater rules; D19 reports reuse the Review Queue from Story 5.3.
- D10 is required by D29 `/place`, D26 `jurisdiction` views, CV-FR-8 Time Travel and D36 coverage.
- D13 must land first; every later decision ships as migrations.

## II-5. Implementation Patterns & Consistency Rules

Part I §5 patterns still apply. These add the conflict points Part II introduces.

- **P1 — Provenance shape.** One type in `shared/src/types/provenance.ts`:
  ```ts
  type Provenance = { source: { id: string; publisher: string; url: string; licence: string };
                      sourceUpdated: string | null; lastChecked: string } // ISO 8601
  ```
  Every view that returns a Fact returns its `provenance` beside it. The frontend never computes or guesses these dates.
- **P2 — One freshness function.** `freshness(layer, tier, lastChecked, now): "fresh" | "flagged" | "hidden"` lives in `shared/`, with the CV-PRD §6.3 thresholds as constants beside it. No other code hard-codes day counts.
- **P3 — Suppression gate.** Fact tables are read only through `backend/src/lib/data/*`, and every function there applies `withSuppression()`. Routes never query fact tables with Prisma directly. A test helper asserts that a suppressed Fact is absent from every endpoint and from Ask.
- **P4 — Adapter contract.** One file per adapter, `backend/src/lib/updater/adapters/<source-id>.ts` (kebab-case id), exporting `{ id, cadence, schema /* .strict() Zod */, fetch, parse }`. Fixtures in `__fixtures__/<id>/`. Manual import calls the same `parse()`. Adapters never write Prisma.
- **P5 — Field keys.** `ChangeProposal` field paths and the per-field policy table use the same `Entity.field` key (e.g. `AffidavitCase.status`).
- **P6 — Criminal-case boundary.** `AffidavitCase` data is read only in `backend/src/lib/data/affidavit.ts` and rendered only by the `AffidavitCases` component. A test asserts no group, table, CSV or Answer Card column key refers to cases.
- **P7 — Jurisdiction codes.** `IN`; States ISO 3166-2 (`IN-RJ`); Districts `LGD-<code>`; Constituencies `AC-IN-RJ-<no>` and `PC-IN-RJ-<no>`. URLs (`/place/[code]`) use the same codes.
- **P8 — Names.** `Person.name` as spelled by the primary Source; aliases carry `lang` and `script`; all normalisation goes through `normalizeName()` in `updater/match.ts`.
- **P9 — Dates.** Tenure, portfolio and Jurisdiction dates are ISO dates (`YYYY-MM-DD`) with an `approximate` flag; `?on=` uses the same format.
- **P10 — Ask intents.** `AskIntent` enum in `shared/`; one file per intent, `backend/src/lib/answer/intents/<intent>.ts`, exporting `{ patterns, slots, query, template }`. The output checker runs once in the route, never inside an intent.
- **P11 — Fixed copy.** "not available", "not published by this legislature", "No sourced answer found", "approximate", "beta" and the affidavit-case disclaimer live in one shared copy file (i18n-ready). No inline copies.
- **P12 — Mandatory tests.** A fixture test per adapter; an `app.inject` test per endpoint; the suppression test (P3), the privacy allow-list test (D17) and the no-case-column test (P6) gate CI.

## II-6. Project Structure & Boundaries

### II-6.1 New and changed files (Coverage Expansion delta)

Paths are relative to the repo root. `←` marks changed files; everything else is new.

```
backend/
  prisma/
    schema.prisma                         ← Jurisdiction, JurisdictionAlias, Source register, CandidateRecord,
                                            Affidavit, AffidavitCase, Portfolio, ActivityRecord, PersonAlias,
                                            Suppression, Gap, CoverageSnapshot, PinCodeConstituency, MergeLog;
                                            Position.jurisdictionId/layer/tier; provenance columns; drop Person.contact,
                                            Person.assets, Person.criminalCases, ElectionCandidate
    migrations/
      0_init/                             # baseline of the live schema (D13)
      <ts>_drop_person_contact/           # D18
      <ts>_jurisdiction_spine/            # D10
      <ts>_provenance_and_source/         # D11
      <ts>_candidate_affidavit/           # D12 (+ group view without case columns)
      <ts>_suppression_gap_coverage/      # D14, D24, D36
      <ts>_pg_trgm_aliases/               # D15
  src/
    routes/
      ask.ts                              ← structured-first pipeline + checker (D23)
      places.ts                           # GET /api/places/lookup
      groups.ts                           # GET /api/groups/:kind/:id(.csv)
      coverage.ts                         # GET /api/coverage
      reports.ts                          # POST /api/reports, GET /api/reports/:token
      admin-updates.ts                    ← hide, hand entry, bulk approve, manual file import
      views/person.ts | office.ts | jurisdiction.ts
    lib/
      data/
        suppression.ts                    # withSuppression() (P3)
        jurisdiction.ts | person.ts | office.ts | group.ts | coverage.ts | gap.ts
        affidavit.ts                      # the only reader of AffidavitCase (P6)
        provenance.ts                     # builds Provenance objects (P1)
      answer/
        route-intent.ts                   # patterns + alias lookup, LLM {intent, slots} fallback
        check.ts                          # output checker (D23 step 4)
        cap.ts                            # daily LLM cap (D28)
        intents/office-holder.ts | my-reps.ts | person.ts | group.ts | place.ts
        generate.ts                       ← LLM limited to intent parsing and the `why` line
        store.ts                          ← entityRefs + stale marking (D25)
      updater/
        fetch.ts                          ← per-host rate limit, robots.txt cache, User-Agent
        match.ts                          ← trigram scoring moved to SQL
        guard.ts                          ← election mode (D35)
        rules/policy.ts                   # per-field auto/review table (D20, P5)
        import.ts                         # manual file import → adapter.parse()
        adapters/
          sansad-ls.ts | rajya-sabha.ts | eci-results.ts | affidavits.ts | state-rosters.ts
          judges.ts | district-officers.ts | activity.ts | lgd.ts
          wikidata-offices.ts             ← CMs, Governors
          state-rosters/<IN-xx>.json      # per-State selector configs
          __fixtures__/<id>/
          __tests__/privacy-allowlist.test.ts   # D17 gate
    worker/
      source-sync.ts                      ← register new adapters and cadences
      coverage-snapshot.ts                # daily job (D36)
  scripts/
    backup-offsite.sh                     # pg_dump + Neo4j export → OCI Object Storage (D38)
shared/src/
  types/provenance.ts                     # P1
  types/answer-card.ts                    ← holder + table blocks, sources[] dates, choices, AskIntent (D24, P10)
  types/views/person.ts | office.ts | jurisdiction.ts | group.ts | coverage.ts
  freshness.ts                            # P2
  copy.ts                                 # P11
frontend/src/
  app/
    p/[id]/page.tsx  o/[id]/page.tsx  place/[code]/page.tsx  me/page.tsx
    groups/[kind]/[id]/page.tsx  coverage/page.tsx  report/[token]/page.tsx
    terms/page.tsx  privacy/page.tsx  takedown/page.tsx
  components/
    coverage/  ProvenanceLine.tsx  BetaBadge.tsx  StaleFlag.tsx  PersonTemplate.tsx
    DataTable.tsx  AffidavitCases.tsx  ReportError.tsx  PlacePicker.tsx
    elections/LokSabhaMap.tsx             ← official outline + source, or removed (D32)
docs/deployment.md                        ← `prisma migrate deploy` step (D37)
```

### II-6.2 FR → location mapping

| CV-FR | Backend | Frontend |
|---|---|---|
| 1 Jurisdictions | `prisma` (Jurisdiction), `adapters/lgd.ts`, `data/jurisdiction.ts` | `place/[code]` |
| 2 Office catalogue | `prisma` (Position layer/tier, Portfolio), seeds | `o/[id]` |
| 3 Place lookup | `routes/places.ts`, PinCodeConstituency | `me/`, `PlacePicker` |
| 4–6 Holders | adapters `sansad-ls`, `rajya-sabha`, `wikidata-offices`, `state-rosters`, `judges`, `eci-results` | `p/[id]`, `o/[id]`, `place/[code]` |
| 7 District (beta) | `adapters/district-officers.ts`, `shared/freshness.ts` | `BetaBadge`, `StaleFlag` |
| 8 Time Travel | `data/*` with `?on=` | existing Time Travel control |
| 9 Person page | `views/person.ts`, `data/person.ts` | `p/[id]`, `PersonTemplate` |
| 10 Affidavit | `adapters/affidavits.ts`, `data/affidavit.ts`, `rules/policy.ts` | `AffidavitCases` |
| 11 Activity Data | `adapters/activity.ts` | Person page section |
| 12 Identity matching | `updater/match.ts`, MergeLog | admin Review Queue |
| 13–14 Ask, gaps | `answer/*`, `data/gap.ts` | existing Ask UI + new blocks |
| 15 Group views | `routes/groups.ts`, `data/group.ts` (no-case view) | `groups/[kind]/[id]`, `DataTable` |
| 16 Source Updated / Last Checked | provenance columns, `data/provenance.ts` | `ProvenanceLine` |
| 17 Coverage page | `worker/coverage-snapshot.ts`, `routes/coverage.ts` | `coverage/` |
| 18 Feed health | `updater/run.ts`, observability | admin observability |
| 19 Error reports | `routes/reports.ts` | `ReportError`, `report/[token]` |
| 20 Legal | `data/suppression.ts` | `terms`, `privacy`, `takedown` |
| 21 Review Queue | `routes/admin-updates.ts`, `updater/import.ts` | admin |
| 22 Boundaries | Source register entry for the outline | `LokSabhaMap` |

### II-6.3 Boundaries

- **Write boundary:** only the updater applier writes fact tables (Part I Decision 8). Error reports, hand entries and manual imports all become `ChangeProposal`s.
- **Read boundary:** fact tables are read only through `backend/src/lib/data/*` with `withSuppression()` (P3). `AffidavitCase` only through `data/affidavit.ts` (P6).
- **Privacy boundary:** source data enters only through an adapter's strict schema (D17); nothing outside the allow-list reaches the database.
- **LLM boundary:** the LLM sees questions and result rows only; it returns intents/slots and one `why` line; the checker gates its output (D23).
- **Frontend boundary:** unchanged from Story 6.4: the frontend reads `/api/views/*` and other `/api/*` routes, never a database.

### II-6.4 Data flow: election result to Answer Card

1. Counting starts → `Election` status `counting` → `eci-results` runs every 15 min (or Kush uploads the results file).
2. `parse()` → strict schema → `ChangeProposal`s; guard in election mode expects up to the State's seat count.
3. Policy: matched sitting members' Tenures auto-apply; new Persons and all `AffidavitCase` fields go to the Review Queue.
4. Applier writes Tenures with provenance → `EntityEvent`s → Neo4j sync (Tier A) and stored Answer Cards referencing those entities marked stale.
5. Next "Who won {constituency}?" → route-intent → `place`/`office-holder` query → template card with `holder` block and `ProvenanceLine` → checker → stored with `entityRefs`.
6. Pages pick up the change within their 600 s revalidate window.

## II-7. Architecture Validation Results

### Coherence Validation ✅
- **Decision compatibility:** no new technology; every decision uses the existing stack (Prisma 5.15, Postgres 16 with bundled `pg_trgm`, Redis/BullMQ, Neo4j 5, Fastify 5, Next.js). D13 (migrations) precedes all schema decisions, so no decision depends on `db push`.
- **Pattern consistency:** P1–P12 implement D10–D39 one-to-one (provenance P1↔D11, suppression P3↔D14, adapters P4↔D17/D34, policy keys P5↔D20, case boundary P6↔D12, intents P10↔D23).
- **Structure alignment:** every decision has a location in II-6.1; boundaries in II-6.3 match Part I Decisions 8 and 9.

### Requirements Coverage Validation ✅
- **Functional:** CV-FR-1 to CV-FR-22 each map to backend and frontend locations (II-6.2).
- **Non-functional:** privacy (D17, D18), neutrality (D12 view, P6, D30), freshness (D11, P2, D36), cache-first performance (D27), Ask cost (D28), search incl. Hindi (D15, D33), backup (D38), monitoring (D39), accuracy audit (V4 below).

### Implementation Readiness Validation ✅
Critical decisions, patterns, file tree, FR mapping and one end-to-end data flow (II-6.4) are documented. Implementation order is in II-4 Decision Impact Analysis.

### Validation Issues Addressed

These amend II-4 and II-6; where they conflict, this section wins.

- **V1 (critical) — Election model.** `Election` gains `jurisdictionId`, `status` (`scheduled | counting | declared`) and `kind` (`general | bye`); uniqueness becomes `(jurisdictionId, year, type, kind)`, since several States vote in the same year. D35 election mode reads `status`. Ships in the `<ts>_candidate_affidavit` migration.
- **V2 (critical) — Vacancy.** New `Vacancy` table (positionId, from, to, provenance columns). Coverage (CV-PRD Glossary) subtracts open Vacancies; Office pages show "Vacant since {date}".
- **V3 (critical) — Legal hide vs page cache.** Owner decision 2026-12-16: accept up to 10 minutes. A `Suppression` row takes effect immediately in the API and Ask (it emits an `EntityEvent`, so stored Answer Cards go stale); cached pages clear within their 600 s revalidate window. The Takedown page states this. No Next route handler is added (Story 6.4 rule kept).
- **V4 (important) — Accuracy audit tooling.** A monthly worker job draws 30 current Office Holders per Layer into `AuditSample`; Kush records correct/incorrect against a second Source in admin; `/coverage` shows the result with its error margin (CV-PRD §5).
- **V5 (important) — Row-count hold.** `guard.ts` holds a run returning < 80% of the previous run's rows for the same query (CV-FR-18), in addition to the Part I guard and D35 election mode.
- **V6 (important) — History start.** `Position.historyFrom` (year) drives "no record before {year}" (CV-FR-8).
- **V7 (minor) — Derived Facts.** Computed values (e.g. judges' retirement date from DOB and the 65/62 rule) live in `backend/src/lib/data/derived.ts`, returned with `derivedFrom` and the rule text.
- **V8 (minor) — Photo licensing.** `Person.fieldProvenance.photo` stores licence, author and file URL; `PersonTemplate` shows the attribution.

### Gap Analysis Results
- **Remaining, non-blocking (owned outside architecture):** PIN-to-Constituency source choice (CV-PRD §11 Q1), reachability spike for Rajya Sabha/ECI/State sites (Q2), ADR permission (Q3). Adapters D34 already define a fallback for each.
- **Nice-to-have:** a `docs/sources.md` generated from the `Source` register; an admin view of per-source review minutes (CV-PRD §6.5 budget).

### Architecture Completeness Checklist
- [x] Requirements analysed (II-2)
- [x] Starter confirmed (II-3)
- [x] Core decisions with rationale (II-4)
- [x] Implementation patterns (II-5)
- [x] Structure, FR mapping, boundaries, data flow (II-6)
- [x] Validation issues resolved (II-7)

### Readiness Assessment
**Ready for epics and stories.** Before the adapter epic: run the reachability spike and request ADR permission (CV-PRD §11).
