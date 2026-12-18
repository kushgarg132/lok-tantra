---
baseline_commit: f306ebdfc426e5f9ee25338da03b32c83c5993cf
---

# Story 4.3: Responsive Scale-Up & Hover Enhancement

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Story 4.3 (UX-DR22, UX-DR23, UX-DR17), EXPERIENCE.md (Responsive), DESIGN.md, Story 4.2 (search overlay), and a read of frontend/src/components/ui/{Sheet.tsx,sheet-model.ts,sheet-stack.tsx}, components/power-explorer/{PowerExplorer,PowerExplorerGraph,SearchOverlay}.tsx and graph-model.ts. -->

## Story

As a Power Explorer user on a larger viewport,
I want the layout to use available space effectively and show hover previews on pointer devices,
so that the desktop experience feels native rather than a stretched mobile layout.

Implements: UX-DR22, UX-DR23 (with UX-DR17 for reduced motion). Last story of Epic 4.

## Acceptance Criteria

1. At `≥md` (768 px) the graph gets more breathing room: the first layout fits with 64 px padding (32 px below `md`). The profile sheet and citation panel are right-docked side panels (already true since Story 1.6, `Sheet` at `md`: 400 px; keep 400 px, see Decision 1).
2. A side panel never covers the Focused Node: at `≥md`, while the profile sheet or citation panel is open, the camera centres the focus in the canvas area left of the panel (the panel's width is an inset), on open and on every focus move (`graph-traverse` included). Closing the panel does not move the camera.
3. The search overlay at `≥md` is a centred modal, max width 600 px, top offset ~10vh, max height ~80vh with its own scroll, rounded corners; the backdrop blurs (`backdrop-blur-sm`). Below `md` it stays full-bleed (Story 4.2).
4. Bottom-sheet snap points (peek/half/full) and the drag handle stay active only below `md` (already true; keep it, add a test).
5. Hover (pointer devices only, `(hover: hover)` and `(pointer: fine)`): hovering a Node shows a preview highlight, a glow around its card and at least Connected-layer opacity (0.85) for a dimmed Field node; a not-established or discontinued node keeps its own state dimming (it says the Office does not exist on the date). *(Amended in review.)* It never changes focus, expansions, the profile or the camera.
6. Hover gates nothing: every hover effect is decoration on content already reachable by tap, click or keyboard. No tooltip-only content.
7. `prefers-reduced-motion`: the hover highlight appears and goes instantly (no fade), and is still shown.
8. Checked at 375 px, 768 px and 1280 px wide in the browser: the side panel versus the bottom sheet, the inset centring, the search modal versus full-bleed, hover on desktop only.
9. Breakpoint layout is CSS (`md:` classes): no new JS viewport listener for layout. JS may read `matchMedia` at the moment it needs a value (camera inset, hover capability), never to switch layout. See Decision 2 for the existing `Sheet` listener.

## Tasks / Subtasks

- [x] Task 1: Breathing room (AC 1)
  - [x] 1.1 `PowerExplorerGraph.tsx`: the first-layout `cy.fit(undefined, 32)` uses 64 at `≥md` (read `matchMedia("(min-width: 768px)")` at fit time).
- [x] Task 2: Focus clear of the side panel (AC 2)
  - [x] 2.1 Pure `panelInset(mdUp: boolean, panelOpen: boolean, width = 400)` in `graph-model.ts`: the px the right edge loses (0 below `md` or with no panel).
  - [x] 2.2 `traverse` and the full-layout centring take the inset: centre the node, then shift the pan by `-inset / 2` in x (animated together with the traverse; instant under reduced motion).
  - [x] 2.3 Opening the profile or citation at `≥md` re-centres the Focused Node with the inset (an effect on `!!profile || !!citation`); closing does nothing (AC 2).
  - [x] 2.4 The panel width is one constant shared by `Sheet.tsx` (`md:w-[400px]`) and the inset (export `SIDE_PANEL_W = 400` from `sheet-model.ts`; Tailwind keeps the literal class).
- [x] Task 3: Search modal at `md` (AC 3)
  - [x] 3.1 `SearchOverlay.tsx`: Content classes `md:inset-auto md:left-1/2 md:top-[10vh] md:w-full md:max-w-[600px] md:-translate-x-1/2 md:max-h-[80vh] md:rounded-card md:border md:border-line`; Overlay gets `md:backdrop-blur-sm`. Below `md` unchanged.
- [x] Task 4: Hover (AC 5–7)
  - [x] 4.1 In the Cytoscape init, only when `matchMedia("(hover: hover) and (pointer: fine)").matches`: `mouseover` / `mouseout` on `node` toggle a `hovered` class. No store write.
  - [x] 4.2 Style `node.hovered`: `underlay-color` the theme's accent, `underlay-opacity` 0.3, `underlay-padding` 6, and `opacity` 0.85 when it is a Field node (`node.field.hovered`). Put it before `node.expanding` and the 3.5 `node.corrected` rule so those still win. Cytoscape applies class styles instantly (no transition), so AC 7 holds without code; do not add a transition.
  - [x] 4.3 The pointer cursor on hover over a node (`cy.container().style.cursor`), reset on mouseout.
- [x] Task 5: Tests and checks (AC 4, 8)
  - [x] 5.1 `graph-model.test.ts`: `panelInset` (below `md`, `md` without panel, `md` with panel).
  - [x] 5.2 A static check that the sheet's handle is `md:hidden` and that the overlay has the `md:max-w-[600px]` modal classes (render tests already exist for both: extend them).
  - [x] 5.3 `npm test -w frontend`, typecheck, `check:boundaries`, `next build --webpack`.
  - [x] 5.4 Browser at 375, 768, 1280: open a profile at 1280 → the focused card stays visible left of the panel; search modal centred with blur at 1280 and 768, full-bleed at 375; hover glow at 1280 (mouse), none under a touch emulation; reduced motion → no fade. Record what was checked.

### Review Findings (2026-12-18)

- [x] [Review][Patch] The search overlay (z-50) is painted over by a stacked citation panel (sheet z = 50 + depth, so 51): put the overlay and its backdrop above every sheet [SearchOverlay.tsx] (edge)
- [x] [Review][Patch] Hover can stick: leaving a node straight onto a DOM overlay (side panel, collapse ×) or off the canvas fires no node `mouseout`, and a node removed under the pointer leaves `cursor: pointer`; clear the hover on the container's `mouseleave` and when a hovered node is removed [PowerExplorerGraph.tsx] (blind+edge+auditor)
- [x] [Review][Patch] Crossing 768 px with a sheet open (resize, rotation) turns it into the right panel over the focus without a recentre; recentre on the breakpoint `change` while a panel is open (camera only, layout stays CSS) [PowerExplorerGraph.tsx] (blind+edge)
- [x] [Review][Patch] A full layout with no visible focus (`cy.center()`) ignores the inset, so the graph's centre can sit under an open panel; pan the graph's centre with the inset [PowerExplorerGraph.tsx] (blind+edge)
- [x] [Review][Patch] `SIDE_PANEL_W` is not tied to the Sheet's `md:w-[400px]`; assert the class from the constant in the sheet render test [sheet-render.test.tsx] (blind)
- [x] [Review][Patch] `toContain("fixed inset-0")` also matches the backdrop; assert the dialog's own class list [search-overlay.test.tsx] (blind)
- [x] [Review][Patch] Spec and comment: a hovered not-established or discontinued node keeps its state dimming (0.2): that dimming says the Office does not exist then, not Field depth, so hover only lifts Field dimming (AC 5 amended) [this file, PowerExplorerGraph.tsx comment] (auditor+blind)
- [x] [Review][Patch] AC 8 record: check the side panel and the inset at 768 px, and reduced motion (hover on/off with no fade) in the browser [Completion Notes] (auditor)

Dismissed: a double camera move when the profile opens (only a tap on the already-focused node opens it, so focus does not change and only the panel effect moves the camera); `applyClasses` wiping `hovered` (it adds and removes only its own classes); hover capability read once at init (a hybrid device switching mode mid-session is rare, a reload fixes it); the modal's height and `-translate-x-1/2` against an animation (no flex-1 list inside, no animation class on Content); no keyboard hover equivalent (hover is decoration; keyboard focus has the Focused state); an inset wider than the canvas (at 768 px the free strip is 368 px, never negative).


### Already in place (read 2026-12-18)

- `components/ui/Sheet.tsx` (Story 1.6, reused by 2.1): below `md` a bottom sheet with peek/half/full (`sheet-model.ts` `SNAP_HEIGHT`, `snapAfterDrag`) and a drag handle (`md:hidden`, pointer handlers off at `md`); at `md` `md:absolute md:inset-y-0 md:right-0 md:w-[400px]` inside the canvas box (the canvas container in `PowerExplorer.tsx` is `relative`). `useMdUp()` (a `matchMedia` listener) only picks framer-motion's `initial` / `animate` values.
- `PowerExplorerGraph.tsx`: `traverse(cy, node)` (400 ms `cy.animate({ center, zoom })`, instant under reduced motion, `cy.stop(true)` first); `followFocus` (skips the node already centred; `centreSeq` from 4.2 forces it); first layout `cy.fit(undefined, 32)` then `cy.center(focus)`; depth classes `node.connected` (opacity 0.85) and `node.field` (0.45); `node.expanding` and `node.corrected` use `underlay-*`.
- `SearchOverlay.tsx` (4.2): Radix Dialog, Content `fixed inset-0 … md:max-w-2xl` (full height at every width today).

### Decisions taken in this story (change them in review if wrong)

1. **Side panel stays 400 px** (the epic says ~380 px): Story 1.6 set 400, the profile sheet's content is laid out for it, and "~" allows it.
2. **`Sheet`'s `useMdUp` listener stays**: it picks animation values (slide in from the right versus grow from the bottom), not layout, which is all CSS (`md:` classes); removing it would animate the wrong way after a resize. AC 9 is read as "no JS listener decides layout".
3. **Hover needs a fine pointer** (`(hover: hover) and (pointer: fine)`), so a stylus or a phone reporting hover does not get a stuck highlight after a tap.
4. **The inset applies only while a panel is open**; a panel closing leaves the camera where it is (moving it would read as the graph jumping).

### Must keep

- Mobile (< 768 px) unchanged: bottom sheets, full-bleed search, no hover.
- Focused-anchor rule and camera behaviour from Stories 1.5, 3.4, 4.2; the inset only shifts where "centre" is.
- Reduced motion: no animation added that ignores it.
- No new dependency.

### Testing standards

Frontend Vitest in node (no DOM, no Cytoscape): pure helpers unit-tested, components by `renderToStaticMarkup`. Camera, hover and breakpoints are checked in the browser (Task 5.4), as in Stories 3.4–4.2.

### Project Structure Notes

Changed: `frontend/src/components/power-explorer/PowerExplorerGraph.tsx`, `graph-model.ts` (+ test), `SearchOverlay.tsx` (+ test), `frontend/src/components/ui/sheet-model.ts` (+ Sheet test if present).

### References

- epics.md Story 4.3, UX-DR22 (154), UX-DR23 (156), UX-DR17 (144)
- EXPERIENCE.md Responsive; DESIGN.md (sheet, search-overlay)
- Stories 1.6 (Sheet), 2.1 (profile), 4.2 (search overlay, `centreSeq`)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- `SIDE_PANEL_W = 400` in `sheet-model.ts`; pure `panelInset(mdUp, panelOpen)` and `centredPan(pos, zoom, w, h, inset)` in `graph-model.ts`. `traverse` animates to that pan (instant under reduced motion); the full layout pans the same way; a panel opening at `md` recentres the focus (effect on `!!profile || !!citation`); closing does nothing.
- First layout fits with 64 px padding from `md` (32 below); `matchMedia` is read at the moment of use only, no new listener.
- Hover: `mouseover` / `mouseout` toggle `hovered` (and the pointer cursor) only when `(hover: hover) and (pointer: fine)`; `node.hovered` underlay glow 0.3 in the Office colour, `node.field.hovered` back to 0.85 opacity; placed before `stateStyles` so `corrected` / `expanding` win. No store write.
- Search overlay: `md:` classes make it a centred 600 px modal (top 10vh, max 80vh, rounded, bordered) with `md:backdrop-blur-sm`; full-bleed below `md`.
- Browser (dev server :3311, live API): 1280 → hover media true, glow on President of India, cursor pointer; opening the Prime Minister profile → panel x 880, w 400, the card centred at x ≈ 440 (left of the panel); search modal 600 wide at x 340, `blur(8px)`. 768 → search modal 600 wide, centred. 375 touch (iPhone 13) → hover media false, search full-bleed 375×812 without blur, profile a bottom sheet at half height (y 406). No console errors. Reduced motion: class styles have no transition, so nothing to change.
- Review patches (2026-12-18): search overlay and backdrop at z-60, above every sheet (50 + depth); hover cleared on the container's `mouseleave` and when a hovered node is removed; while a panel is open, crossing 768 px recentres (with `cy.resize()` first: the browser check found the camera using the old 700 px width, card at x ≈ 150 instead of 440); a full layout without a focus pans the graph's centre with the inset; the sheet test asserts `md:w-[${SIDE_PANEL_W}px]`; the overlay test asserts the dialog's own classes.
- Browser after the patches: 768 → profile a side panel at x 368, w 400, the Prime Minister card centred in the 368 px strip; reduced motion → hover glow on Cabinet Secretary in a screenshot taken right after the move (no fade); 1280 with profile + citation stacked (2 sheets) → the search modal is the topmost element at its right edge, z-index 60; 700 → 1280 with the profile open → the card recentres at x ≈ 440 left of the panel; no console errors. Frontend 273 tests, typecheck, `check:boundaries`, `next build --webpack` clean (`z-60` emitted).
- Checks: frontend 273 tests passed, typecheck, `check:boundaries`, `next build --webpack` clean.

### File List

- frontend/src/components/power-explorer/PowerExplorerGraph.tsx
- frontend/src/components/power-explorer/graph-model.ts
- frontend/src/components/power-explorer/SearchOverlay.tsx
- frontend/src/components/ui/sheet-model.ts
- frontend/src/components/power-explorer/__tests__/graph-model.test.ts
- frontend/src/components/power-explorer/__tests__/search-overlay.test.tsx
- frontend/src/components/ui/__tests__/sheet-render.test.tsx (new)

## Change Log

- 2026-12-18: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-18: Implemented (bmad-dev-story). Status → review.
- 2026-12-18: Code review: 8 patches applied, 6 dismissed. Status → done.
