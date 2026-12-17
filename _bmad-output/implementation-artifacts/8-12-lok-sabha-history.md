# Story 8.12: Lok Sabha History

Status: done

## Story

As Priya, I want every Lok Sabha since the 1st on record, so that I can show how Parliament changed.

## Acceptance Criteria

Changed 2026-12-17 (option A below); the original criteria about Tenures, closed Constituencies and `historyFrom` moved to Story 10.8.

1. Adapter `sansad-ls-history` loads the members of the 1st–17th Lok Sabha as Persons with the numbers of the Lok Sabhas they sat in (`Person.lokSabhaTerms`), without seat or party.
2. No wrong seat, party or date is stored or shown; former members without an Office stay out of the representatives list.
3. No Person has two sansad.in ids; namesakes wait for review.

## Tasks

- [x] Column `Person.lokSabhaTerms`, its rule and field provenance, Source row (additive migration)
- [x] Adapter with review groups, waiting for the current members
- [x] Matcher: a name match never takes a person with another id in the same system
- [x] Former members left out of the representatives list, search index and photo import
- [x] Rehearsal on a copy of the live data, docs, plan changes

## Source facts (checked 2026-12-17)

`https://sansad.in/api_ls/member?loksabha=<n>` returns a complete roster for each of the 1st to 17th Lok Sabha: 5,144 people, 9,442 terms.

**The roster does not say where a member sat in that House.** Every row of one member has the same seat and party, taken from the latest term. All 2,162 members who appear in more than one of these Houses show this. Example: Atal Bihari Vajpayee is listed under Lucknow in the 2nd, 5th and 10th Lok Sabha alike. Loading the rows as they are would publish wrong seats and parties for earlier terms.

| Lok Sabha | Terms | Seat can be right (the member's latest term) |
|---|---|---|
| 1st–5th | 2,725 | 1,454 (53%) |
| 6th–10th | 2,780 | 1,387 (50%) |
| 11th–14th | 2,248 | 1,040 (46%) |
| 15th–17th | 1,689 | 1,001 (59%) |
| Total | 9,442 | 4,882 (52%) |

- Even the latest seat is not always right: Indira Gandhi is listed under Rajampet for the 7th Lok Sabha.
- 105 rows of the 1st to 12th have no seat. Birth dates are nearly absent in the 1st and still missing for 201 of 545 members in the 12th.
- `positionHeld` gives an election year per House for some members, never a seat. It is empty for several older members.

Other sources:

| Source | Finding |
|---|---|
| ECI statistical reports | Official reports per election, with every winner's seat and party. `old.eci.gov.in/robots.txt` disallows all automated access, so a person has to download the files. They are the input of Story 10.8 (manual import) |
| Wikidata (CC0) | Seat and party for most members of the 13th and 15th to 17th; 55% or less of the 11th and 12th; under 20% of most others. Few references before the 16th |
| Wikipedia lists | All 17 exist (CC BY-SA). The 2nd is marked "disputed" and has 3 references |
| TCPD Lok Dhaba | Excluded by the PRD unless permission is given; its site refused the connection |

## Decision

Kush answered "continue" on 2026-12-17 to the question that recommended A; A was taken. Changing to B later loses nothing.

- **A. Split (recommended).** 8.12 loads the people and which Lok Sabhas each sat in, without seat or party. Story 10.8 adds seat and party from the ECI reports, and takes over AC 2 and AC 3. Nothing wrong is published. Needs a place to store a term without a seat.
- **B. ECI first.** Kush downloads the reports of the 17 general elections; 8.12 parses them for the winners. Meets all three criteria, but brings forward most of Story 10.8, including old PDF formats.
- **C. Partial.** Load only the 4,882 terms whose seat is the member's latest, after a check against Wikidata. Half the history is missing, and some seats are still wrong.

## Dev Agent Record

- **A column, not Tenures without a seat.** A general "Member of Lok Sabha" Position would have shown about 9,400 undated holders on profile pages, in Coverage and in the graph. The list of Houses is a fact about the person, and Parliament's own list (`lsExpr`) equals the 18 rosters for all 5,427 people.
- **Rehearsal** (copy of the live data, 8.11 approved first): 5,414 changes, run held, 94 for single review. The largest group (1,762 people) took 11 s to approve and 40 s to undo. Afterwards 5,320 people had their Houses, 524 to 557 per House; the rest were the 94 and the 13 of 8.11. A second run proposed nothing new.
- **Found by the rehearsal and fixed:** two members named Surendra Prasad Yadav were merged into one person. The same gap existed for every adapter that matches by name.
- The import of 5,414 changes takes about 20 s in the worker, with one block of 6 s.
- **For Story 10.6:** 23 groups of one name, one State and no common House in the rosters. Some are one man with two ids at the Source (for example Shree Narayan Das, Darbhanga).
- Known limit: a current member who waits as a possible duplicate in 8.11 gets `lokSabhaTerms` in the first weekly run after the decision.

### Review Findings (2026-12-17)

- [x] High: a former office holder known only by a Tenure dropped out of the public list. `LISTED` now also accepts anyone with a Tenure.
- [x] High: an empty answer for one House erased that House from everyone. `fetch()` stops under 400 members.
- [x] Medium: one person could get two Parliament ids when two proposals waited in different runs. The applier refuses the second.
- [x] Medium: an undone name match was applied again. Its undo now removes the id it saved. Changes applied before this fix keep the id.
- [x] Low: of two ids matching one person in a run, only the second was flagged. Both are now.
- [x] Found while building 8.13: a match by name and State only is now a possible duplicate for a human, not an update.
- [x] Low: test gaps closed (list filter on Postgres, indexer and photo import, terms rule, birth date, groups, record counts, 10% gate, seat threshold).
- [x] Decision for 10.8 (House number as a matching key) and the display in 8.14 written into the epics.

### File List

New: `backend/prisma/migrations/20261217170000_person_lok_sabha_terms/migration.sql`, `backend/src/lib/updater/adapters/sansad-ls-history.ts`, `backend/src/lib/updater/adapters/__tests__/sansad-ls-history.test.ts`

Modified: `backend/prisma/schema.prisma`, `backend/src/lib/updater/{match,run}.ts`, `backend/src/lib/updater/{apply,rules}/person.ts`, `backend/src/lib/updater/adapters/{index,sansad-ls}.ts`, `backend/src/lib/data/representatives.ts`, `backend/src/lib/search/indexers/representatives.indexer.ts`, `backend/src/lib/media/ingestion.ts`, `shared/src/types/provenance.ts`, `docs/etl-pipelines.md`, `_bmad-output/planning-artifacts/epics.md`, tests

## Change Log

- 2026-12-17: Sources checked.
- 2026-12-17: Option A implemented; status review.
- 2026-12-17: Review findings fixed; status done.
