# Story 1.6: Citation Panel

Status: ready-for-dev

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

- [ ] Task 1: All articles of a basis in the graph contract (AC 7) — backend + shared
  - [ ] 1.1 `backend/src/lib/services/temporal-graph.ts`: `articlesOf(basis)` → every article number in a basis string, in order, deduped: "Art. 75(1)" → `["75"]`; "Art. 74-75" / "Arts. 74–75" (range) → `["74","75"]` (ranges up to 10 wide, else just both ends); "Art. 74, 75 and 78" → `["74","75","78"]`; "Article 239AA" → `["239AA"]`; statute/convention/null → `[]`. Keep `articleOf` (first) as `articlesOf(b)[0] ?? null`.
  - [ ] 1.2 Additive contract fields in `shared/src/types/power-explorer.ts`: `GraphEdgeData.citationArticles: string[]` and `GraphNodeData.constitutionalArticles: string[]` (always present, `[]` when none — §5.5 every-key-present rule). `citationArticle` stays (the renderer's `edge.cited` class uses it). Both arrays hold article numbers only; the display reference with its sub-clause comes from the raw text in 1.3.
  - [ ] 1.3 Also add `GraphEdgeData.citationText: string | null` and `GraphNodeData.constitutionalBasisText: string | null`: the basis as written (e.g. "Art. 75(1)"), so the panel can show "Article 75(1)" without guessing sub-clauses. Null when there is no basis.
  - [ ] 1.4 Fill them in `buildTemporalGraph` (edges from `e.basis`, Office nodes from the Position basis already read for `constitutionalBasis`). `emptyNode` sets `[]`/`null`.
  - [ ] 1.5 Tests in `backend/src/lib/services/__tests__/temporal-graph.test.ts`: `articlesOf` table (all cases in 1.1, plus "Art. 52" and "convention"); an edge and an Office node carry the new fields. Update fixtures that build `GraphNodeData`/`GraphEdgeData` literals (backend route test mock, frontend tests).
- [ ] Task 2: Article explainer route (AC 3, 7) — backend
  - [ ] 2.1 `GET /api/constitution/articles?numbers=74,75` in `backend/src/routes/constitution.ts`: Zod querystring `numbers` = comma list, 1–10 items, each `/^\d{1,3}[A-Z]{0,2}$/` (400 otherwise). Prisma `constitutionArticle.findMany({ where: { number: { in } }, select: { number, title, explanation, isRepealed } })` — never `text` (CLAUDE.md rule 4). Return `{ data: [...] }` in the requested order; unknown numbers are omitted (the panel shows them as "not in LokTantra's records yet").
  - [ ] 2.2 Wire type `ConstitutionArticleSummary { number; title; explanation: string | null; isRepealed: boolean }` in `shared/src/types/` (new file `constitution.ts` or the existing constitution types if present).
  - [ ] 2.3 Route tests through `buildApp({ rateLimit: false })` + `app.inject` with Prisma mocked as the other constitution route tests do: order kept, unknown omitted, `text` never selected, 400 on `numbers=` empty / 11 items / `75;drop`.
- [ ] Task 3: Shared `Sheet` component (AC 2, 5, 6, 9)
  - [ ] 3.1 `frontend/src/components/ui/Sheet.tsx` (client). Props: `open`, `onClose`, `label` (accessible name), `initialSnap` (`"peek" | "half" | "full"`, default `"half"`), `children`, optional `accent` slot for the top rule. Below `md`: fixed bottom sheet with rounded top corners, heights peek 120px / half 50vh / full 92vh (`{spacing.sheet-snap-points}`, Story 2.1 AC 1), drag handle; `framer-motion` (already installed) `drag="y"`: dragging down steps to the next lower snap point, past peek closes; dragging up steps up. At `md`+: right-side panel (~400px wide, full canvas height), no snap points, closes with × / Escape.
  - [ ] 3.2 Non-modal: no backdrop, no scroll lock, no focus trap, so the graph behind stays visible and interactive at peek/half (AC 5). At full on mobile the graph is covered, which is expected. `role="dialog"` with `aria-modal="false"` and `aria-label={label}`; focus moves to the sheet's × on open; Escape closes the top sheet only.
  - [ ] 3.3 Close returns focus to the element that opened it (store `document.activeElement` on open, restore on close if still connected; else focus the graph container). Closing never touches the Cytoscape viewport (AC 6).
  - [ ] 3.4 Stacking (AC 9): sheets render in a `SheetStack` context; a second sheet opened while one is open renders above it (z-index +1) and the lower one keeps its snap point and scroll position (it stays mounted). Maximum depth 2 (EXPERIENCE.md "one level of stacking max"): opening a third replaces the top one. Escape/× closes only the top. In this story only the citation sheet exists; add a unit test of the stack logic with two sheets.
  - [ ] 3.5 Reduced motion: snap changes and open/close are instant (`useReducedMotion` from framer-motion).
  - [ ] 3.6 Keep the snap/stack logic pure where it can be (`nextSnap(current, direction)`, stack push/pop) in `frontend/src/components/ui/sheet-model.ts`, with vitest tests (the frontend has no DOM test setup; the browser check covers the rendering).
- [ ] Task 4: Citation targets over the canvas (AC 1, Decision 1)
  - [ ] 4.1 `frontend/src/components/power-explorer/CitationTargets.tsx`, the same overlay pattern as `CollapseButtons.tsx` (Story 1.5: listens to `viewport add remove position resize style` with one rerender per frame, skips a destroyed core, hides off-screen targets, wrapper is `overflow-hidden`). Render: (a) for each cited edge touching `focusedNodeId`, a 44×44 button centred on `edge.renderedMidpoint()`, visually the existing chakra dot (the canvas dot stays as is), `aria-label="Constitutional basis: Article 75 — appoints"`; (b) if the Focused node is an Office with `constitutionalArticles.length > 0`, a chip button "Art. 75" (`font-mono`, chakra accent, ≥44px tall hit area) at the card's bottom-left inside the card (`renderedBoundingBox`), `aria-label="Constitutional basis of Prime Minister: Article 75(1)"`.
  - [ ] 4.2 Don't overlap the × collapse button (top-right corner) or the party chip (top-right): chip goes bottom-left. If an edge midpoint button would overlap the chip or ×, keep it (both are real buttons; DOM order decides).
  - [ ] 4.3 Edge taps on the canvas stay a no-op (EXPERIENCE.md: tapping elsewhere on the edge does nothing). The canvas `edge.cited` dot style is unchanged.
  - [ ] 4.4 Opening: store action `openCitation({ articles, text, from: "edge" | "office", label })` → `citation` state in `usePowerExplorerStore` (`null` when closed); `closeCitation()`. Opening a citation never changes focus, expansions or the camera.
- [ ] Task 5: `CitationPanel` (AC 2, 3, 4, 7, 8)
  - [ ] 5.1 `frontend/src/components/power-explorer/CitationPanel.tsx` (Architecture §6.3 path) inside `Sheet` (`label="Constitutional citation"`). Top: chakra-400 accent rule (4px). One block per article in `citation.articles` order: `font-mono` reference — "Article 75(1)" when the raw text names exactly that article with a sub-clause, else "Article 75" — then `font-display` title, then the `explanation` in body font. Repealed: a "Repealed" note. Missing from the response or `explanation` null: "A plain-language explainer for Article N is not in LokTantra's records yet." (never invent text).
  - [ ] 5.2 Link per block: "Read Article 75 in full" → `<Link href="/constitution?article=75">` (same tab; Next keeps history, so Back returns to `/power-explorer`). Power Explorer state lives in the Zustand store, which survives client navigation, so Back restores the graph; the camera position is not restored (deferred, see Dev Notes).
  - [ ] 5.3 Bottom provenance line, always visible in the panel (not behind a tap): `Power Graph · ${activeDate} · Source: Constitution of India`.
  - [ ] 5.4 Fetch: `apiFetch<{ data: ConstitutionArticleSummary[] }>(\`/api/constitution/articles?numbers=${articles.join(",")}\`)` when the panel opens; cache results per article number in a module-level `Map` for the session (articles don't change within a visit). Loading: skeleton rows per block; failure: inline "Could not load the explainer." with a 44px Retry; the reference, link and provenance still show.
  - [ ] 5.5 Mount `CitationPanel` from `PowerExplorer.tsx` (or the graph wrapper) so it overlays the canvas; the canvas stays mounted.
- [ ] Task 6: `/constitution?article=N` deep link (AC 4)
  - [ ] 6.1 `/constitution` reads `searchParams.article` (validate `/^\d{1,3}[A-Z]{0,2}$/`, ignore otherwise) and passes it to `ConstitutionExplorer`, which opens its articles tab, expands that article and scrolls it into view (`scrollIntoView({ block: "start" })`, instant under reduced motion). Unknown article: the explorer opens normally with no error.
  - [ ] 6.2 Keep the page's caching (`apiGetOr` with `revalidate: 86400`): the param only affects client UI state, not the fetched view.
- [ ] Task 7: Verify
  - [ ] 7.1 `npm test -w backend`, `npm test -w frontend`, `npm run typecheck`, `npm run check:boundaries -w frontend`, `npm run build -w frontend` (no DB/Redis env).
  - [ ] 7.2 Local check (fixture Neo4j as in Story 1.5, plus a scratch Postgres or a Prisma mock for the articles route — the scratch `serve.ts` can stub `prisma.constitutionArticle.findMany` for the check). Headless Chromium at 375×812 and 1280×900: the Focused PM Office shows an "Art. 75" chip; tapping it opens the sheet at half (mobile) / side panel (desktop) with the accent rule, mono reference, explainer, link and provenance; a cited edge's midpoint button opens it; an edge with "Art. 74-75" lists two blocks; the graph pans/taps behind the sheet at half; swipe down → peek → closed; Escape and × close, focus returns to the button, the viewport doesn't move; the article link goes to `/constitution?article=75`, which shows Article 75 expanded; Back returns to the graph; forced 500 on the articles route shows the inline error with Retry; reduced motion: no slide animation.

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

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created

### File List

## Change Log

- 2026-12-15: Story created (bmad-create-story) with Kush's decisions (focused-area DOM targets, shared Sheet). Status → ready-for-dev.
