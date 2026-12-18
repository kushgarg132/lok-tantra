---
baseline_commit: ca03f417b6032efb81494d0d900ad64fe1bace08
---

# Story 4.1: Graph Search API

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Story 4.1 (FR-8, AR-9 searchGraph, AR-7), Story 4.2's ACs (the only consumer), CLAUDE.md "API Route Requirements", a read of backend/src/routes/graph.ts, lib/services/graph.service.ts, lib/services/temporal-graph.ts, routes/__tests__/graph.test.ts and lib/services/__tests__/temporal-graph.integration.test.ts, and the live Neo4j label counts and indexes on 2026-12-18. -->

## Story

As a Power Explorer user,
I want to search the power graph by Person name, Office title, or party,
so that I can jump directly to a Node without manual graph traversal.

Implements: FR-8, AR-9 (`searchGraph`), AR-7. First story of Epic 4; Story 4.2 (search overlay) is its only consumer.

## Acceptance Criteria

1. `GraphService.searchGraph(query, date, { limit, offset })` queries Neo4j for Offices (Position title), Institutions (name) and Persons (name) and Parties (name or abbreviation) matching the term. Person and party matches are filtered to Tenures active at `date`.
2. Matching is case-insensitive and partial (prefix and substring). Exact matches rank first, then a prefix of the text, then a word start, then a substring; ties by match field (title or name, then person, then party), then label, then node id (structural order, never salience; stable for paging). *(Amended in review 2026-12-18 to match the code.)*
3. Each result has `nodeId`, `type` (`office` | `institution`, see Decision 1), `label`, `state`, `occupantName`, `partyAbbreviation` (of the occupant at `date`), `matchField` (`title` | `name` | `person` | `party`), and `tenureStartDate` / `tenureEndDate` / `startDateApproximate` when the Office is held at `date`.
4. Response: `{ data, meta: { total, limit, offset } }`.
5. `GET /api/graph/search?q=<query>&date=<YYYY-MM-DD>&limit=<n>&offset=<n>`, Zod-validated: `q` trimmed, 2 to 100 characters; `limit` 1 to 50 (default 20); `offset` ≥ 0 (default 0); `date` a real date (`isRealIsoDate`), default today in India.
6. The search bypasses the GraphService LRU cache (`executeQuery(..., skipCache = true)`), like the temporal endpoints (AR-7).
7. An Office or Institution that matches by title or name is returned with its state at `date` (`occupied`, `vacant`, `not-established`, `discontinued`), never dropped because nobody holds it then.
8. A missing, empty or 1-character `q` returns 400 (the Zod envelope), not an empty 200.
9. Hidden Facts (Story 8.5 suppression) never appear: a hidden Position, Institution, Person, Tenure or party abbreviation is filtered exactly as `suppressSubgraph` does for the graph.
10. Vitest: partial match, exact-first ranking, date-filtered person and party matches, a vacant Office still returned, no match returns `data: []` with `total: 0`, pagination (`offset` and `total`), 400 cases, suppression.

## Tasks / Subtasks

- [x] Task 1: Matching Cypher (AC 1, 2, 6)
  - [x] 1.1 In `graph.service.ts`, one read query (`SEARCH_CYPHER`) with `$q` lowercased in TypeScript. It returns rows `{ id, matchField, matched }`, where `matched` is the matched text (for ranking) and, for person/party rows, the `personId` and the tenure's `tenureId`:
    - `MATCH (n:Position) WHERE toLower(n.title) CONTAINS $q` → `matchField: "title"`
    - `MATCH (n:Institution) WHERE toLower(n.name) CONTAINS $q` → `matchField: "name"`
    - `MATCH (p:Person)-[t:HOLDS_POSITION]->(n:Position) WHERE toLower(p.name) CONTAINS $q` → `matchField: "person"`
    - `MATCH (party:Party)<-[:BELONGS_TO]-(p:Person)-[t:HOLDS_POSITION]->(n:Position) WHERE toLower(party.name) CONTAINS $q OR toLower(party.abbreviation) CONTAINS $q` → `matchField: "party"`
    Use `CALL { … UNION ALL … }`. Parameters only: never interpolate `q` into Cypher. No variable-length path (CLAUDE.md "Graph Query Safety").
  - [x] 1.2 `executeQuery(SEARCH_CYPHER, { q }, true)`: skip the cache (AC 6).
  - [x] 1.3 Leave a `shortcut:` comment: `CONTAINS` scans every Position, Institution and Person (live counts 2026-12-18: 9, 23, 203); a Neo4j full-text index is the upgrade once Epic 9 loads thousands of offices.

