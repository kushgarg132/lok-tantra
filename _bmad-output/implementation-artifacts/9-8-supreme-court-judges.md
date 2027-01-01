# Story 9.8: Supreme Court Judges

Status: review

## Story

As Priya,
I want the Supreme Court bench and the CJI with tenures,
so that I can show who sits on the court.

Implements: CV-FR-4 (SC, CJI); D34 `judges`; V7.

## Acceptance Criteria

1. Adapter `judges` (weekly) reads sci.gov.in for SC judges; the CJI is also kept by `wikidata-offices` every 6 h for the 48 h target.
2. DOB is stored only from official profiles, with provenance; retirement dates come from `lib/data/derived.ts` and show as "computed from date of birth, 65-year rule".
3. Regression fixture: the CJI (empty on 2026-12-16) has a sourced holder.

## State on 2026-12-20 (prod, read-only)

- `union.chief-justice` (single holder): open Tenure Surya Kant from 2025-11-24, sourced by `wikidata-offices` (Q3243690); 52 Tenures in all. AC 3 already holds in prod; the regression fixture still has to pin it.
- `union.supreme-court-judge` (multi-holder): no Tenures. No Wikidata mapping.
- `backend/src/lib/data/derived.ts` does not exist yet (AC 2 names it).
- `Person.dateOfBirth` provenance already exists: `Person.fieldProvenance.dateOfBirth` (Source id, dates), and the Person view shows a DOB only when that Source resolves (`lib/data/person.ts`). D-3 uses it.

## Spike S8 (2026-12-20)

| Source | Result |
|---|---|
| `www.sci.gov.in` | 403 to the VM for `robots.txt` and `/chief-justice-judges/` (as for `sci-judgments`, Story 5.11). |
| `doj.gov.in` (Department of Justice lists of judges) | 403 to the VM for `robots.txt` and every page tried. |
| Wikidata `Q9982713` "judge of the Supreme Court of India" | 88 holders, all but one closed; the one open statement (Debapriya Mohapatra, born 1937) has no start. No sitting bench: not usable. |

Reading sci.gov.in from another network to learn its layout was not done: the site refuses this server, and going around that refusal is not allowed (auto mode blocked it, 2026-12-20). The page layout is therefore unknown.

**Re-checked 2027-01-01:** `sci.gov.in`, `pib.gov.in` and `legislative.gov.in` still refuse the VM. News On AIR (`www.newsonair.gov.in`, robots.txt allows all) reports oaths, but searches found none for the appointments before about 2024, so a bench entered from it would be partial while Coverage counts the Office as covered: not done. The Court has had 38 posts since May 2026 (34 before) and has been full since 22 December 2026. T0 (the saved page) still blocks.

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 Import-only `judges` (AC 1 deviation, as `sci-judgments`).** No scheduled fetch while sci.gov.in refuses the VM. The owner saves `https://www.sci.gov.in/chief-justice-judges/` in a browser and uploads it at `/admin/imports` (adapter `judges`, html). The parser is written against that saved page; **no parser is written before a real saved page exists** (save one into `backend/src/lib/updater/adapters/__fixtures__/judges/`). If the page carries no dates, the fallback is a typed roster JSON (`{ judges: [{ name, appointedOn, dateOfBirth?, profileUrl? }] }`) as the manual State rosters (9.6).
- **D-2 Proposals.** One Tenure per judge on `union.supreme-court-judge` (multi-holder), start = date of appointment to the Supreme Court (exact when the page gives it). A judge no longer listed is closed on the run date (approximate, run guard applies). New people go to review (`reviewNewIds`), one id system `sci-judge`. The CJI row also gets a `union.supreme-court-judge` Tenure; the CJI Office stays with `wikidata-offices` (AC 1), a different name there fails the run as in 9.5.
- **D-3 DOB with provenance (AC 2).** Only from the official profile (page or a cited profile URL). Stored on `Person.dateOfBirth` through a person update whose proposal carries the `sourceUrl`; the applied change log is the provenance. Never overwrite a different stored DOB: that goes to review.
- **D-4 `lib/data/derived.ts`.** `retirementDate(dob)`: the day before the 65th birthday (Article 124(2): "until he attains the age of sixty-five years"); returns `null` without a DOB. The Person/Office view shows it with the note "computed from date of birth, 65-year rule". Pure function, unit-tested (leap-day birthday).
- **D-5 Regression (AC 3).** A fixture test pins the CJI: a sourced open Tenure on `union.chief-justice` survives a `judges` import.

## Tasks / Subtasks

- [x] T0 Owner: save the sci.gov.in judges page (and one judge profile, if the list has none of the dates) and put the files on the VM (blocking).
- [x] T1 `judges` adapter (import-only), parser from the saved page, fixtures, tests; registry; `DataSource` migration.
- [x] T2 DOB person updates with provenance (D-3).
- [x] T3 `lib/data/derived.ts` + view field and note (D-4).
- [x] T4 CJI regression test (D-5); docs (`docs/etl-pipelines.md`).
- [ ] T5 Rehearsal on a prod copy; deploy; first import.

## Dev Notes

- Reuse: `state-rosters.ts` (`cleanName`, roster pattern for adds and closes, `withStored` fingerprint), `sci-judgments` (import-only HTML from a browser save), `union-bodies` (per-source id system).
- `REVIEW_QUEUE_PAUSE_AT` does not apply to imports.

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- T3 (done 2026-12-20, before the sample page): `lib/data/derived.ts` (`RETIREMENT_AGE`, `retirementDate` = day before the Nth birthday; 29 February rolls to 1 March); `PersonTenure.retiresOn` set for open `union.chief-justice` / `union.supreme-court-judge` terms only when the date of birth is shown (its Source resolves); the Person page prints "Retires on {date} (computed from date of birth, 65-year rule)" (`person.retiresOn`). Tests: `derived.test.ts`, `person-view.test.ts`; contract test classifies the two exports. Backend 1540 passed; both typechecks clean; frontend coverage tests 13 passed.

- T0-T2, T4 (2027-01-01): the owner saved the page (`.mht`; its HTML part is what is imported). It lists the Chief Justice and 37 judges with DoB and DoA; the two newest (Ashwani Kumar Mishra, K. M. Nataraj) have neither. Every DoR on the page equals the computed 65-year date.
- Deviation from D-1/D-2: no separate adapter. The High Court engine (9.9) takes the court as one more config, `judges-supreme-court`, with `offices`, `system`, `dobRe` and `startRe`. The Chief Justice Office is compared, never written.
- Deviation from D-3: a different stored date of birth is left alone, as for the High Courts, instead of going to review.

### File List

- backend/src/lib/updater/adapters/judges.ts, backend/src/lib/updater/adapters/judges/supreme-court.json (new)
- backend/src/lib/updater/adapters/__fixtures__/judges/supreme-court-2027-01-01.html (new), adapters/__tests__/judges.test.ts, adapters/__tests__/privacy-allowlist.test.ts
- backend/prisma/migrations/20270101210000_supreme_court_judges_source/migration.sql (new), docs/etl-pipelines.md

- backend/src/lib/data/derived.ts (new), backend/src/lib/data/__tests__/derived.test.ts (new)
- backend/src/lib/data/person.ts, backend/src/routes/__tests__/person-view.test.ts, backend/src/lib/data/__tests__/suppression.contract.test.ts
- shared/src/types/views/person.ts
- frontend/src/components/coverage/PersonTemplate.tsx, frontend/messages/en.json, frontend/src/components/coverage/__tests__/person-template.test.tsx
