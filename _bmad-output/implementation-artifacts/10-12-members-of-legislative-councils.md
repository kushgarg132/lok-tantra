# Story 10.12: Members of Legislative Councils

Status: review

## Story

As Aman,
I want MLCs listed for States with a Council,
so that the legislature is complete.

Implements: CV-FR-6 (MLCs); M1. Acceptance criteria: `epics.md`, Story 10.12.

## Sources

**Strength and split** (`backend/prisma/data/eci/council-seats.json`, read 2026-12-27):

| State | Seats | Local bodies | Graduates | Teachers | Assembly | Nominated | Source |
|---|---|---|---|---|---|---|---|
| Bihar | 75 | 24 | 6 | 6 | 27 | 12 | Representation of the People Act 1950, Third Schedule (copy of the CEO, Telangana) |
| Karnataka | 75 | 25 | 7 | 7 | 25 | 11 | same |
| Maharashtra | 78 | 22 | 7 | 7 | 30 | 12 | same |
| Uttar Pradesh | 100 | 36 | 8 | 8 | 38 | 10 | same; the CEO Delhi copy misprints the total as 101 |
| Andhra Pradesh | 58 | 20 | 5 | 5 | 20 | 8 | Andhra Pradesh Reorganisation (Amendment) Bill 2015, as introduced |
| Telangana | 40 | not read | | | | | same Bill (total only) |

**Members** (`docs/etl-pipelines.md#council-members`): the Councils' own lists on NeVA, read on 2026-12-27 with this adapter: Andhra Pradesh 58 (8 nominated), Bihar 75 (12 nominated), Uttar Pradesh 99 (9 nominated). The Uttar Pradesh list was checked against All India Radio's report of the October 2026 election: all 11 winners are in it (<https://newsonair.gov.in/bjp-wins-6-seats-samajwadi-party-secures-5-in-up-mlc-elections/>).

## Decisions

- **D-1 Seats are numbered slots** under the State, as for the Rajya Sabha. The split into electorates is in the file and its test, not on the Positions: no criterion needs it, and no list says which slot a member holds.
- **D-2 The seed also creates the Institution** `state-legislative-council`. It is not in the Office catalogue, which holds no seats.
- **D-3 `httpGet` can keep cookies** for one host during one fetch. NeVA answers its member list only inside a session. robots.txt is absent there (404), so reading is allowed.
- **D-4 Members are known by their NeVA number**, because Bihar has two members of one name.
- **D-5 Dates are approximate**: the lists give none.
- **D-6 One data-only migration**, `20261227150000_council_seats`: six `DataSource` rows, so a page names the Council as publisher. No schema change.

## Not covered

- Karnataka, Maharashtra and Telangana have no members until someone uploads a list (75, 78 and 40 seats). Their Coverage is 0% and the 98% of the criteria is not met there.
- Coverage reaches Andhra Pradesh 100%, Bihar 100%, Uttar Pradesh 99% only after a reviewer approves the 232 new people.
- `/place/IN-xx` does not list Council seats, and there is no MLC group page.
- The lists are as good as the Councils keep them. Members whose resignation was accepted recently may still be listed.
