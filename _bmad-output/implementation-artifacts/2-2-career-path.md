---
baseline_commit: 1ec2fd2
---

# Story 2.2: Career Path

Status: done

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 2 (Story 2.2), FR-3, UX-DR7 (stub), EXPERIENCE.md Voice & Tone + Interaction (career-path tap), review-neutrality.md finding 5, and the Story 2.1 code, review and deferred work. -->

## Story

As a user,
I want to see a Person's sequence of prior Tenures in chronological order,
so that I can understand their political trajectory and how they reached their current position.

## Acceptance Criteria

1. The Career Path section of a Person profile lists all the Person's Tenures, earliest first (order already returned by `GET /api/graph/person/:id`).
2. Each step shows: the Office title (a button: AC 4), start date – end date (or "present"), and the mechanism of transition as a plain label (e.g. "Elected", "Appointed"). A missing mechanism reads "Mechanism not recorded".
3. A year-only start date (`startDateApproximate`) shows the approximate glyph `≈` with the text "Date is approximate — only the year is recorded." available to screen readers and on hover/long-press (UX-DR7 stub; full scrubber glyph is Epic 3).
4. Activating a step's Office title: (a) sets the Time Travel date in the store to that Tenure's start date, (b) reloads the graph at that date and focuses (centres on) that Office node, (c) minimizes the profile sheet to peek (below `md`; the `md`+ side panel stays as is). No time-rewind animation (Epic 3): the graph re-fetches at the new date.
5. Facts only: no narrative framing, no "rose/fell/promoted/demoted", no arrows, ladder or ascent visuals; steps are a plain list with equal weight (review-neutrality.md finding 5).
6. Data comes only from `GET /api/graph/person/:id` (Story 2.1).
7. A Person with exactly one Tenure shows it with the note "Current and only recorded position." when that Tenure is active on the selected date; otherwise "Only recorded position."
8. Each step has a provenance line "Source: Official records" (Tenure has no per-row source today; see Dev Notes).
9. The page and sheet always show the date the graph is drawn for: the page subtitle no longer says "today's date", and when the selected date is not today a "Return to today" button restores today's graph.

## Engineering decisions (made in this story)

1. **First date setter.** No code sets `activeDate` yet (the 2.1 review found this). This story adds `setActiveDate(date)` to `usePowerExplorerStore`: it sets `activeDate` and runs `loadGraph()`. It is the API the Epic 3 scrubber will call; don't build any scrubber UI here.
2. **Centring when the Office is not in the national graph.** The base graph is depth 2 from the Prime Minister. After the reload, if the Office node is present, `focusNode(id)` (camera follows focus, Story 1.7). If it is not present, keep the root focus and announce in the existing live region: "<Office> is not in the national view for <date>." Don't build a path-finding load. **Owner to confirm** (Questions).
3. **Sheet and canvas use the same date.** The 2.1 review deferred "sheet and canvas can show different dates if a date-change reload fails" to the first date setter, which is this story. The profile fetch uses `loadedDate` (the date the canvas is drawn for), not `activeDate`; while a load is in flight the sheet keeps its data. Also fold in the other deferred item that this story makes reachable: the Institution profile ignores the date (`windowState` in `backend/src/lib/data/profiles.ts`, same rule as Positions).
4. **Minimize = remount at peek.** The shared `Sheet` keeps its snap internally. `ProfileRef` gains an optional `snap?: "peek"`; ProfileSheet passes it as `initialSnap` and includes it in the Sheet `key`, so a career tap remounts the sheet at peek. Don't add a controlled-snap API to `Sheet`.

## Tasks / Subtasks

- [x] **Task 1: Store date setter** (AC: 4, 9)
  - [x] 1.1 `powerExplorerStore.ts`: `setActiveDate(date: string)` sets `activeDate`, then `await loadGraph()`. `focusOffice(date, positionId)` (or do it in the caller): `await setActiveDate(date)`, then if `nodes` has `positionId` → `focusNode(positionId)`, else set a `notice` string for the live region. Store tests in `frontend/src/store/__tests__/powerExplorerStore.test.ts` (existing file, node env, mocked `apiFetch`): date set + fetch URL has the new date; node present → focused; node absent → root kept + notice; failed load → `loadedDate` unchanged.
