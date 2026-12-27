# Story 10.8: Lok Sabha Results History

Status: in-progress (code done; the loads of the acceptance criteria are not)

## Story

As Priya, I want every Lok Sabha election's results, so that history has votes, not just winners. Acceptance criteria: `epics.md`, Story 10.8.

## State of the acceptance criteria

| AC | State |
|---|---|
| 1 parser, xlsx and PDF | Done. Formats seen: the 2023-2026 layouts only. Fixtures are written by hand (`adapters/__tests__/eci-report.ts`). |
| 2 all Lok Sabhas loaded | **Not done.** Only the 2024 report was obtained. 1951 to 2019 must be downloaded or typed. Nothing is loaded on live. |
| 3 sample and duplicate rate | Sample: 30 random Lok Sabha 2024 rows (AP, UP, Lakshadweep, throwaway database) found in the report's text, 30 of 30. **Duplicate rate not measured**: it needs the reviewed load on live (`GET /api/admin/coverage`, before and after). |
| 4 closed Tenures, name + House as key | Done, tested on synthetic data. |
| 5 former constituencies, `historyFrom` | Done, tested on synthetic data. Needs a second upload (`:r2`). |

## Decisions

- **D-1** The key states what the report does not: the Election, and for a Lok Sabha one State per upload.
- **D-2** Dates of a House come from `houses.json` (Wikidata, Lok Sabhas 1-17); a winner's start is marked approximate.
- **D-3** The current House gets no Tenures here: `sansad-ls` keeps them.
- **D-4** A seat with the name of one on record is that seat, also across the 2008 delimitation. Former seats have codes `PC-<State>-X-<NAME>`.
- **D-5** Report figures replace `eci-results` rows; that feed leaves them.
- **D-6** `LISTED` is unchanged: a former member is listed and searchable once they have a Tenure.
- **D-7** A former member who waits in the queue is matched by exact name and House (winners only); a close name holds the new person.

## Not covered

- Bye-elections within a term: a closed Tenure runs to the end of the House.
- Losing candidates of past Lok Sabhas are matched by name only, so former members among them wait as namesakes or new people.
- Review volume is large: every candidate is a person to review (three States of 2024 alone proposed about 1,300).
- Old `.xls` files are not read; use the PDF.

## To download (ECI "Statistical Reports", report "Constituency Wise Detailed Result")

Lok Sabha 1951, 1957, 1962, 1967, 1971, 1977, 1980, 1984 (and the 1985 polls), 1989, 1991 (and the 1992 polls), 1996, 1998, 1999, 2004, 2009, 2014, 2019.

## Dev notes

- Code: `lib/updater/adapters/eci-stats.ts` (and `eci-stats/`), `apply/constituency.ts`, `rules/constituency.ts`; small changes in `eci-results.ts` (shared with this adapter), `rules/person.ts`, `rules/tenure.ts`, `match.ts`. `pdf-worker.ts` is split out of `sci-judgments.ts`. No migration.
- How to load: `docs/etl-pipelines.md#eci-stats`.
