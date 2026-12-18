# Story 5.6: Accountability Feed (MyNeta)

Status: in-progress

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

- [ ] 1. Permission lock (AC 6)
  - [ ] 1.1 `SourceAdapter.requiresPermission?: boolean` in `lib/updater/types.ts`.
  - [ ] 1.2 `lib/updater/permission.ts`: `permissionLock(adapterId)` returns the reason string, or null when the Source row says `granted`.
  - [ ] 1.3 `worker/source-sync.ts` `processSourceSync`: for `requiresPermission` adapters, before the import/run branch, log a warning and return `{ status: "locked", reason }` (same pattern as the `expansion` pause).
  - [ ] 1.4 Migration `<ts>_myneta_source`: `INSERT ... ON CONFLICT` the `myneta` Source (`permissionStatus 'pending'`, publisher ADR, url pattern, fallback "ECI affidavits (Story 10.10)"); never downgrades a row already `granted`.
- [ ] 2. Adapter `adapters/myneta.ts` (AC 1, 2, 4)
  - [ ] 2.1 Config `LISTS`: the current Lok Sabha (`LokSabha2024`, 2024) and Rajya Sabha winners lists; URLs built from the election slug.
  - [ ] 2.2 `winnersOf(html)`: rows `{ id, name, seat, house, cases, assets }` from the table whose header has "Candidate" and "Total Assets"; `(SC)`/`(ST)` stripped from the seat; columns found by header text, so their order may change. Throws when no such table exists.
  - [ ] 2.3 `pageOf(html)`: `{ name, assets, cases: { count, rows } }` from a candidate page. Keeps only these fields: no relative's name, age, address, education, PAN or ADR "serious" tag.
  - [ ] 2.4 `fetch()`: lock check, then each winners list, then the candidate page of each winner whose `<election>:<id>` has a `myneta` ExternalId. Docs carry the reduced JSON, not the page.
  - [ ] 2.5 `parse()`: winners doc → one `person` `update` per winner **not yet mapped**, with a person hint (LS: Constituency; RS: State code from `StateUT`) and the list's summary figures; candidate doc → one `person` `update` with `entityId` (the mapped Person), assets and cases with summaries, unless only `fetchedAt` differs from what is stored.
  - [ ] 2.6 Figures: "Rs 1,23,45,678 ~ 1 Crore+" → 12345678, "Nil" → 0, anything else → null (the rule then sends it to review).
  - [ ] 2.7 Case summary: sections, other acts, "charges framed: Yes/No", "convicted" for the convicted table; at most 300 chars; passed through `redactPII()`.
  - [ ] 2.8 `countItems` (winners rows; 1 per readable candidate page), `recordCounts` (people with a `myneta` id), `expectsItems: true`, `cadence` weekly, `scraperSource: "ADR_MYNETA"`, strict schema.
  - [ ] 2.9 Register in `ADAPTERS`; add to `FIXTURES` in the privacy allow-list test.
- [ ] 3. Rules (AC 3)
  - [ ] 3.1 Numeric totals and counts ≥ 0: already `assets_invalid` / `cases_invalid` (Story 2.4 schemas in `rules/person.ts`).
  - [ ] 3.2 New `affidavit_older`: a person proposal whose `assets` or `criminalCases` year is lower than the stored one. Stored years come from a `person` PREPARE hook (`rules/index.ts`).
  - [ ] 3.3 Person applier refuses an `assets`/`criminalCases` value outside the Story 2.4 shapes on a non-undo write (an approval cannot store a malformed figure).
- [ ] 4. Tests (AC 5) with hand-written fixtures: full record, record with no cases, malformed figure rejected (rule + applier), winners parse and unmapped/mapped split, lock in the worker and in `fetch()`, stored-year rule.
- [ ] 5. Docs: `docs/etl-pipelines.md` adapter section (locked; how to unlock); CLAUDE.md untouched unless needed.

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

- New: `backend/src/lib/updater/adapters/myneta.ts`, `backend/src/lib/updater/permission.ts`, `adapters/__fixtures__/myneta/*.html`, `adapters/__tests__/myneta.test.ts`, migration `backend/prisma/migrations/<ts>_myneta_source/`.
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

### Debug Log References

### Completion Notes List

### File List

## Change Log

- 2026-12-18: story created (in-progress), owner decision "build it locked" recorded.
