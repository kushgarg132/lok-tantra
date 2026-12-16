---
baseline_commit: 1c63118
---

# Story 5.4: Office Holders Feed with Historical Backfill

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Epic 5 (Story 5.4, FR-9, AR-14), architecture.md Decision 8 + §5.4 (Neo4j sync contract), docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md §4 (wikidata-offices row), Stories 5.1 (pipeline) and 5.2 (source-sync worker, per-doc zero-items), tenure.service.ts / sync-queue.ts (Stories 1.1/1.2), the live prod DB on 2026-12-16 (0 Positions, 0 Tenures, 57 seeded Persons without DOB or ExternalIds, 16 central Institutions) and a live Wikidata SPARQL probe the same day (office QIDs and statement counts below). -->

## Story

As a user,
I want the Power Graph to show who holds each Office now and in the past,
so that the graph and Time Travel reflect real, current, sourced data.

## Acceptance Criteria

1. `backend/prisma/seed-external-ids.ts` creates the national-layer Positions (none exist in prod yet) and maps each to its Wikidata QID (`ExternalId` system `wikidata`, entityType `position`). It also maps the seeded Persons who held a mapped office to their Wikidata QIDs (entityType `person`), so the feed matches them instead of creating duplicates. Idempotent (upserts).
2. Adapter `wikidata-offices` queries Wikidata SPARQL for `P39` (position held) with `P580` start and `P582` end, only for mapped offices. It runs every 6 hours and is registered in `ADAPTERS`.
3. Proposals: Tenure create, Tenure close, and new Person (name, DOB, Wikidata photo URL). An `ExternalId` with system `wikidata` is stored for each new Person.
4. Rules:
   - Start ≤ end.
   - Start is not in the future.
   - No two open Tenures on a single-holder Office.
   - A close requires Wikidata's end date on the previous holder.
   - Year-only dates become 1 January with `startDateApproximate = true`.
5. The first run backfills all recorded Tenures for mapped Offices. A coverage report is written to `_bmad-output/implementation-artifacts/tenure-coverage-report.md`, with per Office: earliest Tenure, gaps > 30 days, and count.
6. Tenure writes publish a `Neo4jSyncEvent` after commit (same contract as `tenure.service.ts`).
7. Vitest with saved SPARQL responses covers: a new appointment, a resignation closing a Tenure, an overlap rejected, a year-only date, and an unmatched person going to review.
8. Prod: the first run completes with `ScraperRun` `success`, which closes Story 5.5 AC 5. After it, `GET /api/graph/temporal?date=<today>` shows the current holders.

## Wikidata facts (probed 2026-12-16)

| Position title | Institution slug | QID | P39 statements | open (no end) |
|---|---|---|---|---|
| President of India | `president` | Q313383 | 18 | 1 |
| Vice President of India | `vice-president` | Q1641162 | 16 | 1 |
| Prime Minister of India | `pm` | Q192711 | 18 | 1 |
| Chief Justice of India | `supreme-court` | Q3243690 | 52 | 2 |
| Speaker of the Lok Sabha | `lok-sabha` | Q3344881 | 14 | 1 |
| Deputy Chairman of the Rajya Sabha | `rajya-sabha` | Q5261001 | 5 | 0 |
| Chief Election Commissioner of India | `eci` | Q3522413 | 26 | 2 |
| Comptroller and Auditor General of India | `cag` | Q3519973 | 1 | 0 (no start date) |
| Cabinet Secretary of India | `cabinet-secretary` | Q16148198 | 21 | 0 (13 have no end) |

- Attorney General and UPSC Chairman have no Wikidata office item with P39 data. They are not seeded here, and the report lists them as "no source".
- Every listed office is single-holder.
- The CJI and CEC each have two open statements. This is a Wikidata data error, and it exercises the overlap rule: both go to review.
- Several statements lack P580. A missing start is a failed rule (`no_start`), sent to review rather than guessed.
- Seeded Persons who held these offices: Droupadi Murmu, Narendra Modi, Jagdeep Dhankhar, Om Birla, Rajiv Kumar (CEC), Sanjiv Khanna (CJI). Map each by hand-checked QID; "Rajiv Kumar" is a common name. Recheck the full list of 57 names against every holder's normalized label while building the seed.

## Engineering decisions (made in this story)

