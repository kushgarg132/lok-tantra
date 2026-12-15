---
baseline_commit: 1ec2fd2
---

# Story 2.2: Career Path

Status: ready-for-dev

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

- [ ] **Task 1: Store date setter** (AC: 4, 9)
  - [ ] 1.1 `powerExplorerStore.ts`: `setActiveDate(date: string)` sets `activeDate`, then `await loadGraph()`. `focusOffice(date, positionId)` (or do it in the caller): `await setActiveDate(date)`, then if `nodes` has `positionId` → `focusNode(positionId)`, else set a `notice` string for the live region. Store tests in `frontend/src/store/__tests__/powerExplorerStore.test.ts` (existing file, node env, mocked `apiFetch`): date set + fetch URL has the new date; node present → focused; node absent → root kept + notice; failed load → `loadedDate` unchanged.
- [ ] **Task 2: Career Path body** (AC: 1–3, 5, 7, 8)
  - [ ] 2.1 Pure helpers in `profile-model.ts` (tested): `mechanismLabel(m)` (known values `elected`, `appointed`, `succeeded`, `reshuffled` → t() labels; unknown → the value with the first letter upper-cased; null → "Mechanism not recorded"), `careerNote(tenures, date)` (AC 7, uses the same inclusive-ends rule as the backend's `isActiveOn`: start ≤ date and (no end or end ≥ date)).
  - [ ] 2.2 `ProfileSheet.tsx` career body: list of steps (no arrows/connectors), each: Office title as a text `Button`-style link (44 px target), dates with `≈` + sr-only/title text when approximate, mechanism label, institution name, "Source: Official records" in the data role. All strings via `t()` (new `profile.career.*` keys in `frontend/messages/en.json`).
  - [ ] 2.3 Tap → `focusOffice(startDate, positionId)` and `openProfile({ ...profile, snap: "peek" })` (Decision 4). Focus goes to the canvas surface `[data-sheet-return]` after the reload so keyboard users land on the graph.
- [ ] **Task 3: Sheet date and minimize** (AC: 4, Decision 3–4)
  - [ ] 3.1 `ProfileSheet.tsx`: fetch with `?date=<loadedDate>`; provenance/footer show `loadedDate`; key includes `snap`; `initialSnap={profile.snap ?? "half"}`.
  - [ ] 3.2 `profile-model.ts` `ProfileRef`: optional `snap`. `keepProfile` unchanged.
- [ ] **Task 4: Date visible + Return to today** (AC: 9)
  - [ ] 4.1 `frontend/src/app/power-explorer/page.tsx` subtitle: drop "at today's date" (server component can't read the store). In `PowerExplorer.tsx` (client) render a small date line from `loadedDate` (data role, `t()`), plus a "Return to today" `Button` when `activeDate !== todayInIndia()` that calls `setActiveDate(todayInIndia())`.
- [ ] **Task 5: Institution date window (deferred from 2.1)** (Decision 3)
  - [ ] 5.1 `backend/src/lib/data/profiles.ts`: select `establishedOn`/`abolishedOn` on the Institution branch (check field names in `schema.prisma`); when `windowState(...)` is not null return `null` (route answers 404; the sheet shows "Not in LokTantra's records yet."). Test in `profiles.test.ts`.
- [ ] **Task 6: Verify**
  - [ ] 6.1 `npm run typecheck -w backend && (cd backend && npx vitest run)`, `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`.
  - [ ] 6.2 Browser against a backend with Tenure data: production has none (Story 5.4), so run a local backend on a throwaway Postgres (`docker run … postgres:16-alpine` on a free loopback port, `prisma db push`, `seed.ts` + `seed-political.ts`, insert 2 Positions and 3 Tenures for one Person incl. one `startDateApproximate`) and the Neo4j it needs, or mock the person route in Playwright (`page.route('**/api/graph/person/**', …)`) against the live backend. Check: steps in order, ≈ glyph, tap → date line changes, sheet at peek, focused office or notice; Return to today. Clean up containers and servers by PID.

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

### Debug Log References

### Completion Notes List

### File List

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
