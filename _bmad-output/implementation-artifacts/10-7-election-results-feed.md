# Story 10.7: Election Results Feed

Status: review

## Story

As Neha,
I want results and new MLAs and MPs to appear as declared,
so that the record is current on results day.

Implements: CV-FR-6 (MLAs), CV-FR-5 (bye-elections); D34 `eci-results`; CV-UJ-5; M11. Acceptance criteria: `epics.md`, Story 10.7.

## Spike S2: is the ECI results site reachable?

Yes, on 2026-12-27, with the updater's own User-Agent. `robots.txt` is a 404 (no rules). The site showed the bye-elections of
October 2026: `/` points to `ResultAcByeOct2026/index.htm`, and each seat has `candidateswise-<State code><number>.htm`. The parser
was run on one real Assembly page and one real Lok Sabha page; their markup differs. Older rounds are gone (404), so a general
election's pages and a count in progress could not be seen.

## Decisions

- **D-1 Only declared seats are stored.** Votes in progress would be thousands of changes an hour and never a result.
- **D-2 `CandidateRecord.status`: `contested`, `withdrawn`, `rejected`, `nota`.** `personId` is empty for NOTA only (CHECK), with one NOTA
  row per seat and Election. `result` stays `won`, `lost` or empty. Every reader of candidacies and the `GroupCandidate` view take
  `contested` rows only.
- **D-3 `reviewNewPeople` on the adapter** holds a new person without a failed check, as 10.5 does for first imports. `reviewNewIds` adds
  a failed check, which rules out bulk approval. The group is the Constituency and year. A namesake still gets a failed check.
- **D-4 A sitting member is matched by seat and name**, and only if no other candidate of the seat has that name. Name and State alone are
  not enough: namesakes are common on ballots. Nothing else is matched automatically before 10.6.
- **D-5 ECI has no candidate id**, so the id system is the seat and the Election, and the value is the name. Two rows of one result are then
  always two people, and one person can stand again later.
- **D-6 The predecessor's Tenure closes together with the winner's new one**, not before the winner is an approved Person.
- **D-7 A changed winner is a human's decision.** The figures change on their own. The new term cannot be stored until the first winner's
  Tenure is undone: both carry the same `eci-term` id.
- **D-8 The result date is the page's "Last Updated" date when the seat was first seen as declared.** The site moves that date on for all
  pages, so a waiting term keeps its first one.
- **D-9 The schedule runs all year, `due()` decides.** Without a counting Election the job ends before a run is recorded, and the silent and
  stale feed alerts leave the adapter out.
- **D-10 `POST /api/admin/elections`** adds an Election. There was no way to put a new one on record, and the feed needs it. A bye-election
  sits on its seat (Story 10.1, D-9).
- **D-11 People known only as candidates are not `LISTED`** (public list, search index, photo import).
- **D-12 The applier and rules know nothing of the page** (`apply/candidate-record.ts`, `rules/candidate-record.ts`), for 10.8 to reuse.

## Not covered

- The place and Person pages (Story 10.11) list contested rows only. NOTA and withdrawn or rejected nominations are stored but not shown: a row
  without a person would read "not available" there.
- Two bye-elections in one seat in one year (Story 10.1, D-9).
- `sansad-ls` does not recognise a term this feed stored for a new MP: its own waits as `overlap` (docs/etl-pipelines.md).
- `termNo` is not set, because the page does not say which House it is.
- A person approved but whose result is not stored yet (until the next run) is still listed.
- An admin screen for Elections.
