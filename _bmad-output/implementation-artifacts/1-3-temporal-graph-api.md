# Story 1.3: Temporal Graph API

Status: done

<!-- Created by bmad-create-story 2026-12-07. Validation optional. -->

## Story

As a Power Explorer client,
I want API endpoints that return time-aware graph data,
so that the frontend can render the power structure at any date.

**Implements:** AR-9 (getTemporalSubgraph, expandNode), AR-7, AR-10 (partial: the response contract the store will hydrate from).

## Acceptance Criteria

1. `GraphService.getTemporalSubgraph(date, depth)` returns the national-layer graph (PM-centered, depth=2 default) with all Nodes resolved to their state at `date`. Returns typed `GraphNodeData[]` and `GraphEdgeData[]`.
2. `GraphService.expandNode(nodeId, date)` returns directly connected Nodes (superior, subordinate, peer) at `date` with labeled Edges.
3. `GET /api/graph/temporal?date=<ISO>&depth=<n>`: Zod-validated, returns `{ nodes: GraphNodeData[], edges: GraphEdgeData[] }` (inside the `{ data }` envelope, see Dev Notes §API shape).
4. `GET /api/graph/expand?nodeId=<id>&date=<ISO>`: Zod-validated, returns the same shape scoped to the expanded neighborhood.
5. Both endpoints bypass the GraphService LRU cache (AR-7); temporal queries always hit Neo4j.
6. Every `GraphNodeData` includes a `state` field resolved per the 5 temporal rules.
7. Person data on Nodes includes `photoUrl`, `partyAbbreviation`, `tenureStartDate`, `tenureEndDate`, `tenureMechanism`, `startDateApproximate`.
8. Office Nodes include `constitutionalBasis` (first citation article number, or `"convention, not codified"`).
9. The response shape is identical regardless of party, person, or office. There are no conditional fields: every Node carries every key, and values that don't apply are `null`.
10. Vitest coverage: current-date subgraph, historical-date subgraph, expand with a vacant neighbor, expand with a non-existent nodeId returns 404.
11. Story 1.1 deferred API fix: the institutions route (`?slug=`) calls the data layer (`getInstitutionBySlug`) instead of re-implementing the current-holder mapping.

## Tasks / Subtasks

- [x] Task 1: Office-state resolver, pure and shared (AC: 6)
  - [x] 1.1 In `src/lib/data/tenure.ts`, add `resolveOfficeState(tenures, positionId, date, window?: { establishedOn: Date | null; abolishedOn: Date | null })` returning `{ state: GraphNodeData["state"]; tenure: T | null }`. Build it on top of `resolveActiveTenure`; do not copy the rules.
    - `window.abolishedOn` set and `date > abolishedOn`: `discontinued`.
    - `window.establishedOn` set and `date < establishedOn`: `not-established`.
    - Otherwise use `resolveActiveTenure`. An active tenure means `occupied`. `null` means `vacant`. `"not-yet-established"` means `not-established`, unless `establishedOn` is set and `date >= establishedOn`, in which case it is `vacant` (rule 4 says "and no established date exists").
  - [x] 1.2 Add the parity fixture `src/lib/data/__tests__/fixtures/temporal-parity.json`: an array of `{ date, positionId, expectedPersonId, expectedState }` cases over a small fixed tenure set (Architecture §5.1). Cover each rule: start inclusive, end inclusive, gap = vacant, before earliest = not-established, overlap = latest start, established window, abolished window. The client resolver (Epic 3) will reuse this fixture.
  - [x] 1.3 Add a test that runs every fixture case through `resolveOfficeState`.
- [x] Task 2: Neo4j data needed by the graph (AC: 7, 8)
  - [x] 2.1 `scripts/seed-neo4j.ts`: set `i.establishedOn` / `i.abolishedOn` (as `date()` or null) on Institution nodes, and `p.photoUrl` on Person nodes.
  - [x] 2.2 `src/lib/neo4j/tenure-sync.ts`: `UPSERT_TENURE_CYPHER` also sets `p.photoUrl`. Add `photoUrl` to `TenureRow.person` and `TENURE_ROW_INCLUDE`. Update the unit test params.
  - [x] 2.3 Party comes from the existing `(Person)-[:BELONGS_TO]->(Party)` edge (`abbreviation`). Party membership is not temporal yet, so a historical date shows the person's current party. Leave a `ponytail:` comment naming this ceiling.
