# Story 9.2: Top Constitutional Offices

Status: done

## Story

As Aman, I want the President, Vice President, PM, presiding officers and Leaders of Opposition current within two days, so that the most-asked answers are always right.

**Implements:** CV-FR-4 (48 h offices); M5. **Pulls forward:** the hand-entry part of 13.6 AC 1 (owner decision 2026-12-18).

## Acceptance Criteria

1. `wikidata-offices` (every 6 h) covers the President, Vice President (Rajya Sabha Chairman), PM, Lok Sabha Speaker and Deputy Speaker, Rajya Sabha Deputy Chairman, and the Leaders of Opposition in both Houses, with full history.
2. A fixture of a change of holder is applied in one run. Manual import is the documented fallback.
3. Regression fixture: the Rajya Sabha Deputy Chairman (empty on 2026-12-16) has a sourced holder.

## Probe (2026-12-18)

Wikidata is thin for the smaller Offices:

| Office | Wikidata | Reality |
|---|---|---|
| Deputy Chairman, RS (Q5261001) | last statement 2004 (Najma Heptulla) | Harivansh: 2018, 2020, and re-elected 17 Apr 2026 (PIB) |
| LoO, RS (Q63098740) | Ghulam Nabi Azad open since 2014; Kharge missing | Azad ceased 15 Feb 2021; Kharge recognised from 16 Feb 2021 |
| LoO, LS (Q63098715) | 3 statements; 2024-06-09 open | Rahul Gandhi from 9 Jun 2024 |
| Deputy Speaker, LS | no item | vacant since 2019 |

The sansad.in presiding-officer pages are stale (the RS Deputy Chairman page reads "14 Sept 2020 – Present", last updated 2023) or empty (the RS LoO page).

**Owner decision (2026-12-18): minimal hand entry now.** Wikidata stays the 6-hourly feed, and hand entries fill its gaps with a Source URL.

## Decisions

- **D-1 Hand entry is an import-only adapter `hand-entry`.** It is not a new route or screen.
  - The admin uploads a small JSON file through the existing `/admin/imports` (8.8). The import's `url` is the source document (PIB release, gazette, Secretariat page) and is required.
  - The normal pipeline then runs: allow-list schema, rules, run guard, Review Queue, one applier in a `$transaction`, undo, `EntityEvent`.
  - The adapter is `importOnly`, so the worker schedules no run for it.
- **D-2 Per-row document link.** `Tenure.sourceUrl` and `Vacancy.sourceUrl` are added by migration and written by the appliers from the proposal's `sourceUrl`, for every adapter. The public provenance links to it when it is set, and to the Source register URL otherwise.
- **D-3 File format (one file = one source document):**
  - `{ "entries": [ ... ] }`, with entries `openTenure | closeTenure | openVacancy | closeVacancy`.
  - Each entry names the Office by `catalogueKey` (9.1).
  - The person is `{ wikidata, name }` (matched through `ExternalId`, or created as in `wikidata-offices`) or `{ personId }`.
  - Dates are ISO days, with an optional `startDateApproximate`.
- **D-4 Office mapping.** `OFFICE_QIDS` gains the LoO in the Lok Sabha (Q63098715) and in the Rajya Sabha (Q63098740). The LS Deputy Speaker has no Wikidata item, so it gets a hand-entered Vacancy and no QID.
- **D-5 Wikidata's stale open statements (Azad) are corrected by a hand-entry `closeTenure`**, which runs after the feed has created the Tenure. Wikidata only ever proposes closes, never re-opens, so the correction sticks. A general rule ("an open statement is not current when a later holder exists") is 9.3 AC 2.

## Tasks / Subtasks

- [x] T1 Migration `tenure_vacancy_source_url` (sourceUrl on Tenure and Vacancy) + data-only Source row `hand-entry` (publisher "LokTantra hand entry", attribution "Entered by hand from the linked official document", permission `open`) (AC 3)
- [x] T2 `importOnly` on `SourceAdapter`; `registerSourceSchedules` skips (and removes) such adapters (D-1)
- [x] T3 Adapter `hand-entry`: strict schema, `parse` resolves Offices by `catalogueKey` and persons by QID/personId, `closeTenure` finds the person's open Tenure on that Office; `recordCounts`; register in `ADAPTERS`; privacy allow-list (AC 2, 3)
- [x] T4 Appliers write `sourceUrl`; `buildProvenance` prefers it (D-2)
- [x] T5 `OFFICE_QIDS` + LoO QIDs (D-4); fixture test: a change of holder (LoO RS: Azad closes, Kharge opens) applies in one run (AC 1, 2)
- [x] T6 Regression fixture: a hand-entry import gives the RS Deputy Chairman a sourced holder (Source, lastCheckedAt, sourceUrl) (AC 3)
- [x] T7 Docs (`docs/etl-pipelines.md`: hand entry and the format; deployment) and deploy:
  - run `seed-external-ids`
  - run `wikidata-offices`
  - upload three hand-entry files: Harivansh (PIB), Kharge + Azad close (Rajya Sabha Secretariat / news), LS Deputy Speaker vacancy (news)
  - record the result

