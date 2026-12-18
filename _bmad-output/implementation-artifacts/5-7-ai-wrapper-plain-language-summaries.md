# Story 5.7: AI Wrapper & Plain-Language Summaries

Status: in-progress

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
- **D-5 Pending fill.** Each run first fills open (`NEEDS_REVIEW`, `aiPending`) proposals of its source, whether or not its docs changed. It stops at the first proposal it cannot fill (cap or provider down) so it does not burn the cap on retries. The update only touches rows still `NEEDS_REVIEW` (a reviewer may have acted meanwhile).
- **D-6 `aiGenerated` and `aiPending` already exist** on `ChangeProposal` (`0_init`). The story adds one nullable column, `aiInput Json?`: the requests with a `done` flag. It is needed because a later run cannot re-read the text (an unchanged doc is not parsed again), and it shows the reviewer what the model read. Additive migration.
- **D-7 Dedup ignores AI fields.** An open or turned-down proposal's AI-filled fields are left out when it is compared with a re-parsed one. Otherwise each change of a listing page would re-propose every open item and spend the cap again.
- **D-8 Judgment fields.** `readJudgmentFields` returns `{ benchSize, dateDecided }` (spec §3.6) and the runner fills only the keys the adapter left null or absent (deterministic first, NFR-7). A summary request writes a string to `after[field]`.
- **D-9 Counter.** Key `ai:calls:<UTC date>`, `INCR` then `EXPIRE` 2 days; every attempt counts, also failed ones. Redis error = `null` (fail closed).

## Tasks / Subtasks

- [ ] T1 `ai.ts`: `aiComplete`, `summarize`, `readJudgmentFields` (AC 1–3, D-1, D-8, D-9)
- [ ] T2 `AiRequest` in `types.ts` and `proposalSchema()`; migration `aiInput` (D-3, D-6)
- [ ] T3 `run.ts`: fill staged requests, create `NEEDS_REVIEW` with flags; pending fill pass; dedup without AI fields (AC 4, 5, D-4, D-5, D-7)
- [ ] T4 Tests with stubbed fetch and mocked Redis: success, cap, provider error, AI off, judgment parse, pending fill on next run (AC 6)
- [ ] T5 `.env.example`, `docker-compose.vm.yml` worker on `ai-gateway`, `docs/etl-pipelines.md` (API for feeds)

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

### File List
