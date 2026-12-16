---
title: "Decision record: Time Travel scrub performance (Story 3.1 spike)"
date: 2026-12-16
status: accepted (pending Kush's confirmation of the drag render, and an optional real-phone check)
---

# Decision record: Time Travel scrub performance (Story 3.1)

Answers PRD Open Question #1 and NFR-1: can the Power Graph re-render continuously while the Time Travel scrubber is dragged on mobile?

## Decision

1. **Continuous scrub with full cards fails the budget on both profiles**, so it does not ship. At 2× it reached 20–47 fps against a 60 fps target; at 4× it reached 4–13 fps against a 30 fps target. Per AC 6 the scrubber falls back to **anchored-to-transitions**: while dragging, it snaps to known Tenure transition dates, so every date it shows is a real change.
2. **While the scrubber is being dragged, the graph draws "lite" cards.** A lite card keeps its shape, border, position and state treatment (dashed and faded for not-established, empty for vacant), but has no label text and no image layers. The full cards (names, photos, party chips) draw once when the drag pauses for 150 ms or is released; this is the `time-rewind` commit. The lite render is the only variant measured within budget on both profiles: 55–60 fps, and at most 16 ms of main thread per tick, even at 4×. It also matches the "Scrub in progress" fallback EXPERIENCE.md already allows: "Nodes hold their last-settled positions … until the scrub pauses or releases".
3. **What changes in real time during a drag:** the date readout, the scrubber, and each Office's state (occupied, vacant or not-established) through shape and border. A text line beside the scrubber can name the focused Office's holder, because DOM text is cheap. Faces and names on the cards come on settle.
4. **Kush to confirm:** point 2 is a UX trade-off beyond the plain anchored fallback. If a real mid-range phone passes the full-card budget (see "Real-device check"), Stories 3.3–3.5 can drop the lite render and draw full cards during the drag.

## Method

- **Prototype** (`frontend/spikes/scrub-perf/`, dev-only, not built or shipped):
  - The real Power Explorer stylesheet (`officeNodeStyles`, `personNodeStyles`, `stateStyles`) and real card data (`cardLabel`, `chipSvg`, three `background-image` layers): the cost measured is the cost 3.3–3.5 would pay.
  - 30 nodes (20 Offices, 10 Institutions) and 40 edges with labels, laid out once with `breadthfirst`.
  - Mock tenures: 6–18 per Office over 1947–2026, plus an established year per Office.
  - A binary-search resolver with the three Office states (Decision 2 rules).
  - Each tick updates only the nodes whose occupant or state changed, in one `cy.batch`.
- **Harness:**
  - `node spikes/scrub-perf/run.mjs` (or `npm run spike:scrub -w frontend`) runs Playwright Chromium with a 390×844 viewport, DPR 3 and touch.
  - The CPU is throttled through CDP `Emulation.setCPUThrottlingRate`: 2× is mid-range and 4× is low-end (AC 3); 1× and 6× are recorded for information.
  - One `input` event per animation frame, like a finger drag: a full sweep 2026→1947 in 6 s, and a 2 s fling.
- **Metrics (AC 2):**
  - (a) input → the next Cytoscape `render` event (nodes drawn)
  - (b) main-thread time per tick: the CDP `TaskDuration` delta divided by ticks, plus the handler time on its own
  - (c) FPS from the rAF count, and frame-time p95
- **Budget (AC 4):** frame and main thread per tick ≤ 16.7 ms at 2×, and ≤ 33.4 ms at 4×.

## Results (2× = mid-range, 4× = low-end)

| Variant | CPU | Drag | FPS | Frame p95 (ms) | Input→drawn p50 / p95 (ms) | Main-thread task per tick (ms) | Within budget |
|---|---|---|---|---|---|---|---|
| Full cards, distinct photos | 2× | sweep 6s | 23.3 | 66.7 | 40.4 / 64.6 | 41.5 | no |
| Full cards, distinct photos | 2× | fling 2s | 19.7 | 66.7 | 52.6 / 70.3 | 50.93 | no |
| Full cards, distinct photos | 4× | sweep 6s | 4.5 | 333.2 | 223.8 / 263.3 | 220.38 | no |
| Full cards, distinct photos | 4× | fling 2s | 6.5 | 183.4 | 164.3 / 194.1 | 164.65 | no |
| Full cards, 6 shared photos | 2× | sweep 6s | 47.5 | 33.4 | 23 / 36.4 | 19.35 | no |
| Full cards, 6 shared photos | 2× | fling 2s | 23.3 | 66.7 | 43 / 56.4 | 43.22 | no |
| Full cards, 6 shared photos | 4× | sweep 6s | 13.5 | 116.7 | 72.4 / 114.1 | 75.24 | no |
| Full cards, 6 shared photos | 4× | fling 2s | 8.5 | 150 | 123.5 / 143 | 125.46 | no |
| Full cards, pixelRatio 1 | 2× | sweep 6s | 37.2 | 66.6 | 25.7 / 54.7 | 24.25 | no |
| Full cards, pixelRatio 1 | 2× | fling 2s | 23 | 66.7 | 43.1 / 84.9 | 44.07 | no |
| Full cards, pixelRatio 1 | 4× | sweep 6s | 6.4 | 300 | 147.8 / 228.3 | 149.91 | no |
| Full cards, pixelRatio 1 | 4× | fling 2s | 9.4 | 150 | 111.9 / 135.9 | 109.09 | no |
| Lite (no labels, no images) | 2× | sweep 6s | 59.2 | 16.8 | 17.6 / 23.4 | 5.79 | yes |
| Lite (no labels, no images) | 2× | fling 2s | 60 | 16.7 | 16.4 / 22.4 | 8.16 | yes |
| Lite (no labels, no images) | 4× | sweep 6s | 59.3 | 16.8 | 17.5 / 28.3 | 9.81 | yes |
| Lite (no labels, no images) | 4× | fling 2s | 55 | 33.3 | 16.3 / 34.2 | 15.58 | yes |
| Labels only (no images) | 2× | sweep 6s | 50 | 33.4 | 22.8 / 51.5 | 14.93 | no |
| Labels only (no images) | 2× | fling 2s | 42 | 33.4 | 21.7 / 52.4 | 24.18 | no |
| Labels only (no images) | 4× | sweep 6s | 33.3 | 50.1 | 31.8 / 59.7 | 28.68 | no |
| Labels only (no images) | 4× | fling 2s | 14.6 | 100.1 | 60.9 / 108.4 | 69.29 | no |
| Images only (no labels) | 2× | sweep 6s | 34.3 | 66.7 | 25.1 / 56.8 | 25.32 | no |
| Images only (no labels) | 2× | fling 2s | 43.1 | 33.4 | 20.7 / 38.4 | 22.43 | no |
| Images only (no labels) | 4× | sweep 6s | 7.9 | 250 | 103.1 / 179.4 | 122.13 | no |
| Images only (no labels) | 4× | fling 2s | 13 | 116.6 | 79.4 / 106.3 | 75.14 | no |

Other findings:
- **Resolver and update handler: cheap.** At most 3 ms per tick at 4× (p95). The cost is all in Cytoscape's full-canvas redraw, which runs whenever any node changes.
- **Photos.** Distinct photos cost about 2× shared ones, because of image decode. Production photos are remote URLs: preload the next holders' images, or decode never finishes inside a drag.
- **`pixelRatio: 1` barely helps.** The cost is per-element drawing (wrapped text, image layers), not pixel fill.
- **Both labels and images break the budget on their own.** Images cost more at 4×.
- **WebGL renderer** (`webgl: true`, Cytoscape 3.34, experimental): not measurable here. On this GPU-less VM it runs on SwiftShader software GL (3–7 fps at every throttle) and fires no `render` event. Worth a real-phone test before 3.3; it could remove the need for the lite render.

## Caveats

- The numbers are pessimistic for drawing. Headless Chromium on this VM (4-core Neoverse-N1, aarch64, no GPU) rasterizes the 2D canvas on the CPU. Chrome on Android GPU-accelerates canvas drawing, so a real mid-range phone may be several times faster at the redraw.
- Throttle rates are relative to this server CPU, not to a specific phone.
- The overlays of the real renderer (`CollapseButtons`, `CitationTargets` through `useCyFrame`) add DOM work on top of this. They are not modelled here, so they are another reason to keep the drag render lite.
- No real device was available to the agent; AC 3 accepts DevTools throttle profiles.

## Real-device check (optional, can overturn point 2)

On a mid-range Android phone: run `npm run spike:scrub -w frontend` once to build `spikes/scrub-perf/dist/`, serve that folder (`npx serve spikes/scrub-perf/dist`), open it on the phone, and run `__bench(6000)` from Chrome remote DevTools. Then try `?webgl=1`. If full cards hold ≤ 16.7 ms frames, 3.3–3.5 can draw full cards during the drag.

## What Stories 3.2–3.5 must keep

- **3.2 resolver:** pure and synchronous, binary search per Office; it must stay at or under ~1 ms per tick for 30–80 Offices.
- **3.3 scrubber:** anchored-to-transitions snap points. While dragging, apply a `scrubbing` class (the lite style) to all elements and update only changed nodes in one `cy.batch`. On a 150 ms pause or on release, remove the class and draw full cards (`time-rewind`).
- **Photos:** preload the photos of the holders around the scrubbed date.
- **Overlays:** keep them hidden, or updated with a throttle, while scrubbing.
- **Reduced motion:** no change. The settle is an instant cut.
