---
baseline_commit: 4c7ea2a48a89c54a9413797234e2bb259a3d1ce8
---

# Story 3.5: Scrub-in-Progress & Edge States

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Story 3.5 (FR-7 edge cases, NFR-3), EXPERIENCE.md (scrub in progress, approximate historical date, reduced motion rows), DESIGN.md (time-marker-approximate, time-travel-scrubber), decision-3-1-scrub-performance.md, Stories 3.3 and 3.4 and their reviews, deferred-work.md (3.4: a failed rewind snaps back), and a read of powerExplorerStore.ts, PowerExplorerGraph.tsx, PowerExplorer.tsx, TimeTravelScrubber.tsx, graph-model.ts, scrub-model.ts and time-rewind.ts on 2026-12-18. -->

## Story

As a user,
I want the graph to remain useful during and after time travel, even when data is loading or dates are approximate,
so that I never see broken or misleading states.

Implements: FR-7 (edge cases), NFR-3. Closes Epic 3. Builds on Story 3.3 (anchored scrubber, lite drag, `patchScrub`) and Story 3.4 (`rewindTo`, `time-rewind` motion).

## Acceptance Criteria

1. From the first move of a scrub until the server graph for the released date is applied, every node shows an "unverified" treatment: a subtle border change (not colour alone: a dotted border) that says the canvas is resolved on the client, not confirmed by the server. It shows on lite and full cards alike.
2. When the server response for the released date is applied, the unverified treatment clears. It also clears when a newer action replaces the scrub (a date bar change, Return to today, a full load).
3. If the server data differs from what the client showed for that date (occupant, state or party chip of a node, the `occupantChanged` test), those nodes update to the server data and get a brief highlight flash (about 600 ms) that draws attention to the correction. Nodes that did not change do not flash. Under `prefers-reduced-motion` the flash is a static highlight that clears after the same time, with no animation.
4. A node whose current occupant's start date is year-only (`startDateApproximate`) shows the ≈ glyph next to the tenure year on its card (e.g. "since ≈ 1950"). Its accessible text says "Date is approximate — only the year is recorded." (the EXPERIENCE.md wording, already in `messages/en.json` as `profile.career.approx`).
5. If the server load for a released date fails (network or server error), the canvas keeps the client-resolved graph for that date and shows a non-blocking notice: "Unable to verify — showing approximate data", with a Retry button. Retry loads that date again (same path as release). The graph stays interactive; the unverified treatment stays until a load succeeds.
6. The provenance line on every node reflects the date the canvas shows: "Power Graph · [date] · Source: [source]", during a drag (the scrub date), after release, and in the unverified state of AC 5.
7. The scrubber is disabled until the graph's first render is done (the canvas has drawn its first layout, not only the data has arrived). It is enabled from then on.

## Tasks / Subtasks

- [x] Task 1: Unverified state in the store (AC 1, 2, 5)
  - [x] 1.1 Add `unverifiedDate: string | null` to `powerExplorerStore.ts`: the date the canvas shows from the client only. `setScrub` sets it to the scrub date. `rewindTo` clears it on success (both branches: in-place and `freshGraph`). `loadGraph` (date bar, Return to today, Retry of a full load) clears it on success.
  - [x] 1.2 `rewindTo` failure (AC 5): keep `unverifiedDate = date`, set `activeDate = date` (expands and citations then ask the server for the date the canvas shows), keep `loadedDate` (the last server-confirmed date), set a new `verifyError` (not `error`: `error` drives the full-load banner and its Retry calls `loadGraph` at the old date). `isLoading: false`. Leave a comment that this replaces the 3.4 behaviour (deferred-work.md "a failed rewind snaps the canvas back").
  - [x] 1.3 `commitScrub` keeps clearing `scrubDate` in `finally` (overlays come back); the canvas must then draw at `unverifiedDate` when it is set, not at `loadedDate` (Task 3.1).
  - [x] 1.4 `retryVerify()`: `rewindTo(unverifiedDate)`; no-op when null. `loadSeq` guards as today, so a date bar change during a retry wins.
  - [x] 1.5 `setActiveDate` shortcut (`loadedDate === date`, no reload): it must not keep a stale `unverifiedDate`. If `unverifiedDate` is set, take the load path.