- [x] **Task 2: Career Path body** (AC: 1–3, 5, 7, 8)
  - [x] 2.1 Pure helpers in `profile-model.ts` (tested): `mechanismLabel(m)` (known values `elected`, `appointed`, `succeeded`, `reshuffled` → t() labels; unknown → the value with the first letter upper-cased; null → "Mechanism not recorded"), `careerNote(tenures, date)` (AC 7, uses the same inclusive-ends rule as the backend's `isActiveOn`: start ≤ date and (no end or end ≥ date)).
  - [x] 2.2 `ProfileSheet.tsx` career body: list of steps (no arrows/connectors), each: Office title as a text `Button`-style link (44 px target), dates with `≈` + sr-only/title text when approximate, mechanism label, institution name, "Source: Official records" in the data role. All strings via `t()` (new `profile.career.*` keys in `frontend/messages/en.json`).
  - [x] 2.3 Tap → `focusOffice(startDate, positionId)` and `openProfile({ ...profile, snap: "peek" })` (Decision 4). Focus goes to the canvas surface `[data-sheet-return]` after the reload so keyboard users land on the graph.
- [x] **Task 3: Sheet date and minimize** (AC: 4, Decision 3–4)
  - [x] 3.1 `ProfileSheet.tsx`: fetch with `?date=<loadedDate>`; provenance/footer show `loadedDate`; key includes `snap`; `initialSnap={profile.snap ?? "half"}`.
  - [x] 3.2 `profile-model.ts` `ProfileRef`: optional `snap`. `keepProfile` unchanged.
- [x] **Task 4: Date visible + Return to today** (AC: 9)
  - [x] 4.1 `frontend/src/app/power-explorer/page.tsx` subtitle: drop "at today's date" (server component can't read the store). In `PowerExplorer.tsx` (client) render a small date line from `loadedDate` (data role, `t()`), plus a "Return to today" `Button` when `activeDate !== todayInIndia()` that calls `setActiveDate(todayInIndia())`.
- [x] **Task 5: Institution date window (deferred from 2.1)** (Decision 3)
  - [x] 5.1 `backend/src/lib/data/profiles.ts`: select `establishedOn`/`abolishedOn` on the Institution branch (check field names in `schema.prisma`); when `windowState(...)` is not null return `null` (route answers 404; the sheet shows "Not in LokTantra's records yet."). Test in `profiles.test.ts`.
- [x] **Task 6: Verify**
  - [x] 6.1 `npm run typecheck -w backend && (cd backend && npx vitest run)`, `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`.
  - [x] 6.2 Browser against a backend with Tenure data: production has none (Story 5.4), so run a local backend on a throwaway Postgres (`docker run … postgres:16-alpine` on a free loopback port, `prisma db push`, `seed.ts` + `seed-political.ts`, insert 2 Positions and 3 Tenures for one Person incl. one `startDateApproximate`) and the Neo4j it needs, or mock the person route in Playwright (`page.route('**/api/graph/person/**', …)`) against the live backend. Check: steps in order, ≈ glyph, tap → date line changes, sheet at peek, focused office or notice; Return to today. Clean up containers and servers by PID.

### Review Findings

- [x] [Review][Decision] Approximate start dates land the graph on a placeholder day (e.g. 1977-01-01), possibly before the person held the Office, so the previous holder shows. Resolved (Kush, 2026-12-15): load 31 December of that year, or the end date if earlier (`careerDate` in profile-model.ts); the aria-label says so.
- [x] [Review][Decision] "Reshuffled" mechanism label sits against the Voice & Tone rule ("no rise/fall/reshuffle framing"). Resolved (Kush, 2026-12-15): neutral label "Portfolio change".
- [x] [Review][Patch] Failed date load leaves `activeDate` ahead of `loadedDate`: expands fetch the wrong date, citations stamp it, "Return to today" shows on a today graph — restore `activeDate` when the load fails [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] "Return to today" compares against `todayInIndia()` at render: SSR/CSR hydration mismatch — compute today on the client after mount and compare with `loadedDate` [frontend/src/components/power-explorer/PowerExplorer.tsx]
- [x] [Review][Patch] Career tap for the already-loaded date reloads anyway (drops expansions, closes the citation) — skip the reload when `loadedDate === date` and no error [powerExplorerStore.ts]
- [x] [Review][Patch] "Not in the national view" notice reaches screen readers only — also show it in the date bar [PowerExplorer.tsx]
- [x] [Review][Patch] Same notice twice is not re-announced — clear the live region before setting the same text [AccessibilityCompanionList.tsx]
- [x] [Review][Patch] Focus moved to the canvas after a slow load even if the user moved on — only when this tap is still the latest and the sheet still shows that profile [frontend/src/components/power-explorer/ProfileSheet.tsx]
- [x] [Review][Patch] At md+ every career tap remounts the side panel (slide-in replays, scroll resets, focus to ×) — key the career-tap remount below md only (Decision 4) [ProfileSheet.tsx]
- [x] [Review][Patch] AC 3: on touch the approximate text is invisible (sr-only + `title`) — render it visibly under the dates [ProfileSheet.tsx]
- [x] [Review][Patch] Office/Institution outside its existence window: Institution answers 404 "Not in LokTantra's records yet", a Position under it still answers 200 — both answer 404 with `reason: "not-established" | "discontinued"`, the sheet shows "This Office didn't exist yet on the selected date." / "This Office was discontinued by the selected date." [backend/src/lib/data/profiles.ts, routes/graph.ts, ProfileSheet.tsx]
- [x] [Review][Patch] Unknown mechanism values shown raw ("By_election", untrimmed) — trim, lower-case lookup, underscores to spaces [frontend/src/components/power-explorer/profile-model.ts]
- [x] [Review][Patch] Career rows keyed `positionId-startDate` can collide — key with the index [ProfileSheet.tsx]
- [x] [Review][Patch] Source line not in the data role; page subtitle a raw literal with slate classes — `labelCaps`/`font-body` on the source line, subtitle through `t()` with Gazette tokens [ProfileSheet.tsx, frontend/src/app/power-explorer/page.tsx]
- [x] [Review][Defer] "Source: Official records" on every Tenure without a per-row source (AC 8 fallback) — deferred to Story 5.4's feed provenance
- [x] [Review][Defer] `≈` glyph has no `time-marker-approximate` colour token — deferred to Epic 3 (UX-DR7 full)
- [x] [Review][Defer] No component tests for the career list, peek remount, Return to today — deferred, frontend vitest has no jsdom; covered by the manual Playwright run

## Dev Notes

### What already exists (reuse)

- `ProfileSheet.tsx` (2.1 + review): sections, per-profile key `${kind}:${id}`, 404 state, career body is a plain list today (`ProfileSheet.tsx` ~line 100) — replace it.
- `profile-model.ts`: `ProfileRef`, `keepProfile`, `sectionsFor`, `profileProvenance` (t()).
- `ProfileTenure` (shared): `positionId, positionTitle, institutionName, startDate, endDate, startDateApproximate, mechanism`.
- Store: `activeDate`, `loadedDate`, `loadGraph` (sequence-guarded, failure keeps the last graph), `focusNode`, live-region announcements in `AccessibilityCompanionList` (Story 1.7). Camera follows `focusedNodeId` via `followFocus` (1.7 review).
- Backend `tenure-rules.ts`: `isActiveOn`, `windowState` (single home of date rules). Frontend has no copy: `careerNote` must match `isActiveOn`'s inclusive ends; note it in a comment.
- Office graph node id = Position id (2.1 dev notes).

### Guardrails

- Voice & Tone (EXPERIENCE.md): factual sentences, no rise/fall/reshuffle story; "Date is approximate — only the year is recorded." verbatim.
- Neutrality: identical step layout for every Person; party never affects anything here.
- Gazette tokens and `t()` for every string; 44 px targets; no new dependencies.
- Mechanism source: Tenure has no source column. Don't add one (Story 5.4 owns the feed's provenance); "Source: Official records" is the AC 8 fallback.

### Previous story intelligence

- 2.1: profile fetch effect keyed on kind/id/date; load tagged with `kind:id` to avoid stale flashes — extend the tag with the date.
- 2.1 review: "Held by" passes `opener: [data-sheet-return]`; do the same for career taps.
- 1.5/1.7: `loadGraph` resets focus to the root and clears expansions; `focusNode` on a non-root node expands it.

### Questions for Kush (defaults taken above)

1. Decision 2: if the Office isn't in the national (depth-2) view at that date, keep the PM focused and say so, rather than loading a path to it.
2. AC 4(c): minimize to peek (default) rather than close the sheet.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.2, UX-DR7]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Voice & Tone, #Component Patterns (Time Travel scrubber), #Interaction]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/review-neutrality.md#5]
- [Source: _bmad-output/implementation-artifacts/2-1-profile-sheet-component.md (Review Findings, deferred), deferred-work.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5): frontend subagent in a worktree; backend Task 5 and verification by the lead session.

