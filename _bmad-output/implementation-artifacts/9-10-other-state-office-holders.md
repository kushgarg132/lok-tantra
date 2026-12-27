# Story 9.10: Other State Office Holders

Status: review

## Story

As Aman,
I want each State's Speaker, Chief Secretary, DGP and State Election Commissioner,
so that the State page is complete.

Implements: CV-FR-6 (Speaker, Deputy Speaker, Chief Secretary, DGP, SEC). Acceptance criteria: `epics.md`, Story 9.10.

## What was built

- `state-offices-<in-xx>`, 36 adapters on one engine: 28 read official pages every week, all 36 take a typed import (`docs/etl-pipelines.md#state-offices`).
- On 2026-12-27 every configured page was read with this code: 27 Speakers, 15 Deputy Speakers, 8 Chief Secretaries, 4 heads of police, 6 State Election Commissioners: 60 of 166 Offices.
- The State page also lists the Deputy Speaker and the State Election Commissioner.

## Decisions

- **D-1 Not in the `state-rosters` configs.** That engine reads a list of ministers on one multi-holder Office. These are single-holder Offices, so the engine is the one of `union-bodies` (9.7), whose matching and closing rules are now shared functions. The configs are per State, as the criteria ask.
- **D-2 NeVA for Speakers.** One markup serves all Assemblies, and robots.txt is absent there (404). The page's Chief Minister is checked against the stored one, which caught Karnataka's outdated page.
- **D-3 A typed import that needs no Wikidata id.** `hand-entry` asks for a QID or a stored person, which most officers do not have.
- **D-4 No vacancy from a missing card.** Vacancies go in through `hand-entry`.
- **D-5 A lagging page** no longer closes the successor another source stored. This also changes `union-bodies`, in the same direction as its review rule of 2026-12-20.
- **D-6 One data-only migration**, `20261227150100_state_offices_sources`: 36 `DataSource` rows. No schema change.

## Not covered

- 106 Offices have no page this server can read: most State portals, police and SEC sites refuse automated reading in robots.txt or do not answer. They need an import. The heads of police of Goa, Manipur, Mizoram, Puducherry and Tripura, and the State Election Commissioners of Assam, Bihar, Haryana, Telangana and Uttar Pradesh, are named on readable pages without a stable layout, so they are imports too.
- UT Offices are confirmed only for Puducherry (Speaker, head of police), Delhi and Jammu & Kashmir (Speaker). The others wait for their first import.
- A run fails as a whole when one of a State's pages fails.
- The scheduled runs stay paused while 50 or more items wait in the Review Queue.
