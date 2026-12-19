# Story 9.5: State Roster Engine and Pilot States

Status: ready-for-dev

## Story

As Ravi, I want State councils of ministers from official sites, so that I can report on any State cabinet.

**Implements:** CV-FR-6 (State Ministers); D34 `state-rosters`; M6.

## Acceptance Criteria

1. `state-rosters` is one generic HTML scraper driven by `adapters/state-rosters/<IN-xx>.json` selector configs (the epic says "HTML-table"; the first confirmed site uses div cards, so configs select rows by CSS selector, tables included).
2. Three pilot States, chosen from those reachable in the spike below, have configs and fixture tests and load ministers with portfolios.
3. Configs are `expansion` adapters, so the queue-size pause (8.8) applies.

## Spike S5: State site reachability (started 2026-12-19, during story creation)

The readiness report (rev 2, N7) noted that no spike covers State sites, although this story picks pilots "from spike notes". This section is that spike; T1 finishes it.

Probe from the VM, with `USER_AGENT` from `fetch.ts`, one robots.txt and one page request per host, 1 s apart:

| State | Result |
|---|---|
| IN-TN | **Usable.** `https://www.tn.gov.in/minister_list.php`: 200, server-rendered, robots.txt 404 (allow all). 37 cards: `.minister_col_number`, `.minister_col_img`, `.minister_col_description` (name line, then "Minister for ..." line). First card is the CM ("Thiru C. Joseph Vijay", "Honourable Chief Minister"). Honorifics `Thiru`, `Tmt.`, `Selvi`, `Dr.`. No date on the page. |
| IN-DL | `https://delhi.gov.in/council-of-ministers-office`: 200, but robots.txt answers 403, which `httpGet` treats as disallow-all. Names only ("Shri X ( Minister )"), the "Minister for" line is empty, and emails are on the page. Manual import only. |
| IN-WB | Only a PDF, "List of ministers who took oath on 01 June 2026" (`wb.gov.in/pdf/List_of_ministers_who_took_oath_on_01_June_2026.pdf`). Manual import (or a PDF parser later, out of scope). |
| IN-HR | Home links to `haryanaassembly.gov.in/.../Council_Ministers.htm`; that host does not answer the VM. |
| IN-KA, IN-PB, IN-MP, IN-AS, IN-UK | The state portal host does not answer the VM at all (connection failure). |
| IN-UP | 503 on home and robots.txt. |
| IN-KL, IN-GJ, IN-OD, IN-GA, IN-RJ, IN-HP, IN-MH, IN-TG | Home page 200, but no roster link in the served HTML (menus built by JavaScript) and the obvious paths 404. Not found yet. |
| Not probed | IN-AP, IN-AR, IN-BR, IN-CT, IN-JH, IN-MN, IN-ML, IN-MZ, IN-NL, IN-SK, IN-TR, IN-JK, IN-PY |

