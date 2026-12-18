# Story 5.6: Accountability Feed (MyNeta)

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Epic 5 (Story 5.6), FR-5, CV-NFR-13, CV-FR-10, architecture.md (D34 adapters, licensing), Story 2.4 (stored shapes), Story 8.7 (adapter contract, privacy test), Story 8.16 (closest adapter: weekly, person-keyed), Story 10.10 (Affidavits feed, which inherits this parse path), docs/etl-pipelines.md and the updater code. -->

## Story

**As a** user,
**I want** a Person's declared assets and criminal cases to stay current,
**so that** Accountability Data reflects the latest affidavit.

**Implements:** FR-5 (data), FR-10; CV-NFR-13 (permission lock).

## Acceptance Criteria

As in `epics.md`, Story 5.6:

1. Adapter `myneta` first reads MyNeta's winners lists for the current Lok Sabha and Rajya Sabha, matches each winner to a Person via `match.ts` (exact rules only; unmatched go to review with candidates) and stores an `ExternalId` (system `myneta`); it then fetches the candidate page for every Person with a `myneta` ExternalId. Weekly.
2. Proposes `Person.assets` and `Person.criminalCases` with affidavit year and source URL.
3. Rules: numeric totals; case counts ≥ 0; affidavit year ≥ stored year.
4. Unmatched MyNeta candidates go to review with candidates.
5. Vitest with saved pages: full record, record with no cases, malformed figure rejected.

Added by the owner decision below:

6. Before any network request the adapter checks the `myneta` row of the Source register (`Source`, table `DataSource`). Unless its `permissionStatus` is `"granted"` the run is refused: no request, no proposal, one logged reason. A migration registers `myneta` with `permissionStatus: "pending"`.

## Decision (Kush, 2026-12-18): build it locked

CV-NFR-13 says ADR's permission comes before bulk use of MyNeta. ADR has **not** granted it, and the live Source register has no `myneta` row. The owner chose "Build it, locked":

- The adapter is built, registered and scheduled weekly, as the AC says.
- It is locked: the `source-sync` job checks the Source row first and returns `{ status: "locked", reason }` without a run while `permissionStatus !== "granted"`. The adapter's own `fetch()` checks again, so a direct `runAdapter` call cannot reach the network either. The weekly scheduled run is therefore a no-op until permission is recorded.
- **myneta.info was not fetched**, not even for fixtures. The fixture HTML in `adapters/__fixtures__/myneta/` is written by hand from the known MyNeta layout (winners table; candidate page with the assets table and the "Cases where accused / convicted" tables). The parser must be checked against real pages once permission is granted (see "When permission is granted").
- No manual import (`importTypes` unset): an uploaded MyNeta page is bulk use too.

## Tasks / Subtasks

- [x] 1. Permission lock (AC 6)
  - [x] 1.1 `SourceAdapter.requiresPermission?: boolean` in `lib/updater/types.ts`.
  - [x] 1.2 `lib/updater/permission.ts`: `permissionLock(adapterId)` returns the reason string, or null when the Source row says `granted`.
  - [x] 1.3 `worker/source-sync.ts` `processSourceSync`: for `requiresPermission` adapters, before the import/run branch, log a warning and return `{ status: "locked", reason }` (same pattern as the `expansion` pause).
  - [x] 1.4 Migration `<ts>_myneta_source`: `INSERT ... ON CONFLICT` the `myneta` Source (`permissionStatus 'pending'`, publisher ADR, url pattern, fallback "ECI affidavits (Story 10.10)"); never downgrades a row already `granted`.
