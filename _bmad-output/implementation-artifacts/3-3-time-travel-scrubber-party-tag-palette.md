# Story 3.3: Time Travel Scrubber & Party-Tag Palette

Status: done

## Story

As a user,
I want to drag a scrubber to any date from 1947 to today and see the power graph reorganize,
so that I can explore how India's power structure evolved over time.

Implements: FR-7, UX-DR1, UX-DR7. Mode: **anchored** with a **lite drag render**. Decision record `_bmad-output/planning-artifacts/decision-3-1-scrub-performance.md`; Kush approved it on 2026-12-16.

## Acceptance Criteria

1. A `time-travel-scrubber` component renders below the graph canvas: an anchored track with a thumb.
2. The track runs from 1947-08-15 to today. A date readout in the data font updates in real time while the thumb is dragged.
3. Year-only (approximate) dates show the ≈ glyph.
4. During a drag, the client-side Tenure resolver re-renders node occupants optimistically, with no server call.
5. On release, `GET /api/graph/temporal?date=<selectedDate>` validates and replaces the optimistic state.
6. `usePowerExplorerStore` holds the optimistic date while dragging (`scrubDate`) and sets `activeDate` on release (validated).
7. The party-tag palette has 6 hues at 250°, 266°, 282°, 298°, 314° and 330° (30% saturation, 48% lightness), plus an overflow neutral gray.
8. Party-tag slots are assigned in alphabetical order of party abbreviation; parties after the sixth get the gray.
9. Party-tag colors are re-assigned when the set of visible parties changes, including during time travel.
10. Anchored: the thumb snaps to known Tenure transition dates; a date between transitions shows the prior state.

## Tasks / Subtasks

- [x] **Task 1: `scrub-model.ts`, pure** (AC 2, 3, 10)
  - [x] 1.1 `scrubAnchors(nodes, tenures, today)` collects the transition dates, sorted and unique, from `SCRUB_START` (1947-08-15) to today:
    - each tenure's start, and the day after its end
    - each node's `establishedOn`, and the day after its `abolishedOn`
    - `SCRUB_START` and today
    - Each anchor is `approximate` when a tenure with `startDateApproximate` starts on it.
  - [x] 1.2 `anchorIndexAt(anchors, date)` returns the last anchor at or before `date` (the prior state).
  - [x] 1.3 `resolveGraphAt(nodes, tenures, date)` returns the node list with `state` and the holder fields of each Office and Institution replaced by `resolveNodeStatesAtDate` (Story 3.2).
  - [x] 1.4 `scrubLabel(anchor)` gives `≈ YYYY` for an approximate anchor, else the date.
- [x] **Task 2: Store** (AC 6)
  - [x] 2.1 Add `scrubDate: string | null` and `scrubLite: boolean`, with `setScrub(date, lite)`.
  - [x] 2.2 `commitScrub(date)` runs `setActiveDate(date)` (the server load), then clears `scrubDate`, also on failure, so the graph falls back to the loaded data.
- [x] **Task 3: Graph patch path** (AC 4, 9; decision point 2)
  - [x] 3.1 When `scrubDate` changes, build `toElements` from `resolveGraphAt(...)` and patch the data and state class of each existing node in one `cy.batch`. This is no relayout, and the party slots are recomputed from the parties visible at that date. When `scrubDate` returns to null, patch back from the store nodes at `loadedDate`.
  - [x] 3.2 `scrubLite` toggles the `scrubbing` class on all elements: no labels, no image layers, while the shape, border and state treatment stay.
  - [x] 3.3 `CitationTargets` and `CollapseButtons` are hidden while scrubbing.
- [x] **Task 4: `TimeTravelScrubber.tsx`** (AC 1, 2, 3, 10)
  - [x] 4.1 A native `<input type="range">` over the anchor indexes, which gives keyboard and screen-reader support. It has `aria-valuetext` (the readout) and a 44 px touch height.
  - [x] 4.2 `input`: set the scrub date with lite on, then after a 150 ms pause set lite off (full cards).
  - [x] 4.3 Pointer release commits at once. A keyboard `change` commits after a 400 ms debounce.
  - [x] 4.4 Placed below the canvas in `PowerExplorer`; the canvas height shrinks by the scrubber's height.
- [x] **Task 5: Tests and checks**:
  - model tests
  - store tests (commit success and failure)
  - typecheck, `check:boundaries`, a build
  - frontend only, so Vercel builds on push

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor).

