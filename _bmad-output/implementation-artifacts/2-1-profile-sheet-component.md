---
baseline_commit: ce594f5
---

# Story 2.1: Profile Sheet Component

Status: done

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 2 (Story 2.1, with 2.2–2.4 for scope boundaries), UX-DR10, UX-DR21, DESIGN.md profile-sheet, EXPERIENCE.md Component Patterns and States, architecture.md Decision 2, the Gazette redesign (docs/superpowers/specs/2026-12-15-ui-redesign-design.md, plan "Chosen direction"), and the Story 1.5/1.6/1.7 code, reviews and deferred work. -->

## Story

As a user,
I want to tap the Focused Office (or Institution) Node and see a profile sheet,
so that I can view all details about that entity, and the person who holds it, without navigating away from the graph.

## Acceptance Criteria

1. Tapping the already-Focused Node opens the `profile-sheet` (tap rule, Story 1.5 AC 9; the 1.5 re-expand exception stays: a Focused, non-root Node whose expansion was collapsed re-expands instead). Below `md` it is a bottom sheet with rounded top corners and snap points peek (120px), half (50vh), full (92vh), opening at half. From `md` it is the shared right side panel (Story 1.6 decision).
2. Swipe-down on the handle steps through snap points; swiping down past peek dismisses.
3. The graph stays visible and interactive at peek and half (the sheet is non-modal: no backdrop, scroll lock or focus trap).
4. Sheet header: name/title in the display font (Fraunces 600), a photo (Person) or a type glyph (Office/Institution), and a provenance line (`Power Graph · <active date> · Source: <source>`), always visible, never behind a disclosure.
5. Body sections in fixed order: Career Path → Office Powers → Accountability Data. A section that does not apply to the entity type is omitted: an Office or Institution has Office Powers only; a Person has Career Path, Office Powers (of the Office they hold on the active date, Story 2.3) and Accountability Data. An occupied Office shows a "Held by <name>" row under its header; activating it opens that Person's profile in the same sheet (AC 7).
6. Same anatomy for every Person and every Office/Institution: no conditional layout from party, popularity or any editorial factor. Layout is chosen by entity kind only.
7. Opening a profile while one is open replaces it (no stacking). A citation opened from inside the sheet stacks one level on top of it (Story 1.6 AC 9); closing the citation returns to the sheet at its snap point and scroll position.
8. `Escape` closes the top sheet; focus returns to what opened it (the graph surface `[data-sheet-return]`, or the companion-list button).
9. Header data comes from the store's Focused Node. Section data comes from `GET /api/graph/person/:id` (all Tenures ordered by start date, Accountability Data with source and last-updated date, provenance) or `GET /api/graph/office/:id` (powers and citations; `:id` is a Position id or an Institution id), fetched when the sheet opens. Each section shows skeleton rows while loading and an inline "Could not load <section>." with Retry on failure; the sheet stays open at its snap point. Both routes: Zod-validated params, error envelope, 404 for unknown ids.
10. A non-functional time-travel scrubber stub (a visual placeholder, `aria-hidden`, showing the active date) renders in the sheet footer above the provenance line. The working scrubber is Epic 3.
11. Keyboard route (UX-DR18, Story 1.7): the accessibility companion list gets an "Open profile of <Focused node>" button as its first item, which opens the same sheet.

## Engineering decisions (made in this story)

