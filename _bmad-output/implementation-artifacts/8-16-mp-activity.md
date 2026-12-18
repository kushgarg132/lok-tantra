# Story 8.16: MP Activity

Status: done

## Story

As Ravi, I want each MP's attendance, questions, debates and private member bills, so that I can report on their work from the record.

Implements CV-FR-11; D34 `activity`.

## Acceptance Criteria

As in `epics.md`, Story 8.16:

1. `ActivityRecord` (personId, legislature, session, kind, value, provenance columns) by migration.
2. Adapter `activity` (weekly) reads sansad.in and PRS. Both are in the `Source` register with licence and attribution. PRS records match MPs by name + Constituency + Lok Sabha number; unmatched rows go to review.
3. The Person page shows an Activity section with each figure linked to its Source (review 2026-12-18, decision 2a: one `ProvenanceLine` per legislature and session block meets this, since its figures come from one row of one file). Where a legislature publishes nothing, it shows "not published by this legislature".

## Source check (2026-12-17)

**PRS MP Track**
- Licence: CC BY 4.0, stated in the site footer.
- `robots.txt`: `Crawl-delay: 10`; `/mptrack` is not disallowed.
- `GET https://prsindia.org/mptrack/download?id=25` returns `18 LS MP Track.csv` (UTF-8, about 220 KB, 545 rows) in **one request**. Columns:
  - `mp_election_index`, a PRS id such as `180537`
  - `mp_name`, `nature_membership`, `term_start_date` (`DD-MM-YYYY`), `term_end_date` (`In Office` or a date), `pc_name`, `state`, `mp_political_party`
  - `debates`, `private_member_bills`, `questions`, `attendance` (percent): term-to-date totals
  - national and state averages
  - `mp_note`
  - `mp_house` (`Lok Sabha`)
- Ministers have `NA` for all four figures. Their `mp_note` reads "This MP is a minister … we do not report their participation … Data corresponds to the period from 24-06-2024 to 03-12-2026."
- The note gives the CSV's period. The file has no other date.
- `pc_name` uses sansad.in-style spellings. For example "Narsapuram" is already in `SEAT_ALIASES` in `adapters/sansad-ls.ts`.
- Attendance **per session** appears only on each MP's page, under "Attendance details", with rows like "Monsoon Session 2026 36%". The URL is `/mptrack/18th-lok-sabha/<slug>`; the slug is on the list pages, not in the CSV.
  - 543 pages at a 10 s crawl delay take about 90 minutes a week.
  - The page also lists each debate and question with its date.
- Columns not to store:
  - `mp_age`, `mp_gender` and the education columns: Person fields with no story behind them.
  - The averages.

**sansad.in**
- Already in the register as `sansad-ls` (Story 8.11), with licence "not stated" and `permissionStatus: unknown`.
- No activity endpoint was found in this check.

## Decision needed before dev (Kush)

The ACs and CV-FR-11 ("per session") do not fit the data exactly:

- **(a) CSV only (recommended for this story).**
  - One request a week.
  - Four figures per MP for the 18th Lok Sabha to date.
  - `session` = "18th Lok Sabha, 24 Jun 2024 to 3 Dec 2026", read from the note.
  - Per-session attendance moves to a follow-up.
- **(b) CSV plus the MP pages for per-session attendance.**
  - About 90 minutes of polite fetching a week.
  - Needs the list pages to learn the slugs.
- **sansad.in:** read nothing from it in this story unless the dev finds an activity endpoint in a 30-minute timebox. The AC's "reads sansad.in and PRS" then becomes "PRS; sansad.in had no activity feed (checked)". Record that in the completion notes.

The tasks below assume (a). Under (b), add task 3b.

## Tasks / Subtasks

