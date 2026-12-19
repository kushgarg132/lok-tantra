# Story 9.5: State Roster Engine and Pilot States

Status: done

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
| IN-SK | **Usable (pilot).** `https://www.sikkim.gov.in/mygovernment/whos-who/council-of-ministers`: 200, server-rendered table (Name, Position, Constituency, Departments), robots.txt redirects (allowed). 12 rows, CM first. |
| IN-ML | **Usable (pilot).** `https://meghalaya.gov.in/key-contacts/council-of-ministers`: 200, server-rendered Drupal table (name + title in one cell as two `div`s, departments comma-separated, address and phone in a third cell), robots.txt allows. 12 rows. |
| IN-NL | Usable (backup). `https://nagaland.gov.in/ministers`: table, portfolio cell starts with the title ("Chief Minister, Finance, ..."). |
| IN-TR | `https://tripura.gov.in/council-ministers`: table, but portfolios run together without separators ("Power Agriculture & Farmers' Welfare Law"); needs a per-line selector. |
| IN-AR | `https://arunachalpradesh.gov.in/cabinet-minister.php`: table with names and titles only, no portfolios. |
| IN-PY | `https://py.gov.in/ministers`: cards with a title per minister ("Home Minister"), no portfolio list. |
| IN-BR, IN-CT, IN-JK | Portal host does not answer the VM. |
| IN-AP, IN-MZ | Home page is a JavaScript shell (1.5 KB). |
| IN-JH, IN-MN | Home 200; no roster link found (Manipur's "Council of Ministers" link is empty). |

Pilot rule: a State qualifies when its roster page is server-rendered HTML (names and portfolios in the response, no JavaScript needed) and robots.txt allows it. (The draft asked for two probes on different days; all three pilots were fetched twice on 2026-12-19, and the weekly runs show any later outage.) Also try each State's Legislative Assembly site and the CM's site (`cm.<state>.gov.in`) when the portal has no list. Record every State's outcome in this table: 9.6 starts from it.

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 One engine, one adapter per State.** `adapters/state-rosters.ts` builds one `SourceAdapter` per config file (`state-rosters-in-tn`, ...), registered in `adapters/index.ts` like the others. Reason: the run guard, `shrinkHold`, `SourceSnapshot` and the Review Queue all work per adapter, so a reshuffle or an outage in one State holds only that State. Each has `expansion: true` (AC 3), `cadence` weekly (D34: "state-rosters (weekly)"), `importTypes: ["html"]` (manual import = the saved page, same parse), and a `DataSource` row per State (migration, as `src_union_ministers` in 9.4).
- **D-2 Config.** JSON validated by a strict Zod schema at load (a bad config fails the test suite, not a run): `state` (`IN-xx`), `url`, `row` (CSS selector), `name` and `portfolio` (selectors inside a row, or line indexes in the row text), optional `cmPattern` (regex that marks the CM row), `honorifics`, `portfolioSplit` (regex), `expectMin`/`expectMax` row counts. Parse with `cheerio` (already a dependency: `prs-bills.ts`, `sci-judgments.ts`). The parser throws on 0 rows, counts outside the range, or two rows with one name key (no silent empty run, as 9.4).
- **D-3 Model (reuse 9.4).** A minister has one Tenure on `state.<IN-xx>.minister` (catalogue: `multiHolder: true`, so `overlap`/`later_holder` behave per person, 9.4 D-2). Each portfolio line is a `Portfolio` row on that Tenure (`apply/portfolio.ts`, `rules/portfolio.ts` unchanged). The CM row writes no Tenure: the CM's Tenure is kept by `wikidata-offices` (`state.<IN-xx>.chief-minister`); the CM's portfolios go on that open Tenure, as the PM's in 9.4. A Deputy CM is a minister (no Deputy CM Position in the catalogue); keep the title line out of `ministry`.
- **D-4 Persons: create, unlike 9.4.** Most State ministers are MLAs, and MLAs are not stored before Epic 10, so a no-match must create a Person (9.4 forbade creates only because every Union minister was already a stored MP). Match order: the `state-roster` ExternalId (`<IN-xx>:<name key>`), then exactly one holder of an open Tenure on that State's minister Position (initials kept). (Changed in dev: no sitting-MP step; a State minister is rarely an MP, and `possible_duplicate` catches a lookalike.) `reviewNewIds` sends every new id to review, since the run guard does not hold creates. Otherwise a person create with that ExternalId; `flagDuplicates` (`apply/duplicates.ts`) sends a lookalike to review as `possible_duplicate`. Two rows resolving to one person both go to review (9.4 patch).
- **D-5 Dates.** The pages carry no dates. First load: the config's `firstLoad.date` (the oath of the current council), `startDateApproximate: true`. (Changed in dev: the stored CM Tenures run across elections, Meghalaya's from 2018 and Sikkim's from 2019, so the CM's start is not the council's.) Later changes: run date, approximate. A change still in review keeps its first dates on re-parse (9.4 patch). No `endDateApproximate` column exists (deferred-work.md, 9.4).
- **D-6 Closes.** A minister or portfolio not listed any more is closed, never deleted; no closes while any listed row is unresolved (9.4 patch). Open portfolios on a Tenure another source closed (the CM's) end with it.
- **D-7 Privacy.** Never store email, phone or address (Story 8.2 contact purge). Schema keeps only name and portfolio text; add each pilot fixture to `privacy-allowlist.test.ts` (the Delhi page shows why: emails sit next to names).

## Tasks / Subtasks

- [x] T1 Finish spike S5 (AC 2): probe the remaining States by the pilot rule, fill the table, pick three pilots (IN-TN is the first). If fewer than three qualify, stop and ask the owner (manual-import pilots, or fewer pilots).
- [x] T2 Engine (AC 1, 3; D-1, D-2): config schema and loader, `cheerio` parser, adapter factory, registry, migration for the `DataSource` rows, `scraperSource` per State if the observability type needs it (9.4 added `CABSEC`).
- [x] T3 Proposals (D-3..D-6): persons, Tenures, Portfolios, closes, dates; reuse 9.4 helpers (`nameKey`, `matchKey`, `decode`, `stored()` shape) by moving them to a shared module, not by copying.
- [x] T4 Pilot configs with fixtures (AC 2): one saved real page per pilot under `adapters/__fixtures__/state-rosters/`, tests for parse, first load, reshuffle (a portfolio moves, a minister leaves, one joins), unresolved row, import, privacy.
- [x] T5 Rehearsal on a prod copy (as 9.4 T4): counts per pilot equal the page; persons created are not duplicates of stored MPs/CMs.
- [x] T6 Deploy and docs: `docs/etl-pipelines.md` section, host `CLAUDE.md` row, first runs held for the owner's spot-check.

### Deploy (2026-12-19)

Deployed f7a67cd: backup `loktantra-20261219-224812-pre-9-5.dump`, migration `20261219160000_state_rosters_pilots` applied, schedules registered for the three pilots. First runs wait for the expansion pause: 86 open review items (70 bills, 16 offices) against 50; they run on the first Tuesday 05:30 after the queue drops below 50, or with `source-job.ts run state-rosters-in-xx` then.

### Review Findings

Code review 2026-12-19 of commit 7843c84 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). All patches applied the same day; tests 15/15 for state-rosters, backend 1481 passed. TN now parses 110 portfolios (124 before, the extra were wrap fragments), ML 53 (the catch-all line dropped).

- [x] [Review][Decision] A row that cannot be linked blocks every close in its State, indefinitely — **Resolved (owner, 2026-12-19): one id system per State (`state-roster-<in-xx>`), and a row whose new person was rejected is not loaded and stops blocking closes until it resolves (an alias added).** `keep()` suppresses closes while any listed row is unresolved. A rejected new-person create, a minister renamed on the page, or a person already holding a `state-roster` id from another State (one id per system per person: `pickCandidate` refuses) stays unresolved forever, so departed ministers are never closed.
- [x] [Review][Decision] Expansion pause vs. first load — **Resolved (owner, 2026-12-19): rows waiting for a person or Tenure (`person_pending`, `tenure_pending`) no longer count toward the pause (`openReviewCount`).** the pause stops runs at 50 open review items (`REVIEW_QUEUE_PAUSE_AT`, unset in prod); the queue holds 88 today (70 bills, 18 offices), so no pilot runs until it is cleared. A first load also adds its own items (TN: 34 people, 34 waiting Tenures, ~120 waiting portfolios), and the waiting rows clear only on a re-parse, which the pause blocks.
- [x] [Review][Patch] Tamil Nadu soft line wraps split one portfolio into fragments ("Prisons and Prevention of", "Corruption") [backend/src/lib/updater/adapters/state-rosters.ts:51]
- [x] [Review][Patch] Honorific regex strips the start of names ("Shrikant" -> "kant", "Shrimati X" -> "mati X", "Mrs" -> "s"); curly "Hon’ble" not handled [backend/src/lib/updater/adapters/state-rosters.ts:41]
- [x] [Review][Patch] CM identity check compares the last word only (one Sangma for another; "Kumar. R" style names) [backend/src/lib/updater/adapters/state-rosters.ts:175]
- [x] [Review][Patch] Keys drop initials: "P. Ramesh" maps to "K. Ramesh"'s stored id without review, and "R. Kumar" + "S. Kumar" fail the parse; use `matchKey` (initials kept) for ids and the duplicate check [backend/src/lib/updater/adapters/state-rosters.ts:181]
- [x] [Review][Patch] Two rows on one person bypass review when one side is a mapped id (its Tenure applies through the mapped `personRef`) [backend/src/lib/updater/adapters/state-rosters.ts:188]
- [x] [Review][Patch] Catch-all lines ("Any Portfolios not allotted to any other Ministers", "Department(s) which are not allocated") stored as portfolios [backend/src/lib/updater/adapters/state-rosters.ts:78]
- [x] [Review][Patch] Contact lines could become portfolios (broad TN `p, div`), and nested matches duplicate text: drop email- or phone-shaped lines, dedupe, read top-level matches only [backend/src/lib/updater/adapters/state-rosters.ts:77]
- [x] [Review][Patch] A page where no row has portfolios still parses (a broken portfolio selector would propose closing every portfolio) [backend/src/lib/updater/adapters/state-rosters.ts:84]
- [x] [Review][Patch] A name that is only an honorific cleans to "" (person with an empty name, id `IN-xx:`) [backend/src/lib/updater/adapters/state-rosters.ts:80]
- [x] [Review][Patch] Any trailing parenthetical becomes an alias ("(Retd.)", a constituency) [backend/src/lib/updater/adapters/state-rosters.ts:61]
- [x] [Review][Patch] CM portfolio matchKey ignores who the CM is (a held create passes its date to the next CM), and the CM Tenure is not in the `stored` fingerprint (a new CM Tenure never triggers a re-parse) [backend/src/lib/updater/adapters/state-rosters.ts:241]
- [x] [Review][Patch] `first` turns false once the CM's portfolios land in run 1; base it on this source's minister Tenures, and test minister portfolio start dates [backend/src/lib/updater/adapters/state-rosters.ts:116]
- [x] [Review][Patch] The CM is never in `resolvedPeople`, so the CM's dropped portfolios wait whenever a minister is unresolved [backend/src/lib/updater/adapters/state-rosters.ts:193]
- [x] [Review][Patch] Sikkim `row: "table tr"` matches every table on the page [backend/src/lib/updater/adapters/state-rosters/IN-SK.json:7]
- [x] [Review][Patch] An unbalanced "(" merges the rest of a cell into one portfolio [backend/src/lib/updater/adapters/state-rosters.ts:46]
- [x] [Review][Patch] `RuleContext.newIdsWait` has no direct test [backend/src/lib/updater/rules/tenure.ts:117]
- [x] [Review][Defer] Changes are dated by the wall clock, not the run's `now` [backend/src/lib/updater/adapters/state-rosters.ts:168] — deferred, pre-existing (same in union-ministers)
- [x] [Review][Defer] A close held in review is not withdrawn when the row is listed again [backend/src/lib/updater/adapters/state-rosters.ts:213] — deferred, pre-existing (same in union-ministers)
- [x] [Review][Defer] Config has no per-State CM pattern, split rule or line-index mode (D-2 draft); needed for Tripura and Nagaland [backend/src/lib/updater/adapters/state-rosters.ts:21] — deferred to 9.6
- [x] [Review][Defer] A department whose own name has a comma outside parentheses is split ("Food, Civil Supplies and Consumer Affairs") [backend/src/lib/updater/adapters/state-rosters.ts:51] — deferred, needs a per-State split rule (9.6)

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

Claude Opus 5.5 (claude-opus-5-5)
### Debug Log References

### Completion Notes List

- Story created 2026-12-19 with spike S5 started (IN-TN confirmed usable). Ultimate context engine analysis completed - comprehensive developer guide created.
- **T1.** Spike S5 finished (table above): 31 States/UTs probed; pilots Tamil Nadu (div cards), Sikkim and Meghalaya (tables); Nagaland is the backup.
- **T2/T3.** `adapters/state-rosters.ts`: strict config schema, `parseRoster` (cheerio), `rosterAdapter(config)` factory, `STATE_CONFIGS`, `stateRosters` (spread into `ADAPTERS`). Helpers `nameKey`, `matchKey`, `portfolioLine` imported from `union-ministers.ts` (exported there; not copied). Scraper source `STATE_PORTAL`. Migration `20261219160000_state_rosters_pilots` registers the three `DataSource` rows. `multiHolder` is already true on `state.*.minister` (catalogue, seed-offices).
- **Shared fix (rules/tenure.ts, run.ts, types.ts).** With `reviewNewIds`, a person create of the run goes to review, but `prepareTenureRules` counted it as resolvable, so its Tenures passed the rules and failed in the applier (`person_unresolved`, FAILED, never re-checked). `RuleContext.newIdsWait` (set by run.ts from the adapter) keeps such people out of `resolvable`, so their Tenures wait as `person_pending`.
- **T4.** Fixtures `adapters/__fixtures__/state-rosters/<IN-xx>-2026-12-19.html`: the real roster markup only (images, scripts, phone numbers, emails and Meghalaya's address cells removed). 10 tests in `state-rosters.test.ts` (parse of all pilots, errors, splitting, registry flags, import, fetch, first load, reshuffle, unresolved row, CM mismatch); pilots added to `privacy-allowlist.test.ts`, `import.test.ts`, `admin-imports.test.ts`.
- **T5 rehearsal** on a copy of prod (`loktantra-20261219-151909-pre-offices-review.dump` in a scratch DB, Redis and Neo4j on a dead port, the live pages saved during the spike): run 1 per State sends every new person to review (`new_mapping`, no other check: no lookalikes) and applies the CM's portfolios; after approving them, run 2 applies the rest with 0 failures. Stored = page: TN 34 ministers / 124 portfolios, SK 11 / 39, ML 11 / 54; minister Tenures start at `firstLoad.date`; nothing left in review. Scratch DB dropped.
- Known limit: a department whose own name has a comma outside parentheses is split in two (Meghalaya "Department of Labour, Employment & Skill Development"). Stable across runs, so it does not churn.
- Tests: backend 1475 passed (27 skipped), frontend 294 passed, both typechecks clean.
- **T6 done 2026-12-19:** deployed, host `CLAUDE.md` row added; the three first runs wait for the Review Queue to drop below 50 (see Deploy).

### File List

- backend/src/lib/updater/adapters/state-rosters.ts (new)
- backend/src/lib/updater/adapters/state-rosters/IN-TN.json, IN-SK.json, IN-ML.json (new)
- backend/src/lib/updater/adapters/__fixtures__/state-rosters/IN-TN-2026-12-19.html, IN-SK-2026-12-19.html, IN-ML-2026-12-19.html (new)
- backend/src/lib/updater/adapters/__tests__/state-rosters.test.ts (new)
- backend/prisma/migrations/20261219160000_state_rosters_pilots/migration.sql (new)
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/rules/tenure.ts, backend/src/lib/updater/run.ts, backend/src/lib/updater/types.ts
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts, backend/src/lib/updater/__tests__/import.test.ts, backend/src/routes/__tests__/admin-imports.test.ts
- backend/src/routes/admin.ts, backend/src/lib/observability/scraper-run.ts, shared/src/types/observability.ts
- docs/etl-pipelines.md
