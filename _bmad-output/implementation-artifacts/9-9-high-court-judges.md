# Story 9.9: High Court Judges

Status: review

## Story

As Priya,
I want every High Court's Chief Justice and judges,
so that State courts are covered.

Implements: CV-FR-6 (HC); M6.

## Acceptance Criteria

1. `judges` gains per-court configs: three pilot High Courts first, then the rest in batches, each with a fixture.
2. HC Chief Justices are Tier A (Coverage ≥ 98%); judges are Tier B; retirement uses the 62-year rule.

## Order with Story 9.8

9.8 (Supreme Court) is blocked: sci.gov.in refuses the VM and no saved page exists yet. The `judges` engine is built here first, with the High Court pilots; the Supreme Court becomes one more config (import-only) when its page arrives. `lib/data/derived.ts` (9.8 T3, done) gains the High Court Offices at 62 (Article 217(1)).

## Catalogue (prod)

25 High Courts, two Offices each: `hc.<court>.chief-justice` (Tier A, single holder) and `hc.<court>.judges` (Tier B, multi-holder), e.g. `hc.allahabad.chief-justice`, `hc.allahabad.judges`. No Tenures on either yet (to confirm at dev start).

## Spike S9 (2026-12-20, from the VM, 1 request/s, robots.txt first)

| Court | Result |
|---|---|
| Meghalaya | **Pilot.** `meghalayahighcourt.nic.in/chief-justice-judges` 200, robots.txt 200. A table per judge with "Date of Birth" and "Date of Retirement" (e.g. 16/04/2027), and text "Appointed as Chief Justice of the High Court of Meghalaya on 01.01.2026 and took oath on 10.01.2026"; long biographies in the same table (not stored). |
| Delhi | **Pilot.** `delhihighcourt.nic.in/web/CJ_Sitting_Judges` 200, robots.txt 404. Cards: name ("Justice Navin Chawla") and a profile link `/web/Judges/<slug>`; the profile says "Appointed as Permanent Judge of Delhi High Court on 15th May, 2017." No DOB seen. A run reads the list plus one profile per judge (~45 pages, 1/s). |
| Telangana | **Pilot.** `tshc.gov.in/processMenuTypes?id=6` 200 (robots.txt answers 400: check `httpGet`'s robots handling first). Names in capitals ("HONOURABLE THE ACTING CHIEF JUSTICE P. SAM KOSHY"): an Acting Chief Justice. |
| Tripura | Reachable. `thc.nic.in/CJ_MSRR.html`: the Chief Justice only, with "Took oath ... on 22.07.2025". Later batch. |
| Allahabad, J&K, Manipur, Orissa, Punjab & Haryana, Rajasthan, Uttarakhand, Andhra Pradesh | Home page answers; the judges page was not found yet, or answered 404 on the first guess. Later batches: find the page per court. |
| Gujarat | robots.txt 403: refused (Story 5.9 rule). Manual (typed roster JSON). |
| Bombay, Calcutta, Chhattisgarh, Gauhati, Himachal, Jharkhand, Karnataka, Kerala, MP, Madras, Patna, Sikkim | No answer from the VM (timeout). Manual (typed roster JSON), as the 24 manual State rosters (9.6). |

## Decisions

- **D-1 One engine, per-court JSON configs** in `backend/src/lib/updater/adapters/judges/` (as `state-rosters/`): `{ court, courtName, url, publisher, manual?, row, name, cj (how the Chief Justice row is told), dob?, retirement?, appointed? (selector or regex, or a profile link + regex), expect: [min, max] }`. One adapter per court, id `judges-<court>`, id system `hc-<court>`, weekly; `manual: true` courts are import-only with a typed roster JSON `{ court, judges: [{ name, cj?, appointedOn?, dateOfBirth? }] }`.
- **D-2 Proposals** as state-rosters: Chief Justice row: a single-holder Tenure on `hc.<court>.chief-justice` (an "Acting Chief Justice" is not the Chief Justice: their judge Tenure only, and the CJ Office is left as is); every row: a Tenure on `hc.<court>.judges`. Start = appointment date to that High Court when the page gives one (exact), else the first-load date (approximate). Not listed any more: closed on the run date, approximate (the run guard applies). New people: review (`reviewNewIds`); closes wait while a row is unresolved (`keep()`).
- **D-3 DOB** only from the court's own page (Meghalaya), as a person update with `fieldProvenance.dateOfBirth` (the Source and URL); a different stored DOB goes to review. A "Date of Retirement" on the page is not stored: the view computes it (D-4) and a test checks the two agree on the fixture.
- **D-4 62-year rule:** `RETIREMENT_AGE` in `lib/data/derived.ts` gains `hc.<court>.chief-justice` and `hc.<court>.judges` at 62 (by prefix), and the note reads "62-year rule" for them (the 9.8 string names 65: make the age a parameter of the message).
- **D-5 Privacy:** name, role, dates only; fixtures trimmed (the biographies cut); add each court to `privacy-allowlist.test.ts`.
- **D-6 Coverage target (AC 2):** CJ Offices Tier A as in the catalogue; report the share of the 25 CJ Offices with a holder in the Dev Agent Record (`npm run report:tenures -w backend`); 98% needs the manual courts typed by the owner.

## Tasks / Subtasks

- [x] T1 `judges` engine + configs for the three pilots (Meghalaya, Delhi, Telangana) with fixtures and tests; registry; `DataSource` migration.
- [x] T2 DOB person updates with provenance (Meghalaya); 62-year rule in `derived.ts` and the view note.
- [x] T3 Manual-court import (roster JSON) for the 12 unreachable courts and Gujarat; docs.
- [x] T4 Find the judges pages of the reachable non-pilot courts; batch 2 configs.
- [x] T5 Rehearsal on a prod copy; deploy; first runs.

## Dev Notes

- Reuse `state-rosters.ts`: `cleanName` (add "Hon'ble Mr./Mrs. Justice", "Honourable the Chief Justice"), `withStored`, `keep()`, the manual JSON path. Do not fork the honorific regex.
- Delhi reads one profile per judge: `httpGet` keeps 1 req/s per host; ~45 s a run.

## Deploy (2026-12-20)

- Backup `~/backups/loktantra/loktantra-20261220-194257-pre-9-9.dump`. Rehearsal on a copy (`loktantra_rh`, dropped after): Meghalaya, Manipur, Andhra Pradesh, Uttarakhand, J&K and Ladakh ran live from the VM; after approving the new people, each Chief Justice and bench was sourced with the page's dates (AP: Lisa Gill judge from 2026-03-13, Chief Justice from 2026-04-25; J&K: Sanjeev Kumar's past Acting Chief Justice date not used as his start) and dates of birth with provenance.
- Deployed `3f0f27c`: migration `20261220170000_high_court_judges` (25 DataSources), health ok; 8 weekly schedules (Wed 05:45): Delhi, Meghalaya, Allahabad, Andhra Pradesh, J&K and Ladakh, Manipur, Rajasthan, Uttarakhand. Telangana and the 16 manual courts are import-only.
- First runs: every item held for review as designed (new people, `reviewNewIds`): Meghalaya 9, Delhi 96, Andhra Pradesh 59, J&K 27, Manipur 7, Uttarakhand 14, Allahabad 194 (406 in all). Rajasthan failed: its robots.txt timed out (it answered a redirect during the spike), which `httpGet` reads as "disallow all"; left on the weekly schedule.
- Owner next: approve the new judges in the Review Queue (the next weekly run, or `source-job.ts run judges-<court>`, then applies their Tenures); type the manual courts; save Telangana's list page and import it.