- [x] 1. Migration `activity_record` (AC 1)
  - [x] Take the backup first: `backend/scripts/backup-db.sh pre-8-16`. The migration only adds a table, so this is not strictly required; take it anyway.
  - [x] `ActivityRecord`: `id`, `personId` (FK Restrict), `legislature` (`"LS-18"`), `session` (text label), `periodFrom`, `periodTo` (dates), `kind` (enum `ATTENDANCE_PCT | QUESTIONS | DEBATES | PMB`), `value` (Decimal, nullable), `note` (nullable: "minister, not reported"), `sourceId` (FK SetNull), `sourceUpdatedAt`, `lastCheckedAt`, `createdAt`, `updatedAt`.
  - [x] Add `@@unique([personId, legislature, session, kind])`.
  - [x] Add `ActivityRecord` to `FACT_ENTITIES` in `lib/data/suppression.ts`.
  - [x] Create it with `npm run db:migrate -w backend -- --create-only --name activity_record` against a local DB, then review the SQL.
- [x] 2. Source register (AC 2): a data-only migration that upserts a `prs-mptrack` Source:
  - `publisher` "PRS Legislative Research"
  - `licence` "CC BY 4.0", `permissionStatus` `open`
  - `attributionText` "Data from PRS Legislative Research, prsindia.org, CC BY 4.0"
  - `url` `https://prsindia.org/mptrack`
  - Follow the 8.13 pattern for its Source row.
- [x] 3. Adapter `backend/src/lib/updater/adapters/activity.ts` (AC 2)
  - [x] `fetch()`: one `httpGet` of the CSV.
    - `httpGet` honours `Crawl-delay` (`fetch.ts`).
    - Copy only the needed columns into the doc body: id, name, PC, state, term start, the four figures and the note period. No age, gender or education ever reaches `parse()`, as with the contact fields in 8.11.
  - [x] `parse()`: one `activity` proposal per MP per kind. A strict `schema` through `proposalSchema("activity", …)`.
    - The person hint has `system: "prs-mptrack"`, `value: mp_election_index`, `name`, `constituency`, `stateCode`.
    - `group` is the State, for bulk approve (8.10).
  - [x] Matching (AC 2), in this order: name + Constituency + Lok Sabha number.
    - First try ExternalId `prs-mptrack`.
    - Then an open Tenure on the PC's Lok Sabha seat whose holder's name matches (`match.ts` `normalizeName`, `corroborated`).
    - Unmatched or ambiguous rows go to `NEEDS_REVIEW`.
    - Reuse `stateKey` and seat aliases from `sansad-ls.ts`. Export them instead of copying.
  - [x] Apply: a new `apply/activity.ts` upserts on the unique key and sets provenance columns. Wire it into `apply.ts` and `undo.ts` the way `vacancy.ts` is wired, with rules in `rules/activity.ts`.
  - [x] `recordCounts()`, `checkedScope` if it fits, `expectsItems: true`.
  - [x] Cadence weekly. Register in `adapters/index.ts` and as a `ScraperSource`.
  - [x] Privacy test (8.7) passes. `mp_note` is free text: put it in `freeTextFields`, or store only the parsed period.
- [x] 4. Person page (AC 3)
  - [x] `getPersonView` adds `activity` from `ActivityRecord`, filtered through `withSuppression`.
  - [x] Type `{ legislature, session, figures: { kind, value | null, note }[], provenance }[]`.
  - [x] `PersonTemplate` "activity" section:
    - each figure with its `ProvenanceLine` (one per block: decision 2a, review 2026-12-18);
    - a minister's `NA` shows the note, never 0;
    - a Person whose seat's legislature has no feed (Rajya Sabha, MLAs, anything not LS-18) shows "not published by this legislature". Add that string to `shared/src/copy.ts`.
    - Today the section always says "not available" (8.14).
- [x] 5. Tests
  - [x] Adapter fixture: 5 CSV rows in `adapters/__fixtures__`, covering a minister, a matched member, an alias seat, an unmatched name and a namesake.
  - [x] parse, match, apply and undo.
  - [x] Suppression contract: the new reader path, plus `ActivityRecord` in `HIDDEN_WHOLE`.
  - [x] Template: figures, minister note, "not published".
  - [ ] Rehearsal on a copy of the live DB: run counts, matched share, review count. Record them in the completion notes. (Unticked in review 2026-12-18: only the read-only live parse was done, see the completion notes; the copy rehearsal waits for the 8.11 approval.)
- [x] 6. Docs: `docs/etl-pipelines.md` gets the adapter row; CLAUDE.md gets one line.

