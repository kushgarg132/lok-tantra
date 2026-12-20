# Story 9.7: Constitutional Bodies and Union Secretaries

Status: ready-for-dev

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
| CEC, ECs | `eci.gov.in` serves a 1.3 KB JavaScript shell. The CEC is on `wikidata-offices`. | `wikidata-offices` (CEC); ECs: add the EC position QID, hand entry when Wikidata lags |
| UPSC | `upsc.gov.in` answers 403 to the VM. | `wikidata-offices` (add QID) + hand entry |
| Finance Commission | `fincomindia.nic.in` robots.txt 403 (disallow all). | `wikidata-offices` (add QID) + hand entry |
| NHRC | `nhrc.nic.in` robots.txt 403. | `wikidata-offices` (add QID) + hand entry |
| CVC | `cvc.gov.in` times out from the VM. | `wikidata-offices` (add QID) + hand entry |
| RBI Governor | `rbi.org.in` answers 418 (bot block) to robots.txt and pages. | `wikidata-offices` (add QID) + hand entry |
| Union Secretaries | No server-rendered list found: `cabsec.gov.in` has no Secretaries page (404 on the obvious paths), `india.gov.in/my-government/whos-who/secretaries` is a JavaScript page (no names in the HTML), `dopt.gov.in` is a 4 KB shell, `igod.gov.in` does not answer. | hand entry (Story 9.2 format), Tier B, no target |

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 `union-bodies` adapter (one adapter, one doc per body).** Bodies: CAG, Cabinet Secretary, CIC, each a small config `{ catalogueKey, url, name: selector-or-regex, title check, date: regex (optional) }` in the adapter file. Weekly (`cadence` per D34; pick a slot that does not collide with `union-ministers` 04:45 on the same host, e.g. Monday 04:15). Each doc parses to one holder `{ name, startDate? }`; the parser throws when the title text is missing or the name is empty (a changed page must fail, not empty the Office). Fixtures: the three pages trimmed to the holder block.
- **D-2 Proposals (single holder, as `wikidata-offices` for the same Offices).** Match the holder against the open Tenure of that Office: same person (by `union-body` ExternalId, else by name with initials kept against the stored holder and the `possible_duplicate` path) means nothing to do; a different name means close the open Tenure (end = new start minus nothing: the run date, approximate, unless the page gives the new holder's start) and create the new holder's Tenure. Start date: the page's date when it has one (CAG, Cabinet Secretary, exact), else the run date with `startDateApproximate: true` (CIC first load: prefer an existing undated Wikidata proposal's person and a hand entry for the date; record which in the Dev Agent Record). A new person goes to review (`reviewNewIds`), as in 9.4/9.5.
- **D-3 Overlap with `wikidata-offices`.** CAG and Cabinet Secretary are on both feeds. The official page wins for the current holder: once `union-bodies` has applied a sourced Tenure, a Wikidata proposal for the same person and Office is a duplicate (`overlap` / existing Tenure) and the undated ones in review can be rejected by the owner. Do not unmap the Wikidata QIDs: Wikidata still gives past holders.
- **D-4 Bodies through Wikidata.** Add the position QIDs for UPSC Chairman, Finance Commission Chairman, NHRC Chairperson, Central Vigilance Commissioner, Chief Information Commissioner, RBI Governor and Election Commissioner to the `wikidata-offices` office list (as Story 9.2 added the Leaders of Opposition) and map them to the catalogue Positions (`seed-external-ids.ts` pattern, idempotent). Look each QID up and verify it on wikidata.org (label, "instance of" position, a current holder with P580); write the QIDs and checks in the Dev Agent Record. Never guess a QID.
- **D-5 WDQS 429 (prerequisite for D-4).** Treat HTTP 429 like a refusal for retries: the run fails once, no BullMQ retries, the `Retry-After` is logged, and the next scheduled run tries again (the 403/451 path from Story 5.9 is the model). One alert per streak, as `updater.fetch-refused`. Today three attempts per slot keep WDQS limiting us.
- **D-6 Union Secretaries: hand entry.** No official list renders server-side. The owner loads Secretaries through `hand-entry` JSON (Story 9.2 format) at `/admin/imports`, citing the source (an appointment order on `dopt.gov.in`/ACC, or a ministry's "who's who" page). Write a short how-to in `docs/etl-pipelines.md`; no code beyond what hand-entry has. `union.secretary` is multi-holder; the Tenure label names the department.
- **D-7 Privacy.** Store name and title only; the CAG and Cabinet Secretary pages carry biographies and the CIC page lists contacts for staff: fixtures keep the holder block only, add `union-bodies` to `privacy-allowlist.test.ts`.

## Tasks / Subtasks

- [ ] T1 `union-bodies` adapter (AC 1, 2): configs for CAG, Cabinet Secretary, CIC; parser; proposals (D-2); registry; `DataSource` migration; fixtures and tests (parse, changed page throws, same holder no-op, new holder closes and opens, first load with page date).
- [ ] T2 WDQS 429 handling (D-5) with a test.
- [ ] T3 Wikidata QIDs for the remaining bodies (D-4): verify, add, map; rerun nothing in prod until deploy.
- [ ] T4 Hand-entry how-to for ECs, bodies Wikidata lags on, and Union Secretaries (D-6); list every body with its path in this file (AC 1).
- [ ] T5 Rehearsal on a prod copy: CAG and Cabinet Secretary get sourced holders (AC 2 regression); CEC unchanged.
- [ ] T6 Deploy, first runs, owner settles the undated Wikidata proposals; host `CLAUDE.md` row.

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

### Debug Log References

### Completion Notes List

### File List
