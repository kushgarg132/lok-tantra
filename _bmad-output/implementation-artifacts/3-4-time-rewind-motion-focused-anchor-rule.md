# Story 3.4: Time-Rewind Motion & Focused-Anchor Rule

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Story 3.4 (UX-DR15, UX-DR16, UX-DR17), DESIGN.md "Elevation & Depth" (Focused anchor rule, motion budget, reduced motion), EXPERIENCE.md (time-rewind, state badge, reduced motion rows), decision-3-1-scrub-performance.md, Story 3.3 and its review, and a read of PowerExplorerGraph.tsx, powerExplorerStore.ts, graph-model.ts, scrub-model.ts, nodes/card.ts and graph.service.ts on 2026-12-16. -->

## Story

As a user,
I want the graph to animate smoothly when the date changes, with offices staying put while occupants swap underneath,
so that I perceive the Constitution as the stable machine and people as transient occupants.

Implements: UX-DR15, UX-DR16, UX-DR17. Builds on Story 3.3 (anchored scrubber, lite drag render, `patchScrub`).

## Acceptance Criteria

1. `time-rewind` runs when a scrub settles (the 150 ms pause, where full cards come back) and when it is released. Office and Institution nodes keep their positions: no relayout, no camera move. Occupant data (name, photo, party chip) cross-fades to the new occupant within ~400 ms.
2. Offices that become `not-established` (or `discontinued`) at the new date fade to the ghost treatment (opacity and dashed border from `stateStyles`). Offices going from ghost to established fade back in.
3. Offices that become `vacant` show the vacant treatment; the prior occupant's data fades out.
4. Focused-anchor rule: the Focused node stays Focused and the camera stays where it is through the rewind, including the server load on release. If the Focused node is a Person node, focus moves to the Office that Person holds at the new date (today the temporal graph has no Person nodes, see Dev Notes, so this is a guarded rule).
5. An Office whose occupant changes keeps its depth layer (Focused, Connected or Field). The new occupant is never made Focused automatically; it becomes Focused only when the user taps it.
6. Under `prefers-reduced-motion: reduce` every time-rewind change is an instant cut. Content changes are identical. Static treatments (ghost opacity, dashed border, Field dimming) stay.
7. All time-rewind transitions finish within 400 ms. Nothing animates while lite cards are drawn (the drag stays at the 3.3 budget).

## Tasks / Subtasks

- [x] Task 1: Release loads the server graph without a relayout or refocus (AC 1, 4, 5)
  - [x] 1.1 Add a store action `rewindTo(date)` in `powerExplorerStore.ts`, used by `commitScrub` instead of `setActiveDate`. It fetches `/api/graph/temporal?date=<date>&depth=2` under the same `loadSeq` guard as `loadGraph`.
  - [x] 1.2 If the response's node id set equals the current base set (`baseNodeIds`), keep the `baseNodeIds` array reference, `focusedNodeId`, `expansions`, the open citation and the profile. Replace node data by id for base nodes, merge `tenures` with `mergeTenures`, resolve nodes added by expansions at the new date with `resolveGraphAt` (they are not in the depth-2 response), and set `activeDate` and `loadedDate`. The graph's data effect then takes its in-place branch (`layoutBaseRef.current === baseNodeIds`), so nothing moves.
  - [x] 1.3 If the id set differs (a structural change from the updater), fall back to today's `loadGraph` behaviour (full layout, focus to root). Leave a short comment why.
  - [x] 1.4 On a failed load, keep the loaded graph and `loadedDate` and set `error` so the existing notice shows Retry. The scrub clears as in 3.3; keeping the client-resolved state is Story 3.5 AC 5.
  - [x] 1.5 Focus transfer: if the focused node has `type === "person"` and is not in the new set, focus the node whose `personId` matches it at the new date; otherwise keep the focus. Unit-test it as a pure helper in `scrub-model.ts`.