### Review Findings (2026-12-18)

- [x] [Review][Patch] Fallback match ignores the Lok Sabha number (AC 2; decided 1a): no generic fallback, unresolved rows go to review with candidates [backend/src/lib/updater/adapters/activity.ts:270]
- [x] [Review][Patch] One Source line per block (AC 3; decided 2a): accept, amend AC 3 / Task 4 wording [_bmad-output/implementation-artifacts/8-16-mp-activity.md]
- [x] [Review][Patch] Held weekly runs pile up, stale approval regresses figures (decided 3a): supersede open activity proposals with the same matchKey in run.ts; applier refuses lower counts [backend/src/lib/updater/run.ts:183, backend/src/lib/updater/apply/activity.ts:368]
- [x] [Review][Patch] Manual import keeps gender and education (decided 4a): trim an activity upload to COLUMNS before it is stored [backend/src/lib/updater/import.ts]
- [x] [Review][Patch] Activity template tests nested inside `it("formats dates and ordinals")`, never registered [frontend/src/components/coverage/__tests__/person-template.test.tsx:67]
- [x] [Review][Patch] `isNoOp` never true for activity: `load()` returns no `label`; skip the applier's `inputKeys` in the comparison [backend/src/lib/updater/run.ts:96]
- [x] [Review][Patch] Stored number to null passes every rule: add a `figure_dropped` rule (to review) [backend/src/lib/updater/rules/activity.ts:18]
- [x] [Review][Patch] Column check runs after `toCsv` rewrites headers, so a renamed PRS column never fails; check in `fetch()` before trimming, and throw when no row has a parseable attendance [backend/src/lib/updater/adapters/activity.ts:99]
- [x] [Review][Patch] Invalid note date (31-02-2026) passes `z.string()` and the rules, then `new Date` throws in apply; validate `periodFrom`/`periodTo` as real YYYY-MM-DD [backend/src/lib/updater/adapters/activity.ts:88]
- [x] [Review][Patch] 17th-only members whose Tenure ended 2024-06-05 read as 18th ("not available" instead of "not published"); test `termNo === 18` [frontend/src/components/coverage/PersonTemplate.tsx:64]
- [x] [Review][Patch] CSV reader: a stray quote mid-cell opens quoted mode and merges rows silently; treat it as literal and throw on an unterminated quote [backend/src/lib/updater/csv.ts:12]
- [x] [Review][Patch] `markChecked` for activity updates every ActivityRecord of the Person; scope to LS-18/term [backend/src/lib/updater/run.ts:131]
- [x] [Review][Patch] Person hint carries the raw PRS seat spelling (Kurnoolu, Patliputra); pass the aliased seat name so the fallback can match [backend/src/lib/updater/adapters/activity.ts:118] — not needed: decision 1a removed the name fallback for activity
- [x] [Review][Patch] `noteOf`: "Deputy Speaker" maps to SPEAKER; only the Speaker is SPEAKER [backend/src/lib/updater/adapters/activity.ts:33]
- [x] [Review][Patch] A value hidden by suppression shows as the Source's "not reported"; show `copy.notAvailable` instead [backend/src/lib/data/person.ts:156]
- [x] [Review][Patch] Rehearsal task ticked but the copy rehearsal with 8.11 approved was not done; untick and keep the note [_bmad-output/implementation-artifacts/8-16-mp-activity.md:104]

## Dev Notes

- **Adapter rules, from CLAUDE.md and 8.7:**
  - The network goes only through `httpGet`.
  - Proposals pass a strict schema.
  - No adapter runs in the API process. A manual import is a `source-sync` job, and `importTypes: ["csv"]` lets Kush upload the CSV by hand if PRS blocks the VM.
- **Matching:** the person hint must carry the PC and State so `match.ts` can corroborate, because namesakes sit in Parliament (8.13 notes). The Lok Sabha number is fixed at 18 by the file (`mp_house`, `term_start_date`).
- **Production data:**
  - Most Lok Sabha Tenures are still waiting in the Review Queue (8.11 import, 1,601 open proposals).
  - Until they are approved, PC-based matching finds few holders.
  - Rehearse on a copy with the 8.11 import approved, as 8.13 did.