- [x] 2. Adapter `adapters/myneta.ts` (AC 1, 2, 4)
  - [x] 2.1 Config `LISTS`: the current Lok Sabha (`LokSabha2024`, 2024) and Rajya Sabha winners lists; URLs built from the election slug.
  - [x] 2.2 `winnersOf(html)`: rows `{ id, name, seat, house, cases, assets }` from the table whose header has "Candidate" and "Total Assets"; `(SC)`/`(ST)` stripped from the seat; columns found by header text, so their order may change. Throws when no such table exists.
  - [x] 2.3 `pageOf(html)`: `{ name, assets, cases: { count, rows } }` from a candidate page. Keeps only these fields: no relative's name, age, address, education, PAN or ADR "serious" tag.
  - [x] 2.4 `fetch()`: lock check, then each winners list, then the candidate page of each winner whose `<election>:<id>` has a `myneta` ExternalId. Docs carry the reduced JSON, not the page.
  - [x] 2.5 `parse()`: winners doc → one `person` `update` per winner **not yet mapped**, with a person hint (LS: Constituency; RS: State code from `StateUT`) and the list's summary figures; candidate doc → one `person` `update` with `entityId` (the mapped Person), assets and cases with summaries, unless only `fetchedAt` differs from what is stored.
  - [x] 2.6 Figures: "Rs 1,23,45,678 ~ 1 Crore+" → 12345678, "Nil" → 0, anything else → null (the rule then sends it to review).
  - [x] 2.7 Case summary: sections, other acts, "charges framed: Yes/No", "convicted" for the convicted table; at most 300 chars; passed through `redactPII()`.
  - [x] 2.8 `countItems` (winners rows; 1 per readable candidate page), `recordCounts` (people with a `myneta` id), `expectsItems: true`, `cadence` weekly, `scraperSource: "ADR_MYNETA"`, strict schema.
  - [x] 2.9 Register in `ADAPTERS`; add to `FIXTURES` in the privacy allow-list test.
- [x] 3. Rules (AC 3)
  - [x] 3.1 Numeric totals and counts ≥ 0: already `assets_invalid` / `cases_invalid` (Story 2.4 schemas in `rules/person.ts`).
  - [x] 3.2 New `affidavit_older`: a person proposal whose `assets` or `criminalCases` year is lower than the stored one. Stored years come from a `person` PREPARE hook (`rules/index.ts`).
  - [x] 3.3 Person applier refuses an `assets`/`criminalCases` value outside the Story 2.4 shapes on a non-undo write (an approval cannot store a malformed figure).
- [x] 4. Tests (AC 5) with hand-written fixtures: full record, record with no cases, malformed figure rejected (rule + applier), winners parse and unmapped/mapped split, lock in the worker and in `fetch()`, stored-year rule.
- [x] 5. Docs: `docs/etl-pipelines.md` adapter section (locked; how to unlock); CLAUDE.md untouched unless needed.

## Dev Notes

### Existing code to reuse (do not reinvent)

- `SourceAdapter` contract: `backend/src/lib/updater/types.ts`; strict schema helper `proposalSchema(entityType, op, after, person)` in `contract.ts`; `checkAdapter` refuses non-strict objects and `ZodEffects` (so no `.refine` in the adapter schema).
- Closest adapter: `adapters/activity.ts` (weekly, person-keyed, reads ExternalIds in `parse()`, sets `entityId` itself, `countItems`, `recordCounts`). `wikidata-offices` is the precedent for an adapter reading Prisma (never writing).
- Network only through `httpGet(url, accept)` (`fetch.ts`): 1 req/s per host, robots.txt.
- Matching: `run.ts` `matchStage` → `matchPerson` (`match.ts`): ExternalId, else exact normalized name plus one agreeing field (DOB, State code, Constituency), else `unmatched` with 3 trigram candidates. `possible_duplicate` when two hints claim one person. Nothing to add.
- ExternalId saving: `apply/apply.ts` saves `hint.system/value` for a person-keyed proposal on apply; refuses a second id of the same system for one person. Undo removes an id the proposal saved.
- Stored shapes (Story 2.4): `lib/data/accountability.ts` `assetsSchema` `{ total, affidavitYear, sourceUrl, fetchedAt }`, `casesSchema` `{ count, cases: [{ summary }], affidavitYear, sourceUrl, fetchedAt }` with `cases.length <= count`; types `DeclaredAssets`, `CriminalCases` in `shared/src/types/power-explorer.ts`. `rules/person.ts` already checks both.
- Person applier `apply/person.ts` already allows `assets`, `criminalCases` (null → DbNull).
- Worker: `worker/source-sync.ts` `processSourceSync` (pause pattern for `expansion` adapters).
- Source register rows are added by SQL migrations (`20261217190000_rajya_sabha_source`, `20261217220000_activity_record`, `20261218150000_hand_entry`).
- `scraperSource` `"ADR_MYNETA"` exists in `shared/src/types/observability.ts`.

