# Story 8.14: Person Page

Status: done

## Story

As Aman, I want one clear page per Person, so that I see their offices and party history with sources.

## Acceptance Criteria

As in `epics.md`, Story 8.14 (1 to 7).

## Tasks

- [x] `COVERAGE_PUBLIC`: `shared/src/flags.ts`, backend `requireCoveragePublic`, frontend `coverageGet`, `noindex` from the middleware (AC 6)
- [x] `getPersonView` and `GET /api/views/person/:id`, suppression contract extended (AC 1, 7)
- [x] `/p/[slug]` with redirect to the canonical slug (AC 2)
- [x] `PersonTemplate`, `ProvenanceLine`, `BetaBadge`, `StaleFlag` (AC 3, 4, 5)

### Review Findings

- [x] [Review][Decision] Date of birth shown without a Source — resolved: shown only with its Source (Kush, 2026-12-17). all 137 people with a date of birth in production have no `fieldProvenance.dateOfBirth`, so the page shows it with "Source: not available". The seeded `assets` and `criminalCases` were left out for the same reason (no filing behind them).
- [x] [Review][Decision] Party spells join across gaps and overlaps — resolved: terms join only within `GAP_DAYS` (30); another party's term in between does not split a spell; a joined spell lists every Source (`sources`) (Kush, 2026-12-17). `partySpells` extends a spell over any gap (A 2009–13, no party 2013–20, A 2020–24 shows as one A spell 2009–24), an overlapping Tenure under another label splits it (A, B, A), and a joined spell keeps only the latest Tenure's Source while `from` comes from the earliest.
- [x] [Review][Patch] A malformed `fieldProvenance` date gives a 500: `new Date(f.lastChecked)` Invalid Date reaches `toISOString()` [backend/src/lib/data/person.ts:61]
- [x] [Review][Patch] A photo on a host outside `images.remotePatterns`, or on `http:`, makes `next/image` throw and the whole page 500 [frontend/src/components/coverage/PersonTemplate.tsx:64]
- [x] [Review][Patch] `source.url` and `photo.page` go into `href` unchecked; a `javascript:` value is a live link [frontend/src/components/coverage/ProvenanceLine.tsx:15]
- [x] [Review][Patch] Field-level suppressions on Position and Institution are not applied (only whole-row hides are checked) [backend/src/lib/data/person.ts:56]
- [x] [Review][Patch] The hidden `photoUrl` and `fieldProvenance` tests assert nothing that would catch a leak (fixture has no `fp.photo`; `absentKeys: ["photoUrl"]` is a key the view never emits) [backend/src/routes/__tests__/person-view.test.ts]
- [x] [Review][Patch] No frontend test for the page guard: `notFound` without a session, the canonical redirect, and the middleware `X-Robots-Tag` (AC 6, AC 2) [frontend/src/app/p/[slug]/page.tsx]
- [x] [Review][Patch] The canonical redirect is a 307; use `permanentRedirect` [frontend/src/app/p/[slug]/page.tsx:32]
- [x] [Review][Defer] "Current" means `endDate === null`: a future start reads "– present" and sets the rank, a future end reads as ended [backend/src/lib/data/person.ts:55] — deferred, no such rows today (0 of the Tenures)
- [x] [Review][Defer] An id with a hyphen is unreachable at `/p/<id>-<name>` (`slug.split("-")[0]`) [frontend/src/app/p/[slug]/page.tsx:16] — deferred, all 203 Person ids are cuids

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
- 2026-12-17: Code review (Blind Hunter, Edge Case Hunter, Acceptance Auditor): 2 decisions and 7 patches applied, 2 deferred; status done.