- **Run guard:**
  - A weekly re-run updates the numbers of about 545 × 4 records.
  - Mark figure changes as `update` on an existing record. Check that the 8.8 `shrinkHold` and the update-ratio guard do not hold every weekly run.
  - Figures always grow, so updates are expected; set the adapter's expected turnover if `guard.ts` supports it.
- **Neutrality:** show the figures and the PRS national average only if a later story asks. No ranking and no colour coding.

### References

- `epics.md` Story 8.16
- `architecture.md` D34
- `prd.md` CV-FR-11
- `8-11-current-lok-sabha-members.md`, `8-13-rajya-sabha-members.md`: adapter, Source row, rehearsal
- `8-14-person-page.md`: Activity section placeholder
- `backend/src/lib/updater/{types,contract,match,fetch}.ts`

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5

### Completion Notes List

- Scope: CSV only (Kush, 2026-12-17). One `LS-18` / `term` record set per member, totals to date; no per-session rows (they are only on the 543 MP pages).
- sansad.in: no activity feed found; the AC's "reads sansad.in and PRS" is PRS only.
- Enum kind `PRIVATE_MEMBER_BILLS` (not `PMB`), readable in the admin queue.
- One `activity` proposal per member (not per kind); the applier upserts the four records. Undo to the empty state deletes them.
- Guard: new `SourceAdapter.maxUpdateRatio` (activity: 1.1, against members with stored figures). The first import has none stored, so it is held for review. `checkedScope` now takes `activity` (Person ids) as well as `tenure`.
- ExternalIds are saved for `activity` proposals as for `person` (`PERSON_KEYED` in `apply.ts`).
- `mp_note` is never stored: reduced to a note code and the period. `fetch()` keeps 11 columns (no age, gender, education).
- Person page: a House without a feed (no 18th Lok Sabha Tenure) shows `copy.notPublished`; an 18th Lok Sabha member without stored figures shows "not available".
- Rehearsal (live fetch + parse against the live DB, read only, 2026-12-17, after deploy): 545 rows; 61 not reported (58 minister, 1 Speaker, 1 Leader of Opposition, 1 other); period 2024-06-24 to 2026-12-03; 0 matched, because the 8.11 Lok Sabha Tenures are still in the Review Queue. A full copy rehearsal with 8.11 approved was not done.
- Seat check instead: 12 of 545 PRS seats did not map to the 543 seeded PCs (spellings and the Dadra UT name). Added 10 seat aliases and 1 State alias to `sansad-ls.ts`; after redeploy all 545 rows map to a seeded PC.
- Pre-migration backup: `~/backups/loktantra/loktantra-20261217-183638-pre-8-16.dump`.

### File List

- backend/prisma/schema.prisma, backend/prisma/migrations/20261217220000_activity_record/migration.sql
- backend/src/lib/updater/csv.ts, adapters/activity.ts, adapters/index.ts, adapters/sansad-ls.ts, apply/activity.ts, apply/index.ts, apply/apply.ts, rules/activity.ts, rules/index.ts, guard.ts, run.ts, types.ts
- backend/src/lib/data/person.ts, backend/src/lib/data/suppression.ts
- backend tests: adapters/__tests__/activity.test.ts, adapters/__fixtures__/activity/mp-track.csv, adapters/__tests__/privacy-allowlist.test.ts, __tests__/fake-prisma.ts, __tests__/guard.test.ts, __tests__/import.test.ts, routes/__tests__/admin-imports.test.ts, data/__tests__/suppression.contract.test.ts
- shared/src/types/views/person.ts
- frontend/src/components/coverage/PersonTemplate.tsx, frontend/messages/en.json, frontend/src/components/coverage/__tests__/person-template.test.tsx
- docs/etl-pipelines.md, CLAUDE.md

## Change Log

- 2026-12-17: Story created with source check; status ready-for-dev pending the scope decision.
- 2026-12-17: Built (CSV only), deployed; status review.
- 2026-12-18: Code review (3 layers): 4 decisions (1a 2a 3a 4a) and 12 patches applied; 15 dismissed. Status done.