### Design notes

- **Two phases in one adapter (AC 1).** A winners row for a winner with no `myneta` id becomes a person `update` with a hint: `run.ts` matches it, the applier saves the id. From the next run on, the winner is mapped: its winners row is skipped and its candidate page is fetched. So a newly matched winner gets case summaries one week after the totals.
- **ExternalId value** = `<election slug>:<candidate_id>` (MyNeta candidate ids are per election site). Known limit: one `myneta` id per person (applier rule), so the next election needs the Epic 10 re-mapping; a Rajya Sabha member who was in the 2024 Lok Sabha list fails to map (`already has myneta id`).
- **"Last updated" date (`fetchedAt`)**: set on a change only. A candidate page whose data equals the stored data apart from `fetchedAt` is not proposed, so unchanged people are not rewritten each week and the run guard is not tripped by dates.
- **Run guard**: `recordCounts` = people with a `myneta` id, so the first run (0 mapped) is held for the spot-check, as for every first import.
- **Privacy (CV-NFR-9, 8.7)**: `fetch()` reduces each page to the fields above; the doc body is that JSON, so neither the page nor a relative's name, age or address reaches parse, a proposal or a hash.
- **Neutrality**: no "serious" tag, no ranking, no label; the summary is the declared sections and status only.

### Testing standards

- Vitest in `__tests__/` beside the code; adapters tested with fixtures in `adapters/__fixtures__/` (no live network). `fakePrisma` (`updater/__tests__/fake-prisma.ts`) for Prisma reads; `vi.mock("@/lib/db")`.
- Worker tests in `worker/__tests__/source-sync.test.ts`.
- `npm test -w backend`, `npm run typecheck -w backend` must pass.

### Project Structure Notes

- New: `backend/src/lib/updater/adapters/myneta.ts`, `backend/src/lib/updater/permission.ts`, `adapters/__fixtures__/myneta/*.html`, `adapters/__tests__/myneta.test.ts`, migration `backend/prisma/migrations/20261218170000_myneta_source/`.
- Updated: `types.ts`, `adapters/index.ts`, `rules/person.ts`, `rules/index.ts`, `apply/person.ts`, `worker/source-sync.ts`, the privacy allow-list test, `docs/etl-pipelines.md`.
- No schema change (the Source register and Person JSON fields exist).

### When permission is granted (owner)

1. Record it: `UPDATE "DataSource" SET "permissionStatus" = 'granted', "licence" = '<terms>', "attributionText" = '<ADR wording>' WHERE "name" = 'myneta';`
2. Fetch one winners list and one candidate page by hand and compare them with the fixtures; fix `winnersOf` / `pageOf` and the Rajya Sabha list URL(s) in `LISTS` before the first scheduled run.
3. The first run is held (no mapped people yet): approve it by group in `/admin/updates`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.6]
- [Source: _bmad-output/planning-artifacts/epics.md CV-NFR-13, CV-FR-10, Story 10.10]
- [Source: _bmad-output/planning-artifacts/architecture.md D34 (adapters), licensing note ("MyNeta depends on ADR permission, ECI filings as fallback")]
- [Source: _bmad-output/implementation-artifacts/2-4-accountability-data.md Decision 1 (stored shapes)]
- [Source: _bmad-output/implementation-artifacts/8-16-mp-activity.md (adapter pattern)]
- [Source: docs/etl-pipelines.md §2, §4, §5]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `contract.test.ts` "no adapter reaches the network except through httpGet" flagged a comment ("since fetch (an undo)") as a `fetch(` call: comment reworded.
- Migration checked on a throwaway `postgres:16-alpine` (127.0.0.1:5446): `prisma migrate deploy` applies all migrations, `prisma migrate diff` against the schema is empty, the row is `myneta | pending | ECI affidavits (Story 10.10)`, and re-running the SQL after setting `granted` keeps `granted`. Container stopped.

### Completion Notes List

