# Story 9.4: Union Council of Ministers

Status: done

## Story

As Ravi, I want every Union Minister and Minister of State with dated portfolios, so that I can see a reshuffle as it happened.

**Implements:** CV-FR-4 (ministers), CV-FR-2 (portfolios).

## Acceptance Criteria

1. Adapter `union-ministers` reads the official Council of Ministers list at least daily, with fixture tests; manual import is the fallback.
2. A reshuffle fixture closes the old `Portfolio` rows and opens new ones; nothing is overwritten.

## Probe (2026-12-18)

- `pmindia.gov.in/en/council-of-ministers/` answers 403 to this host (Akamai "Access Denied"), robots.txt too.
- The Cabinet Secretariat page `https://cabsec.gov.in/about-us/council-of-ministers` answers 200. It is a Next.js page: `__NEXT_DATA__` holds `props.pageProps.page.content_json.html`, a hand-written table "LIST OF COUNCIL OF MINISTERS WITH PORTFOLIOS (As on 30.11.2026)". Sections: the PM row (no number, "Prime Minister and also in-charge of:"), CABINET MINISTERS (29), MINISTERS OF STATE (INDEPENDENT CHARGE) (5), MINISTERS OF STATE (32). Each row: number, name with honorific (`Shri`, `Smt.`, `Dr.`, `Prof.`, `Sushri`, `Rao` is part of a name), portfolios split by `<br>`, each ending `;`, `; and` or `.`. A name can wrap with `<br>`. cabsec.gov.in has no robots.txt (404).
- The list has no dates. Wikipedia "Third Modi ministry" (rev of 2026-12-18): the Council took oath on 9 June 2024, portfolios were allotted on 10 June 2024, nobody joined since. Left since: George Kurian (23 Jun 2026), Ravneet Singh Bittu (24 Jul 2026), Dharmendra Pradhan (25 Jul 2026), L. Murugan (13 Oct 2026), B. L. Verma (30 Nov 2026). One portfolio moved: Education to Pralhad Joshi on 25 Jul 2026.
- The three minister Positions (`union.cabinet-minister`, `union.minister-of-state-ic`, `union.minister-of-state`) exist from 9.1, with no Tenures. The catalogue marks them `multiHolder: true`, but `Position` has no such column and the tenure rules assume one holder per Position (`overlap`, `later_holder`).
- Only 18 of the 67 names exist as a Person. The 18th Lok Sabha and Rajya Sabha rosters (~773 MPs) have waited in the Review Queue since 2026-12-17. The owner approves them before the first run (decision 2026-12-18).

## Decisions

- **D-1 Source.** cabsec.gov.in, daily at 04:45. One document, the parsed list as JSON (`asOn`, ministers by rank with portfolios), so formatting changes of the page do not count as a change. A page without the table or "As on" date throws (no silent empty run). Manual import: the saved page HTML, same parse.
- **D-2 Positions with many holders.** `Position.multiHolder` (migration, default false), set by `seed-offices.ts` from the catalogue. `overlap` and `later_holder` skip such Positions; they are per seat.
- **D-3 Model.** A minister has one Tenure on the Position of their rank; each portfolio line is a `Portfolio` row on that Tenure (`ministry` = the line as written, without the trailing `;`, `; and` or `.`). The PM's portfolios go on the PM's open Tenure (kept by `wikidata-offices`); the adapter writes no PM Tenure. A rank change closes one Tenure and opens another. A minister or portfolio not listed any more is closed, never deleted or overwritten.
- **D-4 Persons.** A minister is matched to a Person in this order: the `cabsec` ExternalId; then a sitting member of either House (open Tenure on a `lok-sabha` or `rajya-sabha` seat) whose name or alias has the same key (normalized, spaces and one-letter initials dropped, "X alias Y" tries both). A match saves the ExternalId (person update). No match: a person create, which run.ts holds when it looks like someone stored.
- **D-5 Dates.** A change is dated by the list's "As on" date when it is later than every date the adapter wrote before, else by the run date with `startDateApproximate`. The first load (nothing stored from this source) uses the oath date 2024-06-09 for Tenures and 2024-06-10 for portfolios, and `FIRST_LOAD_PORTFOLIO_STARTS` for portfolios moved since (Education: 2026-07-25). Ministers who left before the first load are not loaded (deferred).
- **D-6 Entity `portfolio`.** Applier with create, close, update (undo of a close) and delete (undo of a create); create finds the open Tenure of the person on the Position. Rules: `no_start`, `start_future`, close end checks, and `tenure_pending` (no open Tenure stored and the person is not resolved yet), which is re-checked like `person_pending`.

## Tasks

- [x] T1 Migration `Position.multiHolder` + `Portfolio.sourceUrl`; `seed-offices` writes multiHolder; tenure rules skip multi-holder Positions (D-2)
- [x] T2 `portfolio` applier, rules, undo (D-6)
- [x] T3 Adapter `union-ministers` with fixture tests: first load, reshuffle (AC 2), rank change, unresolved minister, import (D-1, D-3..D-5)
- [x] T4 Rehearsal on a prod copy with the MP rosters approved: every minister resolved to an MP, counts match the list
- [x] T5 Deploy after the owner approves the MP rosters; docs