## Dev Notes

- The adapter contract (`lib/updater/types.ts`, `contract.ts`) requires a valid 5-field cron. `hand-entry` keeps one, but T2 skips it.
- Manual import: `lib/updater/import.ts` checks `importTypes`, the MIME type, `importKey` and a trial parse. The route is `POST /api/admin/imports`, and the screen is `/admin/imports`.
- The tenure applier resolves the person from `personQid` through `ExternalId` (wikidata), or from `after.personId`.
- `checkedAt` is the run start, so a hand entry is "checked" when imported. That is true: the document was read that day.
- Persons Harivansh (Q21228917) and Kharge are not in the DB yet (8.13 is still in review). The hand-entry person create goes through `match.ts` like any other.

## Dev Agent Record

### Completion Notes List

- Ops are named `addTenure`, `endTenure`, `addVacancy`, `endVacancy` (D-3 sketched open/close).
- The Source row's `permissionStatus` is `unknown`, not `open`: a hand entry makes no licence claim. Its `url` points at the hand-entry docs, and each row links its own document.
- `sourceUrl` is written by every adapter on each Tenure/Vacancy write. Wikidata rows now link the holder's item page.
- A check by one Source does not take over a row another Source wrote last (`markChecked`). Without this, Wikidata's 6-hourly check would re-label Azad's hand-closed term as Wikidata's.
- `scripts/source-job.ts`: queue a run now, or an import without a signed-in admin (same checks, job and audit row).
- Tests: `hand-entry.test.ts` (15), including real Wikidata data for the RS LoO (16 terms, Azad open). The flow is: feed run, then hand correction, then a feed re-run that proposes nothing. Also scheduler skip, provenance link, credentials refused in import urls.
- Backend tests 1259+ pass; migration drift-free on a scratch DB; updater and seed integration tests pass.

### Review Findings (2026-12-18)

Three layers (Blind Hunter, Edge Case Hunter, Acceptance Auditor).

Patched:
- 80% hold on a shorter file of the same key: `countItems: () => 0`, since a file is a change list.
- Wikidata's check took over hand-closed rows, showing Wikidata as publisher with a PIB link: `markChecked` now confirms only rows with no Source or its own.
- Calendar dates such as 2019-02-30 were accepted: refused at upload.
- Two vacancy entries for one Office in one file failed at apply: refused at upload.
- Close matchKeys had no row id: they now carry it.
- Tenure close had no label in the Review Queue: label added.
- Import urls with credentials were published: refused.
- The stale-data alert fired for the import-only Source: excluded.
- A Wikidata-side test for the LoO history was missing: added.
- The deployment runbook was missing: added.

Deferred: see deferred-work.md (undo provenance, duplicate historical terms, re-upload after reject, stale close approval, tenure/vacancy conflict, QID/name check, no sourceUrl backfill, seed test race).

Dismissed:
- URL scheme: already http(s)-only.
- Person-create ordering: same as wikidata-offices; `person_pending` covers it.
- `entityId` "stale at parse": the worker re-parses.
- `ScraperSource` enum: it is a string, and tsc is clean.
- Migration NOT NULL columns: deployed clean on a scratch DB.
- More than 3 ends held by the guard: kept on purpose, documented.

### File List

- backend/prisma/schema.prisma, backend/prisma/migrations/20261218150000_hand_entry/migration.sql
- backend/src/lib/updater/adapters/hand-entry.ts (new), adapters/index.ts, adapters/wikidata-offices.ts
- backend/src/lib/updater/{types,contract,import,run}.ts, apply/{apply,tenure,vacancy,types}.ts
- backend/src/lib/data/{provenance,person,jurisdiction}.ts, backend/src/lib/observability/alert-engine.ts
- backend/src/worker/source-sync.ts, backend/scripts/source-job.ts (new), shared/src/types/observability.ts
- tests: adapters/__tests__/hand-entry.test.ts (new), __fixtures__/wikidata-offices/Q63098740.json (new), privacy-allowlist, import, admin-imports, source-sync, provenance
- docs/etl-pipelines.md, docs/database-schema.md, docs/deployment.md, deferred-work.md
