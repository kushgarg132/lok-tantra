# Story 8.5: Suppression in the Data Layer

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Part II (Story 8.5), architecture.md Part II (D14, P3, P5, C4), CV-PRD CV-FR-20 / CV-FR-21 / CV-NFR-11, Fact definition (PRD glossary), and a read of backend/src/lib/data/*, routes/*, routes/views/*, services/graph.service.ts, services/temporal-graph.ts, services/discovery.service.ts, routes/ask.ts, lib/search/indexers/* and the route tests on 2026-12-16. Depends on 8.1 (migrations) and 8.4 (data layer conventions). Story 8.6 adds the admin hide/unhide on top of this table. -->

## Story

As Kush,
I want a hidden Fact to vanish from every reader,
so that a legal notice or a serious error never leaks through a side route.

## Acceptance Criteria

1. `Suppression` table (entityType, entityId, field or `*`, reason, noticeRef, createdBy, createdAt) by one reviewed migration.
2. `withSuppression()` (`backend/src/lib/data/suppression.ts`) wraps every Fact-returning reader in `lib/data/` (at least `profiles`, `representatives`, `tenure`, `institutions`, `elections`, `parties`, `judiciary`, `timeline`, `accountability`, `power-statements`).
3. Routes that query Fact tables with Prisma directly (`representatives`, `elections`, `judiciary`, `search`, and also `parties`, `institutions`, `timeline`, the matching `views/*`, `services/discovery.service.ts`, and the Power Explorer graph through `GraphService`) are moved onto `lib/data` readers or filtered through `withSuppression()`; their existing tests stay green.
4. A CI test enumerates every `lib/data/*` export, classifies each as Fact-returning or not (an explicit list, so a new export fails the test until it is classified), and asserts a suppressed fixture Fact is absent from every Fact-returning export; every existing view endpoint and `/api/ask` are covered now; later stories extend it (Definition of Done).

## Tasks / Subtasks

- [x] Task 1: Suppression table (AC: 1)
  - [x] 1.1 Add `model Suppression` to `backend/prisma/schema.prisma` (see "Schema").
  - [x] 1.2 `npm run db:migrate -w backend -- --create-only --name suppression` against a scratch Postgres (8.1 rule); review the SQL: `CREATE TABLE` + indexes only. Revert any `migration_lock.toml` churn Prisma makes (it happened in 8.2 and 8.4).
  - [x] 1.3 Additive migration: no backup required by the 8.1 rule, but take `backend/scripts/backup-db.sh pre-8-5` before applying on the VM anyway (cheap).
- [x] Task 2: `lib/data/suppression.ts` (AC: 2)
  - [x] 2.1 `FactEntity` union and `loadSuppressions(entities)` (one query), `withSuppression(...)` (see "API").
  - [x] 2.2 Unit tests: row `*` drops the row, field nulls only that field, other entities and ids untouched, no query when no entity is asked, single object and `null` inputs.
- [x] Task 3: Wrap the readers in `lib/data/` (AC: 2) — see "Reader inventory" for each export, its entity and nested entities.
- [x] Task 4: Move direct Prisma reads onto readers (AC: 3) — see "Direct reads to move". Existing route tests stay green; where a test mocks `@/lib/db` for a route that now calls a reader, keep the mock (readers use the same client) or mock the reader, whichever keeps the test's assertions unchanged.
- [x] Task 5: Power Explorer graph (AC: 3) — see "Graph".
- [x] Task 6: Search (AC: 3) — indexers read through the readers; search results filtered (see "Search").
- [x] Task 7: Contract test (AC: 4) — see "Testing".
- [x] Task 8: Docs and DoD
  - [x] 8.1 `CLAUDE.md` (repo) "Architecture Notes": one line: Fact tables are read only through `lib/data/*` readers, which apply `withSuppression()` (P3); routes never query Fact tables with Prisma. `docs/database-schema.md`: `Suppression` row.
  - [x] 8.2 lint/typecheck/tests green in both workspaces; frontend build; `check:boundaries`.

## Dev Notes

### What a Fact is here

PRD glossary: "Fact — any single stored value shown to users." D14: a suppressed Fact "never reaches a page, Ask or an export". For this story the Fact entities are the Prisma models that hold data about the world that a Source or Kush can get wrong or receive a notice about (P5 names = Prisma model names):

`Person`, `Tenure`, `Position`, `Institution`, `PoliticalParty`, `ElectionSummary`, `PartyElectionResult`, `StateElectionResult`, `StateAssemblyElection`, `StateUT`, `Court`, `LandmarkCase`, `TimelineEvent`, `Ministry`, `BureaucraticLevel`, `CivilService`, `Jurisdiction`.

Not Fact entities in this story (editorial explainer content written by the project, no Source, no notice path): `ConstitutionPart`, `ConstitutionArticle`, `Amendment`, `Writ`, `LearningPath`, `CitizenAction`, `GovernanceProcess`, `IdeologyPosition`. Their readers are classified "not Fact" in the contract test with that reason (Open Question 1).

### Schema

```prisma
/// Hidden Facts (Story 8.5, D14). Read only by lib/data/suppression.ts; written by Story 8.6 (admin hide).
model Suppression {
  id         String   @id @default(cuid())
  entityType String   // Prisma model name (P5), e.g. "Person", "Tenure"
  entityId   String
  field      String   // a field of that model (e.g. "photoUrl", "assets"), or "*" for the whole row
  reason     String
  noticeRef  String?  // legal notice / court order / error report reference
  createdBy  String   // user id or "system"
  createdAt  DateTime @default(now())

  @@unique([entityType, entityId, field])
  @@index([entityType])
}
```
Deleting a row is the undo (8.6). No FK on `entityId` (polymorphic; a suppression may outlive or predate its row).

### API (`backend/src/lib/data/suppression.ts`)

```ts
export type FactEntity = "Person" | "Tenure" | ...;              // list above
export type Suppressions = { has(entity: FactEntity, id: string, field?: string): boolean; fields(entity, id): Set<string> };
export async function loadSuppressions(entities: FactEntity[]): Promise<Suppressions>;   // one findMany, entityType IN
export function withSuppression<T extends object>(s: Suppressions, entity: FactEntity, rows: T[], idOf?: (r: T) => string | null | undefined): T[];
export function withSuppression<T extends object>(s: Suppressions, entity: FactEntity, row: T | null, idOf?): T | null;
```
- `*` on (entity, id) drops the row (array) or returns `null` (single). For a single row the caller maps `null` to its existing not-found path (404), never to a different error.
- A named field sets that key to `null` on a shallow copy (never mutates the input, which may be a cached object).
- Default `idOf = (r) => r.id`. Nested entities are filtered by the reader with their own `withSuppression` call (e.g. `getPersonProfile`: `Person`, then its `tenures` with `Tenure` and their position with `Position`, then `party` with `PoliticalParty`).
- One `loadSuppressions` per reader call, for all entities that reader returns. The table is small and indexed: no cache, so a hide applies at once (CV-FR-20 "hides at once in the API"). Do not add an in-memory cache here; GraphService's own 30-minute cache must be filtered after the cache, never before (see Graph).
- `accountability.ts`: `parseAssets` / `parseCases` take raw JSON; the reader that returns them (`getPersonProfile`) applies field suppression `Person.assets` / `Person.criminalCases` (and any `Person.<field>`). `power-statements.ts` `parseStatements`: field `Position.powerStatements` is applied by the profile reader before parsing. Both files stay pure; the contract test lists them as "parsers, suppressed by their caller" with the caller named.

### Reader inventory (`lib/data/*`, 2026-12-16)

Fact-returning (wrap):
- `profiles.ts`: `getOfficeProfile` (Position, Institution, Tenure, Person, PoliticalParty abbreviation; Position `*` → null = not found; holder Person `*` → no holder), `getPersonProfile` (Person, Tenure, Position, Institution, PoliticalParty; `Person.assets`/`criminalCases` fields).
- `representatives.ts`: `getRepresentatives`, `getRepresentativeById`, `getDistinctStates` (the states list derives from Person rows: drop suppressed persons before distinct).
- `tenure.ts`: `getActiveTenure`, `getTenuresForPosition`, `getTenuresForPerson`, `getActiveTenuresForPositions`, `getActivePositionForPerson` (Tenure + its Person/Position).
- `institutions.ts`: all exports (Institution; positions → Position; holders → Person/Tenure through `getActiveTenuresForPositions`; `getMinistries` Ministry, `getBureaucraticLevels` BureaucraticLevel, `getCivilServices` CivilService).
- `elections.ts`: all (ElectionSummary, PartyElectionResult, StateUT).
- `parties.ts`: `getAllParties`, `getPartyByAbbreviation` (PoliticalParty); `getIdeologySpectrum` is editorial (not Fact).
- `judiciary.ts`: `getCourts`, `getCourtByName` (Court).
- `timeline.ts`: `getTimelineEvents` (TimelineEvent).
- `jurisdiction.ts`: `getJurisdictionByCode`, `getJurisdictionChildren` (Jurisdiction; aliases follow their Jurisdiction). `closeJurisdiction` is a write: not a reader.
- `provenance.ts`: `tenureProvenance` (Tenure `*` → absent from the map); `buildProvenance` pure.
- `constitution.ts`: `getLandmarkCases`, `searchCases` (LandmarkCase); the rest editorial.

Not Fact (classified in the test with reason): `citizen.ts`, `learn.ts`, `simulator.ts`, `constitution.ts` articles/parts/amendments/writs, `parties.getIdeologySpectrum`, `tenure-rules.ts` (pure), `accountability.ts` / `power-statements.ts` (parsers, see above), `suppression.ts` itself.

### Direct reads to move (AC 3)

Each becomes a call to a (new or existing) reader in `lib/data/`; keep response shapes byte-identical (tests compare bodies with `toEqual`).
- `routes/representatives.ts:39,55,74-76` (by id, party lookup, paginated list + count): add `listRepresentatives({ where, limit, offset })` returning `{ rows, total }`. `total` counts after suppression: count with `NOT: { id: { in: suppressedPersonIds } }` in the `where` (rows `*`-suppressed are excluded in SQL, so pagination stays correct); field suppression is applied to the rows after.
- `routes/elections.ts:21-59` → `elections.ts` readers (add `getElectionHistory(type)` etc. as needed).
- `routes/judiciary.ts:20-45` → `judiciary.ts` / `constitution.ts` readers (courts, landmark cases with count, writs (editorial)).
- `routes/parties.ts:26-49`, `routes/institutions.ts:42-44`, `routes/timeline.ts:28-30`: paginated list + count readers, same `NOT id IN` pattern as representatives.
- `routes/views/{elections,judiciary,parties,representatives,timeline,bureaucracy}.ts`: move each `findMany` into a reader (`views` keep their exact selects). `views/constitution.ts` reads LandmarkCase too: wrap that part. `views/citizen-action.ts`, `views/learn.ts`: editorial, leave.
- `lib/services/discovery.service.ts` (`/api/representatives/discover`, by state/location/pincode/constituency, profile): filter Person through `withSuppression` (the service is the reader for that route; it may stay where it is but must call `loadSuppressions` + `withSuppression`, and the contract test covers it).
- `lib/media/ingestion.ts`, `lib/updater/*`, `worker/neo4j-sync.ts`, `lib/services/tenure.service.ts`: writers / internal, not user-facing reads: leave, but list them in the route-scan test allowlist with the reason.

Pagination rule: for paginated lists, exclude `*`-suppressed ids in the SQL `where` (one extra `loadSuppressions` before the query) so `total`, `limit` and `offset` stay right; apply field suppression after.

### Graph (Power Explorer)

`GraphService.loadSubgraph` returns data from Neo4j, cached 30 min (LRU). Filter AFTER the cache, in `loadSubgraph` (so `getTemporalSubgraph` and `expandNode` both pass through it), before `buildTemporalGraph`:
- Add `r.tenureId AS tenureId` to `SUBGRAPH_TENURES_CYPHER` (`HOLDS_POSITION` carries `tenureId`, set by `neo4j/tenure-sync.ts`; check `seed-neo4j.ts` sets it too: if not, set it there and note that a reseed is needed) and to `RawTenure`.
- Drop tenures whose Tenure, Person or Position is `*`-suppressed; drop office/institution nodes whose Position/Institution is `*` (and edges touching them); null `photoUrl` for `Person.photoUrl`, and treat `Person.name` as the whole person (no nameless occupant).
- The root (`pm` institution) suppressed: return the existing empty graph shape.
- `/api/graph/office/:id` and `/person/:id` use `profiles.ts` (covered in Task 3).

### Search

`routes/search.ts` serves Elasticsearch results (not configured on the VM; D15 drops ES later). Indexers in `lib/search/indexers/{representatives,institutions,elections,constitution}.indexer.ts` read Prisma directly: switch the Fact ones to the readers (so a suppressed row is not indexed at the next reindex), and filter returned hits by `(type, id)` through `loadSuppressions` before responding (so a hide applies before a reindex). Keep `search.test.ts` green.

### Ask

`/api/ask` (`routes/ask.ts`, `lib/answer/*`) reads no Fact table today: answers come from static knowledge (`lib/rag/knowledge.ts`, `shared/src/data`) and the `AnswerCard` store. Coverage now = a test that `routes/ask.ts` and `lib/answer/**` import no Prisma Fact model access (grep for `prisma.<factModel>` and for `lib/data/` readers other than through a suppressed path), plus one `app.inject` that a suppressed Person's name is not added by Ask (fixture: Ask fallback response for a question naming a suppressed person contains no data fields from the DB). Epic 12 (Ask intents over the DB) must call readers (P3) and extend the test.

### Testing

- `lib/data/__tests__/suppression.test.ts`: unit tests for `withSuppression`/`loadSuppressions` (Task 2.2).
- `lib/data/__tests__/suppression.contract.test.ts` (AC 4, the CI gate):
  1. Imports every `lib/data/*.ts` module, lists its function exports, and checks each is in `FACT_READERS` (with a call that returns data for a seeded fixture containing one suppressed row of its entity, plus one visible row) or in `NOT_FACT` (with a reason). Unknown export → fail with "classify <file>.<export> in suppression.contract.test.ts".
  2. For each `FACT_READERS` entry: seed a fake Prisma (pattern of `updater/__tests__/fake-prisma.ts`, or `vi.mock("@/lib/db")` with per-model fixtures) with a `*` Suppression on the suppressed row, call it, and assert the suppressed id appears nowhere in `JSON.stringify(result)` and the visible id does. One field case per entity that has a suppressible field shown to users (`Person.photoUrl`, `Person.assets`), asserting the field is `null`.
  3. Route scan: no file under `backend/src/routes/` contains `prisma.<factModel>` (models from the Fact list, camelCase); allowlist only with a reason.
  4. Every view endpoint (`/api/views/*`) and the Fact API routes through `app.inject` with a suppressed fixture: the suppressed id/name is absent from the body. Ask per "Ask".
- Existing tests: all `routes/__tests__/*` green with unchanged assertions; `graph.test.ts`/`graph-profile.test.ts` plus a new graph filter test (suppressed office node and tenure gone, photo nulled, cache bypass: a suppression added after a cached call still applies).

### Project Structure Notes

- New: `backend/src/lib/data/suppression.ts`, tests above, migration `<ts>_suppression`.
- Architecture II-6 names a combined migration `<ts>_suppression_gap_coverage` (D14, D24, D36); this story ships only the D14 part as `<ts>_suppression` (the others belong to later stories; migrations are ordered, not merged).
- Route rule from repo `CLAUDE.md` stays: Zod, error envelope, selective `select`, pagination limits. No new endpoint here (8.6 adds the admin API).
- Cached pages: Next views revalidate every 3600-86400 s today, longer than CV-FR-20's "cached pages within 10 minutes". Not this story's AC (the API hides at once); flag it for 8.6 (on-demand revalidation when a Suppression is created, or `revalidate` ≤ 600 on Fact views). Record in Completion Notes.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.5]
- [Source: _bmad-output/planning-artifacts/architecture.md#D14, P3, P5, II-6]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md#CV-FR-20, CV-FR-21, glossary "Fact"]
- [Source: backend/src/lib/data/*, routes/*, routes/views/*, lib/services/graph.service.ts, temporal-graph.ts, discovery.service.ts, lib/search/indexers/*, routes/ask.ts]
- [Source: _bmad-output/implementation-artifacts/8-4-sources-provenance-aliases-and-freshness.md (data layer conventions, scratch-DB migration flow)]

## Open Questions

1. Editorial content (Constitution articles, amendments, writs, learning paths, citizen-action guides, simulator processes, ideology spectrum) is not suppressible in this story. Proposed: right, they are project-written explainers; add them later if a notice ever targets one.
2. `Person.name` field suppression: proposed to behave like `*` for that Person everywhere (a Fact without its subject's name is useless and a partial hide could still identify them). Confirm.
3. Search: ES is off on the VM; proposed to wire indexers + hit filtering anyway (cheap) rather than leave the route uncovered.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 14 patch, 6 defer, 3 dismissed.

- [x] [Review][Patch] Untimed graph routes `/graph/hierarchy`, `/network`, `/path` returned raw, cached Neo4j rows with hidden Persons/Offices [routes/graph.ts] — removed with their GraphService methods and tests (no page used them); docs/api-reference.md, CLAUDE.md updated
- [x] [Review][Patch] `/media/entity/:type/:id` served photos/logos of hidden entities or hidden photo fields, Redis cache first [routes/media.ts] — suppression check before the cache, 404
- [x] [Review][Patch] `?party=<hidden>` dropped the filter and listed everyone [routes/representatives.ts] — `findPartyId` returns false for a hidden party; the route answers an empty page
- [x] [Review][Patch] `withSuppression` passed rows with no id (fail open) [suppression.ts] — throws when the entity has any suppression
- [x] [Review][Patch] Hiding a Tenure's start/end date (null endDate = current holder; ymd(null) 500) or any `id`/`name`/`title` broke rows or kept a nameless row [suppression.ts] — those fields hide the whole row
- [x] [Review][Patch] Hidden `photoUrl` still served as `thumbnailUrl` [suppression.ts] — twin columns hidden together
- [x] [Review][Patch] A hidden to-one relation left its `<key>Id` FK (e.g. `partyId`) [suppression.ts withNested] — FK nulled
- [x] [Review][Patch] `notHidden` spread could overwrite a caller's `NOT` [suppression.ts] — `AND: [where, { id: { notIn } }]`
- [x] [Review][Patch] Nested `take` (institution children/positions, recent party results) under-filled after post-filtering [institutions.ts, elections.ts] — hidden ids excluded in SQL there too
- [x] [Review][Patch] Discovery profile kept roles in hidden Institutions; party-history filter dropped rows by the wrong test [discovery.service.ts] — rows of hidden parties/Institutions dropped
- [x] [Review][Patch] Person search index wrote hidden Institution names from roles [representatives.indexer.ts] — those roles not indexed
- [x] [Review][Patch] Graph kept Offices of a hidden Institution when the PART_OF edge was outside the subgraph; HOLDS_POSITION without tenureId failed open; hidden party abbreviation field ignored [temporal-graph.ts, graph.service.ts] — `ownerId` on the node row, fail closed without tenureId, abbreviation field honoured (live Neo4j: 153/153 edges carry tenureId)
- [x] [Review][Patch] `getTenuresForPerson`/`getActivePositionForPerson` answered for a hidden Person id [tenure.ts] — empty
- [x] [Review][Patch] Contract test could not fail in places: `id: "v-"` wrappers, routes accepted any status < 500, Ask question named no hidden Person, no graph "hide after first read", no search hit test, editorial wildcards, scan only `routes/` — fixed: visible check matches real rows, routes must be 200, Ask asserts the hidden seat is absent, graph re-read after a new hide, `visibleHits` test, explicit NOT_FACT list, scan covers `lib/services` and `lib/search` with an allowlist, media and hidden-party route cases, explicit photo/thumbnail/basis null checks
- [x] [Review][Defer] Field-level hides are not removed from already-indexed ES text/snippets until a reindex (ES off on the VM) — 8.6 should reindex or drop affected docs on hide
- [x] [Review][Defer] A hidden field still matches `q`/filters on list routes (probing) — low; strip hidden-field matches if a notice ever targets a searchable field
- [x] [Review][Defer] Suppressions load more than once per request in nested readers (consistency window, cost grows with the table) — per-request memo if the table grows
- [x] [Review][Defer] `Suppression.entityType`/`field` are free text (a typo never applies) — 8.6's admin API validates against FACT_ENTITIES and model fields
- [x] [Review][Defer] An Institution PART_OF a hidden Institution stays in the graph (only Offices follow their owner) — transitive hide if needed
- [x] [Review][Defer] Next views cache 1-24 h vs CV-FR-20's 10 minutes — 8.6 (on-demand revalidation)
- Dismissed: deleted readers had no callers (grep); stored AnswerCards come from static knowledge, not Fact tables; `getLatestPartyResults` reads only the year of a summary.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), bmad-dev-story, 2026-12-16.

### Debug Log References

- Migration `20261216212517_suppression` generated with `migrate dev --create-only` on scratch Postgres (127.0.0.1:55433): CREATE TABLE + 2 indexes only; `migration_lock.toml` untouched this time.
- Backend: `tsc --noEmit` clean; vitest 65 files / 870 passed, 16 skipped; integration (updater + seed-jurisdictions, scratch PG) 21/21.
- Mutation check of the gate: removing both `notHidden` and `withSuppression` from `listTimelineEvents` fails the reader and `/api/timeline` cases; an unclassified new `judiciary` export fails "classify judiciary.leakyExtra". Reverted.
- Real-Postgres smoke (scratch, seeded): one TimelineEvent and one PoliticalParty hidden: timeline total 21 -> 20, parties 10 -> 9, `?abbr=` lookup null; suppressions removed after.

### Completion Notes List

- `lib/data/suppression.ts`: `FACT_ENTITIES`, `loadSuppressions` (one query, none when no entity), `withSuppression` (array/single, shallow copy, `idOf`), plus `withNested` (one relation of each row) and `notHidden(s, entity, where)` (adds `NOT id IN`, returns `where` unchanged when nothing is hidden, so existing call assertions hold). `Person.name` counts as `*` (Open Question 2, default taken).
- Readers: every Fact-returning export in `lib/data` loads suppressions once and filters rows, nested relations and fields. Tenures of a hidden Person/Position/Institution drop (the Office then reads vacant on that date: the hidden Fact is who held it). Paginated readers exclude `*` ids in SQL and filter again after (defence in depth).
- Unused readers deleted instead of wrapped: `getRepresentatives`, `getDistinctStates`, `getActiveTenure`, `getTenuresForPosition`, `getAllInstitutions`, `searchInstitutions`, `getInstitutionsByLevel`, `getInstitutionsByBranch` (no caller anywhere).
- Routes: `representatives`, `elections`, `judiciary`, `parties`, `institutions`, `timeline`, `bureaucracy`, the `constitution` case list and search, and the 7 Fact views now call readers (new: `listRepresentatives`, `findPartyId`, `listParties`, `getPartyWithMembers`, `getPartiesForView`, `listInstitutions`, `getBureaucracyViewData`, `listTimelineEvents`, `getTimelineViewEvents`, `getCourtsForView`, `listLandmarkCases`, `getLandmarkCaseList`, `searchCasesBrief`, `getLandmarkCasesForView`, `getRecentPartyResults`, `getAssemblyStateNames`, `getElectionsViewData`). `CASE_LIST_SELECT` moved to `lib/data/constitution.ts`. Article lists with nested cases go through `withVisibleCases`. No `prisma.<factModel>` left in `routes/`.
- Response shapes unchanged. Test edits, assertions kept: a `suppression` stub in each mocked Prisma; `views-elections` / `views-representatives` select assertions now include `id` (selected for suppression and stripped from the response); `institutions.test` mocks only `getInstitutionBySlug` and keeps the rest of the module.
- `DiscoveryService` filters Persons, parties, party history and role institutions itself.
- Graph: `SUBGRAPH_TENURES_CYPHER` returns `t.tenureId` and the party id; `suppressSubgraph` (temporal-graph.ts) runs in `loadSubgraph` after the Neo4j read (the temporal path is not cached; any cache would sit before it). Drops hidden Offices/Institutions, Offices PART_OF a hidden Institution, their edges, hidden Tenures and holders; nulls a hidden basis, photo or party. A hidden root returns the existing empty graph / null. `tenureId` is already on every `HOLDS_POSITION` (seed-neo4j constraint + tenure-sync): no reseed needed.
- Search (Open Question 3, default taken): DB indexers filter rows before indexing; `retriever.search` drops hits of hidden rows by doc-id prefix before slicing, so the RAG answer never sees them. ES is off on the VM.
- Ask reads only `AnswerCard`; the contract test scans `routes/ask.ts`, `lib/answer/**`, `lib/rag/**` for Fact access and injects `/api/ask` offline.
- Contract test (`suppression.contract.test.ts`, the CI gate): classifies every `lib/data` function export (`FACT_READERS` with calls, `NOT_FACT` with reasons), runs each Fact reader on a fake Prisma (select/include projection, scalar/`in`/`NOT`/`OR` where) seeded with a visible and a "HIDDEN" row per Fact entity plus field suppressions (`Person.photoUrl`, `Position.constitutionalBasis`), covers DiscoveryService and GraphService, scans `routes/` for `prisma.<factModel>`, and injects every `/api/views/*` plus the Fact API routes.
- Not done here, for 8.6: Next views revalidate every 3600-86400 s, longer than CV-FR-20's "cached pages within 10 minutes"; the API hides at once. 8.6 should revalidate on demand when a Suppression is created (or cap `revalidate` at 600 on Fact views).
- Open Question 1 default taken: editorial content (Constitution text, amendments, writs, guides, simulator, ideology spectrum) is not suppressible.

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261216212517_suppression/migration.sql (new)
- backend/src/lib/data/suppression.ts (new)
- backend/src/lib/data/{constitution,elections,institutions,judiciary,jurisdiction,parties,profiles,provenance,representatives,tenure,timeline}.ts
- backend/src/lib/data/__tests__/suppression.test.ts (new), suppression.contract.test.ts (new)
- backend/src/lib/data/__tests__/{jurisdiction-seats,profiles,provenance}.test.ts
- backend/src/lib/services/{discovery.service,graph.service,temporal-graph}.ts
- backend/src/lib/search/retriever.ts, backend/src/lib/search/indexers/{constitution,elections,institutions,representatives}.indexer.ts
- backend/src/routes/{bureaucracy,constitution,elections,institutions,judiciary,parties,representatives,timeline}.ts
- backend/src/routes/views/{bureaucracy,constitution,elections,judiciary,parties,representatives,timeline}.ts
- backend/src/routes/__tests__/{bureaucracy,constitution,elections,institutions,judiciary,parties,representatives,timeline,views-bureaucracy,views-constitution,views-elections,views-judiciary,views-parties,views-representatives,views-timeline}.test.ts
- CLAUDE.md, docs/database-schema.md
