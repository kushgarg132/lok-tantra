# Redesign Phase 1: Repairs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make today's app usable before the redesign: sign-in on phones, instant feedback on taps, cached pages, working location search and correct seat totals.

**Architecture:** Small fixes in the current frontend and seeds, using the current look. No Astryx yet: it arrives in phase 2, and these fixes survive it.

**Tech Stack:** Next.js 16.5 (App Router), React 19.3, Tailwind 4, Vitest (node environment, `react-dom/server`), Playwright, Prisma, PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md` (sections 1, 4.2, 6 and 8)

## Global Constraints

- A hidden Fact leaves every cached page within 10 minutes: `FACT_REVALIDATE + 2 × (s-maxage + stale-while-revalidate) <= 600`.
- `next build` never calls the backend.
- While `COVERAGE_PUBLIC` is off, `/p`, `/o`, `/place`, `/me` and `/groups` are `private, no-store` and answer 404 to non-admins.
- `/admin` is for `ADMIN` only. Role checks in `middleware.ts` and the backend do not change.
- Visible text goes in `frontend/messages/en.json` and is read with `t()`. Tap targets are at least 44 px.
- Work on a branch in its own worktree of this repo. Commit subjects end with `[skip ci]`.
- Take a verified backup before changing live data: `backend/scripts/backup-db.sh pre-seat-totals`.

## Review Focus

1. A sign-in link carrying `from=//evil.com`: the person lands on Home, never on another site (Task 1).
2. A signed-in admin who opened a deep admin link: they return to that link, not to `/admin` (Task 1).
3. `/p/unknown` still answers status 404 after loading states are added (Task 2).
4. A coverage page seen by an admin is never stored by the CDN (Task 3).
5. A person refuses location access: a message on the page, and the search button works again (Task 4).

---

### Task 1: Account button on every screen, and admins land in the console

**Files:**
- Modify: `frontend/src/components/shell/TopNav.tsx`, `frontend/src/components/auth/UserMenu.tsx`, `frontend/src/app/auth/signin/SignInForm.tsx`, `frontend/src/lib/auth/callback.ts`, `frontend/src/components/power-explorer/PowerExplorer.tsx` (canvas height), `frontend/messages/en.json`
- Test: `frontend/src/lib/auth/__tests__/callback.test.ts`, `frontend/e2e/account.spec.ts`

**Interfaces:**
- Produces: `afterSignIn(opts: { role?: string; callbackUrl: string | null; from: string | null; origin: string }): string` in `lib/auth/callback.ts`

- [ ] **Step 1: Write the failing unit tests**

```ts
const origin = "https://x.test";
it("explicit callbackUrl wins, for an admin too", () =>
  expect(afterSignIn({ role: "ADMIN", callbackUrl: "/admin/updates?p=2", from: "/", origin })).toBe("/admin/updates?p=2"));
it("admin without callbackUrl goes to the console", () =>
  expect(afterSignIn({ role: "ADMIN", callbackUrl: null, from: "/elections", origin })).toBe("/admin"));
it("anyone else returns to where they were", () =>
  expect(afterSignIn({ role: "USER", callbackUrl: null, from: "/elections", origin })).toBe("/elections"));
it("never leaves the site", () =>
  expect(afterSignIn({ role: "USER", callbackUrl: null, from: "//evil.com", origin })).toBe("/"));
it("never returns to the sign-in page", () =>
  expect(afterSignIn({ role: "USER", callbackUrl: null, from: "/auth/signin", origin })).toBe("/"));
```

- [ ] **Step 2: Run** `npm test -w frontend -- callback`. Expected: FAIL, `afterSignIn` is not exported.
- [ ] **Step 3: Implement `afterSignIn`** on top of the existing `safeCallback`. In `SignInForm.finish`, use the user returned by `refresh()` for the role.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Show the header on phones.** In `TopNav`, remove `hidden md:block` from `<header>`; the hub links, Search and theme buttons keep their place from `md` up and are hidden below it. The phone header is the wordmark, a theme button and `UserMenu`, 56 px high.
- [ ] **Step 6: Update `UserMenu`.** The signed-out link is `/auth/signin?from=<current path and query>`. Show "Admin console" (`/admin`) and "Review queue" (`/admin/updates`) only when `role === "ADMIN"`. The trigger gets `aria-expanded` and a 44 px target; Escape closes the menu and returns focus to the trigger.
- [ ] **Step 7: Correct the Power canvas height on phones** for the new 56 px header, so the date slider stays above the Ask bar.
- [ ] **Step 8: Write `e2e/account.spec.ts`** for both projects (Pixel 7 and Desktop Chrome), with `/api/auth/me` answered by `page.route`:
  - signed out on `/elections`: a link named "Sign in" is visible and its `href` is `/auth/signin?from=%2Felections`;
  - role `ADMIN`: opening "User menu" shows "Admin console"; Escape hides it and the trigger has focus;
  - role `MODERATOR`: "Admin console" is absent;
  - `/power-explorer` on Pixel 7: the date slider's bounding box does not overlap the Ask bar's.
