# UI Redesign, Part 1: Foundation and Ask Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the new stack, the answer engine and the Ask-first home (spec rollout steps 1–4), so a phone user can ask a question, get a sourced answer card, open its permanent link and share it.

**Architecture:** The backend gains `POST /api/ask`, which retrieves knowledge chunks, asks Claude for a structured `AnswerCard`, checks neutrality and citations, stores the card in Postgres and returns it; `GET /api/answers/:slug` serves stored cards. The frontend gets a token-based design system, a new global shell (bottom tabs, pinned Ask bar, ⌘K) and the Ask home, with `/a/[slug]` pages and share images. The other hubs are later plans.

**Tech Stack:** Next 16, React 19, Tailwind 4, `motion`, Radix primitives, Fastify 5 + Zod 3, Prisma 5, `@anthropic-ai/sdk` (structured outputs), Vitest, Playwright + `@axe-core/playwright`, Lighthouse CI.

**Spec:** `docs/superpowers/specs/2026-12-15-ui-redesign-design.md`

**Out of this plan (each gets its own plan later):** Power, Constitution, My Representatives, Elections and Guides hubs (spec rollout steps 5–9), their redirects, and deletion of old pages.

## Deviations from the spec (owner must approve)

1. **No SSE on `/api/ask`; one JSON response.** The neutrality check must pass before any text leaves the server (spec §9.2), so no part of the card can stream early anyway; SSE would also need unbuffered proxying through Vercel and Nginx. The card UI still stages its skeleton (question → short answer slot → block → why) so it feels progressive. Spec §5.3 step 2 and §9.2 change accordingly.
2. **The Zod schema lives in the backend, not `shared/`.** `shared/` has no runtime dependencies (`shared/package.json`). `shared/` holds the `AnswerCard` TypeScript types; `backend/src/lib/answer/schema.ts` holds a Zod schema typed against them.
3. **Model: `claude-haiku-5-5` at `effort: "low"`, through `@anthropic-ai/sdk`.** The existing assistant uses Haiku 4.5 over raw `fetch`; this keeps the project's model tier at the current generation (the short-answer target is under 2 s) and uses the SDK's structured outputs. Moving to a larger model is the owner's call.

## Chosen direction

