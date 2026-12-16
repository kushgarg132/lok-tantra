---
baseline_commit: 3c42257
---

# Story 5.2: Updater Worker, Scheduler & Legacy Ingestor Removal

Status: ready-for-dev

<!-- Created by bmad-create-story 2026-12-16 from epics.md Epic 5 (Story 5.2, AR-12, AR-15), architecture.md Decision 8, docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md (§2 "Removed", §6 error table), Story 5.1 (runAdapter contract, deferred "two runs can overlap"), the live worker (backend/src/worker/index.ts, neo4j-sync.ts), lib/etl/queue.ts, lib/observability/{instrumentation,scraper-run,recovery,diagnostics}.ts, routes/admin.ts + admin-queues.ts, the admin ObservabilityDashboard, and prod Redis on 2026-12-16 (no legacy repeatable jobs registered; only bull:neo4j-sync:repeat:neo4j-reconcile). -->

## Story

As a developer,
I want every adapter to run on a schedule through one worker queue,
so that updates happen on their own and broken sources are caught.

## Acceptance Criteria

1. The worker has one `source-sync` queue whose handler calls `runAdapter` (Story 5.1 `run.ts`) for the adapter named in the job (`job.data.adapterId`). At worker start, the scheduler registers one BullMQ job scheduler per registered adapter from its `schedule`, and removes `source-sync` schedulers whose adapter is no longer registered.
2. A run that throws (fetch failure, network, DB) retries 3× with exponential backoff, then goes to the existing `dlq` queue with a critical `AlertEvent` (same `handleExhaustedJob` path as the other queues). Each attempt writes a `ScraperRun` (`withJobInstrumentation`, source = the adapter's `scraperSource`).
3. When an adapter with `expectsItems` parses zero items from changed documents and its previous counted run had items, the run fails (`UpdateRun.status = "failed"`, no proposals applied, snapshots not saved), an `AlertEvent` (`rule: "updater.zero-items"`, severity `critical`, message "source layout changed?") is raised, and the job is not retried.
4. The placeholder ingestors in `backend/src/lib/etl/ingestors/` (adr, eci, prs, india-code, supreme-court), the code only they use (`normalization.ts`, `reconciliation.service.ts`), their worker handlers, and the five scheduler entries without handlers (`adr-myneta-sync`, `prs-mp-track-sync`, `india-code-poll`, `supreme-court-weekly`, `reconciliation-pipeline`) are removed. Media ingestion (`image-ingest` queue, `ingest-entity`, `refresh-stale`) and the admin `manual-sync` probe are unchanged.
5. Vitest: a job routes to the named adapter; an unknown adapter fails without retry; a zero-item run raises the alert and leaves data unchanged; the scheduler registers one scheduler per adapter and removes stale ones.

## Engineering decisions (made in this story)

1. **Queue lives with the others.** `sourceSyncQueue = new Queue("source-sync", defaultQueueOptions)` in `backend/src/lib/etl/queue.ts` (attempts 3, exponential 5 s, keep 100 done / 1000 failed: AC 2 for free), closed in `closeQueues()`. Never import it at the top of a route file (it opens Redis at import, CLAUDE.md rule).
2. **Adapter registry.** `backend/src/lib/updater/adapters/index.ts` exports `ADAPTERS: readonly SourceAdapter[]` (empty in this story; Story 5.4 adds `wikidata-offices`) and `adapterById(id): SourceAdapter | undefined`. Duplicate ids are a programming error: a module-level check throws at import.
3. **Handler is a plain function, tested without Redis.** `backend/src/worker/source-sync.ts`:
   - `export async function processSourceSync(job, deps = { adapters: ADAPTERS, runAdapter })` (deps injectable for tests).
   - Unknown or missing `adapterId` → `throw new UnrecoverableError("unknown adapter: <id>")` (BullMQ fails it at once, no retries).
   - Known → `withJobInstrumentation(() => runAdapter(adapter).then((r) => ({ ...r, recordsProcessed: r.counts.proposals })), { source: adapter.scraperSource, jobId: job.id })` (one `ScraperRun` per attempt).
   - `ZeroItemsError` from `runAdapter` → create the `AlertEvent` (AC 3; `context: { adapterId, runId, previousItems }`), then rethrow as `UnrecoverableError` so the job fails once and is not retried.
   - `startSourceSyncWorker()` builds the `Worker("source-sync", processSourceSync, { concurrency: 1 })` (concurrency 1 closes the Story 5.1 deferral "two runs of the same adapter can overlap"; across adapters it serializes too, fine at six adapters).
4. **Zero-items check sits in `run.ts`, not in the worker.** Only `runAdapter` knows how many docs changed and how many items were parsed, and failing inside it reuses the existing failure path (run `failed`, PENDING proposals closed, snapshots not saved, so the next run re-parses and fails again until the source is fixed). Rule: `adapter.expectsItems && changed.length > 0 && parsed.length === 0 && previous?.itemCount > 0` → `throw new ZeroItemsError(adapter.id, previous.itemCount)` **before** any proposal is stored. A run where every hash is unchanged parses nothing on purpose and never trips it (5.1 interface note).
5. **"Previous run had items" needs a stored count.** Add `itemCount Int?` to `UpdateRun` (additive, `prisma db push`): set to `parsed.length` when the run finishes `applied` or `held` **and** at least one doc changed; left `null` for all-unchanged runs and failed runs. "Previous" = latest `UpdateRun` of the same `source` with `itemCount` not null, by `startedAt` desc. No previous → the check passes (first run).
6. **Scheduler = BullMQ job schedulers, not legacy `repeat` + `jobId`.** Rewrite `backend/src/worker/scheduler.ts` as `registerSourceSchedules(queue, adapters)`: for each adapter `queue.upsertJobScheduler("source-sync:<id>", { pattern: adapter.schedule }, { name: "run", data: { adapterId: id } })` (idempotent, same API the neo4j reconcile already uses); then `queue.getJobSchedulers()` and `removeJobScheduler` for every `source-sync:*` key whose id is not registered. Called from worker start; failures logged, never crash the worker. The `require.main` CLI path goes.
7. **`scrape-html` and `pdf-ocr` queues go too.** After the ingestors leave, both workers have no handler and nothing enqueues to them. Remove both queues and replace them with `source-sync` everywhere queues are listed: `lib/etl/queue.ts`, `worker/index.ts`, `lib/observability/recovery.ts` (`QueueName`, `resolveQueue`, `requeueAllFailed`, `getQueueDepths`), `diagnostics.ts` `checkQueues`, `routes/admin.ts` `VALID_QUEUES`, `routes/admin-queues.ts` (Bull Board), `frontend/src/components/admin/ObservabilityDashboard.tsx` (`QueueName`, `QUEUE_NAMES`), and their tests. `api-fetch` stays (admin `manual-sync` probe and `dummy-job`); its handlers for `prs-mp-track` and `india-code-act` go. `seed-job.ts` stays (it targets `api-fetch`). Leftover `bull:scrape-html` / `bull:pdf-ocr` keys in prod Redis hold no jobs; obliterate them on deploy (Task 6).
8. **DLQ for unrecoverable failures.** The shared `failed` handler in `worker/index.ts` routes to `dlq` when `attemptsMade >= attempts`. An `UnrecoverableError` fails at attempt 1, so also route when `err.name === "UnrecoverableError"`, except zero-items (already alerted in the handler; mark it with `cause` or a distinct message prefix so the DLQ/alert is not doubled). Unknown adapter therefore lands in `dlq` with a `dlq.source-sync` alert.

## Tasks / Subtasks

- [ ] **Task 1: Remove legacy ETL** (AC: 4)
  - [ ] 1.1 Delete `backend/src/lib/etl/ingestors/*.ts`, `backend/src/lib/etl/normalization.ts`, `backend/src/lib/etl/reconciliation.service.ts`. Grep first: today only `worker/index.ts` and each other import them.
  - [ ] 1.2 `worker/index.ts`: drop the ingestor imports, the `prs-mp-track` / `india-code-act` branches, the `scrapeHtmlWorker` and `pdfOcrWorker`; keep `api-fetch` (`manual-sync`, `dummy-job`), `image-ingest`, `neo4j-sync` and the DLQ/alert/shutdown code.
  - [ ] 1.3 `lib/etl/queue.ts`: remove `scrapeHtmlQueue`, `pdfOcrQueue`; add `sourceSyncQueue` (Decision 1). Update the queue lists named in Decision 7 and `admin.test.ts` / any recovery or diagnostics tests.
- [ ] **Task 2: Registry and run.ts zero-items** (AC: 3)
  - [ ] 2.1 `schema.prisma`: `UpdateRun.itemCount Int?` with a one-line comment; `npm run db:generate -w backend`.
  - [ ] 2.2 `lib/updater/adapters/index.ts` (Decision 2).
  - [ ] 2.3 `lib/updater/run.ts`: export `class ZeroItemsError extends Error { adapterId; previousItems }`; look up the previous counted run; throw per Decision 4 before storing proposals; write `itemCount` on the final `updateRun.update` per Decision 5. Export `ZeroItemsError` from `lib/updater/index.ts`.
- [ ] **Task 3: Worker and scheduler** (AC: 1, 2, 3)
  - [ ] 3.1 `worker/source-sync.ts` (Decision 3).
  - [ ] 3.2 `worker/scheduler.ts` rewrite (Decision 6).
  - [ ] 3.3 `worker/index.ts`: start the source-sync worker, call `registerSourceSchedules(sourceSyncQueue, ADAPTERS)`, add the worker to the event/DLQ loop with Decision 8, close the worker and `sourceSyncQueue` on shutdown.
- [ ] **Task 4: Tests** (AC: 5)
  - [ ] 4.1 `worker/__tests__/source-sync.test.ts` (mock `bullmq`, `@/lib/etl/queue`, `@/lib/db`, logger and `withJobInstrumentation` as in `neo4j-sync.test.ts`): routes to the named adapter with `recordsProcessed`; unknown and missing id throw `UnrecoverableError` without calling `runAdapter`; `ZeroItemsError` creates one `updater.zero-items` alert and throws `UnrecoverableError`; other errors rethrow unchanged (retryable).
  - [ ] 4.2 `worker/__tests__/scheduler.test.ts` with a fake queue: one `upsertJobScheduler` per adapter with its pattern and `{ adapterId }`; a `source-sync:gone` scheduler is removed, a non-`source-sync:` one is left alone.
  - [ ] 4.3 `lib/updater/__tests__/run.test.ts` (existing fake Prisma + test adapter): zero items after a run with items → `ZeroItemsError`, run `failed`, no proposals, no snapshots, data unchanged; zero items on the first run → passes; all hashes unchanged after a run with items → passes and `itemCount` stays null; `expectsItems: false` → passes. Extend `fake-prisma.ts` only as far as `itemCount` needs.
  - [ ] 4.4 `npm test -w backend`, `npm run typecheck -w backend`, `npm run typecheck -w frontend`, `npm run check:boundaries -w frontend`.
- [ ] **Task 5: Docs** (AC: 4)
  - [ ] 5.1 `docs/etl-pipelines.md`: replace the ingestor / scheduler sections with the `source-sync` flow (one paragraph + how to add an adapter: implement `SourceAdapter`, add it to `ADAPTERS`). Root and backend `CLAUDE.md` "ETL ingestors" lines and Known Gaps (`$transaction` gap is gone with the ingestors; DLQ gap is handled). Update `deferred-work.md`: the 5.1 overlap item and the `parseAssets` legacy-shape item (the ADR ingestor is gone) are resolved.
- [ ] **Task 6: Deploy** (AC: 1, 4)
  - [ ] 6.1 Prod: DB dump to `~/backups/loktantra/pre-5.2-<stamp>.dump`; in `/home/ubuntu/deploys/lok-tantra` after `git pull --ff-only`: `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker`, then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (plan: only `UpdateRun.itemCount`).
  - [ ] 6.2 Obliterate the empty `scrape-html` and `pdf-ocr` queues in prod Redis (check `getJobCounts()` is all zero first). Worker logs show the source-sync worker started and 0 adapters scheduled; `/api/health` ok; `/api/admin/observability` queue depths list `source-sync`. No adapter runs in prod yet (Story 5.4 adds the first; 5.5 AC 5 then completes).

## Dev Notes

### What exists (read before changing)

- `backend/src/worker/index.ts` (255 lines): four BullMQ workers (`api-fetch` c5, `scrape-html` c2, `pdf-ocr` c1, `image-ingest` c3) wrapped in `withJobInstrumentation`, plus `startNeo4jSyncWorker()`. Shared `failed` handler: DLQ + critical `AlertEvent` (`rule: dlq.<queue>`) only when `attemptsMade >= opts.attempts`. Shutdown closes workers, neo4j queues, driver, Redis. Keep all of it except the two dead workers and the ingestor branches.
- `backend/src/worker/neo4j-sync.ts`: pattern to copy for a self-contained worker module (`startXWorker()` returns the `Worker`, own logger `QUEUE:<name>`, `upsertJobScheduler` for its cron, `.catch` logging).
- `backend/src/worker/scheduler.ts`: five `queue.add(..., { repeat, jobId })` entries, none with a handler; never registered in prod (checked 2026-12-16: the only repeat key in Redis is `neo4j-reconcile`), so removal needs no Redis cleanup of repeatables.
- `lib/observability/instrumentation.ts` `withJobInstrumentation(fn, { source, jobId })`: `startRun`/`finishRun` → `ScraperRun`, Redis health keys, rethrows. `extractCount` reads `recordsProcessed`.
- `lib/updater/run.ts` (Story 5.1): `runAdapter(adapter, { now? })` → `{ runId, status, heldReason, counts: { docs, skipped, proposals, duplicates, unchanged, applied, review, failed } }`; on any throw it marks the run `failed`, closes its PENDING proposals as FAILED, does not save snapshots, rethrows. The zero-items throw must come after `parsed` is built and before the `changeProposal.create` transaction.
- `routes/admin.ts` `POST /scrapers/:source/run` enqueues `manual-sync` on `api-fetch` (a HEAD probe of the source). Unchanged in this story; wiring it to `source-sync` belongs to Story 5.3/5.4 once adapters exist.
- `ScraperSource` union (`shared/src/types/observability.ts`) and the hard-coded list in `getScraperHealth()`: unchanged here. The 5.4 adapter picks or adds its source (e.g. `WIKIDATA`).

### Guardrails

- No adapters in this story: `ADAPTERS` is empty, prod schedules nothing. Tests use a test adapter (reuse `lib/updater/__tests__/test-adapter.ts`).
- No network and no Redis in tests: mock `bullmq` / `@/lib/etl/queue` like `neo4j-sync.test.ts`.
- `UnrecoverableError` is exported by `bullmq` (installed 5.78.0); `upsertJobScheduler`, `getJobSchedulers`, `removeJobScheduler` exist in that version.
- `lt_session`/auth, routes and frontend pages are not touched except the observability queue list.
- `prisma` singleton from `@/lib/db`; logs through `createLogger`, not `console` (the old scheduler used `console`).

### Previous story intelligence (5.1)

- `runAdapter` throws on fetch failure so BullMQ retries; held runs return normally (not a failure).
- Review found many edge cases in run.ts; keep the new check small and covered by `run.test.ts` with the existing in-memory Prisma fake (`fake-prisma.ts`, has rollback).
- Deferred to this story: overlapping runs (closed by concurrency 1). Deferred elsewhere: O(n²) retry, full Person scan, ExternalId to a deleted Person, bind-parameter limit.
- The 5.1 code commit was pushed without `[skip ci]` and `cd.yml` failed harmlessly: end the HEAD commit subject with `[skip ci]` (Direct deploy mode).

### Questions for Kush (defaults applied; the story proceeds with them)

1. `scrape-html` and `pdf-ocr` queues are removed (default) rather than kept empty for future adapters; all adapters share `source-sync`.
2. `concurrency: 1` for `source-sync` across all adapters (default); per-adapter parallelism can come later if runs get long.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.2, AR-12, AR-15]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 8]
- [Source: docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md §2 Removed, §6 Error handling]
- [Source: _bmad-output/implementation-artifacts/5-1-updater-core-pipeline-data-model.md, deferred-work.md]
- [Source: backend/src/worker/index.ts, neo4j-sync.ts, scheduler.ts; backend/src/lib/etl/queue.ts; backend/src/lib/observability/{instrumentation,recovery,diagnostics}.ts; backend/src/routes/{admin,admin-queues}.ts]

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

### File List

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
