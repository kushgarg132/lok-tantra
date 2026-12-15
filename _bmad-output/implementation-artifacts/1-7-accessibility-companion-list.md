---
baseline_commit: 674a9b6
---

# Story 1.7: Accessibility Companion List

Status: in-progress

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 1 (Story 1.7), UX-DR18, NFR-4, EXPERIENCE.md Accessibility Floor, and the Story 1.4/1.5/1.6 code, reviews and deferred work. -->

## Story

As a screen-reader user,
I want a DOM list that mirrors the focused Node's connections,
so that I can traverse the power graph using my assistive technology.

**Implements:** UX-DR18, NFR-4

## Acceptance Criteria

1. `AccessibilityCompanionList` renders as a hidden `<ul>` (visually hidden, not `display:none`) that updates whenever `focusedNodeId` changes in the store.
2. List items ordered by constitutional hierarchy rank (superior first, then peers, then subordinates).
3. Each `<li>` announces: relationship type ("reports to", "supervises", etc.), target name, target type (Person/Office), and state (occupied/vacant/not-established).
4. Each `<li>` is a `<button>` — activating it triggers `graph-traverse` to that Node and updates Focused state.
5. The Focused Node itself is announced as a live region (`aria-live="polite"`) when it changes — reading the Node's label, type, and state.
6. List is reachable via keyboard tab order (positioned after the graph canvas in DOM order).
7. Tested with NVDA or VoiceOver — all items are announced correctly and activation navigates the graph.

## Engineering decisions (made in this story, from EXPERIENCE.md and WCAG)

1. **Hidden until keyboard focus.** The list is `sr-only` (visually hidden, in the accessibility tree, not `display:none`, AC 1), but becomes visible as a compact panel while focus is inside it (`focus-within`). A sighted keyboard user must see where focus is (WCAG 2.4.7 Focus Visible); screen-reader users are unaffected.
2. **The camera follows focus, whatever changed it.** Story 1.5 runs graph-traverse only from a canvas tap (deferred item). This story moves it to one place: the graph animates to the Focused node whenever `focusedNodeId` changes, except right after a full layout (which already centres). The canvas tap, this list, and later Search (FR-8) all just call `focusNode`.
3. **Relationship read from the Focused node's side.** Edges are directional (`source --type--> target`); the item phrase is written from the Focused node: "appoints Council of Ministers" when it is the source, "appointed by President of India" when it is the target.

## Tasks / Subtasks

- [x] Task 1: Pure connections model (AC 2, 3)
  - [x] 1.1 In `frontend/src/components/power-explorer/connections.ts` (pure, no React/Cytoscape): `connectionsOf(focusedId, nodes, edges)` → `Connection[]` = `{ nodeId, rank: "superior" | "peer" | "subordinate", relation, name, typeText, stateText }`, one per connected node (if two edges join the same pair, keep one item and join the relations: "appoints; supervises").
  - [x] 1.2 Rank from edge type and direction, relative to the Focused node F:
    - `appoints`, `supervises`: source is superior. F = source → the other node is a **subordinate**; F = target → **superior**.
    - `reports_to`: target is superior. F = source → other is **superior**; F = target → **subordinate**.
    - `part_of`: the whole (target) ranks above its part (source). F = source → other is **superior**; F = target → **subordinate**.
    - `elected_from` (in the contract, not emitted yet) and any unknown type → **peer**.
    - A pair with conflicting ranks (e.g. both appoints and reports_to the other way) → the rank of the first edge in the store's order; it is the data's job to be consistent, never guess by salience.
  - [x] 1.3 Relation phrase from F's side (Decision 3): `appoints` → "appoints" / "appointed by"; `supervises` → "supervises" / "supervised by"; `reports_to` → "reports to" / "receives reports from"; `part_of` → "part of" / "includes"; `elected_from` → "elected from" / "elects".
  - [x] 1.4 Text: `typeText` "Person" | "Office" | "Institution". `stateText`: Office occupied → "held by <occupantName>" (or "occupied" when the name is missing); vacant → "vacant"; not-established → "not yet established"; discontinued → "discontinued"; Institution occupied → "in existence" (an Institution has no holder; Story 1.3 maps existence to occupied). Text labels only, never colour words (EXPERIENCE.md).
  - [x] 1.5 Order: rank (superior, peer, subordinate), then name with `localeCompare` (neutral and stable: no party, popularity or salience, Architecture §5.5).
  - [x] 1.6 `focusAnnouncement(node, connectionCount)` → "Prime Minister, Office, held by Fixture Person A. 6 connections." (label, type, state, count).
  - [x] 1.7 Tests in `__tests__/connections.test.ts`: each edge type both directions (rank and phrase); duplicate pair joined; ordering; every state text; Institution "in existence"; a node with no connections → `[]`; edges not touching F ignored; edges to a node missing from `nodes` skipped.