1. **Positions are seeded, not proposed.** The feed tracks people in offices; the offices themselves are curated. `seed-external-ids.ts` upserts each Position by `(institutionId, title)` (look up first; `Position` has no unique key, do not add one), with `constitutionalBasis` / `appointedBy` / `removableBy` / `tenure` copied from its Institution row where the Institution is the office itself (`president`, `pm`, `vice-president`, `attorney-general`-style rows). For the others (CJI under `supreme-court`, Speaker under `lok-sabha`, etc.) these fields stay null. The QIDs live in one exported constant `OFFICE_QIDS` in `backend/src/lib/updater/adapters/wikidata-offices.ts`, imported by the seed, so the adapter and seed cannot drift. Run with `tsx prisma/seed-external-ids.ts`; add `db:seed:external-ids` script.
2. **One doc per office.** `fetch()` runs one SPARQL query per mapped Position (doc key = office QID), so the per-document zero-items check (5.2) applies per office. `fetch()` reads the mapped Positions from `ExternalId` (system `wikidata`, entityType `position`), sorts them, and makes one `httpGet` per office with a 1 s delay between calls (Wikidata etiquette). The query returns per statement: statement IRI, holder QID, English label, `P569` DOB (day precision only), `P18` image, start/end values **with `wikibase:timePrecision`** (`psv:P580/wikibase:timeValue|timePrecision`). Use `Accept: application/sparql-results+json` and the updater User-Agent. Parse requires `results.bindings`; anything else throws (retry). An office with zero statements parses to zero valid items. The 5.2 zero-items guard then protects against a broken query only after that office once had items.
3. **Dates.** A `toDate(value, precision)` pure helper handles precision as follows:
   - 11 (day) → `YYYY-MM-DD`, exact.
   - 10 (month) → first of the month, approximate.
   - 9 (year) → 1 January, approximate.
   - Below 9, or unparseable → null, which fails the `no_start` / `end_invalid` rule.

   Wikidata values look like `+1947-08-15T00:00:00Z`, and negative years are not possible here. Tenure has only `startDateApproximate`. An approximate end is stored as a plain date: the 30-day gap report tolerates it.
4. **Proposal shapes** (all `sourceUrl` = `https://www.wikidata.org/wiki/<holderQID>`):
   - Person create: `entityType "person"`, `op "create"`, `matchKey "wikidata:<holderQID>"`, `person: { system: "wikidata", value: QID, name, dateOfBirth? }`, `after: { name, dateOfBirth?, photoUrl? }`. It is proposed **only when the QID has no `wikidata` person ExternalId** (the adapter reads them once per `fetch`). Mapped people are never re-proposed. `photoUrl` = `https://commons.wikimedia.org/wiki/Special:FilePath/<file>?width=400`. One create per QID per run, even if the person held several offices.
   - Tenure create: `entityType "tenure"`, `op "create"`, `matchKey "wikidata-stmt:<statementId>"` (the P39 statement id, stable across edits), `after: { personQid, positionId, startDate, endDate, startDateApproximate, statementId }`. It is proposed when the statement has no `wikidata-stmt` ExternalId (entityType `tenure`).
   - Tenure close: `op "close"`, same matchKey, `entityId` = the mapped tenure id, `after: { endDate }`. It is proposed when the mapped tenure is open in Postgres and the statement now has an end. A statement whose start changed proposes `update` of `startDate`/`startDateApproximate`, so a correction is not silently ignored.
   - The adapter emits person creates before tenure proposals in each doc, so they apply first within the transaction.
5. **Tenure applier** (`apply/tenure.ts`, registered as `tenure`). It writes with `tx.tenure.*` inside the applier transaction. The `tenure.service.ts` functions use the global client and would escape the transaction, so they are not used, but `assertTenureDates` is reused.
   - **create:**
     - Resolve `personId` from `ExternalId(wikidata, personQid, person)` inside `tx`. A person created earlier in the same transaction is visible.
     - None found → throw `person_unresolved`. The proposal is then `FAILED`; see Decision 7 for why that is rare.
     - Write the tenure, then the `ExternalId(wikidata-stmt, statementId, tenure)`.
   - **close / update:** load the row and set `endDate` (close), or `startDate` + `startDateApproximate` (update), then run `assertTenureDates`.
   - **remove:** delete the row and its ExternalId (used by undo of a create).
   - **load:** returns `{ personId, positionId, startDate, endDate, startDateApproximate }` as JSON with ymd dates.
   - **afterCommit:** `publishTenureSync("upsert", row)` or `("delete", { id })`. `lib/neo4j/sync-queue` opens Redis at import, so import it lazily inside afterCommit (`await import(...)`), never at module top.
   - Undo works through 5.1's existing path.
