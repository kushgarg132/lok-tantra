# Story 11.5: District Officers for Remaining States

Status: review

## Story

As Aman,
I want every State's Districts covered,
so that no District is missing.

Implements: CV-FR-7 (data). Acceptance criteria: `epics.md`, Story 11.5.

## What was built

- The other 33 States and UTs on the Story 11.4 engine: one entry each in `adapters/district-officers/sites.json` and one fixture each. All 36 adapters are weekly, on different evenings and hours, and `expansion`.
- No engine change, apart from one name fix: "Name -IPS" now loses the service.
- District Coverage per State needs nothing new: `GET /api/admin/coverage` already lists the DISTRICT layer by State.

## Measured

One run on 2026-12-27 against the real sites, on a throwaway Postgres. The District rows were synthetic: names from the national directory (igod.gov.in), codes made up. New people with no failed check were approved and the feed run again. LGD may spell a District differently, so live can fill fewer until an alias is added.

| State or UT | Districts | Offices | Filled | Collector | Police | Judge |
|---|---|---|---|---|---|---|
| Andaman & Nicobar | 3 | 9 | 2 | 1 | 0 | 1 |
| Andhra Pradesh | 28 | 84 | 34 | 14 | 9 | 11 |
| Arunachal Pradesh | 27 | 81 | 34 | 19 | 14 | 1 |
| Assam | 35 | 105 | 34 | 0 | 0 | 34 |
| Bihar | 38 | 114 | 106 | 37 | 34 | 35 |
| Chandigarh | 1 | 3 | 1 | 0 | 0 | 1 |
| Chhattisgarh | 33 | 99 | 63 | 28 | 17 | 18 |
| Dadra & Nagar Haveli and Daman & Diu | 3 | 9 | 5 | 2 | 1 | 2 |
| Delhi | 13 | 39 | 17 | 10 | 0 | 7 |
| Goa | 3 | 9 | 3 | 3 | 0 | 0 |
| Gujarat | 34 | 102 | 64 | 30 | 3 | 31 |
| Haryana | 23 | 69 | 50 | 21 | 7 | 22 |
| Himachal Pradesh | 12 | 36 | 31 | 12 | 9 | 10 |
| Jammu & Kashmir | 20 | 60 | 43 | 18 | 7 | 18 |
| Jharkhand | 24 | 72 | 60 | 23 | 16 | 21 |
| Karnataka | 31 | 93 | 78 | 30 | 19 | 29 |
| Kerala | 14 | 42 | 26 | 13 | 0 | 13 |
| Ladakh | 8 | 24 | 4 | 2 | 0 | 2 |
| Lakshadweep | 1 | 3 | 1 | 0 | 0 | 1 |
| Madhya Pradesh | 55 | 165 | 132 | 54 | 34 | 44 |
| Maharashtra | 36 | 108 | 72 | 31 | 9 | 32 |
| Manipur | 16 | 48 | 30 | 16 | 7 | 7 |
| Meghalaya | 12 | 36 | 20 | 11 | 4 | 5 |
| Mizoram | 11 | 33 | 10 | 4 | 2 | 4 |
| Nagaland | 17 | 51 | 32 | 16 | 8 | 8 |
| Odisha | 30 | 90 | 84 | 30 | 30 | 24 |
| Puducherry | 2 | 6 | 2 | 1 | 0 | 1 |
| Punjab | 23 | 69 | 45 | 22 | 2 | 21 |
| Rajasthan | 41 | 123 | 39 | 0 | 0 | 39 |
| Sikkim | 6 | 18 | 6 | 2 | 1 | 3 |
| Tamil Nadu | 38 | 114 | 99 | 36 | 26 | 37 |
| Telangana | 33 | 99 | 64 | 20 | 13 | 31 |
| Tripura | 8 | 24 | 13 | 8 | 3 | 2 |
| Uttar Pradesh | 75 | 225 | 183 | 71 | 44 | 68 |
| Uttarakhand | 13 | 39 | 31 | 11 | 7 | 13 |
| West Bengal | 23 | 69 | 39 | 21 | 0 | 18 |
| **All** | 790 | 2370 | 1557 | 617 | 326 | 614 |

## Unreadable, or read only in part

Typed JSON import is the only path for these:

- **Assam, Collector and police**: the 18 `.gov.in` District hosts found did not answer (timeout or refused connection). Only courts are configured.
- **Rajasthan, Collector and police**: all 37 `rajasthan.gov.in` District hosts tried time out. Only courts are configured.
- **Chandigarh, Collector and police**: the administration's certificate cannot be verified. It is not bypassed.
- **Head of police in Delhi, Goa, Kerala, Puducherry, West Bengal, Andaman & Nicobar, Ladakh and Lakshadweep**: the pages that answered name none in a form the engine takes.
- **Judge in Goa**: no court host is configured.

Read in part. The hosts stay configured, so they return when the fault is fixed:

- Andhra Pradesh (13 of 28 sites) and Telangana (13 of 33): certificate expired or connection timeout.
- Mizoram (5 of 9 sites): timeout.
- A few hosts in Chhattisgarh, Dadra & Nagar Haveli and Daman & Diu, Gujarat, Haryana, Himachal Pradesh, Maharashtra, Odisha, Punjab, Rajasthan and Sikkim: certificate fault, timeout or connection reset.

No host answered 401, 403 or 451, and no `robots.txt` disallowed a page. A `robots.txt` that cannot be fetched or answers 500 counts as disallow.

## Decisions

- **D-1 Districts with no host that resolved are not configured.** Their Offices show "not available" until an import.
- **D-2 Assam's site hosts were removed** after all 18 failed to answer. Their names are in the national directory, so they can be put back.
- **D-3 Court hosts named after the headquarters town** (Narnaul, Mandleshwar, Bettiah and so on) were kept after the page title was read.
- **D-4 Same name in two places stays in review** (`possible_duplicate`): usually one judge on two courts' sites, or two people. A human decides.

## Not covered

- The names were not checked one by one against an official order. Each State's group needs the spot-check before approval.
- Live has no District rows until the LGD file is imported; until then these feeds do nothing and request nothing.
- Fixtures are cut down from real pages (names and titles only), one District per State. Other Districts' layouts are covered only by the measured run.