- [x] Task 2: `AccessibilityCompanionList` (AC 1, 3, 4, 5, 6)
  - [x] 2.1 `frontend/src/components/power-explorer/AccessibilityCompanionList.tsx` (client). Reads `nodes`, `edges`, `focusedNodeId`, `focusNode` from `usePowerExplorerStore`. Renders, inside a `<nav aria-label="Graph connections">`:
    - a heading `<h2 tabIndex={-1}>` "Connections of <Focused label>" (the focus target after a traverse, 2.4);
    - a `<ul>` with one `<li>` per connection, each containing a `<button type="button">` whose text is the full announcement: "<Rank>: <relation> <name>, <type>, <state>" e.g. "Superior: appointed by President of India, Institution, in existence". Group by rank in text (the rank word) rather than nested lists, so next/previous gestures read a flat list.
    - an empty state `<p>` "No connections loaded for <label>." when the list is empty.
  - [x] 2.2 Visually hidden until focus (Decision 1): wrapper `sr-only focus-within:not-sr-only` plus focus-within styling (absolute bottom-left panel over the canvas, max-height ~40vh with scroll, white/navy card, 44px min-height buttons, visible focus ring). Never `display:none`/`hidden`/`aria-hidden`.
  - [x] 2.3 Activation (AC 4): `onClick` → `focusNode(nodeId)` (the store expands it as in Story 1.5; the camera moves by Task 3). Tap-disabled nodes (zoomed out) are reachable here too: the list ignores zoom.
  - [x] 2.4 Focus after activation: the activated button unmounts (the list now shows the new node's connections), so move focus to the heading (`headingRef.current.focus()` after the store update, e.g. in an effect keyed on `focusedNodeId` that only runs when the change came from the list — track with a ref set in `onClick`). Never leave focus on `<body>`.
  - [x] 2.5 Live region (AC 5): a separate always-mounted `<p aria-live="polite" aria-atomic="true" className="sr-only">` whose text is `focusAnnouncement(...)` for the Focused node. Update it only when `focusedNodeId` changes (not on the first load, not when the connection count changes after an expand finishes — then announce "N connections loaded." once). Keep it outside the list so it announces even when focus is elsewhere.
  - [x] 2.6 DOM order (AC 6): render it in `PowerExplorerGraph` right after the canvas container `div` (before CollapseButtons/CitationTargets, which are also buttons after the canvas). Tab order: canvas container (`tabIndex=-1`, not in tab order) → companion list → collapse/citation overlays.
  - [x] 2.7 Respect the loading/error states: while `expandingNodeIds` contains the Focused node, the heading reads "Connections of <label> (loading)"; when `expandError` is set for it, the list shows the existing items plus nothing else (the Story 1.5 banner with Retry already announces via `role="alert"`).
- [x] Task 3: Camera follows focus (AC 4, Decision 2; closes the Story 1.5 deferral)
  - [x] 3.1 In `PowerExplorerGraph.tsx`, add an effect on `focusedNodeId`: if the node exists in `cy` and the change did not come with a full layout in the same commit (track with a ref set by the full-layout branch), call `traverse(cy, node)`.
  - [x] 3.2 Remove the direct `traverse(...)` call from the canvas tap handler (it now just calls `focusNode`), so a tap animates once. Keep the tap rule (Focused tap → re-expand after collapse / later profile sheet).
  - [x] 3.3 Reduced motion unchanged (instant centre). `cy.stop(true)` before each traverse unchanged.
  - [x] 3.4 Update `deferred-work.md`: mark the Story 1.5 item "graph-traverse only runs from a canvas tap" as resolved by 1.7.
- [x] Task 4: Verify
  - [x] 4.1 `npm test -w frontend`, `npm test -w backend` (unchanged), `npm run typecheck`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`.
  - [x] 4.2 Browser check (fixture Neo4j as in 1.5/1.6, headless Chromium):
    - Tab from the page into the graph area: the first Tab stop after the canvas is the list's first button; the panel becomes visible; focus ring visible (screenshot).
    - Items for the PM: ranks and phrases as in Task 1 (superior President "appointed by", subordinates "appoints"/"supervises"/"includes"), ordered superior → peer → subordinate, then by name.
    - Enter on a subordinate: the camera animates to it, it becomes Focused (`.focused` class), its expand request fires, focus lands on the heading "Connections of …", the list shows its connections; the live region text changed once.
    - Reduced motion: instant centre.
    - Accessibility snapshot (`page.locator('nav[aria-label="Graph connections"]').ariaSnapshot()`) lists the buttons with their full names; the live region holds the announcement.
    - Canvas tap still animates exactly once (sample the pan mid-animation as in 1.5).
  - [x] 4.3 AC 7 (real screen reader): this VM has no NVDA/VoiceOver. Record the accessibility-tree check from 4.2 as the automated proxy, and leave AC 7 for Kush to confirm by hand (VoiceOver on a Mac/iPhone, or NVDA on Windows) against the deployed preview; list the exact steps in the Completion Notes.

### Review Findings

Code review 2026-12-15 (Blind Hunter, Edge Case Hunter, Acceptance Auditor).

- [x] [Review][Patch] List-click flag is a boolean, not tied to the target: a click that leaves `focusedNodeId` unchanged keeps it set, and the next canvas tap or Search pulls focus into the hidden list [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:46]
- [x] [Review][Patch] Live region says "N connections loaded." after a date change or Retry (loadGraph keeps the same root focus); reset the announcement baseline when `baseNodeIds` changes [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:22]
- [x] [Review][Patch] Focus announcement reads "0 connections" while the expand is still loading; leave the count out while loading (the "N connections loaded." message follows) [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:29]
- [x] [Review][Patch] Heading focus runs in `useEffect`, after the activated button unmounts: `focus-within` drops for a frame and the panel flickers; use `useLayoutEffect` [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:38]
- [x] [Review][Patch] Focused heading has `outline-hidden`, so a sighted keyboard user sees no focus indicator after activating an item (Decision 1, WCAG 2.4.7) [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:55]
- [x] [Review][Patch] Unknown node `type`/`state` or an unknown edge type with an empty label reads "undefined"/"null" in accessible text; fall back to the raw value / humanised edge type [frontend/src/components/power-explorer/connections.ts:28]
- [x] [Review][Patch] Full layout centres on the render-time `focusedNodeId` from its closure; a focus change before the async layout runs is centred wrong and `centredRef` blocks the follow-up; read the current focus from the store [frontend/src/components/power-explorer/PowerExplorerGraph.tsx:162]
- [x] [Review][Patch] Camera follow returns early when the Focused node is not in cy yet and never retries when it arrives (matters for FR-8 Search); re-run the follow check after the data effect adds elements [frontend/src/components/power-explorer/PowerExplorerGraph.tsx:195]
- [x] [Review][Defer] Keyboard focus drops to `<body>` when focus changes from outside the list while a list button has focus [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx:46] — deferred, only reachable once Search (FR-8) drives focus
- [x] [Review][Defer] No tests for the component (announcements, heading focus, reveal) or the camera-follow effect [frontend/src/components/power-explorer/AccessibilityCompanionList.tsx] — deferred, pre-existing: frontend vitest runs in node with no jsdom; covered later by Playwright

## Dev Notes

### What already exists (reuse, don't rebuild)

- **Store (`usePowerExplorerStore`):** `nodes`, `edges`, `focusedNodeId`, `rootId`, `expandingNodeIds`, `expandError`, `focusNode(id)` (sets focus and expands once per node, Story 1.5; re-expands a collapsed Focused node only on canvas tap), `loadedDate`, citation state (1.6).
- **Contract (`shared/src/types/power-explorer.ts`):** `GraphNodeData` (`type`, `label`, `state`, `occupantName`, …), `GraphEdgeData` (`type`: `reports_to | appoints | supervises | elected_from | part_of`, `label`, `source`, `target`, citation fields). No new fields needed.
- **Graph (`PowerExplorerGraph.tsx`):** `traverse(cy, node)` (cy.stop, animate 400 ms or instant under reduced motion, zoom ≥ 0.85), `applyClasses` (depth layers + expanding halo), full-layout vs incremental branches keyed on `baseNodeIds`, canvas container `role="img"` with `data-sheet-return` and `tabIndex={-1}` (1.6), overlays `CollapseButtons`/`CitationTargets` after the canvas.
- **State text today:** `cardLabel` uses `STATE_TEXT` in `graph-model.ts` for card labels; reuse its wording where it fits, but the list needs the Institution case ("in existence") and the occupant phrasing, so keep the list's text in `connections.ts`.

### Accessibility notes

- `sr-only` = Tailwind's visually-hidden utility (clip, 1px), still in the a11y tree; `not-sr-only` restores it. `focus-within:not-sr-only` is supported by Tailwind 3.
- One live region, polite, atomic; don't also put `aria-live` on the list (double announcements).
- Buttons, not links: activation changes in-page state (AC 4).
- Headings: the page has an `h1` ("Power Explorer"); the list heading is `h2`. The citation panel uses `h2` per article inside its dialog, which is a separate landmark; fine.
- Don't trap focus; Escape does nothing special in the list.

### Guardrails

- Neutrality: order by structural rank then name; never by party, popularity or salience.
- No new dependencies. Frontend boundaries unchanged.
- Named exports, `@/` aliases, files under `components/power-explorer/`.

### Previous story intelligence (1.4–1.6)

- Hooks must all run before any early `return` (1.6 crash).
- framer-motion isn't needed here; the list is plain DOM (keep it out of the lazy citation chunk).
- Playwright: `getByRole("alert")` needs `filter({ hasText })`; the Cytoscape instance is `container._cyreg.cy`; backend vitest alone if it crashes natively while dev servers run.
- The Story 1.5 graph-traverse sampling (pan offset at 120 ms vs 720 ms) is the template for the "animates once" check.

### Deferred items this story resolves

- From 1.5 review: "graph-traverse only runs from a canvas tap; Story 1.7's connections list and Search need it exposed" → Task 3.

### Project Structure Notes

- New: `frontend/src/components/power-explorer/{AccessibilityCompanionList.tsx,connections.ts}`, `__tests__/connections.test.ts`.
- Modified: `PowerExplorerGraph.tsx` (mount the list, camera-follows-focus effect, tap handler), `_bmad-output/implementation-artifacts/deferred-work.md`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.7, UX-DR18, NFR-4]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Accessibility Floor]
- [Source: _bmad-output/planning-artifacts/architecture.md#5.5, #5.6, #6.3]
- [Source: _bmad-output/implementation-artifacts/1-5-node-expansion-graph-traversal.md#Review Findings]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- `connections.ts` (pure): rank from edge type and direction (appoints/supervises: source above; reports_to/part_of: target above; elected_from and unknown: peer), phrase from the Focused node's side, one item per connected node (relations joined, first edge's rank), ordered rank then name. State as words (Institution occupied = "in existence"). 6 tests.
- `AccessibilityCompanionList`: `nav` "Graph connections" with an `h2` and a `ul` of buttons; `sr-only` until focus enters it, then a bottom-left panel with a visible focus ring. Activation calls `focusNode`; focus moves to the heading. One polite atomic live region outside the list: the new Focused node on change (not on first load), "N connections loaded." when an expand adds items.
- Camera follows focus (Decision 2): one effect on `focusedNodeId` runs `traverse` unless a full layout just centred it (`centredRef`); the tap handler only calls `focusNode`. Closes the Story 1.5 deferral.
- Browser check (fixture Neo4j, headless Chromium 1280px): the list is a 1x1 box before focus, not display:none; the first Tab after the canvas lands on its first button and the panel shows (352x290); aria snapshot lists PM's five connections in rank order with full names; Enter on "appoints Council of Ministers" animates the camera (moving at 120 ms; instant under reduced motion), focuses that node, moves focus to "Connections of Council of Ministers", live region reads "Council of Ministers, Institution, in existence. 2 connections."; a canvas tap still animates once and centres the node; no page errors.
- Backend 508 passed / 7 skipped, frontend 79, typecheck, check:boundaries and build ok (`/power-explorer` 93.9 kB first load).
- **AC 7 for Kush (real screen reader, not available on the VM):** on the deployed preview, open /power-explorer. VoiceOver (Mac): Cmd+F5, Tab past the header into the graph area; the next Tab should read "Superior: appointed by President of India, Institution, in existence, button", and VO+Right Arrow should step through the list. Press Enter on a subordinate: VoiceOver should read the new node ("<name>, <type>, <state>. N connections.") and land on "Connections of <name>, heading level 2". NVDA (Windows): same steps with Tab, Down Arrow, Enter.

### File List

- frontend/src/components/power-explorer/connections.ts (new)
- frontend/src/components/power-explorer/__tests__/connections.test.ts (new)
- frontend/src/components/power-explorer/AccessibilityCompanionList.tsx (new)
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx (modified)
- _bmad-output/implementation-artifacts/deferred-work.md (modified)

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-15: Implemented (bmad-dev-story): connections model, companion list, camera follows focus. Status → review; AC 7 awaits Kush's screen-reader check.
- 2026-12-15: Code review (bmad-code-review): 8 patches applied (list-click target id, announcement baseline reset on a new base graph, "Loading connections." instead of a count, heading focus in a layout effect with a visible ring, fallback text for unknown type/state/edge, layout and camera read the current focus from the store and follow a node once it is drawn), 2 deferred. Keyboard path checked in Chromium against production data. Status → in-progress: AC 7 (Kush's NVDA/VoiceOver check) still open.