6. **Rules with run context.** The overlap and close rules need DB state, but rules are pure. Add an optional per-entity `prepare` to the rules registry: `RULE_CONTEXT: Record<string, (proposals: Proposal[]) => Promise<unknown>>`. `run.ts` calls it once per entity type present, after dedupe and before validate, and passes the result as `ctx.extra[entityType]` (`RuleContext` gains `extra?: Record<string, unknown>`). For tenure, prepare loads:
   - `openByPosition: Map<positionId, tenureId[]>` for the positions in the run;
   - `single: Set<positionId>` (all mapped offices; the seed marks them single-holder through `OFFICE_QIDS[].single`).

   Tenure rules (pure):
   - `after.startDate` present and valid, else `no_start`.
   - Start not after `ctx.now`, else `start_future`.
   - End ≥ start, else `end_before_start`.
   - `overlap`: on a single-holder position, an open create (no `endDate`) when another tenure is already open is a failure. "Already open" means open in the DB (excluding the tenure this proposal closes) or another open create for the same position in this run. All conflicting proposals of the run fail, not just the second.
   - `close_without_end`: a close with no `endDate` fails.

   Closing the old holder and opening the new one usually arrive in the same run. The close is checked first, so the old tenure does not count as open when it is being closed with an end in the same run.
7. **Person resolution for tenures.**
   - **Pre-check:** the adapter proposes a tenure only if its person is either already mapped or created by a person create in the same doc. Unknown-person tenures always come with that create.
   - **Create in review:** the person create can still go to review. A namesake (5.1 `exists` check: an exact-name person already in the DB) is the main cause. Its tenure would then fail at apply with `person_unresolved`.
   - **Prevention:** a tenure rule `person_pending` fails the tenure (to review) when its `personQid` is neither mapped nor among this run's clean person creates. `prepare` computes the creates the run will apply. A create counts as clean when its QID is unmapped and its normalized name has no exact match among existing Persons; `normalizeName` from `match.ts` is reused for this.
   - **Seed mapping:** the seeded current holders are mapped by the seed (AC 1), so the common case never hits review.
8. **Guard counts.** `recordCounts()`: `active` = open tenures on mapped positions; `total` = all tenures on mapped positions. The first backfill is all creates, which the guard does not limit (only close/update).
9. **Source.** Add `"WIKIDATA"` to `ScraperSource` (`shared/src/types/observability.ts`), to `getScraperHealth()`'s list, to `ScraperHealthGrid` labels ("Wikidata"), and to the admin `SOURCES` enum. Add `WIKIDATA: "https://query.wikidata.org"` to the worker's `SOURCE_PROBE_URLS`. The adapter's `scraperSource` is `"WIKIDATA"`.
10. **Coverage report** is generated by `backend/scripts/tenure-coverage.ts` (`npm run report:tenures -w backend`), not by the adapter. Adapters do not write files, and the report must be re-runnable. Per mapped Position, the Markdown table lists: title, QID, tenure count, earliest start, current holder, gaps over 30 days (end → next start, listed by date range), plus overlaps. It also lists the offices with no source (AG, UPSC Chairman) and the open review items for `wikidata-offices`. Run it in prod after the first run, then commit the output.

## Tasks / Subtasks

- [x] **Task 1: Source and registry plumbing** (AC 2)
  - [x] 1.1 `WIKIDATA` source everywhere listed in Decision 9; frontend typecheck.
  - [x] 1.2 `RuleContext.extra` + `RULE_CONTEXT` prepare hook in `rules/index.ts` and `run.ts` (Decision 6). Existing person rules untouched; run.test.ts still green.
- [x] **Task 2: Tenure rules and applier** (AC 3, 4, 6)
  - [x] 2.1 `rules/tenure.ts` + prepare (Decisions 6, 7). Pure tests in `rules.test.ts`.
  - [x] 2.2 `apply/tenure.ts` (Decision 5), registered in `apply/index.ts`. Extend `fake-prisma.ts` only as far as tenure needs (`tenure` model is already listed).
- [x] **Task 3: Adapter** (AC 2, 3)
  - [x] 3.1 `adapters/wikidata-offices.ts`: `OFFICE_QIDS` (title, institution slug, QID, single), SPARQL builder, `toDate`, `fetch`, `parse`, `recordCounts`, `schedule: "15 */6 * * *"`, `expectsItems: true`. Add it to `ADAPTERS`.
  - [x] 3.2 Save real responses with `curl` (Decision 2 query) for Q313383 (President), Q192711 (PM), Q3522413 (CEC, two open statements) into `adapters/__fixtures__/wikidata-offices/*.json`. Trim to ≤ 6 bindings each, keep them real.
