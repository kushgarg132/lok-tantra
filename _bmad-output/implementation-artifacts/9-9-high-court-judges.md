# Story 9.9: High Court Judges

Status: ready-for-dev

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

- [ ] T1 `judges` engine + configs for the three pilots (Meghalaya, Delhi, Telangana) with fixtures and tests; registry; `DataSource` migration.
- [ ] T2 DOB person updates with provenance (Meghalaya); 62-year rule in `derived.ts` and the view note.
- [ ] T3 Manual-court import (roster JSON) for the 12 unreachable courts and Gujarat; docs.
- [ ] T4 Find the judges pages of the reachable non-pilot courts; batch 2 configs.
- [ ] T5 Rehearsal on a prod copy; deploy; first runs.

## Dev Notes

- Reuse `state-rosters.ts`: `cleanName` (add "Hon'ble Mr./Mrs. Justice", "Honourable the Chief Justice"), `withStored`, `keep()`, the manual JSON path. Do not fork the honorific regex.
- Delhi reads one profile per judge: `httpGet` keeps 1 req/s per host; ~45 s a run.

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

### File List
