# Story 8.12: Lok Sabha History

Status: backlog (source decision needed, see below)

## Story

As Priya, I want every Lok Sabha since the 1st on record, so that I can show how Parliament changed.

## Acceptance Criteria

1. `sansad-ls` also loads former members (1st–17th Lok Sabha) as closed Tenures.
2. Constituencies that no longer exist (pre-2008 delimitation) become closed PC Jurisdictions and seat Positions with `validTo`.
3. Each PC seat Position's `historyFrom` is the earliest Lok Sabha loaded for it; a duplicate-Person query stays at zero.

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

## Decision needed

- **A. Split (recommended).** 8.12 loads the people and which Lok Sabhas each sat in, without seat or party. Story 10.8 adds seat and party from the ECI reports, and takes over AC 2 and AC 3. Nothing wrong is published. Needs a place to store a term without a seat.
- **B. ECI first.** Kush downloads the reports of the 17 general elections; 8.12 parses them for the winners. Meets all three criteria, but brings forward most of Story 10.8, including old PDF formats.
- **C. Partial.** Load only the 4,882 terms whose seat is the member's latest, after a check against Wikidata. Half the history is missing, and some seats are still wrong.

## Change Log

- 2026-12-17: Sources checked; story waits for a decision.