- [x] Task 3: `GraphService.getTemporalSubgraph(date, depth)` (AC: 1, 5, 6, 7, 8, 9)
  - [x] 3.1 One Cypher read with `skipCache = true`. Start at `(:Institution {slug: "pm"})`. Walk `[:APPOINTS|REPORTS_TO|PART_OF|SUPERVISES*0..$depth]` in both directions, with the depth interpolated as a validated integer, max 3 (CLAUDE.md: bounded paths only). Collect the Institutions, the Positions `PART_OF` them, every `HOLDS_POSITION` tenure edge of those Positions with its Person and Party, and the structural edges between collected nodes.
  - [x] 3.2 Map the raw rows to `GraphNodeData` / `GraphEdgeData` in a pure function, `buildTemporalGraph(raw, date)`, in a new file `src/lib/services/temporal-graph.ts`. GraphService calls it. Tests target this function.
    - Node state comes from `resolveOfficeState` (Task 1). Resolution happens in TypeScript over the tenure rows, not in Cypher, so the server and client share one resolver.
    - Institution Nodes: `state` = `not-established` / `discontinued` from their window, else `occupied`.
  - [x] 3.3 Party-tag slots (Architecture §5.5): sort the distinct party abbreviations in this response alphabetically. Slots 1–6 go to the first six; 0 is overflow. No hardcoded mapping.
  - [x] 3.4 `constitutionalBasis` on Office Nodes: the first `/Art(?:icle)?\.?\s*(\d+[A-Z]*)/i` match of `Position.constitutionalBasis`, else `"convention, not codified"`. On non-office Nodes it is `null`.
  - [x] 3.5 Edges: `APPOINTS` → `appoints` / "appoints", `REPORTS_TO` → `reports_to` / "reports to", `PART_OF` → `part_of` / "part of", `SUPERVISES` → `supervises` / "supervises". `id` = `${type}:${source}:${target}`. `citationArticle` = the edge's `basis` article number when present, else `null`. `citationId` = `null` (the citation panel, Story 1.6, fills it).
  - [x] 3.6 Also return `resolvedDate` (YYYY-MM-DD) and `tenures` (`{ positionId, personId, startDate, endDate, startDateApproximate }[]`, ISO dates) for the client store (Architecture §5.3).
- [x] Task 4: `GraphService.expandNode(nodeId, date)` (AC: 2, 5, 6, 10)
  - [x] 4.1 One-hop neighbors of the node over the same four edge types, both directions, plus Positions `PART_OF` a neighbor Institution and their tenures. Use the same `buildTemporalGraph` mapper and `skipCache = true`.
  - [x] 4.2 An unknown `nodeId` returns `null`, and the route maps that to 404.
- [x] Task 5: Routes (AC: 3, 4, 10)
  - [x] 5.1 `src/app/api/graph/temporal/route.ts` and `src/app/api/graph/expand/route.ts`: `dynamic = "force-dynamic"`, Zod `safeParse`, 400 with `details`, try/catch returning a 500 `{ error: "Internal server error" }`, and no raw driver errors.
    - `date`: a `YYYY-MM-DD` regex plus a real-date check; defaults to today in IST (`Asia/Kolkata`).
    - `depth`: an int from 1 to 3, default 2.
    - `nodeId`: a string of 1–64 characters.
  - [x] 5.2 No pagination: these are bounded subgraphs, not lists (depth max 3, national layer ≈ 60–80 Offices). State this in a route comment.
  - [x] 5.3 The `next.config.mjs` tier `/api/(...|graph/:path*)` already covers both routes (public, s-maxage=300). The key includes `date`, so a stale read lasts at most 5 minutes. This is acceptable, so keep it.