- [ ] **Step 9: Run** `npm run build -w frontend && npm run e2e -w frontend -- account`. Expected: PASS.
- [ ] **Step 10: Commit** `fix(auth): sign in and admin console reachable on every screen size [skip ci]`

### Task 2: Instant feedback on hub pages

**Files:**
- Create: `frontend/src/components/shell/PageSkeleton.tsx`; `loading.tsx` in `frontend/src/app/` under `acts`, `bureaucracy`, `citizen-action`, `constitution`, `coverage`, `democracy-live`, `elections`, `judiciary`, `learn`, `parties`, `representatives`, `timeline`
- Test: `frontend/src/app/__tests__/loading.test.ts`

**Interfaces:**
- Produces: `PageSkeleton(): JSX.Element`. Each `loading.tsx` is one line: `export { PageSkeleton as default } from "@/components/shell/PageSkeleton";`

- [ ] **Step 1: Write the failing test** `loading.test.ts`, reading the `app` folder from disk:
  - every folder listed above has a `loading.tsx`;
  - no `loading.tsx` exists in `app/` itself or in any folder whose `page.tsx` contains `notFound(`. The failure message is "a loading state would turn this 404 into a 200".
- [ ] **Step 2: Run** `npm test -w frontend -- loading`. Expected: FAIL, files missing.
- [ ] **Step 3: Implement `PageSkeleton`** from the existing `ui/Skeleton`: a title bar, two text lines and three blocks, inside `role="status"` with the visually hidden text `t("shell.loading")` = "Loading page".
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Check by hand** on `next start`: with the backend delayed by 2 s, tapping Elections shows the skeleton at once, and `curl -o /dev/null -w '%{http_code}' localhost:3100/p/unknown` prints `404`.
- [ ] **Step 6: Commit** `feat(shell): loading state on every hub page [skip ci]`

### Task 3: Let the CDN keep public hub pages

**Files:**
- Modify: `frontend/next.config.mjs`, `docs/deployment.md`
- Test: `frontend/src/lib/api/__tests__/cache-headers.test.ts`

Background: these pages are dynamic, so Next answers `private, no-store` and that beats a `Cache-Control` set in `next.config.mjs`. Vercel reads `Vercel-CDN-Cache-Control` first, and Next does not set that one. Whether it survives on a dynamic page is **not confirmed**; steps 4 and 5 find out.

- [ ] **Step 1: Write the failing tests** (extend the `cacheControl` helper with a header-name argument):
  - `Vercel-CDN-Cache-Control` equals `FACT_CACHE` for `/constitution`, `/parties`, `/elections`, `/judiciary`, `/coverage`, `/representatives`, `/bureaucracy`, `/timeline`, `/acts` and `/learn`;
  - it is undefined for `/`, `/admin`, `/auth/signin`, `/report/abc`, and for every `COVERAGE_PAGES` path with the flag both on and off;
  - the 600-second rule holds for the new value.
- [ ] **Step 2: Run** `npm test -w frontend -- cache-headers`. Expected: FAIL.
- [ ] **Step 3: Add the header rule** in `next.config.mjs` and run the test again. Expected: PASS.
- [ ] **Step 4: Push the branch and wait for its Vercel preview.** Request `/elections`, `/constitution` and `/judiciary` twice each. Expected: the second answer has `x-vercel-cache: HIT`. `/me` stays `MISS` with `private, no-store`.
- [ ] **Step 5: Decide from the result.** On `HIT`, keep it and note the result in `docs/deployment.md`. Otherwise revert the rule and its tests, record the finding in the same file, and leave caching to phase 2. Do not remove `force-dynamic` in this phase: that would make `next build` call the backend.
- [ ] **Step 6: Check failure behaviour** if the header is kept: when the backend is down, a page renders its empty state, and the CDN may keep it for up to 2 minutes. Write that limit in `docs/deployment.md`.
- [ ] **Step 7: Commit** `perf(cache): CDN keeps public hub pages for up to two minutes [skip ci]`

### Task 4: Location search and the dead font request

**Files:**
- Modify: `frontend/src/middleware.ts`, `frontend/src/components/representatives/RepresentativeDiscovery.tsx`, `frontend/src/app/globals.css`, `frontend/messages/en.json`
- Test: `frontend/src/__tests__/middleware.test.ts`, `frontend/e2e/location.spec.ts`

