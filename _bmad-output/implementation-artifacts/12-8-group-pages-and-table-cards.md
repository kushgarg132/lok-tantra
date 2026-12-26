# Story 12.8: Group Pages and Table Cards

Status: review

## Story

As Ravi,
I want a cabinet or assembly as a sortable table,
so that I can compare on public-record facts.

Implements: CV-FR-15, CV-NFR-4; UX-DR29; P6; CV-UJ-3. Acceptance criteria: `epics.md`, Story 12.8.

## Decisions

- **D-1 Kinds.** `council/IN` or `council/IN-BR`; `offices/chief-minister` (also governor, speaker, chief-secretary, police-head, chief-justice); `mps/lok-sabha`, `mps/rajya-sabha` or `mps/IN-BR`; `party/<name>`. An assembly's members come with Epic 10.
- **D-2 Order.** A council is in order of rank, then by name; an Office of every State by State; MPs by name. The page says which. A sort is `key` or `-key`; a row without the value is last both ways. "Time in office" counts from the start of the current term.
- **D-3 Gaps are rows.** A seat or Office nobody is on record for stays in the table as "not available", or vacant with an open Vacancy row. A council has no fixed size, so what is missing is named, not counted.
- **D-4 No declared cases (P6).** `criminalCases` is not read, and tests check the rows, the query, the columns and the sort keys.
- **D-5 Assets and attendance** are columns and sort keys as soon as one row has a value. None is stored yet, so the page says "not available yet".
- **D-6 Ask.** The `table` block holds the first 10 rows and a link. Only a phrase that is a group and nothing else matches: "How do MPs vote?" stays a civics question. A phrase several parties match ("Congress") is asked about.
- **D-7 Party** is the name on the term, folded, so two spellings that differ in case or punctuation are one party. "J&K National Conference" and "Jammu and Kashmir National Conference" are still two.
- `currentHolders` in `lib/data/office.ts` now serves the place page and the groups.

## Open

- A card's refs are its 10 rows, so a change further down the list reaches a shared card within a day, not at once.
- The table shows today; the page has no `?on=` (Ask answers for a past date).

## Dev Agent Record

- Checked on a restored copy of the live DB (2026-12-26): Union council 67, Chief Ministers 31 of 31, Lok Sabha 539 of 543, Rajya Sabha 244 of 245. Chromium at 390, 768 and 1280: no overflow, no serious axe finding.
