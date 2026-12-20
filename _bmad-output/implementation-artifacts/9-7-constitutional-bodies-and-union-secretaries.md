# Story 9.7: Constitutional Bodies and Union Secretaries

Status: done

## Story

As Aman,
I want the heads of constitutional and key statutory bodies and the senior civil service named,
so that I know who runs the institutions.

Implements: CV-FR-4 (bodies, Cabinet Secretary, Union Secretaries); M6.

## Acceptance Criteria

1. Adapter `union-bodies` (weekly, official sites) or manual import covers CAG, CEC and ECs, UPSC, Finance Commission, NHRC, CVC, CIC, RBI Governor, Cabinet Secretary and Union Secretaries; each body names its path in the story file.
2. Regression fixture: CAG, CEC and Cabinet Secretary (empty on 2026-12-16) have sourced holders.

## State on 2026-12-20 (prod, read-only)

Catalogue Offices (`office-catalogue.json`, layer UNION): `union.cag` (A), `union.chief-election-commissioner` (A), `union.election-commissioner` (A, multi-holder), `union.upsc-chairman` (A), `union.finance-commission-chairman` (A), `union.nhrc-chairperson` (B), `union.central-vigilance-commissioner` (B), `union.chief-information-commissioner` (B), `union.rbi-governor` (B), `union.cabinet-secretary` (B), `union.secretary` (B, multi-holder).

Open holders: only `union.chief-election-commissioner` (Gyanesh Kumar from 2025-02-19, wikidata-offices). Already mapped to Wikidata (`ExternalId` system `wikidata`, entityType `position`): CAG `Q3519973`, Cabinet Secretary `Q16148198`, CEC `Q3522413`. CAG and Cabinet Secretary stay empty because Wikidata gives no start dates: their proposals wait undated in the Review Queue (13 Cabinet Secretaries, the CAG; settled 2026-12-19 as "need a source").

`wikidata-offices` has failed every 6-hourly run since 2026-12-19 06:15: WDQS answers HTTP 429 (retry-after 120 s) or times out, and each failed run is retried twice within minutes (see D-5).

## Spike S7: official sites (2026-12-20, during story creation)

Probe from the VM with `USER_AGENT` from `fetch.ts`: robots.txt, then one or two pages per host, 1 s apart.

