# Story 13.8: Map Boundary Check

Status: review

## Story

As Kush,
I want every map to use India's official outline,
so that LokTantra stays within the law and neutral.

Implements: CV-FR-22; D32; UX-DR34.

## Acceptance Criteria

1. `LokSabhaMap` uses only the Government of India outline, with its Source shown beside the map.
2. If no usable official outline exists, the map is removed and the Elections hub works without it.

## State on 2026-12-20 (repo, read-only)

- `frontend/src/components/elections/LokSabhaMap.tsx` (Elections hub, "Parliament" tab) drew **no geographic outline**. Despite its name it rendered a hemicycle seat diagram (computed SVG circles) and a "State Results" view of per-State bars. It imported nothing but React and the elections types.
- No outline data in the repo: no `*.geojson`, `*.topojson` or `*india*.json` file outside `node_modules`, and no source note naming the Government of India / Survey of India outline. `shared/src/data/atlas/india.ts` holds per-State centroids (`lat`, `lng`) and 2024 results only; its consumers (`/atlas` `GovernanceAtlas`, `/graph` `ElectionHeatmap`) draw bubbles on a `d3.geoMercator` projection with no boundary path.
- `maplibre-gl` and `react-map-gl` were in `frontend/package.json` with zero imports anywhere (`AUDIT.md`, `CLAUDE.md` Known Gaps), plus `NEXT_PUBLIC_MAPLIBRE_STYLE` in `frontend/.env.example` pointing at MapLibre's demo tiles (not an official outline).
- `d3` is imported by `PowerHierarchyTree`, `GovernanceAtlas` and `ElectionHeatmap`, so it stays.

## Decision: AC 2

The repo has no outline documented as the Government of India (Survey of India) outline with its Source, and this story fetches no new boundary data. AC 1 cannot be met, so AC 2 applies: the Elections hub shows no map.

- **D-1 `LokSabhaMap` removed.** Renamed to `ParliamentSeats` (`git mv`, same data, same tab) so no component carries "Map" for something that is a seat diagram; the hemicycle and the State results stay because neither depicts a boundary.
- **D-2 Accessible State results.** The State view becomes a real `<table>` (caption, column and row headers, NDA / INDIA / Others / Seats / Turnout as text; the bar is `aria-hidden` decoration). The hemicycle SVG gets `role="img"` and an `aria-label` listing every party's seats. The view toggle buttons get `type="button"` and `aria-pressed`.
- **D-3 Map dependencies removed.** `maplibre-gl` and `react-map-gl` uninstalled from `frontend` (lockfile updated with `--package-lock-only`; npm dropped their transitive `@mapbox/*`, `geojson-vt`, `supercluster` etc.), `NEXT_PUBLIC_MAPLIBRE_STYLE` dropped from `frontend/.env.example`. `recharts` (unused, not a map) and `d3` (used) are untouched.
- **D-4 Out of scope, noted.** `/atlas` and `/graph` place State bubbles on approximate centroids without any outline; they draw no boundary, so D32 is not breached. A future geographic map needs the Survey of India outline with its Source shown beside it (AC 1) first.

## Tasks / Subtasks

- [x] T1 Check what outline the map uses and where it came from (AC 1 vs AC 2): none, see above.
- [x] T2 Remove the map from the Elections hub; keep the tab working with a seat diagram and an accessible table (AC 2).
- [x] T3 Remove unused map dependencies and their env template line.
- [x] T4 Tests: seat diagram label, State table, hub renders with no map.
- [x] T5 `CLAUDE.md` (tech stack, structure, Known Gaps) and `_bmad-output/project-context.md` updated.

## Dev Notes

- No backend, data or env change on the VM or Vercel: `NEXT_PUBLIC_MAPLIBRE_STYLE` was never read by any code.
- The Elections hub hero chips still say "Coalition Map" and "Turnout Heatmap"; both are non-geographic panels (cards and a sorted list), left as is.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 13.8.
- Architecture: `_bmad-output/planning-artifacts/architecture.md`, D32.
- UX-DR34 (epics.md requirements inventory).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `npm run typecheck -w frontend`: clean.
- `npm test -w frontend`: 36 files, 297 tests passed (3 new in `parliament-seats.test.tsx`).
- `npm run build -w frontend`: compiled, `/elections` dynamic.

### Completion Notes List

- AC 2 taken (no official outline in the repo; evidence above). `LokSabhaMap` is gone; `ParliamentSeats` serves the same "Parliament" tab with no geographic content.
- `maplibre-gl` and `react-map-gl` removed; `d3` kept (three importers); `recharts` left for its own decision.

### File List

- frontend/src/components/elections/ParliamentSeats.tsx (renamed from LokSabhaMap.tsx)
- frontend/src/components/elections/ElectionDashboard.tsx
- frontend/src/components/elections/__tests__/parliament-seats.test.tsx (new)
- frontend/package.json, package-lock.json
- frontend/.env.example
- CLAUDE.md, _bmad-output/project-context.md
- _bmad-output/implementation-artifacts/sprint-status.yaml