- **Locked (AC 6, owner decision).** `SourceAdapter.requiresPermission`; `permissionLock()` reads `Source.permissionStatus`. `processRun` in the worker returns `{ status: "locked", reason }` before instrumentation and the run (scheduled and import jobs; an import's file is still deleted). `myneta.fetch()` checks again before its first `httpGet`. No `importTypes`. With the migration's `pending` row the weekly job is a no-op. No `UpdateRun` or `ScraperRun` is written for a locked job, only the worker log line (same as the `expansion` pause).
- **myneta.info was never fetched.** Fixtures in `adapters/__fixtures__/myneta/` are hand-written from the known layout (README there). `winnersOf` finds columns by header text; `pageOf` reads the `Assets:` cell, "Number of Criminal Cases:" and the tables after "Cases where accused/convicted" headings. These selectors and the Rajya Sabha site name (`RajyaSabha2024`) are unverified: see "When permission is granted".
- **AC 1/4.** Winners of each list without a `myneta` id → person `update` with a hint (LS: Constituency without `(SC)/(ST)`; RS: State code from `StateUT` via `stateKey`). `run.ts` matches by `matchPerson` (exact rules); unmatched → `unmatched` with 3 candidates. Applying saves the ExternalId `<site>:<candidate_id>` (existing applier path). Mapped winners are skipped on the list and their candidate page is fetched.
- **AC 2.** `after` = `{ assets: { total, affidavitYear, sourceUrl, fetchedAt }, criminalCases: { count, cases: [{ summary }], affidavitYear, sourceUrl, fetchedAt } }` (Story 2.4 shapes). Affidavit year = the list's election year. Case summary = IPC sections; other acts; "charges framed: Yes/No"; "Convicted:" prefix for the convicted table; `redactPII()`, ≤ 300 chars. A candidate page equal to the stored record apart from `fetchedAt` is not proposed.
- **AC 3.** Numeric totals / counts ≥ 0: existing `assets_invalid` / `cases_invalid`. New `affidavit_older` with a `person` PREPARE hook (`preparePersonRules`, reads stored years only for proposals that carry an `entityId` and assets/cases). Winner-list proposals have no `entityId` at validate time, so the year rule cannot run on them; they are only for people with no `myneta` id, who have never had MyNeta data (the only writer of these fields). Backstop: the person applier refuses a record outside the Story 2.4 shapes on any non-undo write, so an approval cannot store a malformed figure.
- **AC 5.** `myneta.test.ts` (15 tests): page readers, lock, fetch order, winners parse and hints, a held first run with exact matches / unmatched / malformed and the ExternalId saved on approval, full record, no-cases record, malformed figure rejected by rule and applier, `affidavit_older`, unchanged record not re-proposed, `countItems`, `recordCounts`.
- **Run guard.** `recordCounts` = people with a `myneta` id, so the first run is held for the spot-check (group = list site).
- **Limits.** One `myneta` id per person (applier rule): the next election needs re-mapping (Epic 10), and a person on two lists fails to map the second. RS matching by name + State code is what `matchPerson` allows; the Parliament adapters ask for more, the AC asks for the exact rules.
- Checks: `npm test -w backend` 1287 passed / 27 skipped (95 files, 5 skipped); `npm run typecheck -w backend` clean. Frontend not touched.

### Review Findings (2026-12-18)

- [x] [Review][Patch] Privacy: MyNeta's free-text "other details" column dropped entirely (it can name complainants, victims, co-accused; IPC 228A). A case line keeps only IPC/BNS section numbers and the charged/convicted status; this also ends `redactPII` wiping whole lines (address words, 6-digit FIR numbers) [backend/src/lib/updater/adapters/myneta.ts `pageOf`, `summary`]
- [x] [Review][Patch] Doc bodies from `pageOf` / `winnersOf` keep only stored fields (winners: id, name, seat), so no free text or PII sits in snapshots; test on the PII fixture's bodies [myneta.ts; myneta.test.ts]
- [x] [Review][Patch] Winners-list proposals are mapping-only (hint, empty `after`): a list row can never erase or overwrite a stored record; the record comes only from the candidate page [myneta.ts schema union, parse]
- [x] [Review][Patch] Every proposal that would create a new `myneta` ExternalId goes to NEEDS_REVIEW (`SourceAdapter.reviewNewIds`, failed check `new_mapping` in `run.ts`), not only on the first run; an RS winner whose State does not resolve gets a name-only hint and stays `unmatched` [run.ts, types.ts, myneta.ts]
- [x] [Review][Patch] AC 3 after matching: the person applier refuses (non-undo) an `assets` / `criminalCases` record whose `affidavitYear` is below the stored one [apply/person.ts `checkAccountability`]
- [x] [Review][Patch] New rule `cases_mismatch`: case lines ≠ declared count → review [rules/person.ts]
- [x] [Review][Patch] Proposal identity ignores nested `fetchedAt` (`identity()` in `proposalKey`), so a changed page re-proposes neither a rejected nor an open record; tested, and a mutation (identity removed) fails the test [run.ts]
- [x] [Review][Patch] Per-page resilience: a failing candidate page (404, 5xx, size limit) is skipped and logged by key; 429/503 with Retry-After or a robots refusal rethrows; `permissionLock` re-checked between lists and every 50 pages, the run stops and uses nothing when revoked [myneta.ts `fetch`]
- [x] [Review][Patch] Migration `ON CONFLICT ("name") DO NOTHING` (edited in place: not deployed) [20261218170000_myneta_source]
- [x] [Review][Patch] Stale-data alert and freshness view leave out Sources with `permissionStatus: "pending"` [lib/observability/alert-engine.ts, freshness.ts; __tests__/locked-sources.test.ts]
- [x] [Review][Patch] `ADR_MYNETA` removed from `SOURCE_PROBE_URLS`; `POST /api/admin/scrapers/ADR_MYNETA/run` answers 400 "Source locked" without queueing [worker/index.ts, routes/admin.ts]
- [x] [Review][Patch] Checked `checkAccountability` against other producers: no other adapter (hand-entry included) proposes `assets` / `criminalCases`, and review edits cannot change object fields, so the check stays general; undo is exempt, so legacy shapes can still be restored
- Dismissed: one person with two myneta ids (the applier already refuses a second id); migration INSERT safety (verified on a throwaway Postgres, unique name index exists, no updatedAt).

After the patches: `npm test -w backend` 1297 passed / 27 skipped (96 files, 5 skipped); `npm run typecheck -w backend` clean.

### File List

- `backend/prisma/migrations/20261218170000_myneta_source/migration.sql` (new)
- `backend/src/lib/updater/adapters/myneta.ts` (new)
- `backend/src/lib/updater/permission.ts` (new)
- `backend/src/lib/updater/adapters/__fixtures__/myneta/README.md`, `winners-ls.html`, `winners-rs.html`, `candidate-full.html`, `candidate-no-cases.html`, `candidate-malformed.html` (new)
- `backend/src/lib/updater/adapters/__tests__/myneta.test.ts` (new)
- `backend/src/lib/updater/types.ts`
- `backend/src/lib/updater/adapters/index.ts`
- `backend/src/lib/updater/rules/person.ts`
- `backend/src/lib/updater/rules/index.ts`
- `backend/src/lib/updater/apply/person.ts`
- `backend/src/worker/source-sync.ts`
- `backend/src/worker/__tests__/source-sync.test.ts`
- `backend/src/lib/updater/__tests__/rules.test.ts`
- `backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts`
- `docs/etl-pipelines.md`
- Review patches: `backend/src/lib/updater/run.ts`, `backend/src/lib/observability/alert-engine.ts`, `backend/src/lib/observability/freshness.ts`, `backend/src/lib/observability/__tests__/locked-sources.test.ts` (new), `backend/src/worker/index.ts`, `backend/src/routes/admin.ts`, `backend/src/routes/__tests__/admin.test.ts`

## Change Log

- 2026-12-18: story created (in-progress), owner decision "build it locked" recorded.
- 2026-12-18: implemented (adapter `myneta`, permission lock, `affidavit_older`, applier shape check, Source migration, docs); status review.
- 2026-12-18: code review patches applied (privacy, mapping-only lists, new-id review, applier year check, cases_mismatch, fetchedAt-free identity, page resilience, migration DO NOTHING, lock gaps in observability and manual sync); status done.