Pilot rule: a State qualifies when its roster page is server-rendered HTML (names and portfolios in the response, no JavaScript needed), robots.txt allows it, and it answers from the VM on two probes on different days. Also try each State's Legislative Assembly site and the CM's site (`cm.<state>.gov.in`) when the portal has no list. Record every State's outcome in this table: 9.6 starts from it.

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 One engine, one adapter per State.** `adapters/state-rosters.ts` builds one `SourceAdapter` per config file (`state-rosters-in-tn`, ...), registered in `adapters/index.ts` like the others. Reason: the run guard, `shrinkHold`, `SourceSnapshot` and the Review Queue all work per adapter, so a reshuffle or an outage in one State holds only that State. Each has `expansion: true` (AC 3), `cadence` weekly (D34: "state-rosters (weekly)"), `importTypes: ["html"]` (manual import = the saved page, same parse), and a `DataSource` row per State (migration, as `src_union_ministers` in 9.4).
- **D-2 Config.** JSON validated by a strict Zod schema at load (a bad config fails the test suite, not a run): `state` (`IN-xx`), `url`, `row` (CSS selector), `name` and `portfolio` (selectors inside a row, or line indexes in the row text), optional `cmPattern` (regex that marks the CM row), `honorifics`, `portfolioSplit` (regex), `expectMin`/`expectMax` row counts. Parse with `cheerio` (already a dependency: `prs-bills.ts`, `sci-judgments.ts`). The parser throws on 0 rows, counts outside the range, or two rows with one name key (no silent empty run, as 9.4).
- **D-3 Model (reuse 9.4).** A minister has one Tenure on `state.<IN-xx>.minister` (catalogue: `multiHolder: true`, so `overlap`/`later_holder` behave per person, 9.4 D-2). Each portfolio line is a `Portfolio` row on that Tenure (`apply/portfolio.ts`, `rules/portfolio.ts` unchanged). The CM row writes no Tenure: the CM's Tenure is kept by `wikidata-offices` (`state.<IN-xx>.chief-minister`); the CM's portfolios go on that open Tenure, as the PM's in 9.4. A Deputy CM is a minister (no Deputy CM Position in the catalogue); keep the title line out of `ministry`.
- **D-4 Persons: create, unlike 9.4.** Most State ministers are MLAs, and MLAs are not stored before Epic 10, so a no-match must create a Person (9.4 forbade creates only because every Union minister was already a stored MP). Match order: the `state-roster` ExternalId (`<IN-xx>:<name key>`), then exactly one holder of an open Tenure on that State's minister or CM Position, then exactly one sitting MP whose name agrees with initials kept (9.4 `matchKey`, review decision 2). Otherwise a person create with that ExternalId; `flagDuplicates` (`apply/duplicates.ts`) sends a lookalike to review as `possible_duplicate`. Two rows resolving to one person both go to review (9.4 patch).
- **D-5 Dates.** The pages carry no dates. First load: each Tenure starts at the start of the CM's open Tenure in that State, `startDateApproximate: true` (the council is sworn in with the CM, within days); no open CM Tenure stored: run date, approximate. Later changes: run date, approximate. A change still in review keeps its first dates on re-parse (9.4 patch). No `endDateApproximate` column exists (deferred-work.md, 9.4).
- **D-6 Closes.** A minister or portfolio not listed any more is closed, never deleted; no closes while any listed row is unresolved (9.4 patch). Open portfolios on a Tenure another source closed (the CM's) end with it.
- **D-7 Privacy.** Never store email, phone or address (Story 8.2 contact purge). Schema keeps only name and portfolio text; add each pilot fixture to `privacy-allowlist.test.ts` (the Delhi page shows why: emails sit next to names).

## Tasks / Subtasks

- [ ] T1 Finish spike S5 (AC 2): probe the remaining States by the pilot rule, fill the table, pick three pilots (IN-TN is the first). If fewer than three qualify, stop and ask the owner (manual-import pilots, or fewer pilots).
- [ ] T2 Engine (AC 1, 3; D-1, D-2): config schema and loader, `cheerio` parser, adapter factory, registry, migration for the `DataSource` rows, `scraperSource` per State if the observability type needs it (9.4 added `CABSEC`).
- [ ] T3 Proposals (D-3..D-6): persons, Tenures, Portfolios, closes, dates; reuse 9.4 helpers (`nameKey`, `matchKey`, `decode`, `stored()` shape) by moving them to a shared module, not by copying.
- [ ] T4 Pilot configs with fixtures (AC 2): one saved real page per pilot under `adapters/__fixtures__/state-rosters/`, tests for parse, first load, reshuffle (a portfolio moves, a minister leaves, one joins), unresolved row, import, privacy.
- [ ] T5 Rehearsal on a prod copy (as 9.4 T4): counts per pilot equal the page; persons created are not duplicates of stored MPs/CMs.
- [ ] T6 Deploy and docs: `docs/etl-pipelines.md` section, host `CLAUDE.md` row, first runs held for the owner's spot-check.

## Dev Notes

- **Reuse first.** 9.4 (`adapters/union-ministers.ts`, `apply/portfolio.ts`, `rules/portfolio.ts`, `rules/tenure.ts` multi-holder logic, `bulk.ts` `tenure_pending`) is the template. Read the 9.4 story's Decisions and Review Findings: every patch there (duplicate keys, unresolved rows suppress closes, re-parse dates, orphans, first-load gate) applies here too.
- **Adapter contract (Story 8.7).** Network only through `httpGet` (1 req/s per host, robots.txt, redirects checked per hop); proposals must pass the adapter's strict `schema` (`proposalSchema()` in `contract.ts`); `freeTextFields` for free text; `recordCounts()` for the guard. A 401/403/451 or robots refusal fails a run once with one `updater.fetch-refused` alert.
- **Guard on first load.** As in 9.4, a first load is held (`update/create N > 25% of 0`); the owner approves the spot-check.
- **Expansion pause.** `expansion: true` makes the run skip while the Review Queue has `REVIEW_QUEUE_PAUSE_AT` open items (`review.ts:331`). The queue holds ~88 items now (bills, offices); check the threshold before the first run.
- **Tests.** Vitest with `fakePrisma` (flat queries only: no nested selects or relation filters, 9.4 lesson); `adapters/__tests__/<id>.test.ts`; update `import.test.ts` and `routes/__tests__/admin-imports.test.ts` adapter lists; run the full backend suite and both typechecks.
- **Migrations.** New migration names must sort after `20261219090000_union_ministers`. Back up prod (`backend/scripts/backup-db.sh pre-9-5`) before deploy.

### References

- Epic and ACs: `_bmad-output/planning-artifacts/epics.md` (Story 9.5, 9.6)
- D34 adapters: `_bmad-output/planning-artifacts/architecture.md` (D34, adapter tree `state-rosters/<IN-xx>.json`)
- Readiness gap N7: `_bmad-output/planning-artifacts/implementation-readiness-report-2026-12-16-rev2.md`
- Previous story: `_bmad-output/implementation-artifacts/9-4-union-council-of-ministers.md`
- Catalogue: `backend/prisma/data/office-catalogue.json` (`state.<IN-xx>.minister`, 31 States/UTs, tier B, multiHolder)
- Updater docs: `docs/etl-pipelines.md` (adapter how-to, import, guards, AI)

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- Story created 2026-12-19 with spike S5 started (IN-TN confirmed usable). Ultimate context engine analysis completed - comprehensive developer guide created.

### File List