**A. Gazette** (owner's pick, 2026-12-15, from the comps at https://claude.ai/artifact/K5DSoM3ECrP7ExgmiGXPRv). Editorial: a constitutional document meets an Indian broadsheet. Big serif type does the showing, hairline and double rules give structure, and there is one vermilion accent. No gradients, glows or soft shadows.

| Token | Light | Dark |
|---|---|---|
| `--color-bg` | `#FBFAF6` (paper) | `#121110` |
| `--color-surface` | `#FFFFFF` | `#1B1A18` |
| `--color-ink` | `#141414` | `#F1EEE6` |
| `--color-ink-muted` | `#5C5A55` | `#A8A398` |
| `--color-line` (rules, card borders) | `#1A1A1A` | `#D9D4C8` |
| `--color-line-soft` (dividers inside cards) | `#E7E3DA` | `#2E2C28` |
| `--color-chip` (chip fill) | `#F3F0E8` | `#24221F` |
| `--color-accent` | `#C8331B` (vermilion) | `#F0603F` |
| `--color-accent-ink` (text on accent) | `#FFFFFF` | `#121110` |
| `--color-cite` | same as accent | same as accent |

Measured contrast: ink/bg 17.6, muted/bg 6.6, accent-ink/accent 5.3, accent/bg 5.1 (light); ink/bg 16.3, muted/bg 7.5, accent-ink/accent 5.8, accent/surface 5.3 (dark).

- **Fonts:** display `Fraunces` (optical size 9–144, weights 400 and 600, headlines at 600 with -0.01 to -0.02 em tracking); body `Source Sans 3` (400, 600); mono role (eyebrows, article refs, provenance) uses `Source Sans 3` 600 in small caps-style uppercase with 0.08 em tracking, not a monospace face; Devanagari `Noto Serif Devanagari` for display and `Noto Sans Devanagari` for body (`--font-deva` = the sans).
- **Radius:** `--radius-card` 2px, `--radius-chip` 2px. Buttons and inputs 2px. Nothing is pill-shaped.
- **Rules:** cards have a 1px `--color-line` border and no shadow; the page masthead has a 3px double rule under the dateline.
- **Motion:** `--ease-standard` `cubic-bezier(0.2, 0, 0, 1)`, `--dur-fast` 150ms, `--dur-move` 400ms. Fades and slides only, no bounce.
- **Graph (later Power plan):** office nodes are white boxes with a 1px ink border; the selected node is filled with the accent; edges are 1px `#8C877C`, edges of the selection 2px accent.

## Global Constraints

- Short answer: at most 25 words. Why: at most 3 sentences. Follow-ups: exactly 3.
- Blocks: `relation` 3–5 nodes; `timeline` 2–6 events; `compare` at most 6 items.
- Every card has at least 1 citation, and every citation's ref must come from a retrieved chunk; otherwise the result is `no_sourced_answer`. Unsourced text is never shown.
- The neutrality check (`autoCheckResponse`) runs on all card text before the card is stored or returned; a block is treated as `no_sourced_answer`, never shown.
- Question length 1–500 characters after trim. `on` date format `YYYY-MM-DD`; missing means today (UTC date).
- New API routes follow `CLAUDE.md` "API Route Requirements": error envelope, Zod schema, tests through `testApp()` and `app.inject`, client IP from `req.ip` only.
- The frontend imports no server packages (`npm run check:boundaries -w frontend` must pass).
- All user-facing strings go through `t()` from `frontend/src/lib/i18n.ts`; none are hard-coded in components.
- Touch targets at least 44 px; WCAG AA contrast; `prefers-reduced-motion` turns every transition into an instant cut.
- Performance budget on emulated mid-tier 4G: LCP < 2.5 s, first-load JS < 200 KB, CLS < 0.1.
- Primary brand colour is neither saffron nor green. Party tags use the six neutral violets from the Power Explorer DESIGN.md.
- Commits: one per task, conventional style (`feat(ui): …`, `feat(ask): …`). The last commit before each push ends its subject with `[skip ci]` (Direct deploy mode, `/home/ubuntu/CLAUDE.md`).

## Review Focus

1. **A question in Hindi, with emoji, or at the 500-character limit** should get a card or a clean `no_sourced_answer`, never a 500 or a crash. Test in Task 7.
2. **The model cites something it was not given** (schema-valid JSON, invented `Art. 999`): the result must be `no_sourced_answer`. Test in Task 5.
3. **Two people ask the same question at the same moment**: both get the same card; the unique key must not throw. Test in Task 6.
4. **A shared link with an unknown or malformed slug**: a 404 page, and the share-image route does not throw. Test in Task 14.
5. **Backend slow or down** (20 s timeout, 5xx, network error): the card shows its error state with Retry, and the question stays in the box. Test in Task 12.

## File Structure

```
shared/src/types/answer-card.ts          AnswerCard, AnswerBlock, AskRequest, AskResult types
shared/src/data/suggested-questions.ts   fixed suggested-question list
backend/src/lib/answer/schema.ts         Zod schemas (model output + AskRequest)
backend/src/lib/answer/key.ts            normalizeQuestion, answerKey, answerSlug
backend/src/lib/answer/generate.ts       generateAnswerCard (Claude structured output + local fallback)
backend/src/lib/answer/store.ts          saveCard, findByKey, findBySlug (Prisma)
backend/src/routes/ask.ts                POST /api/ask, GET /api/answers/:slug
backend/prisma/schema.prisma             + model AnswerCard
frontend/src/app/globals.css             Tailwind 4 @theme tokens
frontend/src/lib/i18n.ts, messages/en.json
frontend/src/components/ui/*             design-system primitives
frontend/src/components/answer/*         AnswerCard, blocks, answer-model, ask-model, useAsk
frontend/src/components/shell/*          TopNav, BottomNav, AskBar, CommandDialog, ExplainThis
frontend/src/app/page.tsx                Ask home
frontend/src/app/a/[slug]/page.tsx, opengraph-image.tsx
frontend/e2e/*                           Playwright + axe
frontend/lighthouserc.json               Lighthouse CI budgets
```

## Waves (for parallel execution)

- Wave 1 (parallel): Task 1, Task 4.
- Wave 2 (parallel): Task 2, Task 3 (both need Task 1), Task 5, Task 6 (need Task 4).
- Wave 3: Task 7 (needs 5, 6).
- **Gate: Task 8 (owner picks a visual direction).** Wave 4 starts only after it.
- Wave 4 (parallel): Task 9; then Task 10; then Tasks 11 and 12 in parallel; then Task 13; then Tasks 14 and 15 in parallel.
- Wave 5: Task 16, then Task 17.

---

### Task 1: Next 16 and React 19

**Files:**
- Modify: `frontend/package.json`, `frontend/next.config.mjs`, `frontend/.eslintrc.json` (only if lint needs it)
- Modify: any file the codemod or the type checker flags

**Interfaces:**
- Produces: a frontend on `next@16`, `react@19`, `react-dom@19`, `@types/react@19`, with the same behaviour as today.

- [ ] **Step 1: Run the official codemod** from `frontend/`: `npx @next/codemod@latest upgrade latest`. Accept the React 19 upgrade.
- [ ] **Step 2: Rename `experimental.serverComponentsExternalPackages` to top-level `serverExternalPackages`** in `next.config.mjs`. Keep `externalDir` and `proxyTimeout` if Next 16 still accepts them; if the build warns that one is unknown, move it to the documented replacement in the Next 16 upgrade guide.
- [ ] **Step 3: If `next lint` no longer exists in Next 16, change the `lint` script to `eslint .`** with the flat config the codemod generates.
- [ ] **Step 4: Verify.** Run from the repo root:
  `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`
  Expected: all pass. Fix every type error the React 19 types raise (most are `ref` and `JSX` namespace changes).
- [ ] **Step 5: Commit** `chore(frontend): upgrade to Next 16 and React 19`.

### Task 2: Tailwind 4

**Files:**
- Modify: `frontend/package.json`, `frontend/postcss.config.mjs`, `frontend/src/app/globals.css`
- Delete: `frontend/tailwind.config.ts` once its theme is moved into `@theme`

**Interfaces:**
- Consumes: Task 1.
- Produces: Tailwind 4 with the current theme expressed in CSS `@theme`; Task 9 replaces the values.

- [ ] **Step 1: Run** `npx @tailwindcss/upgrade` from `frontend/`.
- [ ] **Step 2: Confirm `postcss.config.mjs` uses `@tailwindcss/postcss`** and `globals.css` starts with `@import "tailwindcss";` and keeps dark mode on the `class` strategy via `@custom-variant dark (&:where(.dark, .dark *));`.
- [ ] **Step 3: Verify** `npm run build -w frontend` passes and `npm run dev -w frontend` serves `/` with styles applied (check one page in a browser).
- [ ] **Step 4: Commit** `chore(frontend): upgrade to Tailwind 4`.

### Task 3: framer-motion to motion

**Files:**
- Modify: `frontend/package.json` and the 7 files that import `framer-motion` (`grep -rln framer-motion frontend/src`).

- [ ] **Step 1:** `npm uninstall framer-motion -w frontend && npm install motion -w frontend`.
- [ ] **Step 2:** Replace every `from "framer-motion"` with `from "motion/react"`.
- [ ] **Step 3: Verify** `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend` pass.
- [ ] **Step 4: Commit** `chore(frontend): move from framer-motion to motion`.

### Task 4: Shared AnswerCard types and suggested questions

**Files:**
- Create: `shared/src/types/answer-card.ts`, `shared/src/data/suggested-questions.ts`

**Interfaces:**
- Produces (exact; every later task uses these names):

```ts
export type NodeKind = "person" | "office" | "institution";
export type AnswerBlock =
  | { type: "relation"; nodes: { id: string; label: string; kind: NodeKind }[];
      edges: { from: string; to: string; label: string; citationRef?: string }[] }
  | { type: "article"; ref: string; quote: string; highlight: string }
  | { type: "timeline"; events: { date: string; label: string; approximate?: boolean }[] }
  | { type: "stat"; value: string; unit: string; label: string }
  | { type: "compare"; unit: string; items: { label: string; value: number }[] };

export interface AnswerCitation { ref: string; label: string; text: string; source: string }

export interface AnswerCard {
  slug: string;
  question: string;
  shortAnswer: string;
  block: AnswerBlock;
  why: string;
  citations: AnswerCitation[];
  followUps: string[];
  provenance: { asOf: string; sources: string[]; neutralityChecked: true };
}

export interface NearestLink { ref: string; label: string; href: string }

export type AskResult =
  | { status: "answered"; card: AnswerCard }
  | { status: "no_sourced_answer"; question: string; nearest: NearestLink[] };

export interface AskRequest { question: string; on?: string }
```

- `SUGGESTED_QUESTIONS: readonly string[]` in `suggested-questions.ts`: 8 evergreen constitutional questions, none about a named party, person or current event. Use exactly:
  "Who appoints the Prime Minister?", "What does Article 21 protect?", "How does a Bill become law?", "Who appoints the Chief Election Commissioner?", "What is the basic structure doctrine?", "What powers does the President have?", "How is the Rajya Sabha elected?", "What is a Money Bill?"

- [ ] **Step 1: Write both files** with exactly the declarations above (types only; no runtime imports).
- [ ] **Step 2: Verify** `npm run typecheck -w backend && npm run typecheck -w frontend` pass.
- [ ] **Step 3: Commit** `feat(shared): AnswerCard types and suggested questions`.

### Task 5: Answer card generator

**Files:**
- Create: `backend/src/lib/answer/schema.ts`, `backend/src/lib/answer/generate.ts`
- Test: `backend/src/lib/answer/__tests__/generate.test.ts`
- Modify: `backend/package.json` (add `@anthropic-ai/sdk`)

**Interfaces:**
- Consumes: Task 4 types; `retrieveRelevantChunks(query, n)` from `@/lib/rag/knowledge` returns `KnowledgeChunk[]` (`id`, `title`, `content`, `articleRefs`, …).
- Produces:
  - `ModelCardSchema` (Zod): the model's output, `{ shortAnswer, block, why, citationRefs: string[], followUps: string[] }`, with the Global Constraints limits (word count checked with `.refine` on `shortAnswer.trim().split(/\s+/).length <= 25`; `followUps` `.length(3)`; `citationRefs` `.min(1)`).
  - `AskRequestSchema` (Zod): `{ question: z.string().trim().min(1).max(500), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }`.
  - `generateAnswerCard(question: string, asOf: string, chunks: KnowledgeChunk[]): Promise<Omit<AnswerCard, "slug"> | null>` — `null` means no sourced answer.
  - `ANSWER_MODEL = "claude-haiku-5-5"`.

- [ ] **Step 1: Install the SDK and confirm the structured-output helper works with the installed Zod 3.** `npm install @anthropic-ai/sdk -w backend`, then in a scratch script call `zodOutputFormat(ModelCardSchema)` from `@anthropic-ai/sdk/helpers/zod`. If it throws or needs Zod 4, use `output_config: { format: { type: "json_schema", schema } }` with a hand-written JSON schema and validate the result with `ModelCardSchema.safeParse`. Record which path you used in a comment at the top of `generate.ts`.
- [ ] **Step 2: Write the failing tests** (mock the SDK client module with `vi.mock("@anthropic-ai/sdk")`):

```ts
it("builds a card whose citations come only from retrieved chunks", async () => {
  // model returns citationRefs ["75"], chunks include one with articleRefs ["75"]
  const card = await generateAnswerCard("Who appoints the PM?", "2026-12-15", chunks);
  expect(card!.citations).toEqual([{ ref: "Art. 75", label: "Article 75", text: chunk.content.slice(0, 280), source: chunk.title }]);
  expect(card!.provenance).toEqual({ asOf: "2026-12-15", sources: [chunk.title], neutralityChecked: true });
});
it("returns null when the model cites a ref no chunk carries", async () => {
  // model returns citationRefs ["999"]
  expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
});
it("returns null when there are no chunks, without calling the model", async () => {
  expect(await generateAnswerCard("q", "2026-12-15", [])).toBeNull();
  expect(create).not.toHaveBeenCalled();
});
it("returns null when the model output fails the schema (26-word short answer)", async () => { /* … */ });
it("without ANTHROPIC_API_KEY, builds an article card from the top chunk", async () => {
  // block.type === "article", ref === "Art. " + chunk.articleRefs[0], followUps.length === 3
});
it("treats a refusal stop_reason as no sourced answer", async () => { /* stop_reason "refusal" → null */ });
```

- [ ] **Step 3: Run** `npx vitest run src/lib/answer -w backend`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement `generate.ts`.**
  - Request: `model: ANSWER_MODEL`, `max_tokens: 2000`, `output_config: { effort: "low", format: … }`, system prompt with `cache_control: { type: "ephemeral" }` that states the Global Constraints limits, the neutrality rules from the existing `SYSTEM_PROMPT` in `rag/generator.ts` (accuracy, neutrality, no current-news commentary), and "cite only refs that appear in the SOURCE list". Put the chunk list (each with its id, title, `articleRefs`, content) in the user message, after the cached system prompt. Client timeout 20 000 ms.
  - Check `stop_reason` before reading output; `refusal` or `max_tokens` → `null`.
  - Map each `citationRef` to the first chunk whose `articleRefs` contains it (or whose `id` equals it); if any ref maps to nothing → `null`. `ref` is `"Art. " + n` for article numbers, otherwise the chunk title; `text` is the chunk content's first 280 characters.
  - No API key: build the article card from `chunks[0]` (quote = first sentence of its content, highlight = its first 6 words, short answer = its title, why = next two sentences, follow-ups = the first 3 `SUGGESTED_QUESTIONS` not equal to the question).
- [ ] **Step 5: Run the tests.** Expected: PASS. Also `npm run typecheck -w backend`.
- [ ] **Step 6: Commit** `feat(ask): structured answer card generator`.

### Task 6: AnswerCard storage

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/src/lib/answer/key.ts`, `backend/src/lib/answer/store.ts`
- Test: `backend/src/lib/answer/__tests__/key.test.ts`, `backend/src/lib/answer/__tests__/store.test.ts`

**Interfaces:**
- Produces:
  - Prisma model:
    ```prisma
    model AnswerCard {
      id        String   @id @default(cuid())
      key       String   @unique
      slug      String   @unique
      question  String
      asOf      String
      card      Json
      createdAt DateTime @default(now())
      @@map("answer_cards")
    }
    ```
  - `normalizeQuestion(q: string): string` — lowercase, trim, collapse whitespace, strip trailing `?.!` and spaces.
  - `answerKey(question: string, asOf: string): string` — hex SHA-256 of `normalizeQuestion(question) + "|" + asOf`.
  - `answerSlug(question: string, key: string): string` — `slugify(question)` (lowercase ASCII letters/digits joined by `-`, max 60 chars, `"q"` if empty) + `"-" + key.slice(0, 8)`.
  - `findByKey(key: string): Promise<AnswerCard | null>`, `findBySlug(slug: string): Promise<AnswerCard | null>`, `saveCard(key: string, card: AnswerCard): Promise<AnswerCard>` (types from Task 4).

- [ ] **Step 1: Write the failing tests.**
  - `key.test.ts`: `normalizeQuestion("  Who appoints the PM?? ")` is `"who appoints the pm"`; `answerKey` is equal for `"Who appoints the PM?"` and `"who appoints  the pm"` with the same date and differs across dates; `answerSlug("Who appoints the PM?", "abcdef1234")` is `"who-appoints-the-pm-abcdef12"`; a Devanagari-only question gives a slug starting `"q-"`.
  - `store.test.ts` (mock `prisma` from `@/lib/db` with `vi.mock("@/lib/db", () => ({ prisma }))`, as `routes/__tests__/views-learn.test.ts` does): `saveCard` called twice with the same key resolves both times to the same stored card (implement with `upsert` keyed on `key`, `update: {}`), and `findBySlug` returns `null` for an unknown slug.
- [ ] **Step 2: Run** `npx vitest run src/lib/answer -w backend`. Expected: FAIL.
- [ ] **Step 3: Add the model and implement `key.ts` and `store.ts`.** `npm run db:generate -w backend`.
- [ ] **Step 4: Run the tests and `npm run typecheck -w backend`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(ask): answer card storage and permanent slugs`.

### Task 7: Ask routes

**Files:**
- Create: `backend/src/routes/ask.ts`
- Modify: `backend/src/app.ts` (register `askRoutes` with prefix `/api`)
- Test: `backend/src/routes/__tests__/ask.test.ts`

**Interfaces:**
- Consumes: Tasks 5 and 6; `enforceRateLimit(id, "ai", multiplier)`, `getSessionUser`, `getRateMultiplier`, `sanitizeQuery`, `retrieveRelevantChunks`, `autoCheckResponse`, `auditEvent` exactly as `routes/assistant.ts` uses them.
- Produces:
  - `POST /api/ask` body `AskRequest` → 200 `AskResult`; 400 on invalid body; 429 on the AI limit with the same message as `/api/assistant`.
  - `GET /api/answers/:slug` → 200 `AnswerCard`, 404 `{ error: "Not found" }`. Param schema: `slug` matches `/^[a-z0-9-]{3,80}$/`, else 400.

- [ ] **Step 1: Write the failing tests** (pattern of `assistant.test.ts`: `vi.hoisted` mocks for knowledge, generate, store, rate limiter, moderation, audit):
  - Cache hit: `findByKey` returns a card → 200 `{ status: "answered", card }`, generator not called.
  - Miss: generator returns a card → `autoCheckResponse` called with `shortAnswer + "\n" + why + "\n" + block text`, `saveCard` called with the key and the card including its slug, 200 answered.
  - Generator returns `null` → 200 `{ status: "no_sourced_answer", question, nearest }`, where `nearest` lists up to 3 retrieved chunks as `{ ref, label: chunk.title, href: "/constitution?article=<n>" }` (or `"/power"` when the chunk has no article ref); nothing saved.
  - Neutrality `safe: false` → `no_sourced_answer`, `auditEvent` called with action `"ask.neutrality_block"`, nothing saved.
  - Review Focus 1: a 500-character Devanagari question with emoji → 200 (either status); 501 characters → 400.
  - `on` omitted → key uses today's UTC date; `on: "1977-03-24"` → key uses it; `on: "1977-3-24"` → 400.
  - Rate limited → 429.
  - `GET /api/answers/unknown-slug-1` → 404; `GET /api/answers/BAD_SLUG!` → 400.
- [ ] **Step 2: Run** `npx vitest run src/routes/__tests__/ask.test.ts -w backend`. Expected: FAIL.
- [ ] **Step 3: Implement `ask.ts`** as a `FastifyPluginAsyncZod` with `schema: { body: AskRequestSchema }` and `schema: { params }`. Order in the handler: rate limit → sanitize → key → `findByKey` → retrieve 5 chunks → generate → neutrality → slug + save → respond.
- [ ] **Step 4: Run the test file, then the whole backend suite** `npm test -w backend` and `npm run typecheck -w backend`. Expected: PASS.
- [ ] **Step 5: Measure latency** (spec open question): with a real `ANTHROPIC_API_KEY` in `backend/.env`, run the backend and time 5 suggested questions with `curl -w "%{time_total}"`. Record median and worst in the commit message body. If the median is over 2 s, tell the owner before continuing; do not change the model on your own.
- [ ] **Step 6: Commit** `feat(ask): POST /api/ask and GET /api/answers/:slug`.

### Task 8: GATE — pick the visual direction (owner)

Not an implementation task. Build the three direction comps from spec §8.1 (Gazette, Instrument, Craft) on a design canvas, each showing the Ask home with one answer card and the Power graph with its profile sheet, at phone and desktop widths. The owner picks one. Record the choice and its concrete values (colours with hex, font families for Latin and Devanagari, radius, motion durations) at the top of this plan under a new heading "Chosen direction" and commit `docs(plan): chosen visual direction`. Tasks 9–15 use those values.

### Task 9: Tokens, fonts and i18n

**Files:**
- Modify: `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`
- Create: `frontend/src/lib/i18n.ts`, `frontend/messages/en.json`
- Test: `frontend/src/lib/__tests__/i18n.test.ts`

**Interfaces:**
- Produces:
  - CSS variables in `@theme`: `--color-bg`, `--color-surface`, `--color-ink`, `--color-ink-muted`, `--color-line`, `--color-accent`, `--color-accent-ink`, `--color-cite` (citation accent), `--color-party-1` … `--color-party-6`, `--color-party-overflow`, each with a dark-mode value; `--font-display`, `--font-body`, `--font-mono`, `--font-deva`; `--radius-card`, `--radius-chip`; `--ease-standard`, `--dur-fast` (150 ms), `--dur-move` (400 ms). Values from "Chosen direction". Party colours: `#62569F #76569F #89569F #9D569F #9F568E #9F567A`, overflow `#6b7280`.
  - A `@media (prefers-reduced-motion: reduce)` rule that sets `--dur-fast` and `--dur-move` to `0ms`.
  - Fonts via `next/font/google` in `layout.tsx`, exposed as the four font variables.
  - `t(key: MessageKey, vars?: Record<string, string | number>): string` where `MessageKey = keyof typeof en`; `{name}` placeholders are replaced from `vars`.
- [ ] **Step 1: Write the failing i18n test:** `t("ask.placeholder")` returns the en.json string; `t("card.asOf", { date: "2026-12-15" })` replaces `{date}`; a missing var leaves `{date}` in place.
- [ ] **Step 2: Run** `npm test -w frontend`. Expected: FAIL.
- [ ] **Step 3: Implement** `i18n.ts`, seed `en.json` with every string Tasks 10–15 need (add keys as those tasks go), write the tokens and fonts.
- [ ] **Step 4: Check contrast** of `ink`/`bg`, `ink-muted`/`bg`, `accent-ink`/`accent`, `ink`/`surface` in light and dark with any WCAG calculator: each at least 4.5:1. Fix values that fail before committing.
- [ ] **Step 5: Run** `npm test -w frontend && npm run build -w frontend`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(ui): design tokens, fonts and i18n helper`.

### Task 10: UI primitives

**Files:**
- Create in `frontend/src/components/ui/`: `Button.tsx`, `Input.tsx`, `Chip.tsx`, `Skeleton.tsx`, `HoverCard.tsx`, `Tooltip.tsx`, `Tabs.tsx`, `Dialog.tsx`
- Modify: `frontend/src/components/ui/Sheet.tsx` (restyle with tokens; keep `sheet-model.ts` and its tests unchanged)
- Modify: `frontend/package.json` (add `@radix-ui/react-dialog`, `@radix-ui/react-hover-card`, `@radix-ui/react-tooltip`, `@radix-ui/react-tabs`)

**Interfaces:**
- Produces: `Button` (`variant: "primary" | "secondary" | "ghost"`, `size: "md" | "lg"`, renders `<a>` when given `href`), `Input` (label required, visually hidden allowed via `hideLabel`), `Chip` (optional leading dot colour), `Skeleton` (`width`, `height`, `lines`), `HoverCard`, `Tooltip`, `Tabs`, `Dialog` — thin wrappers over Radix with token classes. Every interactive element is at least 44 × 44 px.
- [ ] **Step 1: Build the components** with `class-variance-authority` (already installed) for variants.
- [ ] **Step 2: Add a dev-only preview route** `frontend/src/app/dev/ui/page.tsx` that renders every component in light and dark; it returns `notFound()` when `process.env.NODE_ENV === "production"`.
- [ ] **Step 3: Verify** `npm run typecheck -w frontend && npm run build -w frontend` pass, and keyboard-tab through `/dev/ui`: every control is reachable and shows a visible focus ring.
- [ ] **Step 4: Commit** `feat(ui): design-system primitives`.

### Task 11: AnswerCard and blocks

**Files:**
- Create in `frontend/src/components/answer/`: `answer-model.ts`, `AnswerCard.tsx`, `blocks/RelationBlock.tsx`, `blocks/ArticleBlock.tsx`, `blocks/TimelineBlock.tsx`, `blocks/StatBlock.tsx`, `blocks/CompareBlock.tsx`, `NoSourcedAnswer.tsx`
- Test: `frontend/src/components/answer/__tests__/answer-model.test.ts`

**Interfaces:**
- Consumes: Task 4 types; Task 10 primitives.
- Produces:
  - `provenanceLine(card: AnswerCard): string` → `"LokTantra · as of 2026-12-15 · Sources: A, B · Neutrality checked"`.
  - `highlightParts(quote: string, highlight: string): { text: string; marked: boolean }[]` (case-insensitive first match; whole quote unmarked when absent).
  - `compareWidths(items): { label: string; value: number; pct: number }[]` (`pct` relative to the max, 0–100).
  - `exploreHref(card: AnswerCard): string` → relation: `/power?focus=<first office or institution node id>&on=<asOf>`; article: `/constitution?article=<n>`; others: `/power?on=<asOf>`.
  - `<AnswerCard card={…} onFollowUp={(q: string) => void} />` and `<AnswerCardSkeleton question={…} />`; the provenance line always rendered, never behind a disclosure; Why collapsed by default (`<details>`); each citation chip opens a `HoverCard` with the citation's `text` and `source` at 768 px and above, and a `Sheet` below 768 px.
- [ ] **Step 1: Write the failing tests** for the four pure functions with the exact outputs above (include a highlight not found in the quote, and a compare list with one zero value).
- [ ] **Step 2: Run** `npm test -w frontend`. Expected: FAIL.
- [ ] **Step 3: Implement** the model and components. `RelationBlock` draws nodes as positioned elements and edges as one `aria-hidden` SVG, circles for `person`, rounded squares for `office`/`institution`, and lists the relations as text for screen readers. `CompareBlock` uses one neutral bar colour. Share images reuse these components later, so keep them free of client-only hooks.
- [ ] **Step 4: Run** `npm test -w frontend && npm run typecheck -w frontend`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ask): AnswerCard and block renderers`.

### Task 12: Ask client state

**Files:**
- Create: `frontend/src/components/answer/ask-model.ts`, `frontend/src/components/answer/useAsk.ts`
- Test: `frontend/src/components/answer/__tests__/ask-model.test.ts`

**Interfaces:**
- Produces:
  - `type AskState = { phase: "idle" } | { phase: "loading"; question: string } | { phase: "done"; result: AskResult } | { phase: "error"; question: string; reason: "timeout" | "rate_limited" | "server" | "network" }`.
  - `askReducer(state: AskState, event: AskEvent): AskState` with `AskEvent = { type: "submit"; question: string } | { type: "result"; result: AskResult } | { type: "fail"; reason: … } | { type: "reset" }`; a `submit` with an empty trimmed question leaves the state unchanged.
  - `classifyFailure(status: number | null, timedOut: boolean): "timeout" | "rate_limited" | "server" | "network"` (429 → rate_limited, ≥500 → server, `null` → network, timedOut wins).
  - `useAsk(): { state: AskState; ask(question: string, on?: string): void; retry(): void }` — POSTs `/api/ask` through `apiFetch` from `lib/api/client.ts`, 20 s `AbortSignal.timeout`.
- [ ] **Step 1: Write the failing tests** for `askReducer` (each transition, empty submit ignored, `retry` after error resubmits the same question) and `classifyFailure` (Review Focus 5: timeout, 503, network, 429).
- [ ] **Step 2: Run** `npm test -w frontend`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -w frontend`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ask): client ask state and hook`.

### Task 13: Global shell

**Files:**
- Create in `frontend/src/components/shell/`: `TopNav.tsx`, `BottomNav.tsx`, `AskBar.tsx`, `CommandDialog.tsx`, `hubs.ts`
- Modify: `frontend/src/app/layout.tsx` (use the new shell)
- Delete: `frontend/src/components/layout/Header.tsx`, `MobileSidebar.tsx`, `Footer.tsx`, and `NAVIGATION` in `frontend/src/lib/constants.ts` once nothing imports them

**Interfaces:**
- Produces: `HUBS` in `hubs.ts`: `[{ id: "ask", href: "/" }, { id: "power", href: "/power-explorer" }, { id: "constitution", href: "/constitution" }, { id: "me", href: "/representatives" }, { id: "elections", href: "/elections" }]` (labels via `t("nav.<id>")`). Hrefs point at today's routes until each hub's own plan moves it.
- Theme default (epics UX-DR20, changed 2026-12-15): `ThemeProvider` starts in `"light"` when nothing is stored, not `"system"`; the user's stored choice still wins.
- `BottomNav` shows below 768 px, `TopNav` at 768 px and above. `AskBar` is pinned above `BottomNav` on phones and hidden on the home page (which has its own). `CommandDialog` opens on ⌘K / Ctrl+K (a listener on the shell, not a global keydown on `document` from components) and from a search button in `TopNav`; submitting asks the question and shows the card in the dialog; it also lists matching `SUGGESTED_QUESTIONS` as you type. `AskBar` and `CommandDialog` pass the current URL's `on` query parameter (spec §5.2) to `ask(question, on)`.
- [ ] **Step 1: Build the components** with Task 10 primitives and `useAsk`.
- [ ] **Step 2: Verify** at 390 px and 1280 px widths in the browser: tabs reach every hub, ⌘K opens and Esc closes the dialog, focus returns to the trigger, the AskBar does not cover page content (pad the main area by its height).
- [ ] **Step 3: Run** `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(ui): new global shell with bottom tabs, Ask bar and command dialog`.

### Task 14: Ask home, shared answer page and share image

**Files:**
- Modify: `frontend/src/app/page.tsx` (replace the old home)
- Create: `frontend/src/app/a/[slug]/page.tsx`, `frontend/src/app/a/[slug]/opengraph-image.tsx`, `frontend/src/app/a/[slug]/not-found.tsx`
- Modify: `frontend/next.config.mjs` redirects: `/assistant` → `/`, `/search` → `/` (permanent)
- Delete: `frontend/src/components/home/*`, `frontend/src/app/assistant/`, `frontend/src/app/search/` and components only they import
- Test: `frontend/src/components/answer/__tests__/share.test.ts`

**Interfaces:**
- Consumes: Tasks 11, 12, 13; `apiGetOr` from `lib/api/server.ts`.
- Produces:
  - Home: the question box (autofocus off on phones), `SUGGESTED_QUESTIONS` as chips, the card area driven by `useAsk`; submitting pushes the slug into the URL with `router.replace("/a/<slug>")` once answered, so the address bar is shareable.
  - `/a/[slug]`: `dynamic = "force-dynamic"`, fetches `GET /api/answers/:slug` with `apiGetOr(path, null, { revalidate: 3600 })`, renders the card or `notFound()`. `generateMetadata` sets the title to the question and the description to the short answer.
  - `shareTarget(card: AnswerCard, origin: string): { url: string; title: string; text: string }` in `answer-model.ts`; the Share button uses `navigator.share` when present, else copies the URL and shows a "Link copied" toast.
  - `opengraph-image.tsx`: 1200 × 630 `ImageResponse` with the question, the short answer and the provenance line; for an unknown slug it renders a generic LokTantra image instead of throwing (Review Focus 4).
- [ ] **Step 1: Write the failing test** for `shareTarget` (url is `origin + "/a/" + slug`, title is the question, text is the short answer).
- [ ] **Step 2: Run** `npm test -w frontend`. Expected: FAIL. Then implement and re-run. Expected: PASS.
- [ ] **Step 3: Build the pages.** Wrap the Explore button's navigation in React's `<ViewTransition>` so the card's block morphs into the destination (`viewTransitionName` on the block and on the destination's matching element where one exists; plain navigation otherwise).
- [ ] **Step 4: Verify** with the backend running: ask a suggested question, the URL becomes `/a/<slug>`, reloading that URL renders the same card, `/a/does-not-exist-1` shows the not-found page, `/a/does-not-exist-1/opengraph-image` returns a PNG, `/assistant` redirects to `/`.
- [ ] **Step 5: Run** `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(ask): Ask home, shareable answer pages and share images`.