- [x] Task 6: Institutions route uses the data layer (AC: 11)
  - [x] 6.1 Give `getInstitutionBySlug(slug, { childrenLimit = 20, positionsLimit = 10 } = {})` the route's current limits. Only the route calls it (`grep` confirmed).
  - [x] 6.2 The `?slug=` branch in `src/app/api/institutions/route.ts` calls it and drops its own holder mapping. Keep the response shape, including `currentHolder.party`.
- [x] Task 7: Tests (AC: 10)
  - [x] 7.1 `src/lib/services/__tests__/temporal-graph.test.ts` (pure, fixture raw rows) covers:
    - the current-date subgraph (PM occupied, fields present);
    - a historical-date subgraph (a different occupant, then not-established before the earliest tenure);
    - expand with a vacant neighbor;
    - every node having the same key set (AC 9);
    - party slots being deterministic.
  - [x] 7.2 Route tests mock `GraphService`: a bad `date` returns 400, an unknown `nodeId` returns 404, and the happy path returns the `{ data: { nodes, edges } }` shape.
  - [x] 7.3 `src/lib/services/__tests__/temporal-graph.integration.test.ts`: `describe.skipIf(!process.env.NEO4J_TEST_URI)`. It seeds a tiny graph (PM institution, a Position, two tenures) and asserts both GraphService methods end to end. This is the same pattern as Story 1.2.
  - [x] 7.4 `npm test`, `npx tsc --noEmit`, and `npm run build` all pass. vitest is not a build check, so the build must be run too.

### Review Findings

