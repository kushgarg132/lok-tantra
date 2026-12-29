# LokTantra UI redesign: design spec

- **Date:** 2026-12-15
- **Status:** visual direction, structure and rollout replaced by `2026-12-29-refract-dusk-redesign-design.md`; answer card and Ask contract still apply
- **Scope:** the whole public frontend (`frontend/`), plus one new backend endpoint and one shared schema. Admin is out of scope.

## 1. Why

The current UI and the first redesign mock both failed on four counts, per the owner:

1. It looks generic, like a template.
2. It is text-heavy and reads like a textbook.
3. It is not interactive enough.
4. The mood and colours are wrong; it should feel more modern, bolder and more Indian.

The app is also organised by feature (15 nav items), while people arrive with a question. The redesign reorganises it around questions.

## 2. Who it is for

**Primary user: Aman** (PRD UJ-1). A 22-year-old student on a phone. He saw a headline ("Cabinet reshuffle"), wants to understand it within a couple of minutes, and then share it. The first 10 seconds of the app are designed for him.

Secondary users, served through the hubs Aman's answers lead into:

- **Priya** (PRD UJ-2), a teacher who wants to show how the system changed over time.
- Learners (students, UPSC aspirants) who want structured depth.
- Journalists and researchers who want data and comparisons.

**Language:** English only at launch, built ready for i18n (section 8.4). Hindi is a later content job, not a redesign.

**Device:** mobile first, on mid-tier Android phones over 4G. Desktop gets the same app with more room.

## 3. Principles

1. **Show before telling.** Every answer leads with a short line and a visual; prose is the second layer.
2. **Interaction first.** Every screen responds to touch: focus, expand, scrub, explain.
3. **Motion carries meaning.** Animate only to show a relationship or a change in state. With `prefers-reduced-motion`, every transition becomes an instant cut and no information is lost.
4. **Context travels with the content.** Sources, the selected date and the neutrality check are visible on every shareable surface, never hidden behind a tap (PRD §5).
5. **Neutral by structure.** Every person and office of equal rank gets the same template. No party brand colours. No editorial selection of news.
6. **Fast on a cheap phone.** The performance budget in section 9 is a gate, not a goal.

## 4. Experience model: Ask-first

The home screen is an **answer engine**: one question box plus a fixed list of suggested questions. Every answer is an **answer card** (section 6). The card's **Explore** action opens the matching hub (the graph, the Constitution, a constituency), so the explorers become places that answers lead to.

Considered and rejected:

- **Graph-first home.** It is the most distinctive option, but graphs are hard for beginners on a 6-inch screen, heavy to render, and a poor fit for "who is my MP?". The graph stays the main thing Explore leads to.
- **Story feed of explainers.** It is the most phone-native option, but choosing which news to explain is an editorial act (a neutrality risk under PRD §5), and it needs a content pipeline the project does not have.

## 5. Information architecture

### 5.1 Five hubs

| Hub | Route | Absorbs today's routes |
|---|---|---|
| Ask (home) | `/` | `/assistant`, `/search` |
| Power | `/power` | `/power-explorer`, `/judiciary`, `/bureaucracy`, `/atlas`, `/graph`, `/timeline` |
| Constitution | `/constitution` | `/constitution` |
| My Representatives | `/me` | `/representatives`, `/parties` |
| Elections | `/elections` | `/elections`, `/funding` |

A secondary **Guides** menu holds `/learn`, `/simulator` and `/citizen-action`. They are restyled with the new system but not restructured. `/democracy-live` is reviewed when the Guides hub is built and either moves under Guides or is retired. `/auth` is restyled only. `/admin` is untouched.

Every old URL gets a permanent (308) redirect to its new hub, set in `frontend/next.config.mjs`, when that hub ships.

### 5.2 Global layer

Present on every screen:

- **Navigation:** a bottom tab bar on phones (the five hubs) and a slim top bar on desktop.
- **One Ask entry:** a pinned input above the tab bar on phones and a ⌘K / Ctrl+K dialog on desktop. Both feed the same answer engine; ⌘K also jumps straight to an Article, an office or a constituency.
- **Explain this:** selecting text anywhere shows a small popover that opens an answer card about the selection.
- **Time Travel date:** a query parameter, `?on=YYYY-MM-DD`, read by every hub. Shared links keep the date. Missing means today.

### 5.3 Aman's flow