- [x] Task 2: Mismatch list (AC 3)
  - [x] 2.1 Pure helper in `scrub-model.ts`: `corrections(shown: GraphNodeData[], server: GraphNodeData[]): string[]`, the ids where `occupantChanged(shownNode, serverNode)` (after party slots are assigned the way `toElements` does, or compare `partyAbbreviation` instead of `partyTagSlot`: decide and test). `shown` is `resolveGraphAt(s.nodes, s.tenureCache, date)` from before the response is merged.
  - [x] 2.2 `rewindTo` in-place branch stores `corrected: { ids: string[]; seq: number } | null` (new `seq` each time, so the same ids flash twice). The `freshGraph` branch sets none (a new layout is not a correction).

- [x] Task 3: Canvas (AC 1, 2, 3, 6) in `PowerExplorerGraph.tsx`
  - [x] 3.1 `patchScrub` date: `scrubDate ?? unverifiedDate ?? loadedDate ?? activeDate`; node list resolved with `resolveGraphAt` when `scrubDate ?? unverifiedDate` is set. The provenance line comes from `cardLabel(node, date)` already (AC 6 holds once the date is right); add a test for the unverified date.
  - [x] 3.2 `node.unverified` class while `scrubDate || unverifiedDate`: dotted border, same width as today's card border, no colour change (put it next to `stateStyles` in `nodes/card.ts`; keep it after the state styles so it wins, and check it does not hide the ghost dashed border meaning: ghost stays dashed + low opacity, unverified ghost shows dotted + low opacity, which still reads as both).
  - [x] 3.3 Flash: on a new `corrected.seq`, add `corrected` class to those nodes (underlay in the chakra tone used by `node.expanding`, stronger opacity) and remove it after `FLASH_MS = 600`. With motion: tween `underlay-opacity` up and down; reduced motion: static class, removed after the timer. Clear timers on unmount and when a new flash starts. Run it after the swap fade-in (`REWIND_MS / 2` delay) so the flash lands on the new data.
  - [x] 3.4 Keep 3.3/3.4 rules: no animation while `scrubLite`; overlays hidden only while `scrubDate` is set (not while only `unverifiedDate` is set: the user can tap and cite in the unverified state).

- [x] Task 4: Approximate tenure date on the card (AC 4)
  - [x] 4.1 `cardLabel` in `graph-model.ts`: for an occupied node with `tenureStartDate`, add "since YYYY" to the occupant line ("since ≈ YYYY" when `startDateApproximate`). Keep three lines (title, occupant + since, provenance): the card is fixed size (`NODE_W` × `NODE_H`); check it still fits at `CONNECTED_W` and the lite card is unaffected (lite has no label).
  - [x] 4.2 Accessible text: the canvas is `role="img"`; per-node text lives in `AccessibilityCompanionList`. Add the tenure year and, when approximate, the sentence "Date is approximate — only the year is recorded." to the focused node's entry and to each connection button there. Reuse `profile.career.approx` (or move it to a shared key; do not duplicate the string).
  - [x] 4.3 `≈` is `aria-hidden` wherever it is in DOM text (the companion list), like `ProfileSheet.tsx` line ~153.

- [x] Task 5: Notice and Retry (AC 5) in `PowerExplorer.tsx`
  - [x] 5.1 Show `LoadNotice` with message `t("explorer.unverified")` = "Unable to verify — showing approximate data" and `onRetry={retryVerify}`, `busy={isLoading}`, when `verifyError` is set. It sits in the same top overlay stack as the other notices (non-blocking: the canvas stays interactive, `role="alert"` as today). Add the key to `messages/en.json`.
  - [x] 5.2 The date bar shows the canvas date: `unverifiedDate ?? loadedDate`, with "(unverified)" appended when `unverifiedDate` is set and no scrub is in progress. Return to today compares with the same date.

