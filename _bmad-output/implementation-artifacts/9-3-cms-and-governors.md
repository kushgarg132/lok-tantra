# Story 9.3: CMs and Governors

Status: done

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

- [x] T1 `OFFICE_QIDS` + 67 (D-1)
- [x] T2 `later_holder` rule + `overlap` change, with tests incl. Tripura (D-2)
- [x] T3 Rehearsal on a prod copy: run the feed, measure coverage per State (`getCoverage({ institution })`), check holders against a reference (D-4), extend `PERSON_QIDS` (D-3)
- [x] T4 Deploy: `seed-external-ids`, feed run, hand entries for gaps, coverage ≥ 98% per State
- [x] T5 Docs

## Dev Agent Record

### Completion Notes List

**Rehearsal (T3)**, on a restored copy of prod (`loktantra-20261218-102751-pre-9-3.dump`), in deploy order:
1. `seed-external-ids`, then the feed. Result: 78 docs, 1902 applied, 6 to review.
2. All 31 CMs are covered.
3. Two gaps were left: the HP Governor and the Ladakh LG.

**D-3 persons.** The feed found 24 seeded people as namesakes, all with score 1 and no birth date in the seed. Each was checked by name, by the seeded `stateCode`, and against the office Wikidata gives them, then added to `PERSON_QIDS`. This also maps Rahul Gandhi (Q10218) and Sonia Gandhi (Q163225), which settles 9.2's LS LoO.

**D-4 holders vs reference.** I compared Wikipedia's incumbent lists (Governor (India) rev 1391067259, Chief minister (India) rev 1390799816, 2026-12-18):
- All 31 CMs match.
- 15 of 36 Governor/LG/Administrator offices were stale or missing in Wikidata.
- They are loaded by 9 hand-entry files. Each ends the stale term (successor's start − 1 day) and adds the current holder by QID.
- Sources:
  - March 2026 batch: The Tribune. Bihar, HP, Delhi LG, Ladakh LG.
  - 12 Oct 2026 Rashtrapati Bhavan order: Akashvani News. Karnataka, Kerala, Odisha, Sikkim, Uttarakhand. Two files, because the run guard holds more than 3 ends.
  - Each office's Wikipedia list: Goa, Haryana, Manipur, Puducherry (incl. C. P. Radhakrishnan's additional charge, 20 Mar to 6 Aug 2024), Chandigarh, Andaman.
- Oath dates come from those lists.
- After the hand entries, CM and Governor coverage is 100% in every State (AC 3).

**Behaviour change.** Of two open Wikidata statements, the older is held as `later_holder` and the latest applies. Before, both waited as `overlap`. For the CEC fixture this means Gyanesh Kumar applies at once.

### Review Findings (2026-12-18)

Three layers. Patched:
- A create with a future start no longer raises the latest start: it would have held today's holder.
- Review Queue label for `later_holder`.
- Stale rule text in etl-pipelines.md.

Deferred (deferred-work.md):
- Approving a held `later_holder`/`overlap` re-checks nothing at apply.
- A permanently stale open statement is superseded and re-held every changed run.
- `PERSON_QIDS` maps by exact name, so a re-run after a same-name import could pick the wrong row; it warns and skips when more than one row has the name.
- A closed create later than a stored open term applies without closing it (not a regression).
- The extra stored-tenure query could reuse the open-tenure query.
- No test of the seed guard.

Dismissed:
- Date formats: `day()` gates YYYY-MM-DD.
- The deploy-order concern: hand entries end the stale term themselves; rehearsed.
- Rajya Sabha slot misfire: still held as before; a re-election has a later start.
- Additional-charge Governors are separate Positions.

### File List

- backend/src/lib/updater/adapters/wikidata-offices.ts (OFFICE_QIDS + 67)
- backend/src/lib/updater/rules/tenure.ts, backend/src/lib/updater/run.ts
- backend/prisma/seed-external-ids.ts
- backend/src/lib/updater/adapters/__tests__/wikidata-offices.test.ts
- frontend/src/components/admin/UpdateReview.tsx, docs/etl-pipelines.md