- [x] [Review][Patch] A redraw during a scrub drops the scrub date: the data effect re-runs on `nodes`/`tenureCache`/`activeDate` (an expand, or a load landing during a new drag) and draws at `activeDate`, while the patch effect only re-runs on `[scrubDate, scrubLite]`; new elements also miss the `scrubbing` class [frontend/src/components/power-explorer/PowerExplorerGraph.tsx:~222]
- [x] [Review][Patch] Commit runs only on pointerup or a step-key keyup: a value change from assistive tech, voice control or a lost pointerup never commits, so `scrubDate` sticks, overlays stay hidden and no server graph loads [frontend/src/components/power-explorer/TimeTravelScrubber.tsx:~44]
- [x] [Review][Patch] Scrub state survives an unmount: cleanup clears the timers but not `scrubDate`/`scrubLite` in the global store [frontend/src/components/power-explorer/TimeTravelScrubber.tsx:~27]
- [x] [Review][Patch] `<output>` is an implicit live region, so screen readers hear each step twice (with `aria-valuetext`) [frontend/src/components/power-explorer/TimeTravelScrubber.tsx:~72]
- [x] [Review][Defer] Photos are not preloaded around the scrubbed date (decision record follow-up, not a story task) — deferred
- [x] [Review][Defer] Person nodes and edges keep present-day data during a scrub [frontend/src/components/power-explorer/scrub-model.ts] — deferred
- [x] [Review][Defer] Anchors come only from the loaded graph's tenures, so the track changes after a commit or expand — deferred, matches decision record "known transitions"
- [x] [Review][Defer] Canvas height uses fixed chrome estimates; short landscape viewports and no-`dvh` browsers can cover the scrubber [frontend/src/components/power-explorer/PowerExplorer.tsx] — deferred
- [x] [Review][Defer] After a failed commit, Retry reloads the old date, not the scrubbed one — deferred

## Dev Notes

- The palette (AC 7–9) already exists:
  - `PARTY_TAG_COLORS` in `graph-model.ts`: slot 0 is the gray, slots 1–6 are the hues; `#62569F` is hsl(250°, 30%, 48%).
  - `assignPartySlots` runs on every `toElements` call.
  - The AC's "slots 0–5, slot 6 gray" is the same rule with a different index base. This story adds the per-scrub-date recompute (AC 9).
- Dates: use `atDay` (UTC midnight) via the resolver, never `new Date(y, m, d)` (3.2 review deferral).
- Story 3.4 owns time-rewind motion and the focused-anchor rule; here, release does a plain reload.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- Anchored scrubber: a native range over 194 anchors on prod data (1947-08-15 to today). Arrow, Home and End keys step through the transitions.
- AC 6 deviation, by design: while dragging, the optimistic date lives in `scrubDate`, not `activeDate`. `activeDate` drives the full reload and relayout effect, so setting it on every tick would reload the graph. `activeDate` is set on release via `commitScrub` → `setActiveDate`.
- Patch path: on each tick, `resolveGraphAt` → `toElements` → patch each node's data and state class in one `cy.batch`, with no relayout. While lite, only nodes whose state, holder or party slot changed are touched. At the 150 ms pause, every card is redrawn, with party slots recomputed for the parties visible at that date (AC 9).
- Layout fix found in the browser: below md, the fixed Ask bar and bottom nav (about 120 px) covered the scrubber, and the page's `100vh - 12rem` canvas already ran under them. Canvas heights now fit the viewport (`100dvh - 22.5rem - safe area` below md, `100dvh - 17.5rem` from md), and the minimum height dropped from 480 to 260 px, so a 360×640 phone still shows the scrubber.
- Checked in headless Chromium at 390×844, 360×640 and 1280×800 against the prod API:
  - a drag makes 0 server calls; the readout updates
  - lite cards while moving; full client-resolved cards after a pause
  - one `/api/graph/temporal?date=<snapped>` call on release
  - Home → 1947-08-15
- Checks: frontend 161 tests passed, typecheck, `check:boundaries` and `next build` are clean.

### File List

- frontend/src/components/power-explorer/scrub-model.ts (new)
- frontend/src/components/power-explorer/TimeTravelScrubber.tsx (new)
- frontend/src/components/power-explorer/__tests__/scrub-model.test.ts (new)
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx (patch path, lite styles, overlays hidden while scrubbing, min height)
- frontend/src/components/power-explorer/PowerExplorer.tsx (scrubber placement, canvas height)
- frontend/src/components/power-explorer/GraphSkeleton.tsx (min height)
- frontend/src/store/powerExplorerStore.ts, frontend/src/store/__tests__/powerExplorerStore.test.ts
- frontend/messages/en.json

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented. Status → review.
- 2026-12-16: Code review (3 layers): 4 patches applied (scrub date kept through redraws, settle commit for non-pointer changes plus blur, scrub reset on unmount, no live region on the readout), 5 deferred. Status → done.