- [x] **Task 4: Seed** (AC 1)
  - [x] 4.1 `prisma/seed-external-ids.ts` (Decision 1): Positions + position ExternalIds + seeded-person ExternalIds (static `PERSON_QIDS` list, each QID checked by hand against Wikidata label and office). Add the `db:seed:external-ids` script. Running it twice changes nothing.
- [x] **Task 5: Tests** (AC 7)
  - [x] 5.1 `adapters/__tests__/wikidata-offices.test.ts`: parse from fixtures. Cover a new appointment (person create + tenure create), a resignation (a mapped open tenure whose statement now has an end → close), a year-only date (1 January, approximate), and a missing start (`no_start` via validate). Already-mapped persons are not re-proposed.
  - [x] 5.2 `run.test.ts`-style end-to-end with the fake Prisma: backfill applies person + tenures in one run, with tenure ExternalIds stored and `publishTenureSync` called after commit (mock `@/lib/neo4j/sync-queue`). The two open CEC statements both go to review (`overlap`). The new holder plus the close of the old holder in one run both apply. A person create in review (namesake) sends its tenure to review (`person_pending`), not to FAILED. Undo of a tenure create deletes the row and publishes delete.
  - [ ] 5.3 (skipped, optional) Optional real-Postgres check: extend `updater.integration.test.ts` with one tenure create + close, if quick.
  - [x] 5.4 `npm test -w backend`, both typechecks, `check:boundaries`.
- [x] **Task 6: Coverage script** (AC 5): `scripts/tenure-coverage.ts` (Decision 10) + script entry.
- [x] **Task 7: Deploy and first run** (AC 5, 8)
  - [x] 7.1 Dump prod DB; pull the deploy clone; rebuild backend + worker; `db push` (only if the schema changed: it should not); run the seed in the backend container (`docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-external-ids.ts`).
  - [x] 7.2 Trigger the first run by adding one job (`sourceSyncQueue.add("run", { adapterId: "wikidata-offices" })` via a `node -e` in the worker container) instead of waiting 6 h. Check `ScraperRun` `success`, the `UpdateRun` status and counts, Tenure and Person counts, review items with their failed checks, and the Neo4j sync (worker log, then `GET /api/graph/temporal?date=<today>` shows the holders).
  - [x] 7.3 Run the coverage script in prod, then commit the report. Set Story 5.5 to done in `sprint-status.yaml` (AC 5 met), and update the root `CLAUDE.md` LokTantra row: remove "No Positions/Tenures until the Story 5.4 feed exists"; note that the feed runs every 6 h.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). Kush chose: re-validate held proposals; apply every patch.

- [x] [Review][Decision] Held proposals never re-checked: a new holder listed before the old holder's end stays in `overlap` forever (`run.ts`). Fixed: an open NEEDS_REVIEW proposal whose only checks are `overlap`/`person_pending` is superseded (FAILED, `superseded by run …`) and its re-parsed copy is checked again.
- [x] [Review][Patch] Failed Neo4j publish was an unhandled rejection with a poisoned import cache (`apply/tenure.ts`): `.catch` logs and resets the cache.
- [x] [Review][Patch] A close counted as freeing the seat before its own checks (`rules/tenure.ts`): only a close that passes `endCheck` frees it; a close's end is checked against the DB start (`end_before_start`).
- [x] [Review][Patch] A person create held for its own checks was still "resolvable", so its tenure FAILED with `person_unresolved` (`rules/tenure.ts`): person rules run in prepare. Two new QIDs with one name in a run: the second is `possible_duplicate` (`run.ts`).
- [x] [Review][Patch] Nondeterministic SPARQL (SAMPLE, no ORDER BY, first binding wins) could flip starts between runs: MIN aggregates, ORDER BY, and the most precise then earliest value per statement.
- [x] [Review][Patch] Coarse end dates rounded to the 1st caused false `end_before_start`: month/year ends are the last day of the period.
- [x] [Review][Patch] An unreadable end (precision below year) became `null`, i.e. an open term: the raw value is kept, so `end_invalid` sends it to review.
- [x] [Review][Patch] Coverage gaps compared neighbours only: running max end.
- [x] [Review][Patch] `undo` skipped every key the loader lacks (any applier): appliers declare `inputKeys` (tenure: `personQid`).
- [x] [Review][Patch] Duplicate statements for one term (same holder, same start) hit the unique key and FAILED each run: collapsed in `parse`.
- [x] [Review][Patch] A future end date (announced retirement) was accepted: `end_future` sends it to review.
- [x] [Review][Patch] `select` on the seed's `findUnique`; project-context.md notes the new updater patterns.
- [x] [Review][Defer] End corrections on closed tenures, deleted/deprecated statements, statements moved to another office, hand-made tenures, closed-range overlap, sticky undo, start corrections over human edits, global `possible_duplicate`, `person_pending` re-check needs a doc change, coarse-end overlaps in the report: `deferred-work.md`.
- [x] [Review][Dismiss] Re-proposal pile-up: `run.ts` already drops proposals identical to an open one. `ScraperSource` enum: `ScraperRun.source` is a string column; the prod run wrote WIKIDATA.
- Note (AC 8): on 2026-12-16, CJI and CEC have no current holder in the graph because Wikidata lists two open terms for each (held as `overlap`); Cabinet Secretary statements have no start. That is the source's state, not a feed fault.

