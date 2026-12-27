# Story 11.6: District Page

Status: review

## Story

As Aman,
I want a District page that is honest about freshness,
so that I know how far to trust it.

Implements: CV-FR-7 (display), CV-FR-8 (District Time Travel), CV-FR-3 (District picker), CV-NFR-12; UX-DR27; CV-UJ-1; M13. Acceptance criteria: `epics.md`, Story 11.6.

## Decisions

- **D-1 The place page, not a new one.** `getJurisdictionView` and `PlaceTemplate` take the kind `DISTRICT`: officers with the beta label, MLAs, MPs, State government.
- **D-2 The State government** is the Governor (or Lieutenant Governor, Administrator) and the Chief Minister, with a link to the State's page for the ministers and the rest.
- **D-3 MLAs and MPs** are the seats of the constituencies mapped to the District (Story 11.2). One line under them names the Source of that mapping; the link checked longest ago gives its date. Without a mapping the page says "not available", not "No seats".
- **D-4 Freshness**: flagged after 60 days, gone after 180, through `freshness()`. A District Vacancy goes after 180 days too, here and on the Office page.
- **D-5 The gate of Story 11.3 stays**: until the State's sample passes the three Offices say "not available", and the rest of the page is there.
- **D-6 Finding it**: the `/me` picker has a District choice once the chosen State has Districts, a State's page lists them, and the place search finds them by name, old name and code.
- **D-7 Ask**: a card about a person marks a District Office as beta, because such terms are public now. Ask still finds no District Office or District by name.

## Not covered

- `?on=` shows the officers and members of that day, but always today's mapping and today's name: neither has a history in our data.
- "Who is the DM of Jaipur?" (CV-UJ-1) has no answer from Ask yet: no acceptance criterion here or in Epic 12 opens `findOffice` to Districts.
- Live has no District, so the page was checked with fictional rows only.
