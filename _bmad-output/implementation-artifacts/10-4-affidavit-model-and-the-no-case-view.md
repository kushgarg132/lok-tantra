# Story 10.4: Affidavit Model and the No-Case View

Status: review

## Story

As Neha,
I want each affidavit kept per election,
so that I can compare filings over time.

Implements: CV-FR-10 (model); D12, P6; C2. Acceptance criteria: `epics.md`, Story 10.4.

## Decisions

- **D-1 One `Affidavit` per `CandidateRecord`.** The election and its year come from the candidacy, so an older affidavit can no longer
  replace a newer one, and the `affidavit_older` rule is gone.
- **D-2 Nothing was moved or exported.** On 2026-12-27 the live `Person.assets` and `Person.criminalCases` held 0 values, so there is
  no CSV. The migration stops if it finds a value; `ROLLBACK.md` has the export command.
- **D-3 The updater writes an `affidavit` entity** whose id is the `CandidateRecord` id (`lib/updater/apply/affidavit.ts`,
  `rules/affidavit.ts`). The person applier no longer accepts either field. MyNeta stays locked.
- **D-4 Readers show the latest visible affidavit.** A hidden candidacy, seat or affidavit falls back to the one before, with its own year; a
  hidden figure reads "not available".
- **D-5 Group tables read the view `GroupCandidate`**, which has no column about cases. A P6 test checks the view's SQL, the sort keys, the
  rows, the CSV and the funding page's table, and that only `lib/data/affidavit.ts` reads declared cases.
- **D-6 `/funding` no longer lists or labels illustrative MPs by declared cases** (P6). The House totals stay. The page still uses
  illustrative asset figures: there is no real affidavit to read until 10.10.
- **D-7 The representative panel shows the declared count with its year and no colour.** Red and green were a judgement.

## Not covered

- No affidavit is stored yet: the feed is 10.10, the page sections and the `AffidavitCases` component are 10.11.
- Review of every first import per election is 10.5.
- `totalLiabilities`, `education`, `AffidavitCase.sections` and `status` have columns (D12); nothing fills them before 10.10.
