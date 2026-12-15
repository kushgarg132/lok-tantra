---
baseline_commit: 728d46a
---

# Story 1.6: Citation Panel

Status: done

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 1 (Story 1.6), architecture §5.3 and the FR-6 row, DESIGN.md (edge, citation-panel, sheet snap points, typography), EXPERIENCE.md, and the Story 1.4/1.5 code and reviews. -->

## Story

As a user,
I want to tap a constitutional citation on an Edge or Office and see a plain-language explanation,
so that I understand the legal basis of power relationships without leaving the graph.

**Implements:** FR-6, UX-DR6

## Acceptance Criteria

1. Citation dots (chakra-400) on Edges and constitutional basis labels on Office nodes are tappable (44px target).
2. Tapping opens the `citation-panel` as a bottom-sheet overlay (below `md`) or side panel (≥`md`).
3. Panel displays: chakra accent rule at top, data-font Article reference (e.g., "Article 75(1)"), body-font plain-language explainer of what the article establishes.
4. Panel includes a link to the full article in `/constitution` explorer — opens in same tab, preserving browser back-navigation to Power Explorer.
5. Graph remains visible and interactive behind the panel at peek/half snap points.
6. Closing the panel (swipe-down or × button) returns focus to the graph without repositioning.
7. If the citation references multiple articles, each is listed as a separate block within the panel.
8. Provenance line at bottom: "Power Graph · [active date] · Source: Constitution of India".
9. A citation opened from inside a profile sheet stacks one level on top of that sheet; dismissing it returns to the sheet at its prior snap point and scroll position (wired once Story 2.1 exists).

## Decisions (Kush, 2026-12-15)

1. **Tap targets are DOM buttons over the canvas, for the focused area only:** the Focused Office's article chip and a dot button at the midpoint of each cited Edge touching the Focused node. Same overlay pattern as the Story 1.5 collapse buttons. Citations elsewhere keep their canvas dot (visual only); focusing that area makes them tappable.
2. **1.6 builds the shared sheet** (`Sheet`): snap points, swipe, Escape, focus return, side panel at `md`+, one level of stacking. Story 2.1 reuses it for the profile sheet.

## Tasks / Subtasks

