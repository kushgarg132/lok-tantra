# Story 9.4: Union Council of Ministers

Status: in-progress

## Story

As Ravi, I want every Union Minister and Minister of State with dated portfolios, so that I can see a reshuffle as it happened.

**Implements:** CV-FR-4 (ministers), CV-FR-2 (portfolios).

## Acceptance Criteria

1. Adapter `union-ministers` reads the official Council of Ministers list at least daily, with fixture tests; manual import is the fallback.
2. A reshuffle fixture closes the old `Portfolio` rows and opens new ones; nothing is overwritten.

## Probe (2026-12-18)

- `pmindia.gov.in/en/council-of-ministers/` answers 403 to this host (Akamai "Access Denied"), robots.txt too.
- The Cabinet Secretariat page `https://cabsec.gov.in/about-us/council-of-ministers` answers 200. It is a Next.js page: `__NEXT_DATA__` holds `props.pageProps.page.content_json.html`, a hand-written table "LIST OF COUNCIL OF MINISTERS WITH PORTFOLIOS (As on 30.11.2026)". Sections: the PM row (no number, "Prime Minister and also in-charge of:"), CABINET MINISTERS (29), MINISTERS OF STATE (INDEPENDENT CHARGE) (5), MINISTERS OF STATE (32). Each row: number, name with honorific (`Shri`, `Smt.`, `Dr.`, `Prof.`, `Sushri`, `Rao` is part of a name), portfolios split by `<br>`, each ending `;`, `; and` or `.`. A name can wrap with `<br>`. cabsec.gov.in has no robots.txt (404).
- The list has no dates. Wikipedia "Third Modi ministry" (rev of 2026-12-18): the Council took oath on 9 June 2024, portfolios were allotted on 10 June 2024, nobody joined since. Left since: George Kurian (23 Jun 2026), Ravneet Singh Bittu (24 Jul 2026), Dharmendra Pradhan (25 Jul 2026), L. Murugan (13 Oct 2026), B. L. Verma (30 Nov 2026). One portfolio moved: Education to Pralhad Joshi on 25 Jul 2026.
- The three minister Positions (`union.cabinet-minister`, `union.minister-of-state-ic`, `union.minister-of-state`) exist from 9.1, with no Tenures. The catalogue marks them `multiHolder: true`, but `Position` has no such column and the tenure rules assume one holder per Position (`overlap`, `later_holder`).
- Only 18 of the 67 names exist as a Person. The 18th Lok Sabha and Rajya Sabha rosters (~773 MPs) have waited in the Review Queue since 2026-12-17. The owner approves them before the first run (decision 2026-12-18).

## Decisions

- **D-1 Source.** cabsec.gov.in, daily at 04:45. One document, the parsed list as JSON (`asOn`, ministers by rank with portfolios), so formatting changes of the page do not count as a change. A page without the table or "As on" date throws (no silent empty run). Manual import: the saved page HTML, same parse.
- **D-2 Positions with many holders.** `Position.multiHolder` (migration, default false), set by `seed-offices.ts` from the catalogue. `overlap` and `later_holder` skip such Positions; they are per seat.
- **D-3 Model.** A minister has one Tenure on the Position of their rank; each portfolio line is a `Portfolio` row on that Tenure (`ministry` = the line as written, without the trailing `;`, `; and` or `.`). The PM's portfolios go on the PM's open Tenure (kept by `wikidata-offices`); the adapter writes no PM Tenure. A rank change closes one Tenure and opens another. A minister or portfolio not listed any more is closed, never deleted or overwritten.
- **D-4 Persons.** A minister is matched to a Person in this order: the `cabsec` ExternalId; then a sitting member of either House (open Tenure on a `lok-sabha` or `rajya-sabha` seat) whose name or alias has the same key (normalized, spaces and one-letter initials dropped, "X alias Y" tries both). A match saves the ExternalId (person update). No match: a person create, which run.ts holds when it looks like someone stored.
- **D-5 Dates.** A change is dated by the list's "As on" date when it is later than every date the adapter wrote before, else by the run date with `startDateApproximate`. The first load (nothing stored from this source) uses the oath date 2024-06-09 for Tenures and 2024-06-10 for portfolios, and `FIRST_LOAD_PORTFOLIO_STARTS` for portfolios moved since (Education: 2026-07-25). Ministers who left before the first load are not loaded (deferred).
- **D-6 Entity `portfolio`.** Applier with create, close, update (undo of a close) and delete (undo of a create); create finds the open Tenure of the person on the Position. Rules: `no_start`, `start_future`, close end checks, and `tenure_pending` (no open Tenure stored and the person is not resolved yet), which is re-checked like `person_pending`.

## Tasks

- [ ] T1 Migration `Position.multiHolder` + `Portfolio.sourceUrl`; `seed-offices` writes multiHolder; tenure rules skip multi-holder Positions (D-2)
- [ ] T2 `portfolio` applier, rules, undo (D-6)
- [ ] T3 Adapter `union-ministers` with fixture tests: first load, reshuffle (AC 2), rank change, unresolved minister, import (D-1, D-3..D-5)
- [ ] T4 Rehearsal on a prod copy with the MP rosters approved: every minister resolved to an MP, counts match the list
- [ ] T5 Deploy after the owner approves the MP rosters; docs

## Dev Agent Record

### Completion Notes List

### File List
