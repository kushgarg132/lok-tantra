# Story 10.9: Assembly Results History

Status: in-progress (code done; the loads of the acceptance criteria are not)

## Story

As Priya, I want Assembly results and MLAs since 2004, so that Time Travel works for assemblies. Acceptance criteria: `epics.md`, Story 10.9.

## State of the acceptance criteria

| AC | State |
|---|---|
| 1 loads through `eci-stats` | Adapter done. 20 latest reports (2023-2026) parse and run on a throwaway database. Nothing is loaded on live. |
| 2 sample, duplicate rate, Tenures, `historyFrom` | Sample: 30 random rows of those loads against the workbooks, 30 of 30. Duplicate rate not measured (needs the reviewed load on live). |
| 3 MLA Coverage >= 98% | Not measured: needs the loads and the review. |

## Batches

A State is done when every Assembly general election from 2004 is loaded, reviewed, sampled and the duplicate rate checked. "Latest in hand" means only the newest report was obtained.

Batch 1, latest in hand:
- [ ] Andhra Pradesh (2024)
- [ ] Arunachal Pradesh (2024)
- [ ] Assam (2026)
- [ ] Bihar (2025)
- [ ] Chhattisgarh (2023)
- [ ] Delhi (2025)
- [ ] Haryana (2024)
- [ ] Jharkhand (2024)

Batch 2, latest in hand:
- [ ] Jammu and Kashmir (2024)
- [ ] Kerala (2026)
- [ ] Madhya Pradesh (2023)
- [ ] Maharashtra (2024)
- [ ] Mizoram (2023)
- [ ] Odisha (2024)
- [ ] Puducherry (2026)
- [ ] Rajasthan (2023)

Batch 3, latest in hand:
- [ ] Sikkim (2024)
- [ ] Tamil Nadu (2026)
- [ ] Telangana (2023)
- [ ] West Bengal (2026, the report "Including AC 144")

Batch 4, **nothing in hand**:
- [ ] Goa
- [ ] Gujarat
- [ ] Himachal Pradesh
- [ ] Karnataka
- [ ] Manipur
- [ ] Meghalaya
- [ ] Nagaland
- [ ] Punjab

Batch 5, **nothing in hand**:
- [ ] Tripura
- [ ] Uttar Pradesh
- [ ] Uttarakhand

For every State, the earlier elections since 2004 are also still to download.

## Decisions

- **D-1** The key carries the result day, and for an ended Assembly the day its term ended. Neither is in the report.
- **D-2** The latest winners get an open Tenure; a later declared Election on record makes the end day required.

## Not covered

- Bye-elections within a term (load them with a `bye` key).
- Delimitation: a former Assembly seat with the name of a current one is taken to be it.
- Review volume: the 20 reports proposed about 31,000 people.

## Dev notes

- Code: `lib/updater/adapters/eci-stats.ts` (and `eci-stats/`), `apply/constituency.ts`, `rules/constituency.ts`; small changes in `eci-results.ts` (shared with this adapter), `rules/person.ts`, `rules/tenure.ts`, `match.ts`. `pdf-worker.ts` is split out of `sci-judgments.ts`. No migration.
- How to load: `docs/etl-pipelines.md#eci-stats`.