### Task 15: Explain this

**Files:**
- Create: `frontend/src/components/shell/ExplainThis.tsx`, `frontend/src/components/shell/explain-model.ts`
- Modify: `frontend/src/app/layout.tsx` (mount once)
- Test: `frontend/src/components/shell/__tests__/explain-model.test.ts`

**Interfaces:**
- Produces: `explainQuestion(selection: string): string | null` — trims, collapses whitespace; returns `null` for under 3 or over 300 characters, or when the selection is inside an `input`/`textarea` (the caller passes that flag: `explainQuestion(text, { inEditable: boolean })`); otherwise `What does "<text>" mean?`.
- On `selectionchange` (debounced 300 ms) with a non-null question, show a small popover button near the selection ("Explain this"); tapping it opens the answer card in a `Sheet`.
- [ ] **Step 1: Write the failing tests** for `explainQuestion` (2-char, 301-char, inside editable, normal case with extra whitespace).
- [ ] **Step 2: Run, implement, re-run** `npm test -w frontend`. Expected: FAIL, then PASS.
- [ ] **Step 3: Verify** in the browser on `/constitution`: select a phrase, tap Explain this, the sheet shows a card; selecting text in the Ask box shows nothing.
- [ ] **Step 4: Commit** `feat(ask): Explain this on any selected text`.