- [ ] **Step 1: Write the failing test:** the middleware's answer for `/representatives` has `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`.
- [ ] **Step 2: Run** `npm test -w frontend -- middleware`. Expected: FAIL, `geolocation=()`.
- [ ] **Step 3: Change the header,** and run again. Expected: PASS.
- [ ] **Step 4: Replace `alert(...)`** with a `role="alert"` paragraph, `t("reps.locationDenied")` = "Location is off or not allowed. Search by PIN code or State instead." A failed fetch inside the location callback also ends the loading state.
- [ ] **Step 5: Write `e2e/location.spec.ts`:** permission granted at 26.91, 75.79 with the discover call stubbed to one MP shows that MP; permission refused shows the message and an enabled Search button.
- [ ] **Step 6: Try the real endpoint** `GET /api/representatives/discover?lat=26.91&lng=75.79`. If it cannot resolve a point to a constituency, remove the "By Current Location (GPS)" option and `location.spec.ts` in this task instead of shipping a button that finds nothing, and keep the header closed.
- [ ] **Step 7: Delete the `@import url('https://fonts.googleapis.com/...')`** at the top of `globals.css`. The security policy already blocks it, so nothing changes on screen.
- [ ] **Step 8: Run** `npm test -w frontend && npm run e2e -w frontend -- location`. Expected: PASS.
- [ ] **Step 9: Commit** `fix(representatives): location search works or is not offered; drop the blocked font import [skip ci]`

### Task 5: Seat totals add up

**Files:**
- Create: `shared/src/data/lok-sabha-results.ts`, `backend/scripts/fix-others-seats.ts`
- Modify: `backend/prisma/seed.ts`, `backend/prisma/seed-political.ts`, `frontend/src/components/elections/ParliamentSeats.tsx`
- Test: `backend/src/lib/data/__tests__/lok-sabha-results.test.ts`, `frontend/src/components/elections/__tests__/parliament-seats.test.tsx`

Cause: the full tables for 2014, 2019 and 2024 total 543. The history block in `seed.ts` then adds a "Left" row to each without reducing "Others".

**Interfaces:**
- Produces: `LOK_SABHA_RESULTS: { year: 2014 | 2019 | 2024; party: string; color: string; seats: number; voteShare: number | null }[]`

- [ ] **Step 1: Write the failing test:** for each of the three years the seats total exactly 543, and "Others" is 126 (2014), 63 (2019) and 83 (2024).
- [ ] **Step 2: Run** `npm test -w backend -- lok-sabha-results`. Expected: FAIL, module missing.
- [ ] **Step 3: Move the three tables** into the shared file, with the Left rows (11, 6, 5) and the corrected Others. Both seeds import it, and the history block skips these three years. Keep the live colours and vote shares. "Others" vote share becomes `null`, because the stored share still includes the Left.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Write `fix-others-seats.ts`:** in one transaction it updates only the three "Others" rows, and only where the seats still equal 137, 74 and 88. It prints before and after, and stops without writing if any year would not total 543. Running it twice changes nothing.
- [ ] **Step 6: Remove the alliance totals above the hemicycle** (NDA, INDIA, Others). They come from party lists typed into the component and are wrong. Test: the markup contains "543 Seats" for a full table and does not contain "NDA". The party legend stays.
- [ ] **Step 7: Run** `npm test -w frontend -- parliament-seats`. Expected: PASS.
- [ ] **Step 8: Commit** `fix(elections): Lok Sabha party totals add up to 543 [skip ci]`

### Task 6: Ship and verify

- [ ] **Step 1: Run everything:** `npm run typecheck` and `npm test` in both workspaces, `npm run lint -w frontend`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`, `npm run e2e -w frontend`. Expected: all pass. A failure that also happens on `main` is reported, not hidden.
- [ ] **Step 2: Merge to `main` and push** with HEAD's subject ending in `[skip ci]`. Vercel builds the frontend from the push.
- [ ] **Step 3: Back up, then run `fix-others-seats.ts`** against the live database through the backend image. Expected: 126, 63 and 83, each year 543. Then rebuild the backend and worker in the deploy clone, as in `docs/deployment.md`.
- [ ] **Step 4: Check the live site** at 390 and 1440 px: Sign in visible; `/elections` shows 543 seats; tapping between hubs shows the skeleton; cache headers as decided in Task 3; `/admin` signed out redirects to sign-in; `/p/unknown` answers 404. Record Power and Elections load times next to the "Now" column in the spec.

## Known and left for later

- The State table's alliance totals (298/232/13) and the `/graph` totals (293/234/16) still disagree. Neither has a recorded source. Phase 4 rebuilds both from Election Commission data.
- The Left's seat counts (11, 6, 5) are kept as stored and have not been checked against Election Commission reports. Phase 4 does that.
- Loading feedback on person, office and place pages comes in phase 4.