- [x] [Review][Patch] Basis rule (Kush: option a): article number, else basis text, else null; "convention, not codified" only when the source says convention [src/lib/services/temporal-graph.ts]
- [x] [Review][Patch] partyTagSlot (Kush: option a): server sends null; client assigns once per graph load [src/lib/services/temporal-graph.ts]
- [x] [Review][Patch] Out-of-range dates (2024-13-45) throw inside the Zod refine and return 500, not 400 [src/lib/services/temporal-graph.ts]
- [x] [Review][Patch] skipCache skips the cache read but still writes, so scrubbing evicts other cached graph queries [src/lib/services/graph.service.ts]
- [x] [Review][Patch] ARTICLE regex matches "Part 12" and misses "Arts." [src/lib/services/temporal-graph.ts]
- [x] [Review][Patch] Positions created by the sync never get constitutionalBasis [src/lib/neo4j/tenure-sync.ts]
- [x] [Review][Patch] A Position PART_OF two Institutions yields duplicate node ids; no node dedupe [src/lib/services/graph.service.ts]
- [x] [Review][Patch] Start match by id OR slug can match two nodes [src/lib/services/graph.service.ts]
- [x] [Review][Patch] head(collect(party)) has no ORDER BY, so the party is nondeterministic [src/lib/services/graph.service.ts]
- [x] [Review][Patch] A HOLDS_POSITION edge with null startDate becomes 1970-01-01 [src/lib/services/graph.service.ts]
- [x] [Review][Patch] NaN depth is interpolated into Cypher (direct callers) [src/lib/services/graph.service.ts]
- [x] [Review][Patch] The edge query is not label-restricted [src/lib/services/graph.service.ts]
- [x] [Review][Patch] expandNode pulls every Office of neighbor Institutions (2 hops from an Office) [src/lib/services/graph.service.ts]
- [x] [Review][Patch] Pure resolver lives in the Prisma-importing tenure.ts (client can't import it); the institution window logic is a second copy [src/lib/data/tenure.ts]
- [x] [Review][Patch] getInstitutionBySlug truncates with no orderBy (nondeterministic rows) [src/lib/data/institutions.ts]
- [x] [Review][Patch] Parity fixture handover case ends the old tenure on the successor's start day (contradicts the rule-2 convention) [src/lib/data/__tests__/fixtures/temporal-parity.json]
- [x] [Review][Patch] A missing PM node returns an empty graph silently; log a warning [src/lib/services/graph.service.ts]
- [x] [Review][Defer] Party is the current BELONGS_TO, not party at date [src/lib/services/graph.service.ts] — deferred: needs temporal party membership data (Epic 5)
- [x] [Review][Defer] /expand returns no tenures, so the client can't Time-Travel expanded Offices [src/app/api/graph/expand/route.ts] — deferred: Architecture §5.3 shape; handle in Epic 3
- [x] [Review][Defer] Person photoUrl and Institution window changes have no Neo4j sync event [src/lib/neo4j/tenure-sync.ts] — deferred: only Tenure sync exists; the seed covers it today

## Dev Notes

### Node model (decided by Kush 2026-12-07)

**One Node per Office, id = `positionId`, `type: "office"`.** When the Office is occupied, the occupant's data sits on the same Node: `personId`, `photoUrl`, `partyAbbreviation`, `partyTagSlot`, and the `tenure*` fields. Node ids stay stable while scrubbing, so only the data changes (Architecture Decision 5). This matches `node-card-office`, "occupant inset shows the current Tenure's Person" (DESIGN.md).

`label` = the Office title. Add one field to `GraphNodeData` in `src/types/power-explorer.ts`: `occupantName: string | null`. Institutions: `type: "institution"`, id = institution id, `label` = name. With this model, no `type: "person"` Nodes are emitted in this story.

### AC 9: no conditional fields

Change the `GraphNodeData` optional fields to required `| null`: `personId: string | null`, and so on. Then TypeScript enforces "every key present". Add one `emptyNode(id, type, label)` helper that sets every field to `null`. Callers spread it.

### API shape

Architecture §5.3 uses the `{ data: { nodes, edges, resolvedDate, tenures } }` envelope. The epic AC says `{ nodes, edges }`; the envelope wraps that. Follow §5.3.

### Why resolve state in TS, not in Cypher

Decision 2 says the client and server must apply identical rules. If both call `resolveOfficeState`, parity holds by construction. A second Cypher implementation would need its own parity suite. Neo4j still supplies the structure and tenure edges, so "authoritative server data" holds.

### Data reality check

No Position rows are seeded yet: `prisma/seed.ts` creates none, and Story 5.4 backfills them from Wikidata. Against today's seed data, the temporal graph returns Institutions with no Office Nodes. That is expected. Tests use fixtures. Don't seed fake Positions to make the graph look full: neutrality and source-verifiability apply.

### Existing code to reuse, not reinvent

- `resolveActiveTenure` (`src/lib/data/tenure.ts`) holds rules 1–5. `resolveOfficeState` wraps it.
- `GraphService.executeQuery(cypher, params, skipCache)` (`src/lib/services/graph.service.ts`) already serializes nodes to `{ labels, ...properties }`. Neo4j `Date` values come back as driver objects, so convert them with `.toString()` to get `YYYY-MM-DD`.
- `getNeo4jDriver()` is a singleton; never construct a driver.
- From Story 1.2: `HOLDS_POSITION {tenureId, startDate, endDate, startDateApproximate, mechanism}`, `Position -[:PART_OF]-> Institution`, and Person/Position names set on sync.

### Guardrails

- Bounded paths only: `*0..N` with N ≤ 3, interpolated from a validated integer. Never take a raw query param in the Cypher string.
- No `featured`/`weight`/`importance` fields. Node order is by constitutional structure, then alphabetical `label` (Architecture §5.5).
- ISO `YYYY-MM-DD` for every date in responses. No timestamps.
- No writes to Neo4j from the routes.
- Named exports, the `@/*` alias, section-banner comments in larger files.

### Project Structure Notes

- New: `src/lib/services/temporal-graph.ts`, `src/app/api/graph/temporal/route.ts`, `src/app/api/graph/expand/route.ts`, `src/lib/data/__tests__/fixtures/temporal-parity.json`, and tests.
- Modified: `src/lib/data/tenure.ts`, `src/lib/services/graph.service.ts`, `src/types/power-explorer.ts`, `src/lib/neo4j/tenure-sync.ts`, `scripts/seed-neo4j.ts`, `src/lib/data/institutions.ts`, `src/app/api/institutions/route.ts`.
- Leave the existing `/api/graph/hierarchy|network|path` routes alone.

### Previous story intelligence (1.1, 1.2)

- vitest mocks in `vi.mock` factories need `vi.hoisted`.
- Use a block body in `beforeEach(() => { vi.clearAllMocks(); })`, or tsc fails (TS2322).
- Integration tests are skipped by default. To run them: `docker run -d -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/testpassword neo4j:5`, then `NEO4J_TEST_URI=bolt://127.0.0.1:7688 NEO4J_TEST_PASSWORD=testpassword npx vitest run <file>`. Remove the container after.
- Story 1.2 review: sync is state-based (the worker re-reads Postgres) with a daily reconcile at 03:30, and `tenureId` is unique.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.3]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 2, #5.1, #5.2, #5.3, #5.5, #5.6]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-06-08/prd.md#FR-1, #FR-2, #FR-7]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#node-card-office]
- [Source: docs/graph-ontology.md]
- [Source: _bmad-output/project-context.md]

