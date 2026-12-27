# Story 10.11: Find Your MLA and See Affidavits

Status: review

## Story

As Neha,
I want my MLA, the candidates, their results and affidavits,
so that I know who I am voting for.

Implements: CV-FR-9 (results), CV-FR-10 (display), CV-FR-3 (AC picker); UX-DR30; CV-UJ-2. Acceptance criteria: `epics.md`, Story 10.11.

## Decisions

- **D-1 `/me` has one State step and two choices after it**, Lok Sabha and Assembly constituency, each with its own button. An Assembly
  option carries its seat number, because two seats of one State can share a name (Kalol, nos. 38 and 127).
- **D-2 `/place/AC-…` lists the candidates of the latest election on the date shown**, by votes, then by name. A past date shows the election before.
  No election has a start date yet, so the year decides: a past date also shows an election held later that year.
- **D-3 One Source line for the table** when every row has the same Source and dates, else one per row.
- **D-4 Declared cases are read in `lib/data/affidavit.ts` (`affidavitView`) and listed by `AffidavitCases`.** Filing order, no colour, no
  word on how grave a case is. The fixed line is `copy.affidavitCase`.
- **D-5 Four states read differently:** no affidavit on record, a count that is not known, 0 declared, and n declared. When a case is hidden the
  declared count stays, and the page says for how many of them details are available.
- **D-6 Cases need a filing link.** Without a visible count or filing address the page and Ask both say "not available".
- **D-7 `result` is text in the view.** Only `won` and `lost` are translated; any other value is shown as stored. A row without a person is kept
  and its name reads "not available", so Story 10.7 can add NOTA, withdrawn and rejected nominations.
- **D-8 The Power Explorer panel's case lines carry the fixed line too**, and its results no longer read an unknown value as "Lost".

## Not covered

- Live has no candidacy and no affidavit: the pages show their empty states until 10.7 to 10.10 load data. Checked on synthetic rows only.
- Candidates are shown for Assembly Constituencies, not on Lok Sabha constituency pages.
- Ask does not answer "Who is my MLA?" yet; it links to `/me`.
- The PIN helper gives Lok Sabha constituencies only.
- P6 says only `AffidavitCases` lists cases; the Power Explorer panel (Story 2.4) still lists them itself, and is not behind `COVERAGE_PUBLIC`.