## Dev Notes

### What exists (read before changing)

- `lib/updater/run.ts`:
  - Handles staged dedupe, person matching (only person creates and hinted updates), validate, guard, apply, the per-doc zero-items check and the stale-run sweep (5.1/5.2).
  - `matchStage` sets `entityId` from `p.person` for non-create proposals. Tenure proposals therefore must not carry `person`; they use `after.personQid` (Decision 4).
- `apply/apply.ts`:
  - Applies in one transaction and retries without a failed proposal.
  - Writes provenance + event per proposal.
  - Writes the ExternalId only for proposals with a `person` hint (`person` entity), so the tenure applier writes its own `wikidata-stmt` ExternalId.
  - Runs `afterCommit` hooks isolated.
  - Read it before writing the tenure applier.
- `lib/services/tenure.service.ts`:
  - `assertTenureDates`: reuse it.
  - `createTenure` etc. use the global client: do not call them inside the applier transaction.
- `lib/neo4j/sync-queue.ts` `publishTenureSync(action, tenure)`: fire-and-forget, swallows errors; the daily reconcile repairs misses.
- `match.ts` `normalizeName`, `extKey`.
- `fetch.ts` `httpGet(url, accept)`: 30 s timeout, 20 MB cap.
- `worker/source-sync.ts` schedules everything in `ADAPTERS` at worker start.
- Neo4j temporal graph (`/api/graph/temporal`) reads tenure edges synced by `neo4j-sync`. Neo4j already holds institutions (seeded 2026-12-15); Persons are created by the sync on tenure upsert (check `tenure-sync.ts` `UPSERT_TENURE_CYPHER` to confirm it MERGEs the Person and Position nodes; if it only MATCHes, re-run `scripts/seed-neo4j.ts` after the seed + first run).

### Guardrails

- Adapters do not write: `fetch`/`parse`/`recordCounts` read ExternalIds and Tenures, nothing else. No AI.
- No live network in tests; the fixtures are real saved responses.
- Facts only from Wikidata statements; no inferred dates (missing start goes to review).
- Neutral data: no party, no labels beyond the Wikidata English label.
- Wikidata etiquette: User-Agent with the contact URL, sequential queries, 6-hour schedule.
- Prod writes happen only through the seed and the updater. Take a dump first.

### Previous story intelligence (5.1, 5.2)

- Person creates need a hint and go to review when the name exists (`exists`). That is why the seed maps the seeded holders (Decision 7).
- Each doc tracks its own count: an office whose query returns zero valid items after having items fails the run (`updater.zero-items`).
- Review findings in 5.1/5.2 clustered on: transaction boundaries, duplicate creates, stale state after crashes, alerts that repeat or vanish. Test those paths.
- End the HEAD commit subject of every push with `[skip ci]` (Direct deploy mode).

### Questions for Kush (defaults applied; the story proceeds with them)