| Body | Result | Path |
|---|---|---|
| CAG | **Scrapable.** `https://cag.gov.in/en/page-cag-of-india`: 200, robots.txt 200. Name "Shri K Sanjay Murthy", title "Comptroller and Auditor General of India", and a sentence "was sworn in as the Comptroller and Auditor General of India on 21st November 2024 ... assumed office on the same day". | `union-bodies` |
| Cabinet Secretary | **Scrapable.** `https://cabsec.gov.in/about-us/cabinet-secretary`: 200 (robots.txt 404, allow all; `union-ministers` already reads this host). "Dr. T. V. Somanathan", "serving as the Cabinet Secretary of India since 30 August 2024". | `union-bodies` |
| CIC | **Scrapable, no date.** `https://cic.gov.in/cic-profile`: 200, robots.txt 200. "Shri Raj Kumar Goyal", "Chief Information Commissioner", then the Information Commissioners (not in the catalogue). | `union-bodies` (start from Wikidata or a hand entry) |
| CEC, ECs | `eci.gov.in` serves a 1.3 KB JavaScript shell. The CEC is on `wikidata-offices`. | `wikidata-offices` (CEC); ECs: hand entry (Wikidata stale, D-4) |
| UPSC | `upsc.gov.in` answers 403 to the VM. | hand entry (Wikidata missing or stale: see Completion Notes, D-4) |
| Finance Commission | `fincomindia.nic.in` robots.txt 403 (disallow all). | hand entry (Wikidata missing or stale: see Completion Notes, D-4) |
| NHRC | `nhrc.nic.in` robots.txt 403. | hand entry (Wikidata missing or stale: see Completion Notes, D-4) |
| CVC | `cvc.gov.in` times out from the VM. | hand entry (Wikidata missing or stale: see Completion Notes, D-4) |
| RBI Governor | `rbi.org.in` answers 418 (bot block) to robots.txt and pages. | hand entry (Wikidata missing or stale: see Completion Notes, D-4) |
| Union Secretaries | No server-rendered list found: `cabsec.gov.in` has no Secretaries page (404 on the obvious paths), `india.gov.in/my-government/whos-who/secretaries` is a JavaScript page (no names in the HTML), `dopt.gov.in` is a 4 KB shell, `igod.gov.in` does not answer. | hand entry (Story 9.2 format), Tier B, no target |

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 `union-bodies` adapter (one adapter, one doc per body).** Bodies: CAG, Cabinet Secretary, CIC, each a small config `{ catalogueKey, url, name: selector-or-regex, title check, date: regex (optional) }` in the adapter file. Weekly (`cadence` per D34; pick a slot that does not collide with `union-ministers` 04:45 on the same host, e.g. Monday 04:15). Each doc parses to one holder `{ name, startDate? }`; the parser throws when the title text is missing or the name is empty (a changed page must fail, not empty the Office). Fixtures: the three pages trimmed to the holder block.
- **D-2 Proposals (single holder, as `wikidata-offices` for the same Offices).** Match the holder against the open Tenure of that Office: same person (by `union-body` ExternalId, else by name with initials kept against the stored holder and the `possible_duplicate` path) means nothing to do; a different name means close the open Tenure (end: the new holder's start when the page gives it, else the run date, approximate) and create the new holder's Tenure. Start date: the page's date when it has one (CAG, Cabinet Secretary, exact), else the run date with `startDateApproximate: true` (CIC first load: prefer an existing undated Wikidata proposal's person and a hand entry for the date; record which in the Dev Agent Record). A new person goes to review (`reviewNewIds`), as in 9.4/9.5.
- **D-3 Overlap with `wikidata-offices`.** CAG and Cabinet Secretary are on both feeds. The official page wins for the current holder: once `union-bodies` has applied a sourced Tenure, a Wikidata proposal for the same person and Office is a duplicate (`overlap` / existing Tenure) and the undated ones in review can be rejected by the owner. Do not unmap the Wikidata QIDs: Wikidata still gives past holders.
- **D-4 Bodies through Wikidata.** Add the position QIDs for UPSC Chairman, Finance Commission Chairman, NHRC Chairperson, Central Vigilance Commissioner, Chief Information Commissioner, RBI Governor and Election Commissioner to the `wikidata-offices` office list (as Story 9.2 added the Leaders of Opposition) and map them to the catalogue Positions (`seed-external-ids.ts` pattern, idempotent). Look each QID up and verify it on wikidata.org (label, "instance of" position, a current holder with P580); write the QIDs and checks in the Dev Agent Record. Never guess a QID.
- **D-5 WDQS 429 (prerequisite for D-4).** Treat HTTP 429 like a refusal for retries: the run fails once, no BullMQ retries, the `Retry-After` is logged, and the next scheduled run tries again (the 403/451 path from Story 5.9 is the model). One alert per streak, as `updater.fetch-refused`. Today three attempts per slot keep WDQS limiting us.
- **D-6 Union Secretaries: hand entry.** No official list renders server-side. The owner loads Secretaries through `hand-entry` JSON (Story 9.2 format) at `/admin/imports`, citing the source (an appointment order on `dopt.gov.in`/ACC, or a ministry's "who's who" page). Write a short how-to in `docs/etl-pipelines.md`; no code beyond what hand-entry has. `union.secretary` is multi-holder; the Tenure label names the department.
- **D-7 Privacy.** Store name and title only; the CAG and Cabinet Secretary pages carry biographies and the CIC page lists contacts for staff: fixtures keep the holder block only, add `union-bodies` to `privacy-allowlist.test.ts`.

## Tasks / Subtasks

- [x] T1 `union-bodies` adapter (AC 1, 2): configs for CAG, Cabinet Secretary, CIC; parser; proposals (D-2); registry; `DataSource` migration; fixtures and tests (parse, changed page throws, same holder no-op, new holder closes and opens, first load with page date).
- [x] T2 WDQS 429 handling (D-5) with a test.
- [x] T3 Wikidata QIDs for the remaining bodies (D-4): verify, add, map; rerun nothing in prod until deploy.
- [x] T4 Hand-entry how-to for ECs, bodies Wikidata lags on, and Union Secretaries (D-6); list every body with its path in this file (AC 1).
- [x] T5 Rehearsal on a prod copy: CAG and Cabinet Secretary get sourced holders (AC 2 regression); CEC unchanged.
- [x] T6 Deploy, first runs, owner settles the undated Wikidata proposals; host `CLAUDE.md` row. (Deployed; the owner's approvals and the Wikidata settle are owner items, below.)

### Deploy (2026-12-20)

Deployed 74c3469: backup `loktantra-20261220-110600-pre-9-7.dump`, migration `20261220150000_union_bodies` applied, health ok, schedule registered (Monday 04:15). First run (queued by hand) applied with 6 items in review, as rehearsed: 3 new people (`new_mapping`: K Sanjay Murthy, T. V. Somanathan, Raj Kumar Goyal) and their Tenures (`person_pending`). The 3 people were approved on the owner's go-ahead and a second run applied their Tenures (the waiting copies were superseded, status FAILED, as in the rehearsal). Live holders: CAG K Sanjay Murthy from 2024-11-21, Cabinet Secretary T. V. Somanathan from 2024-08-30, CIC Raj Kumar Goyal from 2026-12-20 (approximate), CEC Gyanesh Kumar unchanged (AC 2). The undated `wikidata-offices` proposals still in review are past holders (13 Cabinet Secretaries; a "Stephen Jacob" on the CAG Office), not the current ones, so none was rejected: they wait for dates.

### Review Findings

- [x] [Review][Decision] 429 scope (resolved: final for Wikidata only, adapter flag `finalOn429`; other feeds retry after Retry-After): the change makes a 429 final (no retry, sticky `updater.fetch-refused` alert) for every adapter, not only WDQS; myneta, india-code and prs-bills relied on a queue retry honouring Retry-After, and the alert text calls a rate limit a refusal [backend/src/worker/source-sync.ts:29]
- [x] [Review][Decision] Union Secretary label (resolved: optional `department` on hand-entry `addTenure`, in the label and stored as a Portfolio on the open Tenure): D-6 says the Tenure label names the department, but `hand-entry` builds `"<name>, Secretary, from <date>"` with no department field; the docs say "name the department in the file name" [backend/src/lib/updater/adapters/hand-entry.ts]
- [x] [Review][Patch] One `union-body` id system for all bodies, keyed by name: a namesake on another body resolves to the mapped person and its Tenure and the close auto-apply; one person spelled two ways cannot be mapped twice (apply refuses a second id). Use one system per body [backend/src/lib/updater/adapters/union-bodies.ts:125]
- [x] [Review][Patch] Undated page (CIC): the close ends on the approval run's date, the create starts on the first run's date, so the create is held as `overlap` for a week and the terms overlap; use one date for both [union-bodies.ts:139,144]
- [x] [Review][Patch] Same holder returns early: a second open Tenure on the single-holder Office (wikidata-offices, an approved overlap) is never closed [union-bodies.ts:134]
- [x] [Review][Patch] A page that lags after the holder was closed elsewhere (hand entry, Wikidata) reopens the departed holder's term [union-bodies.ts:134-144]
- [x] [Review][Patch] Abbreviated months ("Nov", "Sept") throw "not a date" and fail all three bodies [union-bodies.ts:52]
- [x] [Review][Patch] `cleanName` keeps "Sh." and a trailing ", IAS" / ", IPS" / ", IFS" [state-rosters.ts:87]
- [x] [Review][Patch] `waiting` turns a missing startDate into the string "undefined" [union-bodies.ts:81]
- [x] [Review][Patch] AC 2: no CEC regression check in the tests [union-bodies.test.ts]
- [x] [Review][Patch] D-7: the Cabinet Secretary fixture keeps a biography sentence; trim to name, title and the "since" phrase [__fixtures__/union-bodies/cabinet-secretary-2026-12-20.html]
- [x] [Review][Patch] Story file: Spike S7 table still says "wikidata-offices (add QID)"; record the CIC D-2 choice (no Wikidata proposal existed: the CIC Position was not mapped); note a close cannot be marked approximate (no `endDateApproximate`); the QID-or-personId limit applies to every hand-entered body head, not only Secretaries
- [x] [Review][Defer] The stored fingerprint misses an alias added or a rename by the reviewer, so a waiting Tenure is not re-parsed until another change [union-bodies.ts:111] — deferred, same design as state-rosters
- [x] [Review][Defer] A rejected undated (CIC) Tenure comes back with a new date when the page is re-parsed [union-bodies.ts:144] — deferred, same as state-rosters
- [x] [Review][Defer] A waiting Tenure create stays in the queue when the reviewer picks the existing holder for the person [union-bodies.ts:134] — deferred, rare; reject it by hand
- [x] [Review][Defer] One failing page fails all three bodies (by design: a loud failure, never a silent skip); no alert names the body [union-bodies.ts:106] — deferred
- [x] [Review][Defer] A wikidata-offices person proposal for a holder union-bodies created relies on the `possible_duplicate` name check; no test — deferred

## Dev Notes

- Reuse: `httpGet` (polite fetch, robots), `cheerio` (as `state-rosters.ts`), `matchKey`/`nameKey` from `union-ministers.ts`, the single-holder logic of `wikidata-offices.ts` (`overlap`, `later_holder`, `start_before_tenure` rules in `rules/tenure.ts`). Do not copy `state-rosters`' roster machinery: each body has one holder.
- `cabsec.gov.in` is already fetched by `union-ministers` (daily 04:45); `httpGet` keeps 1 req/s per host.
- Honorifics: the pages use "Shri", "Dr."; reuse the `HONORIFIC` rule (export it from `state-rosters.ts` or move it to a shared helper; do not fork the regex).
- The Review Queue was at 5513 items on 2026-12-20 (the held `sansad-ls-history` first import). `union-bodies` should not be `expansion` (it updates a handful of Offices), so it is not paused.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 9.7.
- `docs/etl-pipelines.md`: `wikidata-offices`, `hand-entry`, `union-ministers` sections.
- Story 9.3 (Wikidata lag; hand entries for new appointments), Story 9.4 (cabsec), Story 9.5 review (honorific rules).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Rehearsal (T5) on a copy of prod (`loktantra-20261220-084930-pre-9-6.dump` + all migrations, scratch DB dropped after), live pages: run 1 applied, 3 new people waiting (`new_mapping`, no namesakes), approved; run 2 applied 3 Tenures. After: CAG K Sanjay Murthy from 2024-11-21, Cabinet Secretary T. V. Somanathan from 2024-08-30 (both exact), CIC Raj Kumar Goyal from 2026-12-20 (approximate), CEC Gyanesh Kumar unchanged. Nothing left in review for `union-bodies`.
- Backend: 1528 passed, 27 skipped; typecheck clean (backend and frontend).

### Completion Notes List

- **D-1/D-2 as written**, with one rule made explicit: the old holder is closed only when the new name resolves to a known person (mapped `union-body` id, or the open holder's name or alias); an unknown name may be the holder spelled differently, so its first run only proposes the person and the waiting Tenure. The close follows on the next run after approval. A fetch of all three pages makes one run; one refused page fails the run (no partial runs).
- **D-4 changed: no new Wikidata positions.** Checked on wikidata.org (API, not WDQS) on 2026-12-20:
  - RBI Governor `Q14536141` (position, 25 holders): Urjit Patel still open from 2016-09-04, Shaktikanta Das without dates, Sanjay Malhotra absent. Mapping it would show Patel as the sitting Governor.
  - Election Commissioner `Q5354516` (5 holders): Anup Chandra Pandey (retired 2024) and Gyanesh Kumar (CEC since 2025) both open.
  - Chief Information Commissioner `Q48734440`: 1 holder (Heeralal Samariya), no dates; `union-bodies` covers the current one.
  - UPSC Chairperson `Q134588981`: no holders. Finance Commission Chairman, NHRC Chairperson, Central Vigilance Commissioner: no position item found.
  - So these Offices are hand entries (D-6 path, documented in `docs/etl-pipelines.md`, `union-bodies` section).
- **D-5:** HTTP 429 joins 401/403/451 in `REFUSED_STATUS`: one fail, one `updater.fetch-refused` alert, no BullMQ retries.
- **New ScraperSource `UNION_BODIES`** (shared type, scraper health list, admin route enum).
- `cleanName` exported from `state-rosters.ts` and reused (D-7 note on honorifics: not forked).
- **AC 1 paths:** CAG, Cabinet Secretary, CIC: `union-bodies`; CEC: `wikidata-offices`; ECs, UPSC, Finance Commission, NHRC, CVC, RBI Governor, Union Secretaries: hand entry. Table in `docs/etl-pipelines.md#union-bodies`.
- Limit: `hand-entry` needs a Wikidata QID or a stored `personId`, so any hand-entered body head or Secretary with neither cannot be entered until that person exists (added to `deferred-work.md`).
- **CIC first load (D-2):** no Wikidata proposal existed for the CIC (its Position was never mapped to Wikidata), so the first load starts on the run date, approximate; the owner corrects it with a hand entry once the order is found.
- A close cannot be marked approximate: Tenure has no `endDateApproximate`, so an undated change ends the old term on the run date as written.
- **Changed in review (2026-12-20):**
  - 429 final only for adapters with `finalOn429` (set on `wikidata-offices`); other feeds retry after Retry-After as before; the alert says "rate-limits" for a 429.
  - `hand-entry` `addTenure` takes `department` (open terms only): in the label and as a Portfolio row on the new Tenure.
  - `union-bodies`: one id system per body (`union-body-<key>`); one date for the new start and the old end; other open terms on the Office closed also when the holder is stored; a term closed by another source is not reopened by a lagging page; short month names; `cleanName` drops "Sh." and a trailing ", IAS"/"(IAS)" and similar; CEC regression check in the tests; Cabinet Secretary fixture trimmed to name, title and date.

### File List

- backend/src/lib/updater/adapters/union-bodies.ts (new)
- backend/src/lib/updater/adapters/__tests__/union-bodies.test.ts (new)
- backend/src/lib/updater/adapters/__fixtures__/union-bodies/{cag,cabinet-secretary,cic}-2026-12-20.html (new)
- backend/prisma/migrations/20261220150000_union_bodies/migration.sql (new)
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/adapters/state-rosters.ts (export `cleanName`)
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts
- backend/src/worker/source-sync.ts, backend/src/worker/__tests__/source-sync.test.ts, backend/src/lib/updater/types.ts (`finalOn429`), backend/src/lib/updater/adapters/wikidata-offices.ts
- backend/src/lib/updater/adapters/hand-entry.ts, backend/src/lib/updater/adapters/__tests__/hand-entry.test.ts (`department`)
- backend/src/lib/observability/scraper-run.ts, backend/src/routes/admin.ts, shared/src/types/observability.ts
- docs/etl-pipelines.md