- [x] Task 1: All articles of a basis in the graph contract (AC 7) — backend + shared
  - [x] 1.1 `backend/src/lib/services/temporal-graph.ts`: `articlesOf(basis)` → every article number in a basis string, in order, deduped: "Art. 75(1)" → `["75"]`; "Art. 74-75" / "Arts. 74–75" (range) → `["74","75"]` (ranges up to 10 wide, else just both ends); "Art. 74, 75 and 78" → `["74","75","78"]`; "Article 239AA" → `["239AA"]`; statute/convention/null → `[]`. Keep `articleOf` (first) as `articlesOf(b)[0] ?? null`.
  - [x] 1.2 Additive contract fields in `shared/src/types/power-explorer.ts`: `GraphEdgeData.citationArticles: string[]` and `GraphNodeData.constitutionalArticles: string[]` (always present, `[]` when none — §5.5 every-key-present rule). `citationArticle` stays (the renderer's `edge.cited` class uses it). Both arrays hold article numbers only; the display reference with its sub-clause comes from the raw text in 1.3.
  - [x] 1.3 Also add `GraphEdgeData.citationText: string | null` and `GraphNodeData.constitutionalBasisText: string | null`: the basis as written (e.g. "Art. 75(1)"), so the panel can show "Article 75(1)" without guessing sub-clauses. Null when there is no basis.
  - [x] 1.4 Fill them in `buildTemporalGraph` (edges from `e.basis`, Office nodes from the Position basis already read for `constitutionalBasis`). `emptyNode` sets `[]`/`null`.
  - [x] 1.5 Tests in `backend/src/lib/services/__tests__/temporal-graph.test.ts`: `articlesOf` table (all cases in 1.1, plus "Art. 52" and "convention"); an edge and an Office node carry the new fields. Update fixtures that build `GraphNodeData`/`GraphEdgeData` literals (backend route test mock, frontend tests).
- [x] Task 2: Article explainer route (AC 3, 7) — backend
  - [x] 2.1 `GET /api/constitution/articles?numbers=74,75` in `backend/src/routes/constitution.ts`: Zod querystring `numbers` = comma list, 1–10 items, each `/^\d{1,3}[A-Z]{0,2}$/` (400 otherwise). Prisma `constitutionArticle.findMany({ where: { number: { in } }, select: { number, title, explanation, isRepealed } })` — never `text` (CLAUDE.md rule 4). Return `{ data: [...] }` in the requested order; unknown numbers are omitted (the panel shows them as "not in LokTantra's records yet").
  - [x] 2.2 Wire type `ConstitutionArticleSummary { number; title; explanation: string | null; isRepealed: boolean }` in `shared/src/types/` (new file `constitution.ts` or the existing constitution types if present).
  - [x] 2.3 Route tests through `buildApp({ rateLimit: false })` + `app.inject` with Prisma mocked as the other constitution route tests do: order kept, unknown omitted, `text` never selected, 400 on `numbers=` empty / 11 items / `75;drop`.
- [x] Task 3: Shared `Sheet` component (AC 2, 5, 6, 9)
  - [x] 3.1 `frontend/src/components/ui/Sheet.tsx` (client). Props: `open`, `onClose`, `label` (accessible name), `initialSnap` (`"peek" | "half" | "full"`, default `"half"`), `children`, optional `accent` slot for the top rule. Below `md`: fixed bottom sheet with rounded top corners, heights peek 120px / half 50vh / full 92vh (`{spacing.sheet-snap-points}`, Story 2.1 AC 1), drag handle; `framer-motion` (already installed) `drag="y"`: dragging down steps to the next lower snap point, past peek closes; dragging up steps up. At `md`+: right-side panel (~400px wide, full canvas height), no snap points, closes with × / Escape.
  - [x] 3.2 Non-modal: no backdrop, no scroll lock, no focus trap, so the graph behind stays visible and interactive at peek/half (AC 5). At full on mobile the graph is covered, which is expected. `role="dialog"` with `aria-modal="false"` and `aria-label={label}`; focus moves to the sheet's × on open; Escape closes the top sheet only.
  - [x] 3.3 Close returns focus to the element that opened it (store `document.activeElement` on open, restore on close if still connected; else focus the graph container). Closing never touches the Cytoscape viewport (AC 6).
  - [x] 3.4 Stacking (AC 9): sheets render in a `SheetStack` context; a second sheet opened while one is open renders above it (z-index +1) and the lower one keeps its snap point and scroll position (it stays mounted). Maximum depth 2 (EXPERIENCE.md "one level of stacking max"): opening a third replaces the top one. Escape/× closes only the top. In this story only the citation sheet exists; add a unit test of the stack logic with two sheets.
  - [x] 3.5 Reduced motion: snap changes and open/close are instant (`useReducedMotion` from framer-motion).
  - [x] 3.6 Keep the snap/stack logic pure where it can be (`nextSnap(current, direction)`, stack push/pop) in `frontend/src/components/ui/sheet-model.ts`, with vitest tests (the frontend has no DOM test setup; the browser check covers the rendering).
- [x] Task 4: Citation targets over the canvas (AC 1, Decision 1)
  - [x] 4.1 `frontend/src/components/power-explorer/CitationTargets.tsx`, the same overlay pattern as `CollapseButtons.tsx` (Story 1.5: listens to `viewport add remove position resize style` with one rerender per frame, skips a destroyed core, hides off-screen targets, wrapper is `overflow-hidden`). Render: (a) for each cited edge touching `focusedNodeId`, a 44×44 button centred on `edge.renderedMidpoint()`, visually the existing chakra dot (the canvas dot stays as is), `aria-label="Constitutional basis: Article 75 — appoints"`; (b) if the Focused node is an Office with `constitutionalArticles.length > 0`, a chip button "Art. 75" (`font-mono`, chakra accent, ≥44px tall hit area) at the card's bottom-left inside the card (`renderedBoundingBox`), `aria-label="Constitutional basis of Prime Minister: Article 75(1)"`.
  - [x] 4.2 Don't overlap the × collapse button (top-right corner) or the party chip (top-right): chip goes bottom-left. If an edge midpoint button would overlap the chip or ×, keep it (both are real buttons; DOM order decides).
  - [x] 4.3 Edge taps on the canvas stay a no-op (EXPERIENCE.md: tapping elsewhere on the edge does nothing). The canvas `edge.cited` dot style is unchanged.
  - [x] 4.4 Opening: store action `openCitation({ articles, text, from: "edge" | "office", label })` → `citation` state in `usePowerExplorerStore` (`null` when closed); `closeCitation()`. Opening a citation never changes focus, expansions or the camera.
- [x] Task 5: `CitationPanel` (AC 2, 3, 4, 7, 8)
  - [x] 5.1 `frontend/src/components/power-explorer/CitationPanel.tsx` (Architecture §6.3 path) inside `Sheet` (`label="Constitutional citation"`). Top: chakra-400 accent rule (4px). One block per article in `citation.articles` order: `font-mono` reference — "Article 75(1)" when the raw text names exactly that article with a sub-clause, else "Article 75" — then `font-display` title, then the `explanation` in body font. Repealed: a "Repealed" note. Missing from the response or `explanation` null: "A plain-language explainer for Article N is not in LokTantra's records yet." (never invent text).
  - [x] 5.2 Link per block: "Read Article 75 in full" → `<Link href="/constitution?article=75">` (same tab; Next keeps history, so Back returns to `/power-explorer`). Power Explorer state lives in the Zustand store, which survives client navigation, so Back restores the graph; the camera position is not restored (deferred, see Dev Notes).
  - [x] 5.3 Bottom provenance line, always visible in the panel (not behind a tap): `Power Graph · ${activeDate} · Source: Constitution of India`.
  - [x] 5.4 Fetch: `apiFetch<{ data: ConstitutionArticleSummary[] }>(\`/api/constitution/articles?numbers=${articles.join(",")}\`)` when the panel opens; cache results per article number in a module-level `Map` for the session (articles don't change within a visit). Loading: skeleton rows per block; failure: inline "Could not load the explainer." with a 44px Retry; the reference, link and provenance still show.
  - [x] 5.5 Mount `CitationPanel` from `PowerExplorer.tsx` (or the graph wrapper) so it overlays the canvas; the canvas stays mounted.
- [x] Task 6: `/constitution?article=N` deep link (AC 4)
  - [x] 6.1 `/constitution` reads `searchParams.article` (validate `/^\d{1,3}[A-Z]{0,2}$/`, ignore otherwise) and passes it to `ConstitutionExplorer`, which opens its articles tab, expands that article and scrolls it into view (`scrollIntoView({ block: "start" })`, instant under reduced motion). Unknown article: the explorer opens normally with no error.
  - [x] 6.2 Keep the page's caching (`apiGetOr` with `revalidate: 86400`): the param only affects client UI state, not the fetched view.
- [x] Task 7: Verify
  - [x] 7.1 `npm test -w backend`, `npm test -w frontend`, `npm run typecheck`, `npm run check:boundaries -w frontend`, `npm run build -w frontend` (no DB/Redis env).
  - [x] 7.2 Local check (fixture Neo4j as in Story 1.5, plus a scratch Postgres or a Prisma mock for the articles route — the scratch `serve.ts` can stub `prisma.constitutionArticle.findMany` for the check). Headless Chromium at 375×812 and 1280×900: the Focused PM Office shows an "Art. 75" chip; tapping it opens the sheet at half (mobile) / side panel (desktop) with the accent rule, mono reference, explainer, link and provenance; a cited edge's midpoint button opens it; an edge with "Art. 74-75" lists two blocks; the graph pans/taps behind the sheet at half; swipe down → peek → closed; Escape and × close, focus returns to the button, the viewport doesn't move; the article link goes to `/constitution?article=75`, which shows Article 75 expanded; Back returns to the graph; forced 500 on the articles route shows the inline error with Retry; reduced motion: no slide animation.

### Review Findings

Code review 2026-12-15 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 1 decision, 12 patches, 2 deferred, 4 dismissed (no route collision: `/constitution` and `/constitution/articles` are distinct and the route tests boot the app; `/constitution` was already `force-dynamic`, so `?article=` adds no backend calls; the deep-link key is `article.number`, matching the expand key; the Safari "button not focused on click" case is covered by the explicit opener patch).

- [x] [Review][Decision] Back from `/constitution` does not restore the graph — resolved (Kush, 2026-12-15): keep the loaded graph for the same date (no reload on Back); applied as a patch. `PowerExplorer` calls `loadGraph()` on every mount, which resets focus to the PM and drops expansions, so "Read Article N in full" then Back loses the user's place. Options: keep the loaded graph when it is for the same date (skip the reload), or always reload fresh data (accept the reset; Story 3.4 owns the focused-anchor rule).
- [x] [Review][Patch] A citation with more than 10 articles (seeded "Art. 52-62" expands to 11) or a 4-digit number makes the route answer 400 for the whole request; Retry repeats it forever. Fetch in chunks of 10, and stop the parser reading ordinals/years ("10th Schedule", "1950") as articles [backend/src/lib/services/temporal-graph.ts:articlesOf, frontend/src/components/power-explorer/CitationPanel.tsx]
- [x] [Review][Patch] Opening another citation while the panel is open keeps the old snap, scroll and opener, and doesn't move focus to ×; remount the sheet per citation and pass the tapped button as the explicit return-focus target (also covers browsers that don't focus a clicked button) [frontend/src/components/ui/Sheet.tsx, frontend/src/store/powerExplorerStore.ts]
- [x] [Review][Patch] The citation stays in the store after leaving the page, so Back reopens a stale panel over the graph; close it on unmount and on loadGraph [frontend/src/components/power-explorer/PowerExplorer.tsx]
- [x] [Review][Patch] Swipe area on mobile is ~18px tall; make the handle row at least 44px [frontend/src/components/ui/Sheet.tsx]
- [x] [Review][Patch] SheetStack runs a side effect (closing the replaced sheet) inside a state updater, which can fire twice; and it only mounts with the citation, so it can't host the profile sheet (AC 9). Move the stack to its own light module, mount it once around the explorer, close the replaced sheet outside the updater [frontend/src/components/ui/Sheet.tsx, PowerExplorer.tsx]
- [x] [Review][Patch] On desktop the first render takes the mobile path (useMdUp starts false), so the side panel grows from height 0 instead of sliding in; initialise from matchMedia [frontend/src/components/ui/Sheet.tsx:useMdUp]
- [x] [Review][Patch] For one frame an uncached article shows "not in LokTantra's records yet"; each failed article renders its own role=alert (repeated announcements) and Retry swaps the focused button away. Derive pending from the cache, show one alert with one Retry that stays mounted (disabled, "Retrying…") [frontend/src/components/power-explorer/CitationPanel.tsx]
- [x] [Review][Patch] Provenance date reads the live activeDate; record the date on the citation when it opens [frontend/src/components/power-explorer/CitationPanel.tsx, store]
- [x] [Review][Patch] Office chip hit area has no min width (44px only by accident of text width); edge target aria-labels can read "undefined" when a node label is missing [frontend/src/components/power-explorer/CitationTargets.tsx]
- [x] [Review][Patch] At md+ targets under the open 400px side panel stay focusable/clickable; skip targets behind it [frontend/src/components/power-explorer/CitationTargets.tsx]
- [x] [Review][Patch] `articleReference("75", "Art. 75, 75(2)")` gives "Article 75(2)", narrowing a citation of the whole article; prefer the bare article when it is cited bare. Article prefix lost case-insensitivity ("ARTICLE 75" no longer parsed) [frontend/src/components/power-explorer/citation-model.ts, backend temporal-graph.ts]
- [x] [Review][Patch] Deep link only applies on first mount: a soft navigation from `?article=74` to `?article=75` keeps the old tab/expansion; key the explorer on the article [frontend/src/app/constitution/page.tsx]
- [x] [Review][Defer] No exit animation: the panel unmounts on close (no AnimatePresence) — deferred, cosmetic; revisit with Story 2.1's sheet
- [x] [Review][Defer] No component tests for Sheet (Escape on the top sheet, focus return, swipe-to-close), CitationPanel states, CitationTargets placement or the deep link; the frontend has no DOM test setup — deferred, covered by the browser check (same gap as Story 1.5)

## Dev Notes

### What already exists (reuse, don't rebuild)

- **Contract today:** `GraphEdgeData.citationArticle` is the first article number only (`articleOf` in `temporal-graph.ts`, regex `/\bArt(?:icle|s)?\.?\s*(\d+[A-Z]?)\b/i`), `citationId` is always `null` (no CUID lookup; leave it, the new route goes by number). `GraphNodeData.constitutionalBasis` = `basisLabel(basis)`: the article number, else the statute text, else "convention, not codified", else null. Cards don't render it (Story 1.4 card label is name, occupant/state, provenance).
- **Canvas dot:** `edge.cited` class → `mid-target-arrow-shape: circle`, `#34d399` (Story 1.4). Visual only; Cytoscape can't give a 44px hit area to a sub-part of an edge or node, hence the DOM targets.
- **Overlay pattern:** `CollapseButtons.tsx` (Story 1.5, review-hardened). Copy its event list, rAF throttle, destroyed-core guard and off-screen check; consider extracting a tiny `useCyFrame(cy)` hook shared by both overlays if it saves code.
- **Store:** `usePowerExplorerStore` (`focusedNodeId`, `activeDate`, `nodes`, `edges`, …). Add `citation` + `openCitation`/`closeCitation` there (Architecture §5.6 keeps Power Explorer UI state in this store).
- **Article data:** `ConstitutionArticle` (Prisma: `number` unique, `title`, `text`, `explanation?`, `isRepealed`) seeded from `shared/src/data/constitution/articles-data.ts` (75 articles with `explanation`, incl. 52, 53, 74, 75). The frontend must not import that static data for the panel: data comes from the API (Story 6.4).
- **Fetch helpers:** `apiFetch` (`@/lib/api/client`) for browser calls.
- **Constitution page:** `frontend/src/app/constitution/page.tsx` → `ConstitutionExplorer` (tabs, `activeTab` state) → `ArticleExplorer` (`expandedIds` state). No deep link today.
- **Motion:** `framer-motion` 11 is installed; use it for the drag/snap sheet. No new dependency.

### Design (DESIGN.md, EXPERIENCE.md)

- `citation-panel`: overlay sheet, `{colors.edge-citation}` (#34d399, chakra-400) accent rule, `{typography.data}` (JetBrains Mono, `font-mono`) Article reference, `{typography.body}` explainer, link to `/constitution`.
- Sheet snap points peek/half/full; the citation sheet opens at half (same as the profile sheet, Story 2.1 AC 1).
- "One level of stacking max"; "dismiss returns to the exact prior scroll/zoom position".
- Provenance must be visible inline on every shareable view, never behind a tap (DESIGN.md Do/Don't).
- Chakra is the constitutional register: the chip and dot targets use chakra, not saffron.
- Tap targets 44px (UX-DR18); focus ring visible.

### Neutrality and sourcing

- Explainer text comes only from `ConstitutionArticle.explanation` (the seeded, reviewed text). Never generate or paraphrase on the client; a missing explainer says so.
- Source line is "Constitution of India" (AC 8), not the graph's combined source.

### Guardrails

- Backend route: Zod querystring, `select` without `text`, bounded input (max 10 numbers), tests (CLAUDE.md API rules 1–5). No pagination needed (≤10 rows).
- Frontend boundaries: API only (`check:boundaries`), named exports, `@/` aliases.
- The shared `Sheet` goes in `frontend/src/components/ui/` (new folder) because Story 2.1 and others will use it; everything citation-specific stays in `components/power-explorer/`.
- Don't change the Story 1.5 tap rule: tapping the Focused node itself still does what 1.5/2.1 say; the citation chip is its own button over the card.

### Previous story intelligence (1.4, 1.5)

- Per-layer Cytoscape style arrays; theme flips go through `themeRef` + restyle, never a relayout.
- DOM overlays: listen to `resize`/`style`, throttle to one frame, guard `cy.destroyed()`, `overflow-hidden` wrapper (1.5 review).
- `getByRole("alert")` in Playwright needs `filter({ hasText })` (Next route announcer).
- The Cytoscape instance is reachable in browser checks via `container._cyreg.cy` (no test hook in app code).
- Store tests: `vi.hoisted` mocks for `apiFetch`; silence expected `console.error`.
- Backend vitest once crashed natively while dev servers ran; run the backend suite on its own.

### Deferred / out of scope

- Restoring the graph camera after Back from `/constitution` (store survives, viewport doesn't): note it in deferred work if it bothers in the check.
- Citations on non-focused areas (Decision 1).
- Profile-sheet citations (AC 9 wiring) arrive with Story 2.1; this story ships the stacking in `Sheet` and its test.

### Project Structure Notes

- New: `frontend/src/components/ui/{Sheet.tsx,sheet-model.ts}`, `frontend/src/components/power-explorer/{CitationPanel.tsx,CitationTargets.tsx}`, `shared/src/types/constitution.ts` (if no existing home), tests.
- Modified: `shared/src/types/power-explorer.ts`, `backend/src/lib/services/temporal-graph.ts`, `backend/src/routes/constitution.ts`, `frontend/src/store/powerExplorerStore.ts`, `frontend/src/components/power-explorer/{PowerExplorer.tsx,PowerExplorerGraph.tsx}`, `frontend/src/app/constitution/page.tsx`, `frontend/src/components/constitution/{ConstitutionExplorer.tsx,ArticleExplorer.tsx}`, test fixtures.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.6, #Story 2.1 AC 1]
- [Source: _bmad-output/planning-artifacts/architecture.md#FR-6 row, #5.3, #5.5, #5.6, #6.3]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#edge, #citation-panel, #sheet-snap-points, #Typography]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Component Patterns, #State Patterns]
- [Source: _bmad-output/implementation-artifacts/1-5-node-expansion-graph-traversal.md#Review Findings]
- [Source: CLAUDE.md#API Route Requirements, #Frontend on the API only]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Browser check (fixture Neo4j, PM→Council basis "Arts. 74-75"; scratch backend with `prisma.constitutionArticle.findMany` stubbed to two dummy rows, nothing committed; headless Chromium):
  - 1280×900: focused PM shows 2 edge targets ("Article 75(1)…", "Articles 74 and 75…"); the 74–75 target opens a 400px side panel with 2 blocks, mono references, explainers, links `/constitution?article=74|75` and the provenance line; viewport unchanged on open; tapping a graph node behind the panel refocuses it with the panel still open; Escape closes; × closes and focus returns to the chip; the focused PM Office shows "Art. 75" → "Article 75(1)"; the link opens `/constitution?article=75` with Article 75 in view; Back returns to the graph; forced 500 → both blocks show "Could not load the explainer." with the references still visible, Retry loads them. No page errors.
  - 375×812: opens at half (406px of 812), a node above the sheet is tappable, swipe down → peek (120px) → closed; reduced motion: full height at 40ms (no slide).
- Found during the check: framer-motion's `onPanEnd` kept its first closure (the second swipe never fired the current handler) → replaced by pointer events with pointer capture; a hook placed after the early return broke the hook order; focus had nowhere to go when the opener unmounted → `[data-sheet-return]` on the graph container; an edge citation was titled "appoints" → now "Prime Minister appoints Council of Ministers"; provenance scrolled out of view at half → pinned `footer`; framer-motion added ~47 kB to the first load → panel and stack lazy-loaded on the first citation tap (`/power-explorer` 93.4 kB again).

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Contract: `articlesOf` parses every article of a basis (lists, ranges up to 10 wide, repeated "Art." groups, suffixes like 239AA, sub-clauses dropped); additive fields `citationArticles`/`citationText` on edges and `constitutionalArticles`/`constitutionalBasisText` on nodes. The old single-article regex missed "239AA"; `articleOf` now uses `articlesOf`.
- `GET /api/constitution/articles?numbers=` — strict Zod (1–10 deduped numbers, `^\d{1,3}[A-Z]{0,2}$`), `select` without `text`, requested order, unknown numbers omitted.
- `Sheet` (`components/ui/`): non-modal, half by default, pointer-event swipe (one step per swipe, 60px or 500px/s), side panel at md+, Escape/× close only the top sheet, focus back to the opener or `[data-sheet-return]`, pinned `footer`, `SheetStack` with max depth 2 (pure logic in `sheet-model.ts`, tested).
- `CitationTargets` share `useCyFrame` with `CollapseButtons` (extracted). The office chip straddles the card's bottom border at the left, clear of the card text, the × and the party chip.
- `SheetStack` currently wraps only the citation panel and mounts with it (lazy chunk); Story 2.1 moves it up to wrap the profile sheet too.
- Review patches: articles fetched in batches of 10 with in-flight dedupe (seeded "Art. 52-62" = 11); parser reads at most 3 digits with an upper-case suffix and nothing glued after it (no "10th", no years), any-case "Art./Article" prefix; one sheet per citation (`key={seq}`) with the tapped button as `returnFocus`; citation carries its graph date; `loadGraph` closes the citation and records `loadedDate`, and Back keeps a graph already loaded for the same date (Kush's decision); the stack lives in `ui/sheet-stack.tsx` (no framer-motion), mounted once around the explorer, closing a replaced sheet outside the state updater; `useMdUp` reads matchMedia at once; 44px handle row; one error notice with a Retry that stays mounted; chip `minWidth` 44; targets under the md+ side panel are not rendered; `articleReference` keeps a bare citation whole; the constitution explorer is keyed on `?article=`.
- `/constitution?article=N` opens the articles tab with that article expanded and scrolled into view (static article data fills in without Postgres, so the deep link worked in the check).

### File List

- shared/src/types/power-explorer.ts (modified), shared/src/types/constitution.ts (new)
- backend/src/lib/services/temporal-graph.ts, backend/src/routes/constitution.ts (modified) and their tests
- frontend/src/components/ui/Sheet.tsx, sheet-model.ts, __tests__/sheet-model.test.ts (new)
- frontend/src/components/power-explorer/CitationPanel.tsx, CitationTargets.tsx, citation-model.ts, useCyFrame.ts, __tests__/citation-model.test.ts (new)
- frontend/src/components/power-explorer/PowerExplorer.tsx, PowerExplorerGraph.tsx, CollapseButtons.tsx (modified)
- frontend/src/store/powerExplorerStore.ts (modified)
- frontend/src/app/constitution/page.tsx, frontend/src/components/constitution/ConstitutionExplorer.tsx, ArticleExplorer.tsx (modified)
- frontend test fixtures for the new contract fields

## Change Log

- 2026-12-15: Story created (bmad-create-story) with Kush's decisions (focused-area DOM targets, shared Sheet). Status → ready-for-dev.
- 2026-12-15: Implemented (bmad-dev-story). Backend 503 passed / 7 skipped, frontend 70, typecheck, boundaries and build green; browser check passed at 1280 and 375. Status → review.
- 2026-12-15: Code review (3 layers): 1 decision (keep the graph on Back), 12 patches applied, 2 deferred, 4 dismissed. Backend 508 passed / 7 skipped, frontend 73, browser checks rerun. Status done.