1. The office set is the 9 above. AG and UPSC Chairman are left out (no Wikidata data). Leader of the Opposition and Deputy Speaker are not seeded either.
2. Data errors in Wikidata (two open CJI/CEC statements, missing starts) go to the Review Queue. Story 5.3 builds that screen, so until then they wait in the DB, listed by the coverage report.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.4, FR-9, AR-14]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 8, §5.4]
- [Source: docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md §4]
- [Source: _bmad-output/implementation-artifacts/5-1-updater-core-pipeline-data-model.md, 5-2-updater-worker-scheduler-legacy-ingestor-removal.md]
- [Source: backend/src/lib/updater/*, backend/src/lib/services/tenure.service.ts, backend/src/lib/neo4j/sync-queue.ts, tenure-sync.ts]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Probe 2026-12-16: holders with only a `mul` label (Vajpayee Q233289, Shastri, Deve Gowda); the query takes `COALESCE(en, mul)`. Balayogi (Speaker) has year-precision dates; CAG Stephen Jacob and several Cabinet Secretaries have no start.
- vitest: three concurrent `import("@/lib/neo4j/sync-queue")` calls bypassed the test mock and opened Redis; the applier now caches the import promise (one import per process).
- `undo` compared every `after` key with the loaded row, so a tenure create (whose `after` has `personQid`, `statementId`) could never be undone; it now compares only keys the applier loads.

### Completion Notes List

- Adapter `wikidata-offices` (WIKIDATA, every 6 h at :15): one SPARQL query per mapped office, 1 s apart. Proposes person creates for unmapped holders (first in the doc), tenure creates per P39 statement, closes when an open mapped statement gains an end, and start corrections. `countItems` returns statements per doc, so an all-mapped doc (no proposals) does not trip the zero-items check.
- Tenure rules: `no_start`, `start_future`, `close_without_end`, `end_invalid`, `end_before_start`, `overlap` (every Position is one seat: shortcut comment), `person_pending`. Prepared once per run (`prepareRules`). A statement with no dates is missing data, not an open term (fix after the first prod run sent 13 of them to review as `overlap`).
- Person create whose normalized name equals an existing person's goes to review (`possible_duplicate`, candidates).
- Tests: rule tests live in `adapters/__tests__/wikidata-offices.test.ts` (not `rules.test.ts`); gap/overlap helper in `lib/updater/coverage.ts` with its own test. Task 5.3 (real Postgres) skipped. `npm test -w backend`: 643 passed, 8 skipped; both typechecks clean; `check:boundaries` ok.
- Prod 2026-12-16: dump `~/backups/loktantra/pre-5.4-20261216-1544.dump`; schema unchanged; seed created 9 Positions and mapped 6 persons (second run: nothing). First run (manual job): 9 docs, 327 proposals, 299 applied, 18 review, 0 failed, `ScraperRun` success. 203 Persons (no duplicate names), 153 Tenures. `seed-neo4j.ts` (no `--reset`) re-run: 9 Position nodes, 153 HOLDS_POSITION edges. `/api/graph/temporal` shows Murmu, Modi, Radhakrishnan today; Patil/Manmohan Singh in 2010; Fakhruddin Ali Ahmed/Indira Gandhi in 1975. Report: `tenure-coverage-report.md`. CAG has no tenures (its statements lack start dates).

### File List

- backend/src/lib/updater/adapters/wikidata-offices.ts (new)
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/adapters/__fixtures__/wikidata-offices/Q313383.json, Q192711.json, Q3522413.json, Q3344881.json (new)
- backend/src/lib/updater/adapters/__tests__/wikidata-offices.test.ts (new)
- backend/src/lib/updater/rules/tenure.ts (new), rules/index.ts
- backend/src/lib/updater/apply/tenure.ts (new), apply/index.ts, apply/undo.ts
- backend/src/lib/updater/coverage.ts (new), __tests__/coverage.test.ts (new)
- backend/src/lib/updater/run.ts, types.ts
- backend/src/lib/services/tenure-dates.ts (new), services/tenure.service.ts
- backend/src/lib/observability/scraper-run.ts, backend/src/routes/admin.ts, backend/src/worker/index.ts
- backend/prisma/seed-external-ids.ts (new), backend/scripts/tenure-coverage.ts (new), backend/package.json
- shared/src/types/observability.ts, frontend/src/components/admin/ScraperHealthGrid.tsx
- _bmad-output/implementation-artifacts/tenure-coverage-report.md (new)

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented, deployed, first prod run done. Status → review.
- 2026-12-16: Code review; patches applied and deployed (`1be8d1b`). Second prod run: 18 proposals, 14 duplicates of open review rows, 4 held `overlap` re-checked (still two open CJI and two open CEC terms on Wikidata), 0 failed. The 13 older `no_start,overlap` rows keep their stale `overlap` code (no_start blocks the re-check). Report regenerated. Status → done.