### Decisions

- 2026-12-07, Kush: the node model is an Office Node with the occupant inside (option a above).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- `resolveOfficeState` wraps `resolveActiveTenure` and adds the existence window (an Office takes its Institution's establishedOn/abolishedOn). The 12-case parity fixture passes.
- GraphService runs 3 uncached reads (nodes within depth, structural edges among them, HOLDS_POSITION tenures with person and party). State is resolved in TypeScript by `buildTemporalGraph` (`src/lib/services/temporal-graph.ts`).
- `GraphNodeData` fields are now required `| null`, and `occupantName` was added (Office-with-occupant node model, decided by Kush). Nothing else used the type yet.
- The temporal route returns `{ data: { nodes, edges, resolvedDate, tenures } }` (Architecture §5.3). Expand returns `{ data: { nodes, edges } }`, or 404 for an unknown node. The date defaults to today in Asia/Kolkata. Depth is 1–3.
- Neo4j: the seed sets Institution establishedOn/abolishedOn and Person photoUrl. The tenure sync upsert sets photoUrl.
- The institutions `?slug=` route now calls `getInstitutionBySlug` (limits 20/10). The holder's party is reduced to {id, name, abbreviation, color}.
- Tests: 65 unit tests pass. 7 integration tests pass against `neo4j:5`: 3 new temporal tests and 4 sync tests, run with `--no-file-parallelism`. tsc is clean, and `npm run build` passes. The build logs Redis ECONNREFUSED from import-time connections, which is pre-existing and deferred in the 1.2 review.
- Party is the Person's current BELONGS_TO, not party at the date. A ponytail comment in graph.service.ts records this.

### File List

- src/lib/data/tenure.ts (modified)
- src/lib/data/__tests__/fixtures/temporal-parity.json (new)
- src/lib/data/__tests__/temporal-parity.test.ts (new)
- src/types/power-explorer.ts (modified)
- src/lib/services/temporal-graph.ts (new)
- src/lib/services/graph.service.ts (modified)
- src/lib/services/__tests__/temporal-graph.test.ts (new)
- src/lib/services/__tests__/temporal-graph.integration.test.ts (new)
- src/app/api/graph/temporal/route.ts (new)
- src/app/api/graph/expand/route.ts (new)
- src/app/api/graph/__tests__/routes.test.ts (new)
- src/lib/data/institutions.ts (modified)
- src/app/api/institutions/route.ts (modified)
- src/lib/neo4j/tenure-sync.ts (modified)
- scripts/seed-neo4j.ts (modified)
- src/worker/__tests__/neo4j-sync.test.ts (modified)
- src/worker/__tests__/neo4j-sync.integration.test.ts (modified)
- 2026-12-07: Code review fixes (17). Pure rules moved to tenure-rules.ts. Basis label is the article, else the source text, else null. partyTagSlot is assigned by the client. Expand is strictly one hop. Cypher dedupe/ordering/null guards, cache write skipped on temporal reads, real-date validation, sync sets Position constitutionalBasis.