- [x] Task 2: State at `date`, suppression and filtering (AC 1, 3, 7, 9)
  - [x] 2.1 Load the matched node ids with the same node and tenure Cypher the graph uses: extract the node part of `subgraphNodesCypher` into a `NODES_BY_ID_CYPHER` (`MATCH (n) WHERE n.id IN $ids AND (n:Institution OR n:Position)` plus the same `RETURN` columns, owner included), and reuse `SUBGRAPH_TENURES_CYPHER` for the Position ids. No new mapping code.
  - [x] 2.2 `loadSuppressions(["Institution", "Position", "Tenure", "Person", "PoliticalParty"])` and `suppressSubgraph(s, { nodes, edges: [], tenures })`, then `buildTemporalGraph(raw, date)` gives each node's state, occupant and party at `date` exactly as the graph shows it. Search must never show a node or holder the graph would hide.
  - [x] 2.3 Filter: `title` / `name` rows always stay (AC 7). A `person` row stays only if that person is the node's occupant at `date` (`node.personId === row.personId`); a `party` row only if the occupant at `date` is in that party, as the result shows it (the tenure's party; none when its abbreviation is hidden). A Person suppressed whole is gone with their tenures (2.2), so a name search for them returns nothing.
  - [x] 2.4 One result per node id: keep the best match (`title`/`name` over `person` over `party`, then exact > prefix > substring on `matched`).

- [x] Task 3: Rank and paginate in TypeScript (AC 2, 4)
  - [x] 3.1 Pure `rankSearch(rows, q)` in a new `lib/services/graph-search.ts` (exported for tests): score 0 exact, 1 prefix of the text, 2 word start (a multi-word query included), 3 substring; then title/name > person > party, then `label.localeCompare`, then id. *(Amended in review.)* Keep it pure (no driver import).
  - [x] 3.2 `total` = matches after filtering; `data` = `slice(offset, offset + limit)`. Sets are small (9 Positions, 23 Institutions today); paginating after the filter keeps `total` right. Note it in the same `shortcut:` comment as 1.3.

- [x] Task 4: Route (AC 4, 5, 8)
  - [x] 4.1 In `routes/graph.ts`, `app.get("/graph/search", …)` with `querystring: z.object({ q: z.string().trim().min(2).max(100), date: isoDate.optional(), limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).default(0) })`. Return `{ data, meta: { total, limit, offset } }`. Errors go to the app error handler (no ad-hoc try-catch).
  - [x] 4.2 Shared wire type `GraphSearchResult` in `shared/src/types/power-explorer.ts` (where `GraphNodeData` lives), used by the service and, in 4.2, by the frontend.
  - [x] 4.3 Update the "Not list endpoints" comment at the top of `routes/graph.ts`: search is the one paginated list.

- [x] Task 5: Tests (AC 10)
  - [x] 5.1 `lib/services/__tests__/graph-search.test.ts` (pure): ranking (exact, prefix, word prefix, substring, ties by label), best-match dedupe, person and party filtering at a date, vacant Office kept, pagination and `total`.
  - [x] 5.2 `routes/__tests__/graph.test.ts`: add `searchGraph` to the `GraphService` mock; envelope and `meta`; defaults (limit 20, offset 0, today); 400 for missing `q`, 1-char `q`, `limit` 51, negative `offset`, `date` 2026-02-30; `q` is trimmed.
  - [x] 5.3 `temporal-graph.integration.test.ts` (runs only with `NEO4J_TEST_URI`): search "prime" at 2010 and 2020 (same Office, holder A then B), "person b" at 2010 (no result: not holding yet), "bjp" at 2020 (the PM Office via B), a hidden Person through suppression if the fixture allows. Run it against a throwaway Neo4j if one is up; otherwise record that it was skipped.
  - [x] 5.4 `npm test -w backend`, `npm run typecheck -w backend`.

- [x] Task 6: Docs
  - [x] 6.1 `docs/api-reference.md`: the endpoint, params, limits, response shape, and that person/party matches return the Office node (Decision 1).

### Review Findings (2026-12-18)

