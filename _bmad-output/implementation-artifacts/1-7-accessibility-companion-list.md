# Story 1.7: Accessibility Companion List

Status: ready-for-dev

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

- [ ] Task 1: Pure connections model (AC 2, 3)
  - [ ] 1.1 In `frontend/src/components/power-explorer/connections.ts` (pure, no React/Cytoscape): `connectionsOf(focusedId, nodes, edges)` → `Connection[]` = `{ nodeId, rank: "superior" | "peer" | "subordinate", relation, name, typeText, stateText }`, one per connected node (if two edges join the same pair, keep one item and join the relations: "appoints; supervises").
  - [ ] 1.2 Rank from edge type and direction, relative to the Focused node F:
    - `appoints`, `supervises`: source is superior. F = source → the other node is a **subordinate**; F = target → **superior**.
    - `reports_to`: target is superior. F = source → other is **superior**; F = target → **subordinate**.
    - `part_of`: the whole (target) ranks above its part (source). F = source → other is **superior**; F = target → **subordinate**.
    - `elected_from` (in the contract, not emitted yet) and any unknown type → **peer**.
    - A pair with conflicting ranks (e.g. both appoints and reports_to the other way) → the rank of the first edge in the store's order; it is the data's job to be consistent, never guess by salience.
  - [ ] 1.3 Relation phrase from F's side (Decision 3): `appoints` → "appoints" / "appointed by"; `supervises` → "supervises" / "supervised by"; `reports_to` → "reports to" / "receives reports from"; `part_of` → "part of" / "includes"; `elected_from` → "elected from" / "elects".
  - [ ] 1.4 Text: `typeText` "Person" | "Office" | "Institution". `stateText`: Office occupied → "held by <occupantName>" (or "occupied" when the name is missing); vacant → "vacant"; not-established → "not yet established"; discontinued → "discontinued"; Institution occupied → "in existence" (an Institution has no holder; Story 1.3 maps existence to occupied). Text labels only, never colour words (EXPERIENCE.md).
  - [ ] 1.5 Order: rank (superior, peer, subordinate), then name with `localeCompare` (neutral and stable: no party, popularity or salience, Architecture §5.5).
  - [ ] 1.6 `focusAnnouncement(node, connectionCount)` → "Prime Minister, Office, held by Fixture Person A. 6 connections." (label, type, state, count).
  - [ ] 1.7 Tests in `__tests__/connections.test.ts`: each edge type both directions (rank and phrase); duplicate pair joined; ordering; every state text; Institution "in existence"; a node with no connections → `[]`; edges not touching F ignored; edges to a node missing from `nodes` skipped.
- [ ] Task 2: `AccessibilityCompanionList` (AC 1, 3, 4, 5, 6)
  - [ ] 2.1 `frontend/src/components/power-explorer/AccessibilityCompanionList.tsx` (client). Reads `nodes`, `edges`, `focusedNodeId`, `focusNode` from `usePowerExplorerStore`. Renders, inside a `<nav aria-label="Graph connections">`:
    - a heading `<h2 tabIndex={-1}>` "Connections of <Focused label>" (the focus target after a traverse, 2.4);
    - a `<ul>` with one `<li>` per connection, each containing a `<button type="button">` whose text is the full announcement: "<Rank>: <relation> <name>, <type>, <state>" e.g. "Superior: appointed by President of India, Institution, in existence". Group by rank in text (the rank word) rather than nested lists, so next/previous gestures read a flat list.
    - an empty state `<p>` "No connections loaded for <label>." when the list is empty.
  - [ ] 2.2 Visually hidden until focus (Decision 1): wrapper `sr-only focus-within:not-sr-only` plus focus-within styling (absolute bottom-left panel over the canvas, max-height ~40vh with scroll, white/navy card, 44px min-height buttons, visible focus ring). Never `display:none`/`hidden`/`aria-hidden`.
  - [ ] 2.3 Activation (AC 4): `onClick` → `focusNode(nodeId)` (the store expands it as in Story 1.5; the camera moves by Task 3). Tap-disabled nodes (zoomed out) are reachable here too: the list ignores zoom.
  - [ ] 2.4 Focus after activation: the activated button unmounts (the list now shows the new node's connections), so move focus to the heading (`headingRef.current.focus()` after the store update, e.g. in an effect keyed on `focusedNodeId` that only runs when the change came from the list — track with a ref set in `onClick`). Never leave focus on `<body>`.
  - [ ] 2.5 Live region (AC 5): a separate always-mounted `<p aria-live="polite" aria-atomic="true" className="sr-only">` whose text is `focusAnnouncement(...)` for the Focused node. Update it only when `focusedNodeId` changes (not on the first load, not when the connection count changes after an expand finishes — then announce "N connections loaded." once). Keep it outside the list so it announces even when focus is elsewhere.
  - [ ] 2.6 DOM order (AC 6): render it in `PowerExplorerGraph` right after the canvas container `div` (before CollapseButtons/CitationTargets, which are also buttons after the canvas). Tab order: canvas container (`tabIndex=-1`, not in tab order) → companion list → collapse/citation overlays.
  - [ ] 2.7 Respect the loading/error states: while `expandingNodeIds` contains the Focused node, the heading reads "Connections of <label> (loading)"; when `expandError` is set for it, the list shows the existing items plus nothing else (the Story 1.5 banner with Retry already announces via `role="alert"`).
- [ ] Task 3: Camera follows focus (AC 4, Decision 2; closes the Story 1.5 deferral)
  - [ ] 3.1 In `PowerExplorerGraph.tsx`, add an effect on `focusedNodeId`: if the node exists in `cy` and the change did not come with a full layout in the same commit (track with a ref set by the full-layout branch), call `traverse(cy, node)`.
  - [ ] 3.2 Remove the direct `traverse(...)` call from the canvas tap handler (it now just calls `focusNode`), so a tap animates once. Keep the tap rule (Focused tap → re-expand after collapse / later profile sheet).
  - [ ] 3.3 Reduced motion unchanged (instant centre). `cy.stop(true)` before each traverse unchanged.
  - [ ] 3.4 Update `deferred-work.md`: mark the Story 1.5 item "graph-traverse only runs from a canvas tap" as resolved by 1.7.
- [ ] Task 4: Verify
  - [ ] 4.1 `npm test -w frontend`, `npm test -w backend` (unchanged), `npm run typecheck`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`.
  - [ ] 4.2 Browser check (fixture Neo4j as in 1.5/1.6, headless Chromium):
    - Tab from the page into the graph area: the first Tab stop after the canvas is the list's first button; the panel becomes visible; focus ring visible (screenshot).
    - Items for the PM: ranks and phrases as in Task 1 (superior President "appointed by", subordinates "appoints"/"supervises"/"includes"), ordered superior → peer → subordinate, then by name.
    - Enter on a subordinate: the camera animates to it, it becomes Focused (`.focused` class), its expand request fires, focus lands on the heading "Connections of …", the list shows its connections; the live region text changed once.
    - Reduced motion: instant centre.
    - Accessibility snapshot (`page.locator('nav[aria-label="Graph connections"]').ariaSnapshot()`) lists the buttons with their full names; the live region holds the announcement.
    - Canvas tap still animates exactly once (sample the pan mid-animation as in 1.5).
  - [ ] 4.3 AC 7 (real screen reader): this VM has no NVDA/VoiceOver. Record the accessibility-tree check from 4.2 as the automated proxy, and leave AC 7 for Kush to confirm by hand (VoiceOver on a Mac/iPhone, or NVDA on Windows) against the deployed preview; list the exact steps in the Completion Notes.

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

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created

### File List

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