1. **Which nodes open which profile.** The live graph has only `office` and `institution` nodes; a Person is the occupant of an Office node (`personId`, `occupantName`, `photoUrl`), never a node of its own (`backend/src/lib/services/temporal-graph.ts`, `RawNode.kind`). So the Focused-node tap opens the Office/Institution profile; the Person profile opens from the "Held by" row (and later from Career Path, Story 2.2, and Search, Story 4.2). If a `person` node ever appears, its tap opens the Person profile directly. **Owner to confirm** (see Questions).
2. **Data source: Postgres via Prisma, not Neo4j.** architecture.md Decision 2 says profile data is "server-resolved via Neo4j". Neo4j is a projection synced from the Postgres `Tenure`, `Position`, `Institution` and `Person` rows (Story 1.2), and the accountability fields (`Person.assets`, `Person.criminalCases`, `ElectionCandidate`) exist only in Postgres. Reading the source rows gives the same answer with one store and no sync lag. The date rule for "the Office held on the active date" must be the shared helpers in `backend/src/lib/data/tenure-rules.ts` (`resolveActiveTenure` for an Office's holder, `resolvePersonActiveTenure` for a Person's current Office, `windowState` for an Institution's existence), not a new comparison. **Owner to confirm** (see Questions).
3. **2.1 builds the shell and the data, 2.2–2.4 build the section bodies.** 2.1 delivers both routes with their full payloads, the sheet, the header, the section frames with loading/error/retry, and a plain factual rendering of each section (a list of rows). Stories 2.2 (Career Path detail, tap-to-travel), 2.3 (powers with per-statement citations, "Convention, not codified") and 2.4 (`accountability-block`) replace those bodies. Don't build their extra behaviour here.
4. **Gazette design.** The sheet already uses the Gazette tokens (`Sheet.tsx`: `bg-surface`, `border-line`, `rounded-card`). Everything new in this story uses the tokens from `frontend/src/app/globals.css` (`font-display`, `font-body`, `text-ink`, `text-ink-muted`, `border-line-soft`, `bg-chip`, `text-accent`), 2px radius, no shadows, and all strings through `t()` (`frontend/src/lib/i18n.ts`, keys in `frontend/messages/en.json`). The surrounding Power Explorer page keeps its old styling until the Power hub plan restyles it; don't restyle it here.

## Tasks / Subtasks

- [x] **Task 1: Shared types** (AC: 9)
  - [x] 1.1 In `shared/src/types/power-explorer.ts` add `PersonProfile` and `OfficeProfile`. Every key always present, `null`/`[]` when not applicable (Architecture §5.5, same rule as `GraphNodeData`):
    - `OfficeProfile`: `{ id, kind: "office" | "institution", title, institutionName: string | null, constitutionalBasisText: string | null, constitutionalArticles: string[], powers: string[], appointedBy: string | null, removableBy: string | null, holder: { personId, name, photoUrl, partyAbbreviation, tenureStartDate, startDateApproximate } | null, source: string }`
    - `PersonProfile`: `{ id, name, photoUrl, partyAbbreviation, tenures: { positionId, positionTitle, institutionName, startDate, endDate, startDateApproximate, mechanism }[], currentOffice: OfficeProfile | null, accountability: { assets: unknown | null, criminalCases: unknown | null, elections: { constituency, year, result }[], source: string, updatedAt: string | null }, source: string }`
    - Dates as `YYYY-MM-DD` strings. Reuse `articlesOf(basis)` and `basisLabel(basis)` from `backend/src/lib/services/temporal-graph.ts` for `constitutionalArticles` and `constitutionalBasisText` (same values the graph nodes carry); don't write a second parser.
- [x] **Task 2: Backend routes** (AC: 5, 9)
  - [x] 2.1 `backend/src/lib/data/profiles.ts`: `getOfficeProfile(id, date)` and `getPersonProfile(id, date)` with Prisma `select` (selected fields only, CLAUDE.md rule 4). Office: try `Position` by id (include institution name and the holder: `resolveActiveTenure` over the Position's tenures on `date`), else `Institution` by id (`kind: "institution"`, `powers`, `constitutionalBasis`, `holder: null`); `null` when neither exists. Person: `Person` by id with `tenures` ordered by `startDate asc` (position title + institution name), `party.abbreviation`, `assets`, `criminalCases`, `updatedAt`, election history from `ElectionCandidate` (`constituency.name`, the `election`'s year, result from `isWinner`: check the `Election` and `Constituency` field names in `schema.prisma`), and `currentOffice` = the Office of `resolvePersonActiveTenure(tenures, date)`, via `getOfficeProfile`.
  - [x] 2.2 `backend/src/routes/graph.ts`: `GET /graph/person/:id` and `GET /graph/office/:id`, params `z.object({ id: z.string().min(1).max(64) })`, querystring `date` (same `isoDate` as `/graph/temporal`, default `todayInIndia()`). Return `{ data }`; `reply.code(404).send({ error: "Not found" })` when null. No ad-hoc try/catch: `setErrorHandler` in `app.ts` gives the 500 envelope (CLAUDE.md API rule 1).
  - [x] 2.3 Tests in `backend/src/routes/__tests__/graph-profile.test.ts` through `buildApp({ rateLimit: false })` + `app.inject`, mocking `@/lib/data/profiles` (pattern: `routes/__tests__/ask.test.ts`): 200 shapes, 404 unknown id, 400 over-long id and bad date. Unit tests for `profiles.ts` with a mocked Prisma (pattern: `lib/answer/__tests__/store.test.ts`): Position vs Institution fallback, active-tenure choice on a boundary date (start inclusive, end exclusive or whatever `tenure-rules.ts` says), tenures ordering, missing accountability fields → `null`.
- [x] **Task 3: Store** (AC: 1, 7)
  - [x] 3.1 `frontend/src/store/powerExplorerStore.ts`: `profile: { kind: "office" | "person"; id: string } | null`, `openProfile(p)` (replaces any open profile: AC 7) and `closeProfile()`. `loadGraph` (date change, Retry) closes it only if the profile's node is no longer in the graph; otherwise keep it open and let it refetch for the new date.
- [x] **Task 4: Tap rule** (AC: 1)
  - [x] 4.1 `PowerExplorerGraph.tsx` tap handler on the Focused node: keep the 1.5 exception (non-root with no expansion → `expandNode`); otherwise `openProfile`. For an `office`/`institution` node use `{ kind: "office", id: positionId ?? node id }`; for a `person` node `{ kind: "person", id }`. Check what id the office node carries (`GraphNodeData.id` vs `positionId`) against `temporal-graph.ts` before choosing. Traversal (tap on a non-Focused node) never opens the sheet.
- [x] **Task 5: Profile sheet** (AC: 1–10)
  - [x] 5.1 `frontend/src/components/power-explorer/profile-model.ts` (pure, tested): `sectionsFor(kind)` → ordered section ids (`["powers"]` for office/institution; `["career", "powers", "accountability"]` for person); `profileProvenance(source, date)`; `headerFrom(node)` (title, glyph kind, holder line) from a `GraphNodeData`. No party- or salience-based branching anywhere (AC 6).
  - [x] 5.2 `frontend/src/components/power-explorer/ProfileSheet.tsx` (client): wraps the shared `Sheet` (`label` = "Profile of <name>", `initialSnap="half"`, `footer` = scrubber stub + provenance). Header from the Focused node, sections from the route (`apiFetch` from `@/lib/api/client`, `?date=<activeDate>`), one fetch per open/date, each section with its own skeleton (`Skeleton` from `components/ui`), "Could not load <section>." and a Retry `Button`. Plain factual bodies only (Decision 3): Career Path = list of `title, start – end|present`; Office Powers = powers list + basis line whose article numbers are `Chip` buttons calling `openCitation` (same payload `CitationTargets` uses, so the citation stacks on the sheet); Accountability = the three groups or "Data not available from <source>".
  - [x] 5.3 "Held by <name>" row (AC 5): a button that calls `openProfile({ kind: "person", id: holder.personId })`, replacing the sheet content.
  - [x] 5.4 Mount it in `PowerExplorer.tsx` inside the existing `SheetStack`, before `CitationPanel` (the citation must stack on top), loaded with `next/dynamic` like `CitationPanel` so it stays out of the first-load JS.
  - [x] 5.5 Footer scrubber stub (AC 10): a static track with the active date in the data role (Source Sans 600, uppercase tracking), `aria-hidden`, no handlers.
- [x] **Task 6: Keyboard route** (AC: 11)
  - [x] 6.1 `AccessibilityCompanionList.tsx`: first item "Open profile of <label>" calling the same `openProfile` as the tap. Keep the Story 1.7 review behaviour (heading focus, announcements) unchanged.
- [x] **Task 7: Verify**
  - [x] 7.1 `npm run typecheck -w backend && npm test -w backend` (run vitest inside `backend/`), `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`.
  - [x] 7.2 Browser (Playwright chromium in `~/.cache/ms-playwright`; `next start` with `BACKEND_URL`/`API_BASE_URL` pointing at a backend that has the new routes, e.g. a local backend on the seeded production DB copy or a throwaway one): at 390×844 tap the Focused node twice → sheet at half; swipe down to peek then dismiss; graph pans at half; Escape closes; open a citation chip from the sheet → it stacks, closing it returns to the sheet; at 1280×800 the side panel. Screenshot and look.

### Review Findings

- [x] [Review][Decision] A Person holding two Offices at once shows only one — resolved (Kush, 2026-12-15): (a) `currentOffices`, all shown, oldest first. Detail: — `resolvePersonActiveTenure` keeps the latest-started active tenure, so a sitting PM who is also an MP gets the MP's powers after the MP term renews (2019). The Person's `currentOffice` also ignores the Institution window that the Office route applies, so the two can disagree. Options: (a) `currentOffices: OfficeProfile[]`, each from `getOfficeProfile` so holder and window rules match, all shown in start order; (b) keep one, picked by a fixed precedence.
- [x] [Review][Decision] Accountability "Last updated" — resolved (Kush, 2026-12-15): (a) null and hidden until the ADR ingest records a date. Detail: "Last updated" is `Person.updatedAt` — any edit to the Person row (photo, name) re-dates years-old ADR data. Person has no ADR import timestamp. Options: (a) return `null` and hide the line until the ADR ingest records one (Story 2.4 / 5.x); (b) keep `Person.updatedAt` and label it "Record updated".
- [x] [Review][Patch] Provenance line and "Art." chip label are hard-coded English, not `t()` [frontend/src/components/power-explorer/profile-model.ts, ProfileSheet.tsx]
- [x] [Review][Patch] Raw hex `#5C5A55` for the avatar, `text-[11px]`, `rounded-[1px]` off the Gazette tokens [frontend/src/components/power-explorer/ProfileSheet.tsx]
- [x] [Review][Patch] "Held by" switch keeps the same Sheet: focus drops to body, snap/scroll carry over, old data flashes under the new header — key the Sheet by `kind:id` like CitationPanel's `key={seq}` [ProfileSheet.tsx]
- [x] [Review][Patch] Header ignores the route's `holder` and title once loaded (node gone → no "Held by", label "Profile of ") — prefer route data, fall back to the node, never an empty title [ProfileSheet.tsx]
- [x] [Review][Patch] Closing a profile opened from the companion list loses focus — store the opener like `openCitation` and pass `returnFocus` [powerExplorerStore.ts, AccessibilityCompanionList.tsx, ProfileSheet.tsx]
- [x] [Review][Patch] Graph reload closes a Person profile whenever the person holds no Office node on the new date — keep Person profiles; only Office profiles depend on their node; add store tests [powerExplorerStore.ts]
- [x] [Review][Patch] 404 shows "Could not load" with a Retry that can never work — show "Not in LokTantra's records" without Retry [ProfileSheet.tsx]
- [x] [Review][Patch] Elections have no `orderBy` (random order) and attribute their absence to ADR/MyNeta — order by year desc, own source "Election Commission of India" [backend/src/lib/data/profiles.ts, shared/src/types/power-explorer.ts, ProfileSheet.tsx]
- [x] [Review][Patch] Duplicate React keys possible for repeated powers and same-year/constituency elections — key by index [ProfileSheet.tsx]
- [x] [Review][Patch] Office profile loads every Tenure of the Position (plus person/party joins) — filter to tenures overlapping the date [backend/src/lib/data/profiles.ts]
- [x] [Review][Defer] Institution profile ignores the date (no `windowState`) — deferred, no date setter until Epic 3 time travel
- [x] [Review][Defer] Sheet and canvas can show different dates if a date-change reload fails — deferred, no date setter until Epic 3
- [x] [Review][Defer] Accountability JSON shown raw (`[]`, braces, DB keys) — deferred to Story 2.4 accountability-block
- [x] [Review][Defer] Sheet z-index 50+depth sits over `NotificationToast` (z-50) at md+ when stacked — deferred, low; revisit with the shell's layer scale
- [x] [Review][Defer] Focused-node tap retries a failing expansion instead of opening the profile — deferred, by design of the 1.5 exception; companion-list button still opens it

## Dev Notes

### What already exists (reuse, don't rebuild)

- **Shared sheet** `frontend/src/components/ui/Sheet.tsx` + `sheet-model.ts` + `sheet-stack.tsx` (Story 1.6): snap points exactly as AC 1 (`SNAP_HEIGHT`), swipe stepping and dismiss (`snapAfterDrag`), Escape on the top sheet, focus return (`returnFocus` / `[data-sheet-return]`), side panel at `md`+, one level of stacking with replace (`pushSheet`), `footer` slot pinned at every snap point. Don't fork it; pass props.
- **Citation panel** `CitationPanel.tsx` opened through the store's `openCitation(c)`; `CitationTargets.tsx` shows the payload shape. The `SheetStack` is mounted once in `PowerExplorer.tsx` around both.
- **UI primitives** `components/ui/`: `Button`, `Chip`, `Skeleton`, `focus.ts` (`focusRing`, `labelCaps`, `motionColors`).
- **API client** `frontend/src/lib/api/client.ts` (`apiFetch`, relative `/api`); Vercel rewrites `/api/*` to the VM.
- **Tenure date rules** `backend/src/lib/data/tenure-rules.ts` (`resolveActiveTenure`, `resolvePersonActiveTenure`, `resolveOfficeState`, `windowState`): the only place date-vs-tenure comparisons live.
- **Basis parsing** `backend/src/lib/services/temporal-graph.ts` (`articlesOf`, `basisLabel`, `CONVENTION`).
- **Route patterns** `backend/src/routes/graph.ts` (`isoDate`, `todayInIndia`, `{ data }` responses, 404 body `{ error: "Not found" }`).

### Current state of files this story changes (read them fully first)

- `PowerExplorerGraph.tsx` tap handler: Focused node → re-expand if collapsed and non-root, else nothing (comment points at 2.1). Non-Focused → `focusNode`. The camera follow and announcements from the 1.7 review must keep working.
- `powerExplorerStore.ts`: `focusNode` sets `focusedNodeId` synchronously then expands; `loadGraph` resets focus to the root; `citation` slice with `openCitation`/`closeCitation`.
- `PowerExplorer.tsx`: `SheetStack` wraps the canvas and `CitationPanel` (dynamic import).
- `AccessibilityCompanionList.tsx`: hidden-until-focused nav (old slate/saffron styling; leave it), heading focus via layout effect, live region.

### Guardrails

- Neutrality (EXPERIENCE.md §5, AC 6): one template per entity kind; party chip renders identically for every party (decorative, never tappable); no "featured"/"notable" or ordering by salience.
- Provenance visible on every view, inside the sheet's own frame (review-neutrality.md fix): header line, not chrome at the canvas edge.
- Accountability "not available" is always rendered in the same place and depth (EXPERIENCE.md Component Patterns), never omitted.
- No new dependencies. No `dangerouslySetInnerHTML` (JSON fields render as text).
- Touch targets ≥ 44px; `prefers-reduced-motion` is already handled by `Sheet`.
- Story 1.6 deferred "no exit animation" (unmount on close): optional here; don't add `AnimatePresence` unless it stays small.

### Previous story intelligence (1.5–1.7)

- 1.5: tap rule and its re-expand exception (Kush, 2026-12-15). Keep it.
- 1.6: sheet stack bug fixed by moving `SheetStack` to its own module mounted once; the citation sheet opens at half too.
- 1.7 review: focus changes from outside the list leave keyboard focus nowhere (deferred to Search); the camera follows focus through `followFocus` reading the store. Don't move the camera when the sheet opens.
- Frontend vitest runs in node (no jsdom): test the pure model; check components in the browser.

### Project Structure Notes

- Backend data access in `backend/src/lib/data/`, route in `routes/graph.ts`, tests in `routes/__tests__/` and `lib/data/__tests__/`.
- Frontend feature code in `components/power-explorer/`; shared primitives stay in `components/ui/`.
- Wire types in `shared/src/types/` (both apps import `@/types/*`).

### Questions for Kush (decisions taken by default above; change before dev if wrong)

1. Decision 1: the Focused-node tap opens the Office/Institution profile, and the Person profile opens from its "Held by" row. Alternative: an occupied Office opens straight to its holder's Person profile.
2. Decision 2: profile data from Postgres (Prisma) instead of Neo4j as architecture.md Decision 2 says.
3. Today's production data has Institutions only (no Positions or Tenures until Story 5.4), so only the Office/Institution profile will show real content until then.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.1, #Story 2.2, #Story 2.3, #Story 2.4, UX-DR10, UX-DR21]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#Components (profile-sheet)]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Component Patterns, #States]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 2]
- [Source: docs/superpowers/plans/2026-12-15-ui-redesign-foundation-ask.md#Chosen direction]
- [Source: _bmad-output/implementation-artifacts/1-5-node-expansion-graph-traversal.md, 1-6-citation-panel.md, 1-7-accessibility-companion-list.md]
- [Source: CLAUDE.md#API Route Requirements]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5): backend and frontend subagents in parallel worktrees, merged and verified by the lead session.

### Debug Log References

- Sheet sat under the mobile Ask bar and bottom nav: its inline `zIndex: 40 + depth` tied with the shell's `z-40` at depth 0. Base raised to 50.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Defaults 1–3 approved by Kush (2026-12-15): Office/Institution profile on the Focused-node tap, Person via "Held by"; Postgres via Prisma; Institutions only in production until Story 5.4.
- Backend: `profiles.ts` (Position, else Institution; holder via `resolveOfficeState` so it always matches the graph's occupant, both tenure ends inclusive per tenure-rules), routes with Zod params/date, 15 new tests. `constitutionalBasisText` is the basis as written (same as graph nodes), not `basisLabel`; "Convention, not codified" wording is Story 2.3. `accountability.updatedAt` = `Person.updatedAt` (the only timestamp).
- Frontend: `profile` store slice, tap rule (1.5 re-expand exception kept, and skipped while that node's expansion is loading), `profile-model.ts` (8 tests), `ProfileSheet.tsx` on the shared `Sheet`, companion-list "Open profile of …" button before the list, `CitationTargets` hidden under the side panel while a profile is open. Provenance in header and footer; each article chip opens a one-article citation.
- Checks: backend 558 passed / 7 skipped, frontend 110 passed, both typechecks, build, boundaries ok. Backend deployed (direct) and the routes answer live (Institution profile 200, unknown id 404, bad date 400).
- Browser (next start against the live API, 390×844 and 1280×800): Focused-node tap opens the sheet at half (422 px) with powers, basis chips, appointed/removable, footer stub and provenance visible above the shell bars; Art. 74 chip stacks the citation (2 dialogs), Escape returns to the profile; handle swipe goes half → peek (120 px); Escape closes and focus returns to the canvas; desktop 400 px side panel opened from the companion list, Escape returns focus to the button.
- Not verified with data: Person profile, "Held by" switch and Career Path/Accountability bodies (production has no Positions or Tenures until Story 5.4; covered by route/unit tests and the throwaway-DB check). Frontend components have no unit tests (no jsdom).

### File List

- shared/src/types/power-explorer.ts
- backend/src/lib/data/profiles.ts (new)
- backend/src/lib/data/__tests__/profiles.test.ts (new)
- backend/src/routes/graph.ts
- backend/src/routes/__tests__/graph-profile.test.ts (new)
- frontend/src/store/powerExplorerStore.ts
- frontend/src/components/power-explorer/profile-model.ts (new)
- frontend/src/components/power-explorer/__tests__/profile-model.test.ts (new)
- frontend/src/components/power-explorer/ProfileSheet.tsx (new)
- frontend/src/components/power-explorer/PowerExplorer.tsx
- frontend/src/components/power-explorer/PowerExplorerGraph.tsx
- frontend/src/components/power-explorer/AccessibilityCompanionList.tsx
- frontend/src/components/power-explorer/CitationTargets.tsx
- frontend/src/components/ui/Sheet.tsx
- frontend/messages/en.json

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-15: Implemented (dev-story). Backend deployed. Status → review.
- 2026-12-15: Code review: 2 decisions resolved, 10 patches applied (plus avatar on the accent token for dark-mode contrast), 5 deferred. Backend 561 passed / 7 skipped, frontend 111 passed; backend redeployed; browser flow re-run. Status → done.
