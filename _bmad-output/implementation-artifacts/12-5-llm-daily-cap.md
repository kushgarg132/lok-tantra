# Story 12.5: LLM Daily Cap

Status: review

## Story

As Kush,
I want LLM spend capped without breaking answers,
so that Ask stays affordable.

Implements: CV-NFR-7; D28; M16.

## Acceptance Criteria

1. `lib/answer/cap.ts`: Redis counter, limit `ASK_LLM_DAILY_CAP` (default 1000), reset at IST midnight; covers intent parsing, the `why` line and RAG generation.
2. Past the cap, or if Redis is unavailable, no LLM call is made: routing is pattern-only and card text template-only; answers keep working (tests for both).

## State on 2026-12-20

LLM calls that exist today:

- `POST /api/ask` → `generateAnswerCard` (`lib/answer/generate.ts`): one Claude call per cache miss that writes the whole card, `shortAnswer` and the `why` line included. Without `ANTHROPIC_API_KEY` it builds an offline template card (top chunk), stored under `offline:` keys and `offline-` slugs.
- `POST /api/assistant` → `generateResponse` (`lib/rag/generator.ts`): one Claude call per message; without a key, a local template answer.
- Intent parsing does not exist yet (Story 12.2, intent router, not built). The updater's AI summaries (`lib/updater/ai.ts`, Story 5.7) have their own cap, `AI_DAILY_CALL_CAP` (UTC day, OmniRoute), and are out of scope.

## Decisions (change only with a note in the Dev Agent Record)

- **D-1 One budget for Ask and the assistant.** Key `ask:llm:<IST date>` (YYYY-MM-DD of UTC + 5:30), `MULTI INCR + EXPIRE 2 days`. Every call counts, failed ones too (as 5.7). `ASK_LLM_DAILY_CAP` is a whole number from 0; 0 = no LLM calls; unset or not a number = 1000.
- **D-2 Fail closed.** A Redis error, or no answer in 1.5 s, means no LLM call (D28: "or if Redis is unavailable"). `cap.ts` has its own lazy ioredis client (`maxRetriesPerRequest: 1`, closer registered), not `lib/etl/queue`'s: that one opens BullMQ queues in the API process and never fails a command while Redis is down.
- **D-3 Count only real calls.** The counter is taken after the card cache lookup and only when there are chunks (no chunks = no call); a cached card or an offline (no key) answer costs nothing.
- **D-4 Capped Ask answers are offline cards.** Past the cap, `/api/ask` looks up and stores the template card under the `offline:` key and `offline-` slug, so a capped answer never shadows a model answer for the same question; the next day the model answers again (the real key is still empty).
- **D-5 Helper for 12.2.** `takeAskLlmCall(purpose: "intent" | "card" | "assistant")` returns `true` (call allowed, counted) or `false`; never throws. The intent router calls `takeAskLlmCall("intent")` before its LLM parse and falls back to pattern routing on `false`. If 12.2 adds a separate `why` call, it uses `"card"`.

## Tasks / Subtasks

- [x] T1 `lib/answer/cap.ts` (AC 1): counter, IST day, env parse, fail closed; tests on a fake ioredis (under/over cap, IST midnight boundary, cap 0, Redis error, Redis hang).
- [x] T2 Ask path (AC 2): `/api/ask` takes a call before generating; capped → `generateAnswerCard(..., { offline: true })` under the offline key; route and generator tests.
- [x] T3 Assistant RAG path (AC 2): `generateResponse` returns the local answer without fetch when the cap says no; tests.
- [x] T4 `ASK_LLM_DAILY_CAP` in `backend/.env.example` and `lib/config.ts`.

## Dev Notes

- Pattern: `lib/updater/ai.ts` (`underCap`), with the day in IST and the counter on its own client.
- Route rule kept: `ask.ts` imports `cap.ts`, which opens no connection at import (the client is created on the first call).

### References

- `_bmad-output/planning-artifacts/epics.md` (Story 12.5, Epic 12), `architecture.md` D28.

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- `npm run typecheck -w backend` clean; `npm test -w backend`: 106 files passed, 5 skipped; 1598 tests passed, 27 skipped.
- New tests: `cap.test.ts` (5), `rag/__tests__/generator.test.ts` (3), `ask.test.ts` (+3), `generate.test.ts` (+1).
- Deploy note: nothing to set; the default 1000 applies when `ASK_LLM_DAILY_CAP` is unset. Today there is no `ANTHROPIC_API_KEY` on the VM, so the cap only starts counting once a key is set.

### File List

- `backend/src/lib/answer/cap.ts` (new)
- `backend/src/lib/answer/__tests__/cap.test.ts` (new)
- `backend/src/lib/answer/generate.ts`
- `backend/src/lib/answer/__tests__/generate.test.ts`
- `backend/src/lib/rag/generator.ts`
- `backend/src/lib/rag/__tests__/generator.test.ts` (new)
- `backend/src/routes/ask.ts`
- `backend/src/routes/__tests__/ask.test.ts`
- `backend/src/lib/config.ts`
- `backend/.env.example`