### Task 16: Quality gates

**Files:**
- Create: `frontend/playwright.config.ts`, `frontend/e2e/aman.spec.ts`, `frontend/e2e/a11y.spec.ts`, `frontend/lighthouserc.json`
- Modify: `frontend/package.json` (add `@playwright/test`, `@axe-core/playwright`, `@lhci/cli`; scripts `e2e` and `lhci`)

**Interfaces:**
- Consumes: everything above. Runs against `next start` plus the backend started **without** `ANTHROPIC_API_KEY`, so cards come from the deterministic local fallback (Task 5).
- [ ] **Step 1: Write `aman.spec.ts`** for projects `Pixel 7` and `Desktop Chrome`: open `/`, tap "Who appoints the Prime Minister?", expect the short answer, a citation chip and the provenance line text "Neutrality checked"; expect the URL to match `/\/a\/[a-z0-9-]+$/`; reload and expect the same short answer; tap Explore and expect the URL to change; take a visual snapshot of the card (`toHaveScreenshot`). Add a case with the backend stopped: expect the Retry button and the question still in the box.
- [ ] **Step 2: Write `a11y.spec.ts`:** run axe on `/`, an `/a/<slug>` page, and with the command dialog open; expect zero `serious` or `critical` violations. Add a keyboard path: Tab to the question box, type, Enter, Tab to Share.
- [ ] **Step 3: Write `lighthouserc.json`** for `/` with the mobile preset and assertions `largest-contentful-paint` ≤ 2500, `cumulative-layout-shift` ≤ 0.1, `total-byte-weight` budget and a `resource-summary` script budget of 200 KB.
- [ ] **Step 4: Run** `npm run e2e -w frontend` and `npm run lhci -w frontend`. Expected: PASS. Fix failures in the owning task's files, not by loosening budgets.
- [ ] **Step 5: Commit** `test(ui): Aman flow e2e, axe checks and Lighthouse budgets`.

### Task 17: Deploy and user test

- [ ] **Step 1: Read the deploy docs before acting:** `/home/ubuntu/docs/host/vercel-and-cors.md`, `/home/ubuntu/docs/host/push-to-deploy.md` and the repo's `docs/deployment.md`. Name them in your report.
- [ ] **Step 2: Push `main`** with `[skip ci]` on the last commit's subject. Vercel builds the frontend on push.
- [ ] **Step 3: Backend:** in the backend's deploy clone, `git pull --ff-only`, apply the schema with `npm run db:push -w backend` against the production database, then rebuild and restart the backend container as the deploy docs describe, with `GIT_SHA` exported. Confirm `ANTHROPIC_API_KEY` is set in that environment.
- [ ] **Step 4: Smoke test production:** `POST /api/ask` with a suggested question returns `answered`; the Vercel URL's `/` answers it and `/a/<slug>` opens on a phone.
- [ ] **Step 5: Run the first user test** (spec §10): 5 people matching Aman, the three spec tasks, timed. Write findings to `docs/superpowers/specs/2026-12-15-ui-redesign-user-test-1.md` and commit. Findings feed the Power hub plan.