### Review Findings

Code review 2026-12-19 of commit 01b2d34 (Blind Hunter, Edge Case Hunter, Acceptance Auditor).

- [x] [Review][Decision] Name-key-only match to a sitting MP — `resolve()` maps a minister to the one MP whose name key (initials and spaces dropped) matches, with no agreeing field (Decision 8 asks for one). A non-MP minister, or a minister whose roster name differs, can land on a namesake ("B. Kishan Reddy" vs "G. Kishan Reddy"); after the held first load such matches auto-apply. Resolved: option 2, initials must agree (`matchKey`: spaces dropped only); a name that agrees only once initials are dropped goes to review with the MP as candidate.
- [x] [Review][Patch] Bulk approval turns `tenure_pending` refusals into `apply_failed`, never re-checked [backend/src/lib/updater/bulk.ts:48]
- [x] [Review][Patch] Migration leaves `multiHolder` false on the three union minister Positions until `seed-offices` re-runs [backend/prisma/migrations/20261219090000_union_ministers/migration.sql:2]
- [x] [Review][Patch] Two list rows with one name key, or resolving to one person, merge silently [backend/src/lib/updater/adapters/union-ministers.ts:214]
- [x] [Review][Patch] A listed minister who does not resolve (name spelled differently) gets their own open Tenure and portfolios closed [backend/src/lib/updater/adapters/union-ministers.ts:233]
- [x] [Review][Patch] A missing section heading files ministers under the previous rank (no check that all three headings were seen) [backend/src/lib/updater/adapters/union-ministers.ts:62]
- [x] [Review][Patch] `cell()` splits lines only on `<br>` and decodes 4 entities: `<p>`/`<li>` lists merge, numeric entities churn [backend/src/lib/updater/adapters/union-ministers.ts:37]
- [x] [Review][Patch] Undo of a portfolio close can re-open a second open row of the ministry, or a row on a closed Tenure [backend/src/lib/updater/apply/portfolio.ts:57]
- [x] [Review][Patch] A portfolio starting before its Tenure fails in the applier instead of being held by a rule [backend/src/lib/updater/apply/portfolio.ts:44]
- [x] [Review][Patch] Portfolios stay open on a Tenure another source closed (PM via wikidata-offices) [backend/src/lib/updater/adapters/union-ministers.ts:140]
- [x] [Review][Patch] Undo of a minister Tenure create cascades its portfolios away with no event [backend/src/lib/updater/apply/tenure.ts:75]
- [x] [Review][Patch] FIRST_LOAD dates apply to any first load, not only the 30.11.2026 list they were checked against [backend/src/lib/updater/adapters/union-ministers.ts:31]
- [x] [Review][Patch] Re-parse of a held reshuffle re-dates its closes (only creates keep their first dates) [backend/src/lib/updater/adapters/union-ministers.ts:547]
- [x] [Review][Patch] No overlap check for one person holding two open Tenures on a multi-holder Position [backend/src/lib/updater/rules/tenure.ts:44]
- [x] [Review][Patch] Dev Record omits the "holder of a minister Tenure" step in the D-4 match order [_bmad-output/implementation-artifacts/9-4-union-council-of-ministers.md]
- [x] [Review][Defer] Ends dated by the run date are not marked approximate (no `endDateApproximate` column on Tenure/Portfolio) [backend/prisma/schema.prisma] — deferred, schema gap

## Dev Agent Record

### Completion Notes List