- [x] Task 6: Scrubber disabled until the first render (AC 7)
  - [x] 6.1 Add `graphReady: boolean` to the store (false initially). `PowerExplorerGraph` sets it true after its first full layout runs (the `cy.layout(...).run()` branch), and false on unmount (the store is global; leaving the page and coming back must disable it again until the canvas draws).
  - [x] 6.2 `TimeTravelScrubber`: render as today, but `disabled={!graphReady}` on the input, with `aria-disabled` and the muted style; the controller ignores moves while disabled.

- [x] Task 7: Tests (all ACs). Vitest, node environment, no jsdom, no Cytoscape instance (same as 3.3/3.4).
  - [x] 7.1 Store: `setScrub` sets `unverifiedDate`; success clears it (in-place and fresh branches); failure keeps the client date, sets `verifyError`, keeps `loadedDate`; `retryVerify` reloads that date; a `loadGraph` clears it; `setActiveDate` to the old loaded date with `unverifiedDate` set reloads; `corrected` ids and a new `seq` on a mismatch, none on the fresh branch.
  - [x] 7.2 `scrub-model`: `corrections` (changed occupant, changed state, changed party, unchanged; a node only in one list is ignored).
  - [x] 7.3 `graph-model`: `cardLabel` with "since YYYY", "since ≈ YYYY", vacant (no since), and the provenance line at a given date.
  - [x] 7.4 `TimeTravelScrubber`/`scrubController`: moves ignored while disabled (pure controller test); static markup has `disabled` before `graphReady`.
  - [x] 7.5 `PowerExplorer` static markup: the unverified notice with Retry when `verifyError` is set; the date bar shows "(unverified)".
  - [x] 7.6 Browser check (as 3.4 Debug Log): `next dev --webpack` against the live API, block `/api/graph/temporal` after the first load, scrub to 1947 and release: notice shows, canvas stays at 1947 with dotted borders, Retry after unblocking clears it. Record it in the Debug Log.

- [x] Task 8: Close-out
  - [x] 8.1 deferred-work.md: mark the 3.4 item "a failed rewind snaps the canvas back" done by 3.5.
  - [x] 8.2 Run `npm test -w frontend`, `npm run typecheck -w frontend`, `npm run check:boundaries -w frontend`, `next build --webpack` (see 3.4 Debug Log for why not Turbopack in a worktree).

### Review Findings (2026-12-18)

Code review (Blind Hunter, Edge Case Hunter, Acceptance Auditor): 0 decision, 12 patch, 0 defer, 10 dismissed.

- [x] [Review][Patch] Flash: Cytoscape queues `animate` behind the running swap, so the tween runs after the removal timer and leaves an `underlay-opacity` bypass that hides later flashes and the expanding halo; no `stop()` before a re-flash; a captured collection goes stale after a relayout; it starts at `REWIND_MS / 2` while the fade-in ends at `REWIND_MS`; only the fade down is tweened. Fix: start at `REWIND_MS`, resolve ids at fire time, `queue: false`, tween up then down, `stop` + `removeStyle` on every node at start and end [frontend/src/components/power-explorer/PowerExplorerGraph.tsx]
- [x] [Review][Patch] `corrected` never reset: `freshGraph` keeps old ids, and a remounted canvas re-flashes the last release on mount; the "flashes nothing" test passes trivially [frontend/src/store/powerExplorerStore.ts, PowerExplorerGraph.tsx, store test]
- [x] [Review][Patch] A failed verify keeps an older `error`, which hides the verify notice; a failed full load while unverified snaps `activeDate` to `loadedDate` while the canvas still shows the unverified date [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] Scrubber unmounted mid-drag leaves `unverifiedDate` set: dotted canvas, "(unverified)" bar, no notice [frontend/src/components/power-explorer/TimeTravelScrubber.tsx]
- [x] [Review][Patch] A new drag keeps the old verify notice, and its Retry would load the drag date mid-drag: `setScrub` clears `verifyError` [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] A release that lands while a newer drag is on clears `unverifiedDate` and flashes its corrections on the drag's cards: keep the drag's date, no flash [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] Profile sheet reads `loadedDate` while the canvas shows a failed-verify date: use the unverified date once the scrub is over [frontend/src/components/power-explorer/ProfileSheet.tsx]
- [x] [Review][Patch] `setActiveDate` to the loaded date during a drag forces a full reload (drops expansions, citation): only skip the shortcut when unverified outside a scrub [frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] `corrections` ignores a corrected tenure start (same holder, another term): the card's "since" year changes with no flash [frontend/src/components/power-explorer/scrub-model.ts]
- [x] [Review][Patch] The split of a connections test left the old `focusAnnouncement` assertion inside the new 3.5 test [frontend/src/components/power-explorer/__tests__/connections.test.ts]
- [x] [Review][Patch] Task 3.1's test of the canvas date in the unverified state is missing: move the date choice into `scrub-model` (`canvasDate`) and test it [PowerExplorerGraph.tsx, scrub-model.ts]
- [x] [Review][Patch] No test that a stale failed release leaves `verifyError` unset (Must keep) [frontend/src/store/__tests__/powerExplorerStore.test.ts]

