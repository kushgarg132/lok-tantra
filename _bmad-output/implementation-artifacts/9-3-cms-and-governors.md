# Story 9.3: CMs and Governors

Status: in-progress

## Story

As Aman, I want every State's CM and Governor current within two days, so that headline changes show quickly.

**Implements:** CV-FR-6 (CM, Governor/LG), CV-FR-8 (history).

## Acceptance Criteria

1. `wikidata-offices` covers the 31 CM and 36 Governor/LG/Administrator Positions with full history, every 6 h. *(9.1: only 28 States + Delhi, J&K and Puducherry have a CM.)*
2. An open-ended Wikidata statement is never treated as current on its own: if a later holder is already recorded, the proposal goes to review.
3. CM and Governor Coverage (8.9) ≥ 98% per State.

## Probe (2026-12-18)

All 67 Offices have a Wikidata item (search by title, checked by jurisdiction):
- Ambiguous hits were resolved: MP CM Q55018639 (not the list item), Punjab CM Q1516776 (not the Pakistani province), Punjab Governor Q25623551.
- Lakshadweep's Administrator is a list item (Q4683607). It still carries 6 P39 statements.

Statements:
- 63 Offices have exactly one open statement.
- Tripura CM has two open statements (the AC 2 case).
- HP Governor and Ladakh LG have none open: Wikidata does not have the current holder.
- J&K LG and Dadra-Daman have one statement each, so their history is thin.

## Decisions

- **D-1 Mapping.** The 67 entries go into `OFFICE_QIDS` with their catalogue title and institution. `seed-external-ids.ts` maps them to the 9.1 Positions, and the catalogue drift test (9.1) guards the titles. The feed's cadence is unchanged (every 6 h).
- **D-2 `later_holder` rule (AC 2).** A tenure create with no end goes to review when another term on the same Position starts later: a stored one, or another create in the run. Only the latest-starting open create of a Position can apply. The `overlap` rule no longer counts older open creates, since `later_holder` already holds them. Without this, one stale open statement would hold the real current holder as `overlap`.
- **D-3 Current holders the feed lacks.** They are entered by hand (9.2) from an official notification, e.g. the HP Governor and Ladakh LG. The CMs and Governors already stored (seeded people) get their QIDs in `PERSON_QIDS` after a check by name and office, so the feed matches them instead of holding namesakes.
- **D-4 Correctness check.** After a rehearsal on a copy of prod, the open holder of each of the 67 Offices is compared with a current reference list. Each mismatch is fixed by hand entry or noted.

## Tasks

- [ ] T1 `OFFICE_QIDS` + 67 (D-1)
- [ ] T2 `later_holder` rule + `overlap` change, with tests incl. Tripura (D-2)
- [ ] T3 Rehearsal on a prod copy: run the feed, measure coverage per State (`getCoverage({ institution })`), check holders against a reference (D-4), extend `PERSON_QIDS` (D-3)
- [ ] T4 Deploy: `seed-external-ids`, feed run, hand entries for gaps, coverage ≥ 98% per State
- [ ] T5 Docs

## Dev Agent Record

### Completion Notes List

### File List