## Review Findings (2026-12-20, read-only reviewer on 1bded3d..47251af)

- [x] [High] A rejected person create dropped its row before the close guard, so a stored judge under another spelling could be closed while still listed. Fixed: `unresolved` is computed over every listed row (test).
- [x] [High] An old Chief Justice stayed open when the new one only resolved on a later run (the block was skipped once the new CJ's Tenure was in). Fixed: closes for every other open CJ Tenure whenever the CJ row resolves, ending on the new CJ's start (test).
- [x] [Med] `cjStart` could take an Acting Chief Justice date. Fixed: `(?<!Acting\s)Chief Justice` (test).
- [x] [Med] A typed bench's `appointedOn` became the CJ start. Fixed: `cjSince` for the Chief Justice date; without one the CJ Tenure start is approximate (test; docs).
- [x] [Med] The stored fingerprint embedded mapped persons' dates of birth. Fixed: only whether one is set.
- [ ] [Low, deferred] `born`/start prose is read from the whole profile page, not its biography block: no sidebar on the pilot profiles carries such sentences; scope it if a court's page does.
- [ ] [Low, by design] A judge who exists as a Person from another source is proposed as a new person: `reviewNewIds` puts every one in review (on 2026-12-20 the one name clash, Navin Chawla, was a namesake: the former CEC).
- [ ] [Low, by design] The `cj` walk-up can tag later rows on a layout change: `checkBench` fails the run loudly ("more than one Chief Justice").

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Debug Log References

### Completion Notes List

- T1: `adapters/judges.ts` engine; configs `adapters/judges/hc-<court>.json` for 3 scraped pilots and 13 manual courts. Two scrape modes: label/value tables (Meghalaya) and list + profile prose (Delhi, Telangana). A generic date parser takes every form seen (dd/mm/yyyy, dd.mm.yyyy, dd-mm-yyyy, "07th August 1969", "26th of August 2019", "April 30, 1967", "August 18th 1967"). Start date = the earliest "Judge ... <this court> ... <date>" in the profile (`courtRe`); a transfer-in date wins over an earlier appointment elsewhere. Fixtures trimmed to names and date phrases (no biographies, no family names).
- `judgeName` strips the bench titles in a loop, then calls `cleanName` from state-rosters (the honorific regex is not forked; the bench titles "Justice", "Acting", "Chief" stay out of the shared one).
- An Acting Chief Justice (Delhi, Telangana on 2026-12-20) is a judge only; the CJ Office is untouched (test).
- D-3 change: a different stored DOB is left alone, with no proposal (a review item every week for each such judge would be noise). An empty one is filled by a person update; the applier sets `fieldProvenance.dateOfBirth`.
- D-2 note: a close has no approximate flag (as in union-bodies); "no longer listed" closes on the run date.
- T2: `retirementAgeOf(catalogueKey)` in `derived.ts` (62 for `hc.<court>.chief-justice|judges`); `PersonTenure.retirementAge`; the message takes `{age}`. A test checks Meghalaya's own "Date of Retirement 16/04/2027" against the 62-year computation.
- T3: manual courts are import-only (`importTypes: ["json"]`), bench JSON `{ court, judges: [{ name, cj?, appointedOn?, dateOfBirth? }] }`; docs in `docs/etl-pipelines.md#judges`. Scraped courts also take a saved list page (html).
- T4 (2026-12-20, from the VM, 1 request/s, robots.txt first): scraped batch 2 = Andhra Pradesh (29 judges on the page, 27 with DOB), J&K and Ladakh (13), Manipur (3), Rajasthan (38), Uttarakhand (7, Acting CJ), Allahabad (97, CJ not in the list). Manual: Punjab & Haryana (robots.txt `Disallow: /`; one list page was fetched in the same batch before the robots answer was read, and discarded unread), Orissa (12 judges listed, likely partial), Tripura (CJ page only). All 25 courts now have a config. Engine gains: `cj` selector (a heading, caption or text in the row), the last cell as a table value, `data-target` modal profiles, "Date of Birth:" in prose, "Transferred ... <court>" as a start, `cjStart` for the CJ Tenure, a trailing "(Sr. Judge, Alld.)" stripped. Batch 2 fixtures are the courts' markup rebuilt with names and dates from the saved pages (sentences abridged, no biographies).
- Telangana made import-only (2026-12-20, owner "yes"; the robots policy is unchanged): no scheduled run, a saved list page is the import. Earlier note, kept for the record:
- **Was open, owner decision:** tshc.gov.in/robots.txt answers 400. `httpGet` treats any non-404/410 failure as "disallow all", so `judges-telangana` is refused (one `updater.fetch-refused` alert) until either the policy treats other 4xx as "no robots.txt" (RFC 9309 2.3.1.3 allows that; 401/403 stay refusals) or Telangana goes manual.
- Tests (after T4): backend 1582 passed, 27 skipped; earlier: backend 1571 passed, 27 skipped; backend and frontend typecheck clean; frontend coverage tests 13 passed.

### File List

- backend/src/lib/updater/adapters/judges.ts (new)
- backend/src/lib/updater/adapters/judges/hc-*.json (new, 25)
- backend/src/lib/updater/adapters/__fixtures__/judges/ (new, 17)
- backend/src/lib/updater/adapters/__tests__/judges.test.ts (new)
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts
- backend/src/lib/updater/__tests__/import.test.ts
- backend/src/routes/__tests__/admin-imports.test.ts
- backend/prisma/migrations/20261220170000_high_court_judges/migration.sql (new)
- backend/src/lib/data/derived.ts, person.ts, __tests__/derived.test.ts, __tests__/suppression.contract.test.ts
- backend/src/routes/__tests__/person-view.test.ts
- backend/src/lib/observability/scraper-run.ts, backend/src/routes/admin.ts, shared/src/types/observability.ts
- shared/src/types/views/person.ts
- frontend/messages/en.json, frontend/src/components/coverage/PersonTemplate.tsx, frontend/src/components/coverage/__tests__/person-template.test.tsx
- docs/etl-pipelines.md