Dismissed: corrections measured on a date-bar load (`rewindTo` runs only from a release or Retry, where the canvas did show the client resolution); dotted border over the ghost's dashed one (the story's decision: opacity and the "Not yet established" text still carry the state); hard-coded "since"/"about" (the file's other state words are English literals too); `dateLine` living in the component file; one highlight colour in both themes (same as the expanding halo); `graphReady` staying true across later full loads (AC 7 is about the initial load); native `disabled` without `aria-disabled` (recorded); Tasks 7.4/7.5 replaced (recorded); `corrected` losing to `expanding` (`rewindTo` clears expanding); deferred-work.md outside the code diff (it is in 3b29022).

## Dev Notes

### Current state (read 2026-12-18)

- **Store** (`frontend/src/store/powerExplorerStore.ts`): `setScrub(date, lite)` sets `scrubDate`/`scrubLite`. `commitScrub(date)` sets `scrubLite: false`, awaits `rewindTo(date)`, then clears `scrubDate` if no newer drag started. `rewindTo` (3.4) fetches the depth-2 graph under `loadSeq`; same base ids, root and base edges: replaces node data in place (`rewindNodes`), keeps `baseNodeIds` reference, focus (`rewindFocus`), expansions, citation, profile; else `freshGraph`. On failure it sets `error: "Could not load the latest graph."` and `isLoading: false`; `commitScrub`'s `finally` then clears `scrubDate`, so the canvas snaps back to `loadedDate`. That snap-back is what AC 5 replaces.
- **Canvas** (`PowerExplorerGraph.tsx`): `patchScrub(cy)` draws every node at `scrubDate ?? loadedDate ?? activeDate`, with `resolveGraphAt` only while `scrubDate` is set. Lite (`scrubLite`) touches only changed nodes and adds the `scrubbing` class (no label, no images). Full draws run `time-rewind` (`createRewind`: `swap` cross-fade, `reveal` at settle). A swap is exactly a node whose shown data differs from the new data: at release, those are the client-vs-server mismatches (AC 3), but compute the list in the store (Task 2) so it is testable and independent of what is animating.
- **Overlays** (`CitationTargets`, `CollapseButtons`) render only while `!scrubDate`.
- **Provenance line** (AC 6): `cardLabel(node, date)` already prints `Power Graph · ${date} · Source: ${GRAPH_SOURCE}`, and `patchScrub` passes the scrub date. So AC 6 holds during a drag and after release today; it breaks only in the new unverified state unless Task 3.1 passes `unverifiedDate`.
- **Notices** (`PowerExplorer.tsx`): `LoadNotice` (role=alert, Retry button, "Retrying…") is used for `error` (Retry = `loadGraph`) and `expandError`. Reuse it; do not add a toast library. The live region in `AccessibilityCompanionList` already announces `notice`; the `role="alert"` of `LoadNotice` announces this one.
- **Scrubber** (`TimeTravelScrubber.tsx`): returns null until `loadedDate` is set and there are 2+ anchors; `PowerExplorer` renders it only when `nodes.length > 0`. But `PowerExplorerGraph` is a `dynamic()` chunk that loads Cytoscape asynchronously, so the scrubber can be live before the canvas has drawn (AC 7 gap).
- **Approximate dates**: `GraphNodeData.startDateApproximate` and `tenureStartDate` are already on every occupied node (server, and `resolveGraphAt` on the client). Cards do not show any tenure date today. `ProfileSheet.tsx` shows `≈` (aria-hidden) plus `profile.career.approx` on career rows: follow that pattern. `scrubLabel` shows `≈ YYYY` in the scrubber readout already.

### Must keep

- `loadSeq`: a later load always wins; a stale failure must not set `verifyError` (check `seq !== loadSeq` first, as `rewindTo` does).
- 3.4's Focused-anchor rule and in-place rewind; 3.3's settle-commit and blur-commit (`scrubController`); no animation while lite (decision-3-1 drag budget).
- `error` and its banner stay for full loads (first load, date bar, Return to today). Do not reuse `error` for the verify failure (its Retry would load the old date).
- Bypass styles from `animate` must be removed at the end (`removeStyle`), as `time-rewind.ts` does, or later class changes will not show. The flash uses the same rule.
- Colour is never the only signal (EXPERIENCE.md): unverified = dotted border; corrected = underlay plus it only lasts 600 ms, the content change itself is the signal; approximate = glyph plus text.

### Decisions taken in this story (change them in review if wrong)

- Unverified treatment covers the whole canvas (every node), because the client resolves every node at the scrub date, not only the changed ones.
- After a failed verify, `activeDate` moves to the scrubbed date (expands and citations ask the server for what the user sees), `loadedDate` stays the last confirmed date.
- The corrected flash is computed in the store, not from the animation's swap list.

### Testing standards

Vitest, node environment, no jsdom (`frontend/vitest.config.ts`). Components through pure helpers or `renderToStaticMarkup`; Cytoscape is never instantiated in tests. Store tests mock `apiFetch` (see `frontend/src/store/__tests__/powerExplorerStore.test.ts`). Put new logic in `scrub-model.ts` / `graph-model.ts` so it is testable.

### Project Structure Notes

- Files: `frontend/src/store/powerExplorerStore.ts` (+ test), `frontend/src/components/power-explorer/PowerExplorerGraph.tsx`, `PowerExplorer.tsx`, `TimeTravelScrubber.tsx`, `AccessibilityCompanionList.tsx`, `graph-model.ts`, `scrub-model.ts`, `nodes/card.ts`, their tests, `frontend/messages/en.json`, `_bmad-output/implementation-artifacts/deferred-work.md`.
- No backend change, no new dependency, no API change.

### References

- epics.md Story 3.5 (lines 571–590), FR-7, NFR-3 (line 66), UX-DR7 (line 124)
- EXPERIENCE.md rows "Approximate historical date" (line 73), "Reduced motion" (77), "Scrub in progress" (82), microcopy (44), sparse-record path (137)
- DESIGN.md `time-marker-approximate` (lines 46, 113), `time-travel-scrubber` (72, 172), `time-rewind` (144)
- decision-3-1-scrub-performance.md (lite drag, settle)
- Stories 3.3 and 3.4 files and their Review Findings; deferred-work.md line 173

### Open questions (for Kush, answer in review if needed)

1. "since ≈ 1950" on the card adds text to a fixed-size card. If it crowds the card on Connected depth, the fallback is the glyph next to the occupant name only, with the year in the companion list.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Browser check (Task 7.6): the `next dev --webpack` server already running from the main checkout (port 3311, live API via its rewrite), headless Chromium from the repo's Playwright, `/api/graph/temporal` aborted after the first load. Scrubber enabled only after the first layout; Home on the scrubber (keyboard settle-commit) to 1947-08-15: notice "Unable to verify — showing approximate data" with Retry, date bar "Graph for 1947-08-15 (unverified)", every card dotted, cards drawn at 1947 ("Jawaharlal Nehru · since 1947", provenance line at 1947-08-15). Unblocked, Retry: notice gone, "(unverified)" gone, date stays 1947-08-15. Only console error: the Google Fonts CSP block (present before this story).

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Store: `unverifiedDate` (set by `setScrub`, cleared by any applied server graph), `verifyError` + `retryVerify` (a failed release keeps the client graph at that date; `activeDate` follows it, `loadedDate` stays the last confirmed date; `error` and its full-load banner untouched), `corrected` (ids from `corrections()` with a new `seq`; none on the fresh-layout branch), `graphReady`. `setActiveDate` no longer short-circuits to the loaded date while the canvas shows an unverified one.
- The 3.4 test "a failed rewind keeps the loaded graph and date" asserted the snap-back; it now asserts the 3.5 behaviour (decision in the story).
- Canvas: `patchScrub` draws at `scrubDate ?? unverifiedDate`; `node.unverified` = dotted border (in `stateStyles`, after the ghost dashed rule); `node.corrected` = chakra underlay, added `REWIND_MS / 2` after release (on the faded-in data), faded over `FLASH_MS` = 600 ms, static under reduced motion; bypass removed at the end. `graphReady` set after the first full layout, reset on unmount. Overlays still hide only while `scrubDate` is set.
- `corrections()` compares party by abbreviation (slots are assigned at draw time).
- Card: "Name · since YYYY" / "since ≈ YYYY" on the occupant line; checked in the browser at Connected size. Accessible text: the companion list's state text says "since 2014" or "since about 1950. Date is approximate — only the year is recorded." (`profile.career.approx`). Task 4.3: no ≈ is put in DOM text (words instead), so nothing to hide.
- Notice: `LoadNotice` reused with `explorer.unverified`; date bar via `dateLine()` with `explorer.unverifiedTag`.
- Scrubber: native `disabled` until `graphReady` (exposes the disabled state to assistive tech; no separate `aria-disabled`), and the controller ignores moves while not ready.
- Tests not as written: 7.4's static markup and 7.5's notice markup are not testable statically (the scrubber renders nothing before its mount effect sets "today"; `PowerExplorer` needs the theme provider and dynamic chunks). Covered by the controller test, the `dateLine` test and the browser check instead.
- Review patches (2026-12-18): flash starts at `REWIND_MS` with `queue: false`, tweens up (150 ms) then down, ids looked up at fire time, a generation token instead of `stop()` (which would cut the swap fades), every lit node's bypass removed at the end; `corrected` reset by `freshGraph` and a mount does not replay it; a failed verify clears `error`; a failed full load keeps `activeDate` on the unverified date; `setScrub` clears `verifyError`; a release landing during a newer drag keeps that drag unverified and does not flash; the profile sheet uses the unverified date after a failed verify; `setActiveDate` short-cut only skipped outside a drag; `corrections` include the tenure start; `canvasDate` in `scrub-model` (tested); the scrubber's unmount drops an unconfirmed drag's date. Browser check of the flash with the release response rewritten (Prime Minister of India -> "Corrected Holder"): highlight at ~650 ms, gone at ~2 s, borders solid after verify, no console errors. Frontend 243 tests, typecheck, `check:boundaries`, `next build --webpack` clean.
- Checks: frontend 236 tests passed, typecheck and `check:boundaries` clean, `next build --webpack` clean.

### File List

- frontend/src/store/powerExplorerStore.ts (+ __tests__/powerExplorerStore.test.ts)
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx
- frontend/src/components/power-explorer/PowerExplorer.tsx (dateLine, unverified notice)
- frontend/src/components/power-explorer/TimeTravelScrubber.tsx
- frontend/src/components/power-explorer/scrub-model.ts (corrections) + __tests__/scrub-model.test.ts
- frontend/src/components/power-explorer/graph-model.ts (sinceText, cardLabel) + __tests__/graph-model.test.ts
- frontend/src/components/power-explorer/connections.ts (stateText) + __tests__/connections.test.ts
- frontend/src/components/power-explorer/nodes/card.ts (unverified, corrected styles)
- frontend/src/components/power-explorer/__tests__/scrub-controller.test.ts, __tests__/date-line.test.tsx (new)
- frontend/messages/en.json
- _bmad-output/implementation-artifacts/deferred-work.md

## Change Log

- 2026-12-18: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-18: Implemented (bmad-dev-story). Status → review.
- 2026-12-18: Code review: 12 patches applied, 10 dismissed. Status → done.
