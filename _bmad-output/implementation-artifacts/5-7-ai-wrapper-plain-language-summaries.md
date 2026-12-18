# Story 5.7: AI Wrapper & Plain-Language Summaries

Status: done

## Story

As a developer,
I want one capped entry point for AI,
so that AI use stays minimal, swappable and always reviewed.

**Implements:** AR-13, NFR-7 (Architecture Decision 8, "AI"; design spec §3.6).

## Acceptance Criteria

1. `src/lib/updater/ai.ts` exports `aiComplete({ purpose, prompt, maxTokens })` calling OmniRoute (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL`).
2. Redis counter per date enforces `AI_DAILY_CALL_CAP` (default 50); at cap or on error it returns `null` and logs.
3. `summarize(kind, sourceText)` and `readJudgmentFields(pdfText)` are the only callers; the summary prompt requires plain language, no opinion, no characterization beyond the source.
4. A proposal whose AI field could not be filled is created with `aiPending = true`; a later run fills it.
5. Every proposal with AI output has `aiGenerated = true` and status `NEEDS_REVIEW`.
6. Vitest with stubbed fetch: success, cap reached, provider error, pending fill on next run.

## Decisions

- **D-1 AI off by default.** No OmniRoute key exists for LokTantra yet. With any of `OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL` unset, `aiComplete` returns `null` and logs once that AI is off. Nothing reads them at startup, so nothing can crash there. The three vars (empty) and `AI_DAILY_CALL_CAP` go into `backend/.env.example`. No keys are created and OmniRoute is not touched by this story.
- **D-2 Network.** Only the worker runs adapters (scheduled and import runs), so only `loktantra-worker` joins the external `ai-gateway` network in `docker-compose.vm.yml`, as Steady, NeoTrade and the AutoJob worker do. URL from a container: `http://omniroute:20128/v1` (OpenAI-compatible `POST /chat/completions`, Bearer key).
- **D-3 The runner calls AI, not the adapter.** `parse()` stays deterministic: a feed marks a field by adding `ai: [{ field, kind, text }]` to the proposal (`AiRequest`, `types.ts`; accepted by `proposalSchema()`). `runAdapter` calls `summarize` / `readJudgmentFields` for staged proposals only (after dedup and no-op drop, so repeats cost no AI calls), writes the output into `after`, and creates the proposal `NEEDS_REVIEW` with `aiGenerated` / `aiPending`. Feeds 5.8, 5.9 and 5.11 only mark fields.
- **D-4 Any proposal with an AI request is `NEEDS_REVIEW`**, also when the output is still pending: an auto-applied proposal could not be filled later.
- **D-5 Pending fill.** Each run first fills open (`NEEDS_REVIEW`, `aiPending`) proposals of its source, whether or not its docs changed. *(Revised in review: per-request tries and a per-run breaker replace "stop at the first row"; see Review Findings.)*
- **D-6 `aiGenerated` and `aiPending` already exist** on `ChangeProposal` (`0_init`). The story adds a nullable column, `aiInput Json?` (and, after review, `aiKeys String[]`): the requests with a `done` flag. It is needed because a later run cannot re-read the text (an unchanged doc is not parsed again), and it shows the reviewer what the model read. Additive migration.
- **D-7 Dedup ignores AI fields.** An open or turned-down proposal's AI-filled fields are left out when it is compared with a re-parsed one. Otherwise each change of a listing page would re-propose every open item and spend the cap again.
- **D-8 Judgment fields.** `readJudgmentFields` returns `{ benchSize, dateDecided }` (spec §3.6) and the runner fills only the keys the adapter left null or absent (deterministic first, NFR-7). A summary request writes a string to `after[field]`.
- **D-10 AI input is redacted.** `redactFreeText` also passes `ai[].text` through `redactPII()`, since it is stored and sent to the gateway; the privacy scan skips it like a declared free-text field.
- **D-9 Counter.** Key `ai:calls:<UTC date>`, `INCR` then `EXPIRE` 2 days; every attempt counts, also failed ones. Redis error = `null` (fail closed).

## Tasks / Subtasks

- [x] T1 `ai.ts`: `aiComplete`, `summarize`, `readJudgmentFields` (AC 1–3, D-1, D-8, D-9)
- [x] T2 `AiRequest` in `types.ts` and `proposalSchema()`; migration `aiInput` (D-3, D-6)
- [x] T3 `run.ts`: fill staged requests, create `NEEDS_REVIEW` with flags; pending fill pass; dedup without AI fields (AC 4, 5, D-4, D-5, D-7)
- [x] T4 Tests with stubbed fetch and mocked Redis: success, cap, provider error, AI off, judgment parse, pending fill on next run (AC 6)
- [x] T5 `.env.example`, `docker-compose.vm.yml` worker on `ai-gateway`, `docs/etl-pipelines.md` (API for feeds)

## Dev Notes

- Updater code: `backend/src/lib/updater/` (`run.ts` pipeline, `types.ts` `Proposal`/`SourceAdapter`, `contract.ts` strict `proposalSchema()` and `assertProposals`). Tests in `__tests__/` use `fakePrisma` (`fake-prisma.ts`, supports `updateMany`, `in`, JSON values) and `testAdapter` (`schema: z.any()`).
- Redis: `redisConnection` in `backend/src/lib/etl/queue.ts`. Importing that module opens Redis and builds BullMQ queues, so `ai.ts` imports it lazily, only when AI is configured; tests `vi.mock("@/lib/etl/queue")` as `worker/__tests__/source-sync.test.ts` does.
- Env: `backend/src/env.ts` loads dotenv; `lib/config.ts` lists optional vars (add the four as optional, never required).
- Logger: `createLogger("UPDATER")` from `lib/observability/logger`.
- `ChangeProposal` (`prisma/schema.prisma` ~line 1170) has `aiGenerated`, `aiPending`; the review route already selects `aiGenerated` and the admin UI shows an "AI-generated" badge.
- Migration: throwaway Postgres on 127.0.0.1:5447, `prisma migrate deploy`, then `npm run db:migrate -w backend -- --create-only --name change_proposal_ai_input`; additive only.
- Never call a real network in tests (stub `fetch`).

### References

- `_bmad-output/planning-artifacts/epics.md` Story 5.7, NFR-7, AR-13
- `_bmad-output/planning-artifacts/architecture.md` Decision 8 (AI)
- `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md` §3.6, §6
- `/home/ubuntu/docs/host/omniroute.md` (internal URL, `ai-gateway` network, keys from the dashboard)

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- Feed API (for 5.8, 5.9, 5.11): add `ai: [{ kind: "bill" | "act" | "case", field, text }]` or `{ kind: "judgment", text }` to a proposal in `parse()`; nothing else. Documented in `docs/etl-pipelines.md` §4c.
- `run.ts`: `fillPending(source)` runs before the new proposals' AI fill; `counts.aiFilled` in the run log. `proposalKey` ignores AI-filled keys of stored proposals (`withoutAi`).
- Migration `20261218154722_change_proposal_ai_input`: `ALTER TABLE "ChangeProposal" ADD COLUMN "aiInput" JSONB;` (additive), made against a throwaway `postgres:16-alpine` on 127.0.0.1:5447 after `migrate deploy`; container stopped.
- `docker-compose.vm.yml`: worker joins the external `ai-gateway` network.
- Tests: `ai.test.ts` (10: success, cap reached, provider/network/empty/Redis errors, AI off, prompt rules, judgment JSON valid/malformed, runner fill + review, pending fill on next run, no re-proposal on a changed listing, judgment fills only empty keys); `contract.test.ts` +2 (schema accepts `ai`, AI text redacted). Backend: 1279 passed, 27 skipped; typecheck clean.
- Owner action: create an OmniRoute key (dashboard, Endpoints) and set `OMNIROUTE_URL=http://omniroute:20128/v1`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL` in the deploy clone's `backend/.env`. Until then AI fields stay `aiPending`.
- Deploy: pull the deploy clone, build backend + worker, `prisma migrate deploy`, `up -d backend worker` (the worker is recreated on `ai-gateway`).

### Review Findings (2026-12-18)

- [x] [Review][Patch] HIGH AI never bulk-approved: every proposal with `ai` gets the failed check `ai_review` (not in `RECHECK`), so `HELD_ROW`, `groupWhere` and `approveBatch` never include it and it shows in the individual list. Test: a held run with an AI proposal.
- [x] [Review][Patch] HIGH pending fill never starves: changed `done`/`tries` are always saved; after 3 bad answers a request is given up (done, nothing written) and the row leaves `aiPending`; a row failure skips to the next; only `off` / `cap` / `unreachable` stop the loop (`*Result` forms of the wrapper expose the reason; `aiComplete` still returns `string | null`). Rows with nothing left to fill (incl. `aiInput` null) get `aiPending = false`.
- [x] [Review][Patch] Dedup strips AI keys of both sides (`aiKeys` stored, else the proposal's own `ai`), so a re-parse with adapter-set `benchSize` / `dateDecided` / `summary` matches. Test: changed listing with a judgment request.
- [x] [Review][Patch] Review Queue selects `aiPending` and `aiInput` (text cut to 1,000 chars); `UpdateReview.tsx` shows "AI summary pending" and "What the model read" (collapsed). Approving an `aiPending` proposal is 409 unless `allowPending: true`; the UI offers "Approve without AI field". A pending summary is set to `null` in `after`, so a reviewer can write one.
- [x] [Review][Patch] Late-fill race: approve takes `afterHash` (409 `Changed` when `after` changed); edit-approve and the pending fill write only while `after` is what they read (`after: { equals }`); the fill never overwrites a summary already written.
- [x] [Review][Patch] Per-run breaker: after the first outage, remaining staged and pending requests are left as they are, with no call.
- [x] [Review][Patch] Redis cap check races a 2 s timeout and fails closed.
- [x] [Review][Patch] `AI_DAILY_CALL_CAP=0` means no calls; 50 only when unset or not a number.
- [x] [Review][Patch] Judgment fields checked per field: `benchSize` integer 1–15, `dateDecided` round-trips and is not in the future; a bad field becomes null without losing the other.
- [x] [Review][Patch] A summary over 2,000 characters (or empty) is a failed try.
- [x] [Review][Patch] `aiInput` stores only the text the model is given (12,000 / 8,000 chars); dedup selects `aiKeys`, not `aiInput`.
- [x] [Review][Patch] `AiRequest.field` is the literal `"summary"`; `proposalSchema(..., ai = true)` opts in, and `checkAdapter` refuses `ai` on a `latestWins` adapter.
- [x] [Review][Patch] `docs/etl-pipelines.md` §4c updated (approve rules, tries, breaker, cap 0); moved after §4b.
- Dismissed: litigant names in judgment text sent to the model (Supreme Court judgments are public records; `redactPII` still masks contact details). The `ai-gateway` network missing on a fresh host (it exists on this VM; noted in §4c).

Residual: a plain approve checks `afterHash` and then applies; a fill landing in that instant is not caught (the fill only writes an empty field, and the reviewer saw it empty). Patch tests: backend 1291 passed, 27 skipped (`ai.test.ts` 20, `contract.test.ts` 8, route test +2); frontend 275 passed; both typechecks clean.

### Change Log

- 2026-12-18: story created, implemented (wrapper, runner fill, `aiInput`), to review.
- 2026-12-18: review patches (`ai_review`, tries/breaker, stale-approve guard, UI pending state, `aiKeys`, input bounds); done.

### File List

- backend/src/lib/updater/ai.ts (new)
- backend/src/lib/updater/__tests__/ai.test.ts (new)
- backend/prisma/migrations/20261218154722_change_proposal_ai_input/migration.sql (new)
- backend/prisma/schema.prisma
- backend/src/lib/updater/run.ts
- backend/src/lib/updater/types.ts
- backend/src/lib/updater/contract.ts
- backend/src/lib/updater/__tests__/contract.test.ts
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.ts
- backend/src/lib/config.ts
- backend/.env.example
- docker-compose.vm.yml
- docs/etl-pipelines.md
- backend/src/lib/updater/review.ts, review-errors.ts, backend/src/routes/admin-updates.ts (+ test)
- backend/src/lib/updater/__tests__/fake-prisma.ts (whole-value JSON `equals`)
- shared/src/types/updater.ts
- frontend/src/components/admin/UpdateReview.tsx (+ test)