1. He opens LokTantra from a headline, or a friend's shared link lands him on `/a/<slug>`.
2. He taps a suggested question or types one. The card frame appears at once with skeleton blocks, and the short answer streams in first.
3. He taps **Explore**. The card's visual grows into the full hub view through a shared-element view transition (for example, the mini graph becomes the Power graph centred on that Office).
4. He taps a node. A bottom sheet opens with the profile, its sources inline.
5. He taps **Share**. The share image carries the short answer, the sources and the date, and links to `/a/<slug>`, which is itself a landing page for the next person.

## 6. The answer card

One component, used in the Ask box, the ⌘K dialog, Explain this and `/a/<slug>`.

### 6.1 Anatomy, top to bottom

1. **Question** as the title.
2. **Short answer:** one sentence of at most 25 words, set large.
3. **One visual block**, chosen by answer type:
   - `relation`: a mini graph of 3–5 nodes using the Power graph's node grammar.
   - `article`: a quote of the Article text with the key phrase highlighted.
   - `timeline`: a dated strip of 2–6 events.
   - `stat`: one figure with its unit and source.
   - `compare`: up to 6 small bars on one neutral colour.
4. **Why:** 2–3 sentences, collapsed by default.
5. **Citation chips** (for example `Art. 75(1)`). Desktop: a hover card with the exact text. Phone: a sheet.
6. **Provenance line, always visible:** `LokTantra · as of <date> · Sources: <list> · Neutrality checked`.
7. **Actions:** Explore (primary), Share, and 3 suggested follow-up questions.

### 6.2 States

- **Streaming:** the frame and skeletons render immediately; the short answer arrives before the visual and Why.
- **No sourced answer:** the card says "No sourced answer found" and lists the closest Articles and graph nodes. It never shows text without a source.
- **Error:** the card shows a retry button and keeps the question in the box.
- **Neutrality check failed:** treated like "no sourced answer". The failed text is never shown.

## 7. Signature interactions

| Interaction | Behaviour |
|---|---|
| Card → Explore | A shared-element view transition from the card's visual to the hub view (`<ViewTransition>`, React 19). |
| Graph focus | Tap a node: it becomes Focused, its neighbours stay sharp, the rest dims and lightly blurs (the depth rules in the existing Power Explorer DESIGN.md). |
| Profile sheet | A bottom sheet with peek, half and full snap points; swipe down to dismiss. Desktop shows it as a side panel. |
| Time Travel | A scrubber that snaps only to factual events (general elections, constitutional amendments). A short vibration on each snap where the Vibration API exists. Moving it updates `?on=`. |
| Explain this | Text selection → popover → answer card in a sheet. |
| ⌘K | Answers inline, plus jump-to results grouped by type. |
| Loading | Skeletons sized to their final content, so CLS stays under 0.1. |

**Not in v1:** side-by-side comparison of two dates, user accounts for the public app, saved answers. Each is added only if user testing shows the need.

## 8. Visual direction and design system

### 8.1 Choosing the direction

Three directions are built as comps on the same two screens (the Ask home with one answer card, and the Power graph with its profile sheet). The owner picks one by looking at them.

| Direction | Feel | Type | Colour |
|---|---|---|---|
| A. Gazette | Editorial: constitutional document meets Indian broadsheet. Big type does the showing. | High-contrast serif display, sans body | Paper white, ink black, one vermilion accent |
| B. Instrument | A precise, luminous data instrument. The graph and the numbers lead. | Grotesk, mono numerals | Deep ink-blue ground, light lines, one signal accent |
| C. Craft | Warm and tactile. Textile and jaali patterns as structure, illustration-led. | Rounded humanist sans | A bright set of colours that avoids any party's |

### 8.2 Rules for every direction

- **Colour neutrality:** saffron and green are not used as the primary brand colour, because many readers see them as party-coded. The neutral violet party-tag palette from the Power Explorer DESIGN.md stays.
- **Every Latin font has a Devanagari partner** (Mukta, Hind or Noto Sans Devanagari), checked against real Hindi strings now, even though Hindi ships later.
- WCAG AA contrast, 44 px minimum touch targets, and a designed dark mode.

### 8.3 Design system

- **Tokens** as CSS variables in a Tailwind v4 `@theme`: colour, type scale, spacing, radius, elevation and motion (durations, easings, named transitions).
- **About 20 components** on Radix primitives, copied in shadcn-style (no runtime dependency on shadcn): Button, Input, CommandDialog, Sheet, HoverCard, Tabs, Tooltip, Chip, AnswerCard and its five block renderers, ProvenanceLine, TimeScrubber, StatTile, Skeleton, BottomNav, TopNav.
- **Charts** share one palette and one set of chart rules.
- The tokens in the repo are the source of truth. A Design System artifact mirrors them for browsing.

