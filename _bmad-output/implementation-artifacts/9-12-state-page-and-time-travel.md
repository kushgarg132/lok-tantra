# Story 9.12: State Page and Time Travel

Status: review

## Story

As Priya,
I want a State's leadership on any past date,
so that I can show how it changed.

Implements: CV-FR-8; CV-UJ-4. Acceptance criteria: `epics.md`, Story 9.12.

## Decisions

- **D-1 Offices come from the catalogue.** `JurisdictionView.leadership` lists the State's Positions by `catalogueKey`: Governor, Lieutenant Governor or Administrator (role `governor`), Chief Minister, ministers, Speaker, High Court Chief Justice, Chief Secretary, police head (role `dgp`). A Union Territory without an assembly has only the ones it has. India and constituencies get an empty list.
- **D-2 Shared High Courts.** `lib/data/high-courts.ts` maps the 11 States and UTs whose court sits elsewhere to that court. It is taken from `highCourtsDetail[].states` in `prisma/seed.ts`. A test checks that each of the 36 has exactly one court in the catalogue. The map is today's: a past date shows today's court, so Telangana before 2019 reads "not available".
- **D-3 Date rules reused.** `resolveOfficeState` picks the holder: both ends inclusive, the later start wins a handover day. Ministers use `isActiveOn`, each person once. An approximate start says so, now on seats too (`SeatHolder.sinceApproximate`; 542 Lok Sabha terms have one).
- **D-3a Freshness is measured today,** as `getOfficeView` does since Story 12.3 (`clock`): an open term on a past date can be "may be outdated", one that has ended since cannot.
- **D-4 Not available, not vacant.** An Office without a holder stays in the list. Only an open `Vacancy` row makes it vacant. A term without a Source is not shown, and does not make the Office vacant.
- **D-5 Dates.** The API answers 400 to an impossible or a future `on`. The page shows today with a notice instead. `on` equal to today (India) is the plain page. The date helpers moved to `shared/src/dates.ts`, so both apps use the same ones.
- **D-6 The picker is a plain GET form** with a date input, so it works without scripts and the link can be shared. Place links keep `?on=`. It is on every place page, because seats follow the date too.
- **D-7 One holder mapping.** `officeHolders` (`lib/data/office.ts`) and `OfficeHolders` (`OfficeTemplate.tsx`) are taken out of the Office page and shared with the place page.

## Dev Agent Record

- Tests: (after merging `main` with Stories 12.3 and 13.2) backend 2011 passed, 32 skipped; frontend 352 passed; typecheck, boundaries and frontend lint without errors. The suppression contract test covers a hidden Person, Tenure, Position and Institution, today and on a past date.
- Checked on a restored copy of the live DB (2026-12-26): Maharashtra on 2019-06-01 shows Devendra Fadnavis and Chennamaneni Vidyasagar Rao. Ladakh shows the Chief Justice of the High Court of Jammu & Kashmir and Ladakh; Goa, Punjab, Arunachal Pradesh and Puducherry list their shared court.
- Checked in Chromium at 390, 768 and 1280 px, light and dark: axe reports nothing in the page, the picker works from the keyboard, and the page content does not overflow.
- Open: at 768 px the shared site header is wider than the screen (837 px) on every page tried (`/me` and `/constitution` too). Not changed here.
- Data limits on that copy: no State ministers, Speakers, Chief Secretaries or police heads are loaded, and only 4 of 25 Chief Justices, so these read "not available". Lok Sabha seats have holders from June 2024 only.
- `historyFrom` is still empty on every Office, so the page shows no "No record before {year}" line. The Office page has it.
- The leadership list has no "Report an error" button, like the Office page it links to.
- `intents/place.ts` (Story 12.3) was written against this interface before it existed: two type annotations and the freshness clock were added there.
- No migration.