### Debug Log References

### Completion Notes List

- Defaults approved by Kush (2026-12-15): Office not in the depth-2 view → root stays focused + live-region notice; career tap minimizes to peek.
- Store: `setActiveDate`, `focusOffice(date, positionId, title)` (no-op when the load fails or is superseded), `notice` cleared on the next load; announced by the companion list's live region only.
- Career Path: plain list, title button (44 px, "Show {office} on the graph at {date}"), ≈ + sr-only/title text, mechanism labels, single-tenure note, "Source: Official records". Profile fetch, provenance and footer use `loadedDate`; load tag includes the date.
- Deviations: Sheet key adds a career-tap counter (a second tap at peek must re-minimize); fetch effect keyed on kind/id, not the profile object (avoids a refetch at the old date per tap); page subtitle reads "on the date shown below".
- Backend Task 5: Institution profile null outside its existence window (abolition day still shown); test added.
- Checks: backend 562 passed / 7 skipped, frontend 117 passed, typechecks, build, boundaries ok. Browser 390×844 with person/office routes intercepted: steps in order, ≈ text verbatim, PM step → date 2014-05-26, sheet 120 px, PM focused, keyboard focus on canvas; unknown office → notice announced; Return to today restores 2026-12-15.
- Not checked: md+ side panel after a career tap; `title` tooltip doesn't show on mobile long-press (sr-only text still read).

### File List

- backend/src/lib/data/profiles.ts
- backend/src/lib/data/__tests__/profiles.test.ts
- frontend/src/store/powerExplorerStore.ts
- frontend/src/store/__tests__/powerExplorerStore.test.ts
- frontend/src/components/power-explorer/profile-model.ts
- frontend/src/components/power-explorer/__tests__/profile-model.test.ts
- frontend/src/components/power-explorer/ProfileSheet.tsx
- frontend/src/components/power-explorer/PowerExplorer.tsx
- frontend/src/components/power-explorer/AccessibilityCompanionList.tsx
- frontend/src/app/power-explorer/page.tsx
- frontend/messages/en.json

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-15: Implemented (dev-story). Status → review.