- [x] Task 2: The time-rewind motion (AC 1, 2, 3, 6, 7)
  - [x] 2.1 In `PowerExplorerGraph.tsx`, when `patchScrub` draws full cards (lite → full at a pause, a release, or a rewind's data landing), for each node whose `personId`, `state` or `partyTagSlot` changed: animate `text-opacity` and `background-image-opacity` to 0 over 200 ms, then set the new data and state class, then animate back to their style values over 200 ms. Unchanged nodes are not touched.
  - [x] 2.2 Ghost fade: the state class change animates `opacity`, `border-opacity`/`border-style` swap is instant. Use Cytoscape `ele.animate({ style }, { duration })` or stylesheet `transition-property`/`transition-duration` on `node.rewinding` only. Do not put transitions on all nodes: they would also run during drag ticks and graph-traverse depth changes.
  - [x] 2.3 Respect the depth-layer opacity: animate back to the opacity the node's classes give it (read with `n.style("opacity")` after the class change, or `removeStyle` the bypass at the end), never to a hard-coded 1.
  - [x] 2.4 `cy.stop` the node's running animation before starting a new one, so a second settle mid-fade does not queue.
  - [x] 2.5 Reduced motion: one `matchMedia("(prefers-reduced-motion: reduce)")` check (as `traverse()` does); when it matches, apply data and classes at once, no animation.
- [x] Task 3: Tests and checks (AC all)
  - [x] 3.1 Store tests (`src/store/__tests__/powerExplorerStore.test.ts`, mock `apiFetch` as the existing tests do): `rewindTo` keeps `focusedNodeId`, `baseNodeIds` (same reference), `expansions` and updates node data; a different id set falls back to a full load; a failed rewind keeps `loadedDate` and sets `error`; a stale response (newer `loadSeq`) is dropped.
  - [x] 3.2 Pure helper test for the changed-node diff (which nodes need a cross-fade) and the person focus transfer.
  - [x] 3.3 `npm test -w frontend`, `npm run typecheck -w frontend`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`.
  - [x] 3.4 Manual check in a browser (dev server or Playwright): drag, pause and release; the focused office stays centred; occupants cross-fade; with reduced motion emulated, cuts are instant.

## Dev Notes

### Current state (read 2026-12-16)

- `commitScrub(date)` (`powerExplorerStore.ts`) sets `scrubLite: false`, calls `setActiveDate(date)` → `loadGraph()`, then clears `scrubDate`. `loadGraph` replaces `nodes`, `edges`, `tenureCache`, sets a **new** `baseNodeIds` array, `focusedNodeId: rootId`, `expansions: {}`, `citation: null`. The graph's data effect sees a new `baseNodeIds` reference and runs the full `breadthfirst` layout plus `cy.center(focus)`. That breaks AC 1 (offices move) and AC 4 (focus jumps to the PM). This is the main change.
- `patchScrub(cy)` (3.3 review) patches node data and state class in place at `scrubDate` (or `loadedDate`), skipping unchanged nodes while lite; it also toggles the `scrubbing` class. The data effect calls it after any redraw during a scrub. The time-rewind animation belongs here (or in a helper it calls) for the lite → full transition.
- Structure is date-independent: `GraphService.getTemporalSubgraph` (`backend/src/lib/services/graph.service.ts`) walks structural edges from the PM office to depth 2 and only the per-node state changes by date. So the id set is the same across dates unless the updater changed structure; Task 1.2 relies on that, Task 1.3 covers the rest.
- The backend never emits `type: "person"` nodes today (only office and institution; an Office node carries its occupant). `PersonNode.ts` styles exist. AC 4's transfer rule is therefore a guard, not a visible feature yet.
- `stateStyles(theme)` in `nodes/card.ts` holds the ghost and vacant treatments; `node.connected`/`node.field` set opacity by depth. Cytoscape bypass styles from `animate` override classes until removed: clear them (`removeStyle`) at the end or depth changes later will not show.
- `traverse()` in `PowerExplorerGraph.tsx` is the pattern for the reduced-motion check and the 400 ms budget (`TRAVERSE_MS`).

### Must keep

- No animation while `scrubLite` (decision record: the drag budget is met only by lite cards).
- Overlays (`CitationTargets`, `CollapseButtons`) stay hidden while `scrubDate` is set; they come back after the commit clears it.
- `loadSeq` guards: any load started later wins.
- Date bar changes and `focusOffice` keep the full `loadGraph` path (they are navigation, not a rewind).
- The settle-commit and blur-commit behaviour from the 3.3 review (`scrubController`).

### Testing standards

Vitest, node environment, no jsdom (`frontend/vitest.config.ts`). Components are tested through pure helpers or `renderToStaticMarkup`; Cytoscape is not instantiated in tests. Put diff logic in `scrub-model.ts` so it is testable.

### Project Structure Notes

- Files: `frontend/src/store/powerExplorerStore.ts` (+ test), `frontend/src/components/power-explorer/PowerExplorerGraph.tsx`, `scrub-model.ts` (+ test). No backend change, no new dependency.

### References

- epics.md Story 3.4; UX-DR15–17 (epics.md lines 140–144)
- DESIGN.md "The Focused anchor rule", motion budget, reduced motion (ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md §Elevation & Depth)
- EXPERIENCE.md rows "Time Travel scrubber", "State badge", "Reduced motion"
- decision-3-1-scrub-performance.md (lite drag, settle = time-rewind commit)
- Story 3.3 file and its Review Findings

### Open questions

1. Cross-fade of the photo: `background-image-opacity` fades all image layers (photo and chip) together. Fine for v1; a per-layer fade is a later polish.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 5 patch, 3 defer, 9 dismissed.

- [x] [Review][Patch] A swap still fading out applied its older data on complete after a newer patch: unchanged full draws settle a pending swap first (`rewind.pending`) [frontend/src/components/power-explorer/PowerExplorerGraph.tsx]
- [x] [Review][Patch] Same-ids rewind ignored a new rootId or base edges: full load when the root changes or a server edge is missing [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] Focused Person absent at the new date fell back to the root instead of their Office (Task 1.5): `rewindFocus` takes the previous nodes [frontend/src/components/power-explorer/scrub-model.ts]
- [x] [Review][Patch] `lastFull` never pruned: removed nodes dropped, cleared on a full layout [frontend/src/components/power-explorer/PowerExplorerGraph.tsx]
- [x] [Review][Patch] Tests: new root / new base edge fall back to a full load; Person-gone focus transfer [store and scrub-model tests]
- [x] [Review][Defer] Failed rewind snaps the canvas back to the loaded date — deferred, Story 3.5 owns scrub edge states
- [x] [Review][Defer] Swap after a reveal can take ~600 ms on one node (AC 7 budget is per transition) — deferred, rare (release reveal then server-changed occupant)
- [x] [Review][Defer] Ghost fade (AC 2) unverified on live data: no node has establishedOn — deferred, already logged (Epic 9 data)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Browser check: `next dev --webpack` in the worktree against the live API (Turbopack cannot follow a symlinked `node_modules`), headless Chromium from the repo's Playwright. Home on the scrubber: the canvas kept every card in place, PM card went Modi to Nehru with photo, one `/api/graph/temporal?date=1947-08-15` call, no console errors; the same with `reducedMotion: "reduce"`.

### Completion Notes List

- `commitScrub` now calls `rewindTo(date)`. Same id set: node data replaced by id (expansion nodes resolved on the client), `baseNodeIds` keeps its reference so the data effect takes its in-place branch; focus, expansions, citation and profile stay. Different id set: `freshGraph` (the old `loadGraph` body, now shared). `loadSeq` guards both.
- Motion lives in `time-rewind.ts` (`createRewind`): `swap` fades text and the three image layers out (200 ms), applies the new data and state class, fades in (200 ms) with the node opacity tweened from its old value (ghost in/out). `reveal` runs at lite to full: cards fade in, and a state that changed since the last full draw fades its opacity from the remembered value. Bypass styles are always removed at the end so later depth and state classes show. No animation while lite; a new drag settles running fades first. Reduced motion: instant.
- A full draw that lands while a reveal is running leaves unchanged nodes alone (no pop).
- Not done here: Person nodes do not exist in the temporal graph yet, so the focus transfer is tested as a pure helper only. No node has `establishedOn` in the live data (0 of 20), so ghosting by date only shows for Offices without tenures; logged in deferred-work.
- Checks: frontend 172 tests passed, typecheck and `check:boundaries` clean, `next build --webpack` clean (Turbopack cannot resolve `next` from a worktree; Vercel builds normally).

### File List

- frontend/src/components/power-explorer/time-rewind.ts (new)
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx (patchScrub runs the time-rewind motion)
- frontend/src/components/power-explorer/scrub-model.ts (sameIds, rewindNodes, rewindFocus, occupantChanged) + __tests__/scrub-model.test.ts
- frontend/src/store/powerExplorerStore.ts (rewindTo, freshGraph; commitScrub uses rewindTo) + __tests__/powerExplorerStore.test.ts

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented (bmad-dev-story). Status → review.