- **T1.** Migration `20261219090000_union_ministers` (renamed from `20261218160000`: it must sort after the Epic 5 migrations already applied in prod). `seed-offices` writes `multiHolder`; `overlap` and `later_holder` skip multi-holder Positions. Test: 66 open Tenures on three Positions apply with no `overlap`.
- **T2.** `apply/portfolio.ts` (create via the person's open Tenure on the Position, or `tenureId`; close; update = undo of a close; delete = undo of a create), `rules/portfolio.ts` (`no_start`, `start_future`, close end checks, `tenure_pending`, re-checked like `person_pending`). Tests: undo of a close and of a create.
- **T3.** `adapters/union-ministers.ts` + fixture `__fixtures__/union-ministers/council-2026-11-30.html` (the real table of the live page, 2026-12-19, in a minimal `__NEXT_DATA__` page). 12 tests: parser (67 rows: PM, 29, 5, 32; MoS No. 14 is skipped on the page), errors, fetch, import, first load, AC 2 reshuffle, rank change and minister leaving, same-date edit (approximate), namesakes, a late pick. `stored()` uses flat queries so the shared fake Prisma runs it (fake gains `institution`, `portfolio`).
- **Shared fix (run.ts).** An `update` with no fields and a person id not saved yet is not a no-op: it saves the mapping (D-4). Updates with fields keep "unchanged beats mapping" (run.test).
- **T4 rehearsal** on a copy of prod (`loktantra-20261219-084836-pre-9-4-rehearsal.dump` restored into a scratch DB; migrate, `seed-offices`, clean proposals of the held `sansad-ls` and `rajya-sabha` runs approved there only; Redis and Neo4j pointed at a dead port):
  - First run held as designed (`update 49 > 25% of 0`), spot-check approved.
  - 49 of 66 ministers matched a sitting MP by name. The first draft **created 11 duplicate persons** for the other MPs (roster spellings: "Krishan Pal Gurjar", "S. Jaishankar", "Ramdas Bandu Athawale", "Kinjarapu Ram Mohan Naidu"; or MPs whose roster row is still held). **Changed D-4:** no match is now an id-less person `update` that goes to review as `unmatched` with candidates (as myneta winners); never a create. Re-run: 0 persons created; the right person was the top candidate for 17 of 18, second for Nadda ("J.P. Nadda").
  - Second draft bug: tenure and portfolio matchKeys switched from `cabsec:<key>` to the person id once resolved, so changes held before a pick were never superseded. Now always `cabsec:<key>`; a change still in review keeps the dates it was first proposed with (a minister picked after the first load gets the oath date, not "As on").
  - D-5 gap: after a first load nothing stored carried the list's own date, so an edit under the same "As on" was dated by it. The doc URL now carries `#as-on=`; the next run reads it from `SourceSnapshot`.
  - After picking the 18 in the copy and a third run: Tenures 29 / 5 / 32 and portfolios PM 5 / 45 / 15 / 47 equal the list; all 66 Tenures start 2024-06-09; only Education (Joshi) starts 2026-07-25; nothing left in review; 0 `FAILED` but superseded rows.
- **Not done (T5, owner):** prod still holds the Lok Sabha (1081) and Rajya Sabha (489) roster runs. Until they are settled the adapter is `manualOnly` (no schedule even if `main` is deployed). Deploy: backup, `migrate deploy`, `seed-offices` (sets `multiHolder`), remove `manualOnly`, rebuild backend + worker, `source-job.ts run union-ministers`, approve the held first load, pick the unmatched ministers, then the next run loads them.
- D-4 match order as built: `cabsec` id, then exactly one holder of an open minister Tenure, then exactly one sitting MP (review finding: the holders step was not recorded).
- **Review patches (2026-12-19):** `bulk.ts` maps `tenure_pending` refusals back to re-check; the migration sets `multiHolder` on the three ranks; parse fails on a lost section heading, a missing MoS (IC) section or two ministers with one name key; two ministers resolving to one person both go to review; no closes outside the resolved ministers while one is unresolved; `<p>`/`<li>`/`<div>` line ends and numeric/named entities; portfolio re-open guarded (open Tenure, no newer open row); rule `start_before_tenure`; portfolios on a Tenure closed elsewhere end with it; Tenure undo refused while it has portfolios; first load only for the list of 30.11.2026; held closes keep their end date on re-parse; per-person `overlap` on multi-holder Positions; decision 2 (initials must agree).
- Tests: backend 1462 passed (27 skipped), frontend 294 passed, both typechecks clean.

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261219090000_union_ministers/migration.sql (new)
- backend/prisma/seed-offices.ts
- backend/src/lib/updater/adapters/union-ministers.ts (new)
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/adapters/__fixtures__/union-ministers/council-2026-11-30.html (new)
- backend/src/lib/updater/adapters/__tests__/union-ministers.test.ts (new)
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts
- backend/src/lib/updater/apply/portfolio.ts (new)
- backend/src/lib/updater/apply/index.ts
- backend/src/lib/updater/rules/portfolio.ts (new)
- backend/src/lib/updater/rules/index.ts
- backend/src/lib/updater/rules/tenure.ts
- backend/src/lib/updater/match.ts (`sushri` honorific)
- backend/src/lib/updater/run.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/__tests__/import.test.ts
- backend/src/lib/observability/scraper-run.ts, backend/src/routes/admin.ts, shared/src/types/observability.ts (`CABSEC`)
- backend/src/routes/__tests__/admin-imports.test.ts
- frontend/src/components/admin/UpdateReview.tsx
- docs/etl-pipelines.md

### Change Log

- 2026-12-19: T5 deployed. Owner-authorised approval of the clean held roster changes (1514 applied; 56 left in review). Backup `loktantra-20261219-132955-pre-9-4.dump`, `migrate deploy` (`20261219090000_union_ministers`), `seed-offices`, `manualOnly` removed (daily 04:45), backend + worker rebuilt at `b8e9d0b`. First run held as planned (`update 48 > 25% of 0`): 245 changes in review, 19 ministers unmatched (`unmatched`, with candidates), 0 failed.

- 2026-12-19: Code review (3 layers): 1 decision (option 2: initials must agree), 14 patches applied, 1 deferred (no `endDateApproximate`), 6 dismissed (snapshot read is unique by key; the run.ts no-op change does not touch myneta, whose `reviewNewIds` always adds a check; no Portfolio rows in prod; import dating documented; schedule off until T5; ministry wording changes are real changes).

- 2026-12-19: T1–T4 implemented and rehearsed on a prod copy. D-4 changed after the rehearsal (no person creates; unmatched ministers go to review with candidates). Stable matchKeys, dates kept for changes waiting in review, "As on" kept in the snapshot URL. Adapter manual-only until T5.