### 8.4 i18n readiness

All user-facing strings live in `frontend/messages/en.json`, read through a small `t()` helper. No i18n library is added until Hindi content exists. Layouts are tested with Hindi strings so that line height and wrapping hold.

## 9. Technical design

### 9.1 Stack changes

Each is its own step with no visual change, and must pass the existing tests:

1. Next 14 → 16 and React 18 → 19 (needed for `<ViewTransition>`).
2. Tailwind 3 → 4.
3. `framer-motion` → `motion` (the same library, renamed).

Cytoscape, TanStack Query, Zustand and Zod stay. `d3`, `maplibre-gl` and `recharts` currently have no active imports (`CLAUDE.md`, Known Gaps): the Elections and My Representatives hubs decide whether each is used (charts, constituency map); any still unused after step 8 of the rollout is removed.

### 9.2 Answer engine contract

- **Schema:** `shared/src/types/answer-card.ts` defines `AnswerCard` with Zod: `question`, `shortAnswer`, one `block` (a discriminated union of `relation | article | timeline | stat | compare`), `why`, `citations[]`, `provenance` (`asOf`, `sources[]`, `neutralityChecked`), `followUps[]`.
- **Endpoint:** `POST /api/ask` in `backend/src/routes/ask.ts`, body `{ question, on? }`, validated with Zod. It streams Server-Sent Events: `short`, then `block`, then `why`, then `done` (with the slug). It reuses the existing RAG pipeline (`backend/src/lib/rag/`) and runs the moderation neutrality check before any event is sent. It follows the API rules in `CLAUDE.md`: error envelope, Zod schema, rate limit, tests through `app.inject`.
- **Storage:** an `AnswerCard` Prisma model (`answer_cards`), keyed by normalised question plus `on` date, stores the final card. `GET /api/answers/:slug` returns it.
- **Shared page:** `/a/[slug]` renders the stored card server-side. Its share image comes from Next's `opengraph-image` metadata convention, which is not an API route, so the "Next serves no API routes" rule still holds.
- **Suggested questions:** a fixed list in `shared/src/data/suggested-questions.ts`, built from constitutional topics, not from trending news. Adding trending questions later needs a published selection rule first.

### 9.3 Frontend structure

- `frontend/src/components/answer/`: AnswerCard, the block renderers, the streaming hook.
- `frontend/src/components/ui/`: the design-system components.
- `frontend/src/app/(hubs)/`: one folder per hub, sharing the global layout.
- The Time Travel date is read from the URL, not a store, so links and the back button stay correct.

## 10. Quality gates

Every hub must pass these before it ships:

- **Unit:** Vitest on the `AnswerCard` schema and on each block renderer.
- **End to end:** Playwright runs Aman's flow (section 5.3) at a Pixel 7 viewport and a desktop viewport, with visual snapshots.
- **Accessibility:** zero serious or critical axe violations; full keyboard path through Ask, ⌘K, the sheet and the scrubber.
- **Performance**, on emulated mid-tier 4G: LCP under 2.5 s, first-load JS under 200 KB, CLS under 0.1.
- **User testing:** 5 people matching Aman, once on the clickable prototype before the build, and again after the Ask hub ships. Tasks: get the answer to a suggested question and share it; find who appoints the Chief Election Commissioner and its Article; find your MP.

## 11. Rollout

1. Stack upgrades (section 9.1).
2. Visual directions; the owner picks one.
3. Tokens and components.
4. **Ask home, AnswerCard, `/api/ask`, `/a/<slug>`, share images.**
5. Power hub.
6. Constitution hub.
7. My Representatives hub.
8. Elections hub.
9. Guides, the remaining redirects, then deletion of the old pages and components.

Each hub replaces its old routes when it ships, so the app keeps working at every step.

## 12. Success measures

- Time to first answer (question submitted → short answer visible).
- Share rate (PRD SM-2).
- Share of answers where Explore is tapped.
- Time Travel use (PRD SM-3).

## 13. Open questions

- Latency and cost of `/api/ask` at the RAG pipeline's current settings; the streaming order hides some latency, but a target (short answer under 2 s) must be measured in the first build step that touches it.
- Which of the three directions wins (decided at rollout step 2).
