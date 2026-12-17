# Story 8.15: Find Your MP

Status: done

## Story

As Neha, I want to pick my State and Lok Sabha Constituency, so that I see my MP and my State's Rajya Sabha members.

Implements CV-FR-3 (the picker part only), CV-FR-5, UX-DR32 (picker), M21.

## Acceptance Criteria

As in `epics.md`, Story 8.15:

1. `/me` shows `PlacePicker`: State → Lok Sabha Constituency.
2. `GET /api/views/jurisdiction/:code` and `/place/[code]`: a State shows its Lok Sabha MPs and Rajya Sabha members; a PC shows its MP or "Vacant since {date}"; an unknown code → 404.
3. Pages revalidate every 600 s (D27).
4. `/representatives` redirects to `/me` once `COVERAGE_PUBLIC` is on, and is unchanged until then. Navigation links follow the same flag. The `RepresentativeDiscovery` tests are migrated or retired with the page.
5. Behind `COVERAGE_PUBLIC`; the suppression test is extended.

## Tasks / Subtasks

- [x] Shared type `shared/src/types/views/jurisdiction.ts` (AC 2)
- [x] `getJurisdictionView(code, now)` in `backend/src/lib/data/jurisdiction.ts` (AC 2, 5)
  - [x] Jurisdiction (code, name, kind, reservation, parent `{ code, name }`) and its children `{ code, name, kind }`, sorted by name.
  - [x] Seats: for a STATE, the Lok Sabha seats of its PCs (`jurisdiction.parentId = state.id`) and its Rajya Sabha seats. For a PC, its one Lok Sabha seat. For `IN`, the States as children plus the nominated Rajya Sabha members (Rajya Sabha seats with `jurisdiction = IN`).
  - [x] Each seat is one of three states. `held`: Person `{ id, name, slug }`, party (the Tenure's `partyName`), since, `stale`, provenance. `vacant`: `since`, from the open `Vacancy`. `unknown`: neither of the other two.
  - [x] `null` for an unknown or hidden code.
- [x] Route `GET /api/views/jurisdiction/:code` in `backend/src/routes/views/jurisdiction.ts` (AC 2, 5)
  - [x] `onRequest: requireCoveragePublic`.
  - [x] Zod params: the code matches `^[A-Z0-9-]{2,32}$`.
  - [x] 404 `{ error: "Not found" }` when the view is null.
  - [x] Registered in `views/index.ts`.
- [x] `/place/[code]/page.tsx` + `not-found.tsx` + `PlaceTemplate` in `components/coverage/` (AC 2)
- [x] `/me/page.tsx` + client `PlacePicker` in `components/coverage/` (AC 1)
- [x] Flag wiring (AC 4)
  - [x] Pass `coveragePublic()` from `app/layout.tsx` into `AppShell`, then to `TopNav` and `BottomNav`. The "me" hub points to `/me` when on and `/representatives` when off.
  - [x] `/representatives` calls `redirect("/me")` when the flag is on.
- [x] Tests (AC 2, 4, 5)
  - [x] Backend: route and reader tests.
  - [x] Backend: suppression contract.
  - [x] Frontend: picker, page guard, template, hubs.
- [x] CLAUDE.md: one line under "Coverage pages behind a flag"

## Dev Notes

### What exists today (read before changing)

**Data, Story 8.3.**
- Jurisdictions: `IN` (1), `STATE` (36, codes `IN-XX`) and `PC` (543, codes `PC-IN-XX-<no>`, `reservation` GEN/SC/ST). P7 sets the code format.
- Seat Positions:
  - 543 Lok Sabha seats, `seatNo` set, `jurisdictionId` = the PC.
  - 245 Rajya Sabha seats: 233 under a STATE and 12 under `IN` (nominated).
  - Rajya Sabha seat numbers are our own slots. Never show them. 8.14 strips ` (seat N)` from the title: list members by name (8.13 notes).
- Institution names: "Lok Sabha (House of the People)" and "Rajya Sabha (Council of States)". Select by institution id or by an exact name constant. Do not use `like`.

**Holders, `backend/src/lib/data/tenure.ts`.**
- `getActiveTenuresForPositions(positionIds, date)` returns, per position, a `TenureWithPerson`, `"not-yet-established"` or `null`.
- It already removes hidden Tenures and Persons, and nulls a hidden party.
- Reuse it. Do not write a second "current holder" rule.
- A hidden holder makes the seat look empty. Without a Vacancy row, show such a seat as `unknown` ("not available"), never as "Vacant".

**Vacancies.** A `Vacancy` row (`startsOn` maps to `from_date`, `endsOn` maps to `to_date`) is written by the 8.11 and 8.13 adapters. An open one has `endsOn = null`.

**Readers.**
- `getJurisdictionByCode` and `getJurisdictionChildren` exist in `lib/data/jurisdiction.ts`, already in the contract test.
- Add the new reader beside them.
- A route never queries fact tables with Prisma. The contract test fails if one does.

**Provenance and freshness.**
- `buildProvenance` in `lib/data/provenance.ts` and `freshness()` in `@shared/freshness` work as in `getPersonView`.
- `stale` = current and `freshness === "flagged"`.
- Drop a current DISTRICT holder that is `hidden`. Not relevant here, but keep the same code path.

**Person links.** Use `personSlug(id, name)` from `lib/data/person.ts` to build `/p/<slug>`.

**Flag, Story 8.14.**
- `COVERAGE_PUBLIC` is read through `@shared/flags`.
- `isCoveragePage` already lists `me` and `place`, so the middleware sends `noindex` while the flag is off.
- Backend views use `onRequest: requireCoveragePublic`, which gives 404 to everyone but an ADMIN, plus `noindex` and `private, no-store`.
- Pages read through `coverageGet` and call `notFound()` on null.
- With the flag on, `coverageGet` caches for `FACT_REVALIDATE` (600 s). That is AC 3, so add no other cache.
- The flag is server-only: a client bundle always reads it as off. That is why the nav gets it as a prop from the server layout.

**Navigation.**
- `frontend/src/components/shell/hubs.ts` has a `HUBS` constant with `me` → `/representatives`.
- `TopNav` and `BottomNav` are client components rendered by the client `AppShell`, which `app/layout.tsx` renders.
- Change `HUBS` into a function `hubs(coveragePublic: boolean)`. `isActive` stays.
- `suggest.test.ts` imports `isActive`; keep that export.

**`/representatives`.**
- `app/representatives/page.tsx` renders `RepresentativeDiscovery`, a 367-line client component.
- It has **no unit tests**, and no e2e spec names it, so AC 4's "migrate or retire tests" is nothing to do now. Say so in the completion notes.
- Use `redirect`, not `permanentRedirect`. The flag can be turned off again, and a 308 would stay in browsers.
- Do not delete the page or its backend view in this story. Story 13.10 turns the flag on.

### Design

**View type (suggested).**

```ts
type SeatHolder = { person: { id: string; name: string; slug: string }; party: string | null; since: string; stale: boolean; provenance: Provenance | null };
type Seat = { id: string; constituency: { code: string; name: string; reservation: string | null } | null; // Lok Sabha only
              state: "held"; holder: SeatHolder } | { …; state: "vacant"; since: string } | { …; state: "unknown" };
type JurisdictionView = {
  code: string; name: string; kind: "INDIA" | "STATE" | "PC"; reservation: string | null;
  parent: { code: string; name: string } | null;
  children: { code: string; name: string; kind: string }[]; // States of IN, PCs of a State (sorted by name)
  lokSabha: Seat[];   // a State's PCs (by constituency name), or a PC's own seat; [] for IN
  rajyaSabha: Seat[]; // held first by member name, then vacant, then unknown; [] for a PC
};
```

**Template rules.**
- `PlaceTemplate` uses `ProvenanceLine` and `StaleFlag` on every holder, the same as `PersonTemplate`.
- "Vacant since {date}" uses `formatDate`.
- An `unknown` seat says `copy.notAvailable`.
- A PC page links up to its State. A State page links each PC to `/place/<pc>`.
- One layout for every party (CV-NFR-1).

**`PlacePicker`.**
- Two native `<select>` elements, each with a label.
- State: options come from the `/me` view, which is the `IN` jurisdiction view's children.
- Choosing a State fetches `/api/views/jurisdiction/<state>` from the browser with relative `/api` (`lib/api/client.ts`) and fills the PC select. The admin cookie goes along while the flag is off.
- Choosing a PC moves to `/place/<pc>`.
- A "See the whole State" link goes to `/place/<state>`.
- No JavaScript: render the States as plain links to `/place/<state>` inside `<noscript>`, or as a list under the picker. The State page lists its PCs, so the flow still works.
- District and the PIN helper come later (11.6, 12.10). Do not stub them.

**Sorting.**
- PC codes end in a number, so string sorting puts `10` before `2`.
- Sort by name for display.
- For the PC's own Lok Sabha seat there is one row; no sorting needed.

**Out of scope.**
- `?on=` time travel: D26, Story 9.12.
- Districts and PIN.
- MLAs: Epic 10.
- Deleting `/representatives`.

**Data in production.** The Lok Sabha and Rajya Sabha imports are still waiting in the Review Queue (1,601 proposals `NEEDS_REVIEW`; today 4 open Tenures in all). Until Kush approves them, most seats show "not available". That is correct, not a bug. Check in a browser against a copy of the live DB with approvals applied, or with fixtures.

### API rules (CLAUDE.md)

- Zod on params and the querystring (`z.object({}).strict()`).
- Error envelope through `app.ts`; no try/catch.
- Selective `select`.
- Not paginated: a view is bounded. The largest State (UP) has 80 PCs and 31 RS seats; `IN` has 36 children and 12 seats.
- Tests through `testApp()` and `app.inject`.

### Testing

**Backend** `routes/__tests__/jurisdiction-view.test.ts`, mocking `@/lib/db` like `person-view.test.ts`:
- A State with a held, a vacant and an unknown Lok Sabha seat, plus Rajya Sabha members.
- A PC that is held, and one that is vacant ("since").
- `IN` with its children and the nominated members.
- Unknown code → 404.
- A hidden Jurisdiction → 404.
- A hidden Person makes the seat `unknown`.
- A hidden Position drops the seat.
- Flag off: non-admin 404, admin 200, `noindex`. Flag on: 200.
- Bad code → 400 for an admin. The guard runs before Zod, so a non-admin gets 404.

**Contract** `suppression.contract.test.ts`:
- Add `jurisdiction.getJurisdictionView` to `FACT_READERS` with visible and hidden cases.
- The route leak test builds view URLs from file names. Give `jurisdiction.ts` a fixture code, as `person.ts` gets `/v-person`, and send the ADMIN cookie, as it already does.

**Frontend:**
- `PlaceTemplate`: the three seat states, provenance on every holder, no seat numbers.
- `PlacePicker`: server-render the markup. The selects have labels and the link fallback is present.
- `/place/[code]` and `/me` page guard (`notFound` on null), as in `app/p/[slug]/__tests__/page.test.ts`.
- `hubs(true|false)`.
- `/representatives` redirect when the flag is on.

**Checks:**
- `npm run typecheck`, tests, `check:boundaries` and `npm run build -w frontend`.
- Frontend `vitest run` is not a build check, so run the build as well.

### Previous story intelligence (8.14 review)

- Links: `safeHref` for any stored URL (`components/coverage/format.ts`).
- Facts shown only with a Source where the spec says so. Seat holders always have a Tenure Source.
- Every new page and view needs a test of its guard (8.14 review finding).
- The canonical-redirect lesson does not apply: `/place` codes are already canonical.

### References

- `_bmad-output/planning-artifacts/epics.md`, Story 8.15, and the exposure rule (M18) at the start of Part II
- `_bmad-output/planning-artifacts/architecture.md`: D26 endpoints, D27 caching, D29 routes, D30 components, P7 codes
- `_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md` CV-FR-3, CV-FR-5
- `_bmad-output/implementation-artifacts/8-14-person-page.md` (flag, components), `8-13-rajya-sabha-members.md` (seats are slots)
- `CLAUDE.md`, "Coverage pages behind a flag"

### Review Findings (2026-12-17)

- [x] [Review][Patch] Constituencies closed by delimitation (`validTo` passed) still listed as children and seats [backend/src/lib/data/jurisdiction.ts]
- [x] [Review][Patch] A hidden field of a PC (e.g. `reservation`) showed on the State page; the nested PC now goes through `withSuppression` [backend/src/lib/data/jurisdiction.ts]
- [x] [Review][Patch] A Vacancy had no Source line or staleness; a Vacancy with a future end was ignored [backend/src/lib/data/jurisdiction.ts, PlaceTemplate.tsx]
- [x] [Review][Patch] Lok Sabha vs Rajya Sabha decided by "has a PC" instead of the House; ties sorted differently between requests [backend/src/lib/data/jurisdiction.ts]
- [x] [Review][Patch] An empty seat list read "not available"; seats are seeded, so it now says "No seats" (UTs without Rajya Sabha seats); India's list is headed "nominated members" [PlaceTemplate.tsx]
- [x] [Review][Patch] Picker: no announcement of loading, count, an empty State or a failure; no retry; a hidden State read as a network error [PlacePicker.tsx]
- [x] [Review][Patch] The Me hub was not marked current on /me, /place or /representatives [components/shell/hubs.ts]
- [x] [Review][Patch] The no-script State links of /me were not tested [app/place/[code]/__tests__/page.test.ts]
- [x] [Review][Defer] The picker fetches the whole State view to list its PCs — deferred, about 80 seats at most; a children-only view when it shows in load
- [x] [Review][Defer] The picker's race guard and retry have no interaction test (no jsdom in the frontend tests) — deferred
- Dismissed (10): the flag read at build by static pages (a Vercel env change needs a redeploy anyway; noted in CLAUDE.md), flag drift between Vercel and the VM (fails closed, documented), `Source` not suppressible (not a Fact entity), `partyName` vs a hidden party (same as the Person page; the label is the Source's text), strict querystring, cache headers with the flag on, `AppShell` default, redirect dropping old query strings, `kind` typed `string`, UT kind (UTs are `STATE`).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5

### Completion Notes List

- `getJurisdictionView` reuses `getActiveTenuresForPositions` (date rules of `tenure-rules`), so a term ended or not yet begun leaves the seat without a member. A seat shows "Vacant since" only with an open `Vacancy` row; a hidden member or no data shows "not available".
- Seats are found by Institution slug (`lok-sabha`, `rajya-sabha`), as the adapters do. A hidden PC drops its seat and its child link; a hidden Position or House drops the seat.
- `/me` reads the India view for the State list; the picker fetches the chosen State's view for its PCs (relative `/api`, so an admin's cookie goes along while the flag is off). Every State is also a plain link under the picker, so the flow works without scripts.
- The nav gets the flag from the root layout (`AppShell` → `TopNav`, `BottomNav`); `HUBS` became `hubs(coveragePublic)`.
- `/representatives` uses `redirect` (307), not a permanent one: the flag can go off again. `RepresentativeDiscovery` has no unit or e2e tests, so there was nothing to migrate; the page stays until Story 13.10.
- Contract fixture: Jurisdiction codes became `IN-VJ`/`IN-HJ` (the route's code pattern needs 2+ characters), and both fixture Offices sit in the visible Jurisdiction so the view meets the hidden one.
- Production has 4 open Tenures until the Lok Sabha and Rajya Sabha imports are approved, so most seats show "not available" for now.

### File List

- `shared/src/types/views/jurisdiction.ts` (new)
- `backend/src/lib/data/jurisdiction.ts`, `backend/src/routes/views/jurisdiction.ts` (new), `backend/src/routes/views/index.ts`
- `backend/src/routes/__tests__/jurisdiction-view.test.ts` (new), `backend/src/lib/data/__tests__/suppression.contract.test.ts`
- `frontend/src/app/place/[code]/page.tsx`, `not-found.tsx`, `__tests__/page.test.ts` (new); `frontend/src/app/me/page.tsx` (new)
- `frontend/src/components/coverage/PlaceTemplate.tsx`, `PlacePicker.tsx`, `__tests__/place-template.test.tsx` (new)
- `frontend/src/components/shell/hubs.ts`, `AppShell.tsx`, `TopNav.tsx`, `BottomNav.tsx`; `frontend/src/app/layout.tsx`; `frontend/src/app/representatives/page.tsx`; `frontend/messages/en.json`
- `CLAUDE.md`

## Change Log

- 2026-12-17: Story created; status ready-for-dev.
- 2026-12-17: Implemented; status review.
- 2026-12-17: Code review: 8 patches applied, 2 deferred, 10 dismissed; status done.
