---
baseline_commit: c4df71ba8518aea66f44a51b62610d22a5a80f40
---

# Story 4.2: Search Overlay UI

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Story 4.2 (FR-8, UX-DR11, UX-DR14, UX-DR17), EXPERIENCE.md (Search rows, states and copy), DESIGN.md (`search-overlay`), the implementation-readiness report (U7), Story 4.1 (API, decisions, review), and a read of frontend/src/components/power-explorer/{PowerExplorer,PowerExplorerGraph}.tsx, store/powerExplorerStore.ts, components/ui/{Dialog,Skeleton}.tsx, lib/api/client.ts, components/shell/AppShell.tsx. -->

## Story

As a Power Explorer user,
I want to open a search overlay, type a query, and see matching results that respect the active Time Travel date,
so that I can quickly find and navigate to any Node in the graph.

Implements: FR-8, UX-DR11. Uses UX-DR14 (`graph-traverse`) and UX-DR17 (reduced motion). Consumes `GET /api/graph/search` (Story 4.1, done).

## Acceptance Criteria

1. A search trigger in the Power Explorer date bar (the page's toolbar): magnifying-glass icon with a visible "Search" label or `aria-label`, at least 44×44 px.
2. The trigger opens a full-bleed overlay (`SearchOverlay`): a modal dialog (focus trapped, `aria-modal`), a `font-body` input with a visible focus ring, focused on open. Idle, it shows "Search by person, office, or party." (EXPERIENCE: Search — idle).
3. Typing fires `GET /api/graph/search?q=…&date=…` 300 ms after the last keystroke, with the date the canvas shows (`unverifiedDate ?? loadedDate`, as the date bar). Below 2 characters (trimmed) no request is sent and the idle prompt shows. Only the latest request may write results: a slower older response is dropped.
4. Each result is a compact row echoing the node card: a type icon (Office: rounded square; Institution: square with a ruled top), the label in `font-display`, and a `font-mono` metadata line: the holder (`occupantName`) and party tag when held, the state when not occupied (Vacant, Not yet established, Discontinued), and why it matched when not by title (`matchField` person or party: "Matched holder" / "Matched party").
5. Choosing a result (tap, click, or Enter): (a) closes the overlay, (b) the graph centres on that Node with `graph-traverse` (the existing 400 ms camera move; an instant cut under reduced motion), (c) it becomes the Focused Node in the store. The Time Travel date does not change (EXPERIENCE: "centers the graph there and keeps the date").
6. A result not in the loaded graph is fetched first (its one-hop neighborhood through `/api/graph/expand`), merged as an expansion of that Node, placed next to a loaded neighbor when it has one (else at the graph's centre), then focused. Collapsing it removes its neighbors; the result itself stays (tap it to expand it again) until a reload. *(Amended in review: decision (a).)* If that fetch fails or answers 404, the overlay stays closed, focus stays where it was, and the date bar notice says "{label} could not be loaded." (the existing `notice`, announced).
7. No matches: "No matches for '{query}'." with, under it, the provenance line in `font-mono`. No suggestions and no "did you mean" (EXPERIENCE Search — no results; readiness report U7 resolved to the EXPERIENCE copy).
8. While a request is in flight: skeleton rows (the `Skeleton` component, no pulse under reduced motion); the input stays editable (EXPERIENCE Search — pending).
9. Keyboard: Escape closes the overlay; ↑/↓ move the highlighted result (wrapping is not required; the highlight starts on the first result when results arrive); Enter chooses the highlighted result. The input is a combobox (`role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`) over a `role="listbox"` of `role="option"` rows.
10. Closing without a choice (Escape, the close button, the backdrop) leaves the graph exactly as it was: no camera move, no focus or expansion change; keyboard focus returns to the trigger.
11. Each result row, and the empty state, carry the provenance line "Power Graph · {date} · Search".
12. Paginated (FR-8): the first request asks `limit=20`; when `meta.total` is larger, a "Show more" button appends the next page (`offset` = rows shown). A new query resets to the first page.
13. A failed search shows "Search is unavailable. Try again." with a Retry button that re-sends the same query; the input stays usable.
14. Tests (Vitest, node): the pure search model (debounce/latest-wins sequencing, query gating, row text and provenance, keyboard index, page merge), the store's `focusSearchResult` (in graph, not in graph merged as an expansion, fetch failure → notice, stale after a reload), and a static render of the overlay's idle, empty and results states.

## Tasks / Subtasks

- [x] Task 1: Pure search model (AC 3, 4, 7, 9, 11, 12, 14)
  - [x] 1.1 New `components/power-explorer/search-model.ts`, no React or DOM:
    - `searchable(q)`: trimmed length ≥ 2 (the API's own rule; keep 2 in one constant).
    - `searchPath(q, date, offset)`: `/api/graph/search?q=${encodeURIComponent(q.trim())}&date=${date}&limit=20&offset=${offset}`.
    - `resultMeta(r)`: the metadata line (holder · party, or the state word, plus "Matched holder" / "Matched party" when `matchField` is `person` / `party`). State words from i18n.
    - `searchProvenance(date)`: "Power Graph · {date} · Search".
    - `moveIndex(i, key, count)`: ↑/↓ clamped to `[0, count-1]`, −1 when empty.
  - [x] 1.2 Sequencing: a small `createSearch({ fetch, delay = 300, onState })` controller (the `scrubController` pattern in `TimeTravelScrubber.tsx`, Story 3.3/3.5): `input(q, date)` restarts the timer; each fire gets a sequence number and only the latest writes; `more()` fetches the next page for the current query and appends; `retry()` re-sends; `dispose()` clears the timer. States: `idle | pending | results | empty | error`. Fake timers in tests.
- [x] Task 2: Store action (AC 5, 6, 14)
  - [x] 2.1 `focusSearchResult(id, label)` in `powerExplorerStore.ts`:
    - In `nodes`: `focusNode(id)` (already expands it when needed and moves the camera through `followFocus`).
    - Not in `nodes`: fetch `/api/graph/expand?nodeId=…&date=${activeDate}` (same shape and stale guard as `expandNode`: `loadSeq`, `inFlight`). Merge with `mergeNeighborhood`, record it as `expansions[id]` (so `collapse` removes its neighbours, the result itself staying, and Story 3.4's rewind keeps it), merge its tenures into `tenureCache`, then set `focusedNodeId: id`.
    - Failure or 404: `notice` "{label} could not be loaded." (new i18n key); focus unchanged.
  - [x] 2.2 `expandNode` refuses a node that is not in `nodes`; do not change that guard, the new action owns the "not loaded yet" case.
- [x] Task 3: Placement (AC 6)
  - [x] 3.1 In `PowerExplorerGraph.tsx` `placeAround`: for a node an expansion added whose anchor is the node itself (the search result), anchor on a loaded neighbor (an edge to a node already placed) when there is one, else at the centre of the loaded graph (the result is already the focused node). Existing nodes never move (unchanged rule). *(Amended in review.)*
- [x] Task 4: Overlay component (AC 2, 4, 7–13)
  - [x] 4.1 New `components/power-explorer/SearchOverlay.tsx`, loaded with `next/dynamic` on first open (like `ProfileSheet`), built on Radix Dialog (`@radix-ui/react-dialog`, already used by `components/ui/Dialog.tsx`) for the focus trap, Escape, backdrop and focus return. Full-bleed: `fixed inset-0`, content max width ~40rem centred from `md`, full screen below. Use `focusRing` / `motionColors` from `components/ui/focus.ts`.
  - [x] 4.2 Rows are `role="option"` elements chosen through the combobox (click or Enter; no nested buttons, per the ARIA combobox pattern; amended in review); the highlighted one gets the focus-ring style and `aria-selected`. Results live in an `aria-live="polite"` count line ("{n} results" / the empty copy).
  - [x] 4.3 On choose: close the dialog first (so Radix returns focus to the trigger, then focus moves with the graph), then `focusSearchResult(r.nodeId, r.label)`.
  - [x] 4.4 i18n keys in `messages/en.json` under `explorer.search.*`: trigger label, idle prompt, empty ("No matches for '{query}'."), error, retry, show more, results count, matched holder, matched party, could not load, provenance. Use `t()`; no hard-coded strings.
- [x] Task 5: Trigger (AC 1)
  - [x] 5.1 In `PowerExplorer.tsx`'s date bar: a `Button variant="secondary"` with an inline SVG magnifying glass and the label, before "Return to today". Shown once the graph has loaded (`nodes.length > 0`). Disabled while a full load is in flight.
  - [x] 5.2 Ctrl/⌘K stays the site search (`AppShell`); add no new global shortcut.
- [x] Task 6: Tests and checks (AC 14)
  - [x] 6.1 `__tests__/search-model.test.ts`: gating, path encoding, debounce with fake timers, latest-wins (an older response resolving last is dropped), `more()` appends and stops at `total`, retry, error state, `resultMeta` for each state and match field, `moveIndex`.
  - [x] 6.2 Store tests (`store/__tests__/powerExplorerStore.test.ts`): `focusSearchResult` for a loaded node (no fetch), an unloaded node (fetch, merged as `expansions[id]`, tenures merged, focused), a 404 (notice, focus unchanged), and a response arriving after a `loadGraph` (dropped).
  - [x] 6.3 `__tests__/search-overlay.test.tsx` with `renderToStaticMarkup` (mock `next/dynamic` and the Radix portal as `date-line.test.tsx` does): idle prompt, empty copy with provenance, result rows with icon, label and metadata.
  - [x] 6.4 `npm test -w frontend`, `npm run typecheck -w frontend`, `npm run check:boundaries -w frontend`, `next build --webpack` (with `API_BASE_URL` set).
  - [x] 6.5 Browser check against the live API (dev server on a free port, `BACKEND_URL` the VM): "modi" → Prime Minister of India centred and focused; an Institution outside the depth-2 view (if one exists) → fetched, placed, focused; Escape → nothing moved; keyboard ↑/↓/Enter; reduced motion → instant cut. Record what was checked.

### Review Findings (2026-12-18)

- [x] [Review][Decision] Resolved (a), keep it (2026-12-18). Collapsing a search result that was not in the graph leaves it on the canvas with no edges (its own node is kept, its neighbours go). Tapping it again re-expands it. Options: (a) keep it (amend Task 2.1: "collapse removes its neighbours; the result stays until a reload"), (b) collapse also removes the result and focus returns to the root [store `collapse`, graph-model `collapseNeighborhood`] (auditor)
- [x] [Review][Patch] `/api/graph/expand` drops `tenures` (routes/graph.ts returns `{ nodes, edges }`), so Offices an expansion or a search adds are never in `tenureCache` and Time Travel draws them vacant; return `tenures` too (pre-existing since 1.5/3.2, now on the search path) [backend/src/routes/graph.ts] (edge)
- [x] [Review][Patch] Reopening after a date change shows the old date's rows under the new date's provenance, and Show more / Retry use the old date; re-run the current query when `date` changes [SearchOverlay.tsx] (blind+auditor+edge)
- [x] [Review][Patch] Choosing the node that already has focus does not centre the graph (`followFocus` skips the centred id); recentre on every search choice [store, PowerExplorerGraph.tsx] (auditor)
- [x] [Review][Patch] Search and the unloaded-result fetch can use different dates (search at the canvas date, expand at `activeDate`, e.g. mid-scrub): fetch at the canvas date, and disable the trigger during a scrub [store `focusSearchResult`, PowerExplorer.tsx] (blind+edge)
- [x] [Review][Patch] A late answer for an unloaded result takes focus from a node the user chose meanwhile; and a 200 without the searched id would focus a node not on the canvas: keep the user's newer focus, treat a missing id as not loaded [store `focusSearchResult`] (blind+edge)
- [x] [Review][Patch] Enter in the 300 ms before a new query's answer picks a row of the previous query, an older answer can still land under the new text, and Enter that commits an IME composition picks a row: Enter only acts on rows of the current query and not while composing; `input` drops answers in flight [SearchOverlay.tsx, search-model.ts] (blind+edge)
- [x] [Review][Patch] The highlighted row is not scrolled into view on ↑/↓ [SearchOverlay.tsx] (blind)
- [x] [Review][Patch] `type="search"`: Escape can clear the field (Chromium) on the same key that closes the overlay; use a text input with `enterKeyHint="search"` [SearchOverlay.tsx] (blind)
- [x] [Review][Patch] Paging: a row the data shifted into the next page repeats (duplicate React keys), and an empty later page leaves Show more forever; skip seen ids, an empty page ends the list [search-model.ts] (blind)
- [x] [Review][Patch] `aria-controls` points at a listbox that is not rendered (idle), and the empty state renders an empty listbox; set `aria-controls` / render the listbox only with rows [SearchOverlay.tsx] (blind+auditor)
- [x] [Review][Patch] The overlay's own markup (combobox attributes, close button) has no test; render `SearchOverlay` with the Radix portal mocked (Task 6.3) [search-overlay.test.tsx] (auditor)
- [x] [Review][Patch] Spec text: rows are `role="option"` elements chosen through the combobox (no nested buttons, per the ARIA combobox pattern); placement falls back to the graph's centre, since the result is already the focused node [this file, Tasks 3.1 and 4.2] (auditor)
- [x] [Review][Defer] No loading cue while an unloaded result is fetched after the overlay closes (usually under a second; a second pick of the same id meanwhile is ignored and the first answer focuses it) — deferred

Dismissed: `ref` on `Button` dropped (React 19.3 passes `ref` as a prop; the browser check confirmed focus returns); the overlay unmounting when `shownDate` goes null (it is never null once a graph has loaded, and the trigger needs a graph); `placeAround` root detection (`mergeNeighborhood` never lists an already-present node, so only a search result's expansion contains its own id).


### API (Story 4.1, live)

`GET /api/graph/search?q&date&limit&offset` → `{ data: GraphSearchResult[], meta: { total, limit, offset } }`; type in `shared/src/types/power-explorer.ts` (`@/types/power-explorer`). `q` trimmed 2–100 chars (400 otherwise), `limit` ≤ 50. Results are `office` or `institution` only: a person or party match is the Office that person holds at the date (`matchField` `person` / `party`, `occupantName` set). Ranking is server-side (exact > prefix > word start > substring, then field, label, id); keep the server order.

### Current code to reuse (read 2026-12-18)

- `PowerExplorer.tsx`: the date bar (`min-h-12` row: date line, `notice`, "Return to today" `Button variant="secondary"`); `ProfileSheet` and `CitationPanel` load with `next/dynamic` on first use; `shownDate = unverifiedDate ?? loadedDate`.
- Store: `focusNode(id)` sets `focusedNodeId` and expands non-root nodes; `expandNode` fetches `/api/graph/expand`, guards with `loadSeq` + `inFlight`, merges with `mergeNeighborhood`, records `expansions[id]` and merges tenures (`mergeTenures`); `notice` with `noticeSeq`; `focusOffice` shows the `notInView` notice pattern.
- `PowerExplorerGraph.tsx`: `followFocus` on `focusedNodeId` change runs `traverse` (400 ms `cy.animate`, instant under `prefers-reduced-motion`); `placeAround` puts expansion-added nodes in free slots next to their anchor.
- UI: `components/ui/Dialog.tsx` (Radix, focus trap, `t("ui.close")` close button), `Skeleton` (pulse off under reduced motion), `Button`, `focus.ts` (`focusRing`, `motionColors`, `labelCaps`). Fonts: `font-body`, `font-display`, `font-mono` (data, see `CitationPanel`, `AccountabilityBlock`).
- `scrubController` (exported from `TimeTravelScrubber.tsx`, tested in `__tests__/scrub-controller.test.ts`, Story 3.3) is the pattern for a timer controller that is unit-tested without a DOM.

### Decisions taken in this story (change them in review if wrong)

1. **Search date = the date the canvas shows**, not `scrubDate`: the trigger sits outside the scrubber, so no search starts mid-drag; after a failed verify (Story 3.5) the canvas shows `unverifiedDate`, and results should match it. The expand fetch for an unloaded result uses `activeDate`, which equals it in both cases.
2. **No Person rows**: the API returns Offices and Institutions (4.1 Decision 1), so AC 4's "person circle" icon has no row to draw; a person match shows as the Office with "Matched holder".
3. **Search results join the graph as an expansion of the result**, so they collapse like any expansion and survive a rewind (Story 3.4) like any expansion.
4. **Empty copy is EXPERIENCE's** "No matches for '{query}'." (readiness U7); the date is in the provenance line under it.
5. **Ctrl/⌘K stays the site search**; Power Explorer search is the toolbar button only.

### Must keep

- The graph never leaves the screen (EXPERIENCE: single canvas plus overlays); closing without a choice changes nothing (AC 10).
- Reduced motion: traverse is an instant cut (existing); the overlay has no entrance animation that ignores `prefers-reduced-motion`.
- 44 px tap targets for the trigger, rows, Retry, Show more and close.
- Frontend boundaries (CLAUDE.md "Frontend on the API only"): browser fetch through `apiFetch` with a relative `/api` path; no backend imports.
- No new dependency.

### Testing standards

Frontend Vitest runs in node (no jsdom, no Cytoscape): pure models and the store are unit-tested; components by `renderToStaticMarkup`. The camera and the placement are checked in the browser (Task 6.5), as in Stories 3.4 and 3.5.

### Project Structure Notes

- New: `frontend/src/components/power-explorer/search-model.ts`, `SearchOverlay.tsx`, `__tests__/search-model.test.ts`, `__tests__/search-overlay.test.tsx`.
- Changed: `frontend/src/store/powerExplorerStore.ts` (+ its test), `frontend/src/components/power-explorer/PowerExplorer.tsx`, `PowerExplorerGraph.tsx` (`placeAround`), `frontend/messages/en.json`.

### References

- epics.md Story 4.2 (~615–638), FR-8 (46), UX-DR11 (132), UX-DR14 (138), UX-DR17 (144)
- EXPERIENCE.md lines 24, 32, 47, 61, 75, 80, 81, 127; DESIGN.md lines 76, 176
- implementation-readiness-report-2026-12-07.md U7 (line 138)
- Story 4.1 file (API, Decisions 1–4, review findings)

### Open questions

1. A Person who held an Office only at other dates gives no result (4.1). A "not at this date" hint in the empty state would need a second query; out of scope.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- `search-model.ts`: `searchable` / `searchPath` / `resultMeta` (state words reuse the card's `STATE_TEXT`, now exported from `graph-model.ts`) / `searchProvenance` / `moveIndex`, and `createSearch` (300 ms debounce, numbered requests so only the latest writes, also after the query is cleared; `more` appends; `retry` re-sends; `dispose`).
- Store `focusSearchResult(id, label)`: a loaded node goes through `focusNode`; an unloaded one is fetched with the `expandNode` guards (`loadSeq`, `inFlight`), joins as `expansions[id]` (the node included, so `collapse` keeps it and its neighbours go), its tenures merge, then it is focused; failure sets the `notice` "{label} could not be loaded.".
- `placeAround`: a search result's own expansion is placed first, next to a loaded neighbour (else the graph's centre); its neighbours then go around it. Existing nodes never move.
- `SearchOverlay.tsx` (dynamic, kept mounted after first open): Radix Dialog full-bleed, combobox input over a listbox; the stateless `SearchResults` renders each state (tested statically). No Radix Trigger, so `onCloseAutoFocus` focuses the trigger passed in (found in the browser: focus went to `body` without it).
- Trigger: date bar `Button` with an SVG magnifier and "Search", accessible name "Search the Power Graph": the header's site search is also named "Search" (two identical names were ambiguous; found in the browser). `Button`'s type gains `ref` (React 19 passes it as a prop).
- Browser check (dev server :3311 against the live API): trigger 106×44; input focused on open; idle prompt; Escape → focus back on the trigger, graph unchanged; "modi" → one request after the debounce, row "Prime Minister of India · Narendra Modi · BJP · Matched holder · Power Graph · 2026-12-18 · Search", Enter → centred and focused; "high courts" (not in the depth-2 view) → expand fetched, placed next to Supreme Court of India with District & Subordinate Courts below, focused with its collapse ×; "zzqq" → "No matches for 'zzqq'."; ↓↓↑ + Enter under reduced motion → Council of Ministers centred and focused within 150 ms (instant cut); no console errors.
- Review patches (2026-12-18): `/api/graph/expand` returns `tenures` (it dropped them, so Offices an expansion or search adds were never in `tenureCache`; pre-existing); the overlay searches again when the canvas date changes; `centreSeq` makes every search choice recentre, also on the node already focused; the unloaded-result fetch uses the canvas date and the trigger is disabled mid-scrub; a late answer leaves a focus the user changed meanwhile, and one without the searched id is "could not be loaded"; Enter acts only on rows of the current text and not while an IME composes, and a keystroke drops answers in flight; the highlighted row scrolls into view; a text input (`enterKeyHint="search"`) so Escape does not also clear it; paging skips repeated ids and an empty page ends the list; `aria-controls` and the listbox only with rows; overlay render test with Radix inlined. Browser: panned off-screen, choosing the focused "Prime Minister" recentres it; "modi" closed, Home to 1947, reopened → searched again at 1947 ("No matches for 'modi'.", 1947 provenance); no console errors. Frontend 269 tests, backend 1236, typechecks, `check:boundaries`, `next build --webpack` clean.
- Checks: frontend 261 tests passed, typecheck, `check:boundaries`, `next build --webpack` clean.

### File List

- frontend/src/components/power-explorer/search-model.ts (new)
- frontend/src/components/power-explorer/SearchOverlay.tsx (new)
- frontend/src/components/power-explorer/__tests__/search-model.test.ts (new)
- frontend/src/components/power-explorer/__tests__/search-overlay.test.tsx (new)
- frontend/src/components/power-explorer/PowerExplorer.tsx
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx
- frontend/src/components/power-explorer/graph-model.ts
- frontend/src/components/ui/Button.tsx
- frontend/src/store/powerExplorerStore.ts
- frontend/src/store/__tests__/powerExplorerStore.test.ts
- frontend/messages/en.json

## Change Log

- 2026-12-18: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-18: Implemented (bmad-dev-story). Status → review.
- 2026-12-18: Code review: decision (a), 12 patches applied, 1 deferred, 3 dismissed. Status → done.
