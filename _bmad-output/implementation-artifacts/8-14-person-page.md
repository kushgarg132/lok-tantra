# Story 8.14: Person Page

Status: review

## Story

As Aman, I want one clear page per Person, so that I see their offices and party history with sources.

## Acceptance Criteria

As in `epics.md`, Story 8.14 (1 to 7).

## Tasks

- [x] `COVERAGE_PUBLIC`: `shared/src/flags.ts`, backend `requireCoveragePublic`, frontend `coverageGet`, `noindex` from the middleware (AC 6)
- [x] `getPersonView` and `GET /api/views/person/:id`, suppression contract extended (AC 1, 7)
- [x] `/p/[slug]` with redirect to the canonical slug (AC 2)
- [x] `PersonTemplate`, `ProvenanceLine`, `BetaBadge`, `StaleFlag` (AC 3, 4, 5)

## Dev Agent Record

- **No photo shows in production yet.** No stored photo has a licence (Story 8.4 stores "unknown"; today's rows have no photo provenance at all). Fetching licence and author from Commons is a separate step. It should also store the final `upload.wikimedia.org` address: whether Vercel's image service follows the Commons redirects is not tested.
- **Layouts:** one for elected ranks (Union, Parliament, State, Local Body), one for District officers (Offices only). Sections without data say "not available".
- **Election results, affidavits and activity** have no data until Epics 10 and 11. The seeded `assets` and `criminalCases` are not shown: they have no filing behind them.
- **Party history** comes from the party on each Tenure, which has a Source. `PersonPartyHistory` is empty in production and has no Source column, so it is used only for a person without a party on any Tenure.
- **"May be outdated"** marks only a current Office. An ended term does not go out of date.
- The Rajya Sabha seat number is our own slot, so the page leaves it out.
- The session goes to the backend only while the flag is off, and those answers are never cached.

### Checks in a browser (production build, copy of the live data)

- Flag off: 404 and `noindex` for a visitor; an admin gets the page. Flag on: 200 for everyone, cached 10 minutes.
- Pixel 7, desktop and dark: no serious or critical axe violation, no sideways scroll.
- Slow 4G, 4x slower CPU: largest paint 1.2 s, layout shift 0.02 at most, 173 KB of scripts at most. With a photo 1.2 s, and 2.8 s on the very first request while the image is resized.
- Not checked: a screen reader.

### File List

New: `shared/src/flags.ts`, `shared/src/types/views/person.ts`, `backend/src/lib/data/person.ts`, `backend/src/routes/views/person.ts`, `backend/src/routes/__tests__/person-view.test.ts`, `frontend/src/app/p/[slug]/{page,not-found}.tsx`, `frontend/src/components/coverage/*`, `frontend/src/lib/api/coverage.ts`, `frontend/src/lib/api/__tests__/coverage.test.ts`

Modified: `backend/src/lib/auth/guard.ts`, `backend/src/routes/views/index.ts`, `backend/src/lib/data/__tests__/suppression.contract.test.ts`, `frontend/src/middleware.ts`, `frontend/messages/en.json`, both `.env.example`, `CLAUDE.md`

## Change Log

- 2026-12-17: Implemented; status review.
