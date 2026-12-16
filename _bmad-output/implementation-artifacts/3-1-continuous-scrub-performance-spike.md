# Story 3.1: Continuous Scrub Performance Spike

Status: done

## Story

As a developer,
I want to benchmark continuous scrub rendering on target mobile devices,
so that we can decide whether to ship continuous scrub or fall back to anchored-to-transitions mode.

Implements: NFR-1 (PRD Open Question #1). Informs Stories 3.2–3.5.

## Acceptance Criteria

1. The spike builds a minimal prototype with these parts:
   - a Cytoscape.js canvas with 30 nodes and 40 edges
   - an `<input type="range">` scrubber
   - a client-side Tenure resolver (a mock is allowed; Story 3.2 builds the real one)
2. The prototype measures:
   - (a) the time from the `input` event until every node is visually updated (the frame budget)
   - (b) the total JS main-thread time per scrub tick
   - (c) the FPS during a continuous drag on a throttled Chrome profile
3. It benchmarks at least 2 real devices or DevTools throttle profiles: low-end (4× CPU slowdown) and mid-range (2× slowdown).
4. Pass threshold: ≤16 ms frame budget (60 fps) on mid-range, and ≤33 ms (30 fps) on low-end.
5. If continuous scrub passes, document the results and proceed with continuous scrub.
6. If continuous scrub fails, document the results and switch to an anchored-to-transitions scrubber, which snaps to known Tenure transition dates.
7. The results are written as a decision record in `_bmad-output/planning-artifacts/`.
8. The spike is timeboxed to 1 dev-day. No production code ships from it.

## Tasks / Subtasks

- [x] Task 1: Prototype `frontend/spikes/scrub-perf/` (AC 1, 8)
  - [x] 1.1 `main.ts` builds the canvas. It uses the **real** Power Explorer card stylesheet (`officeNodeStyles`, `personNodeStyles`, `stateStyles` from `src/components/power-explorer/nodes/*`) and the real node data shape (`cardLabel`, `chipSvg`, the 3-layer `background-image`). The cost measured is then the cost Stories 3.3–3.5 will pay.
  - [x] 1.2 Graph: 30 nodes (20 Offices, 10 Institutions) and 40 edges, with a `breadthfirst` layout run once. A scrub tick never relayouts (Decision 2: positions hold, content changes).
  - [x] 1.3 Mock tenures: 6–18 per Office over 1947–2026, plus an "established" year per Office for `not-established`. The data is deterministic (seeded).
  - [x] 1.4 Mock resolver: a binary search on start dates per Office. Its output is `{ state, occupantName, photoUrl, partyAbbreviation }`, with the same three Office states as Decision 2 (startDate inclusive, last-known state across gaps).
  - [x] 1.5 Tick: resolve the date, then `cy.batch` updates only the nodes whose occupant or state changed (data, classes, `cardLabel`, chip).
  - [x] 1.6 Photos: data-URI images (no network). Show the photo-decode cost separately: one variant gives every person a distinct image.
- [x] Task 2: Harness `frontend/spikes/scrub-perf/run.mjs` (AC 2, 3)
  - [x] 2.1 Bundle with esbuild (honours the tsconfig `@/` paths) and run in Playwright Chromium with a mobile viewport (390×844, DPR 3, `isMobile`, touch).
  - [x] 2.2 CPU throttle through CDP `Emulation.setCPUThrottlingRate` at 1×, 2× (mid-range), 4× (low-end) and 6× (DevTools "Low-end mobile", for information).
  - [x] 2.3 Drive a drag that sets `input.value` and dispatches `input` once per animation frame, over a full sweep (1947 to 2026 in 6 s) and a fast fling (2 s).
  - [x] 2.4 Metrics:
    - (a) input → Cytoscape `render` event latency: p50, p95 and max
    - (b) per tick, the handler time plus `Performance.getMetrics` `ScriptDuration`/`TaskDuration` deltas divided by ticks
    - (c) FPS from the rAF count, and frame-time p95
    - also the number of nodes changed per tick
- [x] Task 3: Decision record `_bmad-output/planning-artifacts/decision-3-1-scrub-performance.md` (AC 4–7): the method, results table, pass/fail against AC 4, the decision, caveats, and what 3.2–3.5 must keep.

## Dev Notes

- Real renderer: `frontend/src/components/power-explorer/PowerExplorerGraph.tsx`.
  - Cards are 240×120 with a multi-line label and three image layers (frame, inset photo or state glyph, party chip SVG).
  - The edge style has labels with a text background.
  - Overlays (`CollapseButtons`, `CitationTargets`) rerender once per frame on Cytoscape `style`/`position` events (`useCyFrame`). The spike notes this cost; it does not model it.
- The spike lives outside `src/`. It is not in the frontend `tsconfig` include and Next does not build it. It is dev-only code, and nothing ships.
- Caveats to record:
  - Headless Chromium on this VM (4-core Neoverse-N1, aarch64, no GPU) rasterizes the 2D canvas on the CPU. A phone composites with its GPU, so the numbers are pessimistic for drawing.
  - Throttling is relative to this server CPU, not to a phone.
  - No real device is available to the agent. Kush can run `npm run spike:scrub -w frontend` against a phone later (Chrome remote debugging), but AC 3 accepts throttle profiles.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.1, NFR-1]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 2 (hybrid temporal resolution)]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md (scrubber, "Scrub in progress" assumption)]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- Prototype and harness as specified, run at 1×, 2×, 4× and 6× CPU in mobile-emulated headless Chromium. Variants tested:
  - distinct and shared photos
  - `pixelRatio: 1`
  - WebGL (could not be measured: SwiftShader)
  - lite (no labels, no images), labels only, images only
- Result: full cards fail AC 4 on both profiles (2×: 20–47 fps; 4×: 4–13 fps). The resolver and handler cost at most 3 ms per tick; Cytoscape's full redraw is the cost. The lite render is within budget on both profiles (55–60 fps, at most 16 ms per tick at 4×).
- Decision (AC 6 fallback plus a lite drag render, full cards on settle) is written in `_bmad-output/planning-artifacts/decision-3-1-scrub-performance.md`. Point 2 (the lite drag render) waits for Kush's confirmation, and an optional real-phone run can overturn it. Status stays `review` until then.
- `@playwright/test` was declared but not installed in the working clone; `npm install` from the lockfile fixed it (the lockfile is unchanged).
- Nothing ships: `frontend/spikes/` is outside the tsconfig include and the Next build; `dist/` is gitignored. Both typechecks and `check:boundaries` are clean.

### File List

- frontend/spikes/scrub-perf/main.ts (new)
- frontend/spikes/scrub-perf/run.mjs (new)
- frontend/spikes/scrub-perf/.gitignore (new)
- frontend/package.json (`spike:scrub` script)
- _bmad-output/planning-artifacts/decision-3-1-scrub-performance.md (new)

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Spike run; decision record written. Status → review (Kush to confirm the drag render).
- 2026-12-16: Kush approved the lite drag render. Status → done.