- [x] [Review][Patch] A party match must name the party the result shows: keep a `party` row only when the occupant's party in the graph (tenure `partyId`, abbreviation not hidden) is the matched party. Today any `BELONGS_TO` of the holder matches, so "inc" can return a card showing BJP [graph-search.ts `searchResults`, graph.service.ts `searchGraph`] (auditor+blind)
- [x] [Review][Patch] Stable order: add `nodeId` as the last tie-break, or paging repeats or skips nodes with equal labels (Neo4j row order is not fixed) [graph-search.ts sort] (blind)
- [x] [Review][Patch] Pick each node's best match with the ranking's own order (score, then field), so an exact holder-name hit is not replaced by a weaker title substring [graph-search.ts `searchResults`] (blind)
- [x] [Review][Patch] Never drop a row Neo4j matched because JavaScript lowercases differently (score 4 → 3), and make the service-test mocks return only what the Cypher would match, so the hidden-party test fails without the filter; assert the hidden holder's Office reads vacant [graph-search.ts, graph-search.service.test.ts] (blind)
- [x] [Review][Patch] An Office PART_OF a hidden Institution that is not its first owner by id is returned (search passes `edges: []`, so `suppressSubgraph`'s `hiddenOwner` never sees it); load the PART_OF edges of the matched Offices [graph.service.ts `searchGraph`] (edge)
- [x] [Review][Patch] Spec text: AC 2 and Task 3.1 say 3 tiers and label ties; the code has 4 (exact, prefix, word start, substring) and then title/name > person > party > label. Update the story text to match [this file] (auditor)
- [x] [Review][Defer] Party is the holder's current `BELONGS_TO`, not the party at the date (no temporal membership; same `ponytail:` note as `SUBGRAPH_TENURES_CYPHER`) — deferred, Epic 5 sources party history
- [x] [Review][Defer] A 2-character query scans every Person and loads all tenures of the matched Offices, uncached, on a public route — deferred, the `shortcut:` comment covers it (full-text index and Cypher paging at Epic 9 scale)
- [x] [Review][Defer] A field suppression on `Person.partyId` is not honoured by `suppressSubgraph` (the graph shows the party too); pre-existing, not search-specific — deferred

Dismissed: hidden `name`/`title` fields searchable (`name` and `title` hide the whole row, `WHOLE_ROW_ANY`, so the Person, Office or party drops whole); Neo4j label `Party` vs `PoliticalParty` (live Neo4j uses `Party`, integration test passed); overlapping tenures (search shows the one holder the graph shows, by design); party-name hit dropped when only the abbreviation is hidden (after patch 1 consistent: the graph shows no party then).


### Current state (read 2026-12-18)

- `routes/graph.ts`: `/graph/temporal`, `/graph/expand`, `/graph/office/:id`, `/graph/person/:id`. Zod via `FastifyPluginAsyncZod`, `isoDate = z.string().refine(isRealIsoDate)`, `todayInIndia()` default. Responses are `{ data }`.
- `GraphService` (`lib/services/graph.service.ts`): `executeQuery(cypher, params, skipCache)` with the LRU (500, 30 min). `loadSubgraph` = nodes Cypher → edges + tenures Cypher → `loadSuppressions` + `suppressSubgraph` → `buildTemporalGraph(raw, date, rootId)`. Temporal paths pass `skipCache = true`.
- `temporal-graph.ts`: `buildTemporalGraph` resolves each node's state at a date (`resolveOfficeState` for Offices, the establishment window for Institutions) and fills occupant, party, tenure dates and `startDateApproximate`. Reuse it; do not reimplement state rules.
- The temporal graph has no Person nodes (Story 3.4 Dev Notes): Offices carry their occupant. Hence Decision 1.
- Neo4j (live, 2026-12-18): 203 Person, 125 Article, 33 Court, 28 Case, 24 Ministry, 23 Institution, 10 Party, 9 Position. Range indexes on `id`s only; no full-text index.

### Decisions taken in this story (change them in review if wrong)

1. **Person and party matches return the Office node they hold at `date`** (`type: "office"`, `matchField: "person"` or `"party"`, `occupantName` set), not a Person node: the graph has none, and Story 4.2 must centre on a Node that exists on the canvas. AC 3's `type: 'person'` is therefore not used; the epic's intent ("jump directly to that Node") is kept. A Person who holds nothing at `date` gives no result (AC 1: "filtered to Tenures active at `date`").
2. **Envelope `{ data, meta: { total, limit, offset } }`** as AC 4 says, although older list routes (`citizen-action.ts`) return `{ data, total, limit, offset }` flat. 4.2 is the first consumer, so no client breaks.
3. **Search scope is every Position and Institution in Neo4j**, not only the depth-2 national view. 4.2 AC 6 already handles a result outside the loaded subgraph (`expandNode` first).
4. **Ministries, Courts, Cases and Articles are out of scope** (not graph Nodes in the Power Explorer). Constitution search stays in the site search (`GovernanceSearch`).

### Must keep

- CLAUDE.md API rules: Zod on the querystring, pagination with `limit` capped (50 here, under the 100 maximum), the error envelope from `app.ts`, tests through `buildApp({ rateLimit: false })` and `app.inject`.
- Never interpolate user input into Cypher (only the clamped `depth` integer is interpolated today, and search needs none).
- Suppression (Story 8.5) applies after any cache and before anything leaves the service.
- No new dependency; no frontend change (4.2).

### Testing standards

Backend Vitest. Routes through `buildApp({ rateLimit: false })` + `app.inject` with `GraphService` mocked (`routes/__tests__/graph.test.ts`). Pure logic in `graph-search.ts` unit-tested without a driver. Neo4j integration tests are `describe.skipIf(!process.env.NEO4J_TEST_URI)`.

### Project Structure Notes

- New: `backend/src/lib/services/graph-search.ts` (+ test).
- Changed: `backend/src/lib/services/graph.service.ts`, `backend/src/routes/graph.ts` (+ `routes/__tests__/graph.test.ts`), `backend/src/lib/services/__tests__/temporal-graph.integration.test.ts`, `shared/src/types/power-explorer.ts`, `docs/api-reference.md`.

### References

- epics.md Story 4.1 (lines ~597–613), Story 4.2 (~615–638), FR-8 (line 46), AR-7 (90), AR-9 (94)
- CLAUDE.md "API Route Requirements", "Graph Query Safety", Architecture Notes (suppression via `lib/data`, Story 8.5)
- Story 3.4 Dev Notes (no Person nodes in the temporal graph)

### Open questions

1. Should a Person who held an Office at some other date show up with "held 2004–2014" when nothing matches at `date`? Out of scope here (AC 1 says active at `date`); a "not at this date" hint is a 4.2 empty-state idea.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- `SEARCH_CYPHER`: one `CALL { … UNION ALL … }` read (Position title, Institution name, holder's name, holder's party name or abbreviation); `$q` lowercased in TypeScript, never interpolated; no variable-length path. `executeQuery(…, true)` everywhere (AC 6). `shortcut:` comment for the full-text index and Cypher paging at Epic 9 scale.
- The node `RETURN` block of `subgraphNodesCypher` is now `NODE_RETURN`, shared with `NODES_BY_ID_CYPHER`; tenures reuse `SUBGRAPH_TENURES_CYPHER`; state comes from `suppressSubgraph` + `buildTemporalGraph`, so search shows each node exactly as the graph does (AC 7, 9). A party match is also dropped when the party, or its abbreviation, is hidden.
- `graph-search.ts` (pure): `matchScore` (0 exact, 1 prefix, 2 word start, 3 substring; a multi-word query at a word start counts as word start) and `searchResults` (person/party match only when that person is the occupant at the date, best match per node, rank: score, then title/name > person > party, then label).
- Ranking change found by the integration test: a plain "prefix of any word" rule tied "Deputy Prime Minister" with "Prime Minister" for "prime"; prefix of the whole text now ranks above a word start.
- Pre-existing fix: `temporal-graph.integration.test.ts` had failed since Story 8.5 (its `loadSuppressions` needs Postgres). It now mocks suppression to empty (suppression is unit-tested); all 6 tests pass against a throwaway `neo4j:5` on 127.0.0.1:7688 (container removed).
- Backend `tsc` target rejects the regex `/u` flag; word characters are "has case or is a digit" (case-less scripts count as boundaries; labels are English).
- Review patches (2026-12-18): a party match only for the party the result shows (`partyOf` from the suppressed tenures, so a hidden abbreviation never matches; the separate party filter is gone); best match and ranking share one order (`rank`: score, then field); `nodeId` as the last tie-break; a row Neo4j matched is never dropped by a JavaScript lowercase difference; the matched Offices' PART_OF edges load (`OWNER_EDGES_CYPHER`) so a hidden second owner hides the Office; service tests use a fake Neo4j that answers each query as its Cypher would. Backend 1236 tests, integration 6/6 against a throwaway Neo4j, typecheck clean.
- Checks: backend 1232 tests passed (21 skipped), integration 6/6 with Neo4j, backend and frontend typecheck clean.

### File List

- backend/src/lib/services/graph-search.ts (new)
- backend/src/lib/services/graph.service.ts
- backend/src/routes/graph.ts
- backend/src/lib/services/__tests__/graph-search.test.ts (new)
- backend/src/lib/services/__tests__/graph-search.service.test.ts (new)
- backend/src/lib/services/__tests__/temporal-graph.integration.test.ts
- backend/src/routes/__tests__/graph.test.ts
- shared/src/types/power-explorer.ts
- docs/api-reference.md

## Change Log

- 2026-12-18: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-18: Implemented (bmad-dev-story). Status → review.
- 2026-12-18: Code review: 6 patches applied, 3 deferred, 4 dismissed. Status → done.
