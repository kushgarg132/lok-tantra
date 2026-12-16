---
baseline_commit: 3c42257
---

# Story 5.2: Updater Worker, Scheduler & Legacy Ingestor Removal

Status: done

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

- [x] **Task 1: Remove legacy ETL** (AC: 4)
  - [x] 1.1 Delete `backend/src/lib/etl/ingestors/*.ts`, `backend/src/lib/etl/normalization.ts`, `backend/src/lib/etl/reconciliation.service.ts`. Grep first: today only `worker/index.ts` and each other import them.
  - [x] 1.2 `worker/index.ts`: drop the ingestor imports, the `prs-mp-track` / `india-code-act` branches, the `scrapeHtmlWorker` and `pdfOcrWorker`; keep `api-fetch` (`manual-sync`, `dummy-job`), `image-ingest`, `neo4j-sync` and the DLQ/alert/shutdown code.
  - [x] 1.3 `lib/etl/queue.ts`: remove `scrapeHtmlQueue`, `pdfOcrQueue`; add `sourceSyncQueue` (Decision 1). Update the queue lists named in Decision 7 and `admin.test.ts` / any recovery or diagnostics tests.
- [x] **Task 2: Registry and run.ts zero-items** (AC: 3)
  - [x] 2.1 `schema.prisma`: `UpdateRun.itemCount Int?` with a one-line comment; `npm run db:generate -w backend`.
  - [x] 2.2 `lib/updater/adapters/index.ts` (Decision 2).
  - [x] 2.3 `lib/updater/run.ts`: export `class ZeroItemsError extends Error { adapterId; previousItems }`; look up the previous counted run; throw per Decision 4 before storing proposals; write `itemCount` on the final `updateRun.update` per Decision 5. Export `ZeroItemsError` from `lib/updater/index.ts`.
- [x] **Task 3: Worker and scheduler** (AC: 1, 2, 3)
  - [x] 3.1 `worker/source-sync.ts` (Decision 3).
  - [x] 3.2 `worker/scheduler.ts` rewrite (Decision 6).
  - [x] 3.3 `worker/index.ts`: start the source-sync worker, call `registerSourceSchedules(sourceSyncQueue, ADAPTERS)`, add the worker to the event/DLQ loop with Decision 8, close the worker and `sourceSyncQueue` on shutdown.
- [x] **Task 4: Tests** (AC: 5)
  - [x] 4.1 `worker/__tests__/source-sync.test.ts` (mock `bullmq`, `@/lib/etl/queue`, `@/lib/db`, logger and `withJobInstrumentation` as in `neo4j-sync.test.ts`): routes to the named adapter with `recordsProcessed`; unknown and missing id throw `UnrecoverableError` without calling `runAdapter`; `ZeroItemsError` creates one `updater.zero-items` alert and throws `UnrecoverableError`; other errors rethrow unchanged (retryable).
  - [x] 4.2 `worker/__tests__/scheduler.test.ts` with a fake queue: one `upsertJobScheduler` per adapter with its pattern and `{ adapterId }`; a `source-sync:gone` scheduler is removed, a non-`source-sync:` one is left alone.
  - [x] 4.3 `lib/updater/__tests__/run.test.ts` (existing fake Prisma + test adapter): zero items after a run with items → `ZeroItemsError`, run `failed`, no proposals, no snapshots, data unchanged; zero items on the first run → passes; all hashes unchanged after a run with items → passes and `itemCount` stays null; `expectsItems: false` → passes. Extend `fake-prisma.ts` only as far as `itemCount` needs.
  - [x] 4.4 `npm test -w backend`, `npm run typecheck -w backend`, `npm run typecheck -w frontend`, `npm run check:boundaries -w frontend`.
- [x] **Task 5: Docs** (AC: 4)
  - [x] 5.1 `docs/etl-pipelines.md`: replace the ingestor / scheduler sections with the `source-sync` flow (one paragraph + how to add an adapter: implement `SourceAdapter`, add it to `ADAPTERS`). Root and backend `CLAUDE.md` "ETL ingestors" lines and Known Gaps (`$transaction` gap is gone with the ingestors; DLQ gap is handled). Update `deferred-work.md`: the 5.1 overlap item and the `parseAssets` legacy-shape item (the ADR ingestor is gone) are resolved.
- [x] **Task 6: Deploy** (AC: 1, 4)
  - [x] 6.1 Prod: DB dump to `~/backups/loktantra/pre-5.2-<stamp>.dump`; in `/home/ubuntu/deploys/lok-tantra` after `git pull --ff-only`: `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker`, then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (plan: only `UpdateRun.itemCount`).
  - [x] 6.2 Obliterate the empty `scrape-html` and `pdf-ocr` queues in prod Redis (check `getJobCounts()` is all zero first). Worker logs show the source-sync worker started and 0 adapters scheduled; `/api/health` ok; `/api/admin/observability` queue depths list `source-sync`. No adapter runs in prod yet (Story 5.4 adds the first; 5.5 AC 5 then completes).

### Review Findings

- [x] [Review][Decision] Zero-items check compares item counts from different documents — resolved: per-doc count on `SourceSnapshot` (Kush, 2026-12-16). `UpdateRun.itemCount` counts only changed docs, yet it is compared with the last run whatever docs changed then. A legitimately empty new doc after a run with items alerts on every schedule; one broken doc next to a changed doc that still parses never alerts. Options: per-doc count on `SourceSnapshot` (drop `UpdateRun.itemCount`), check only when every fetched doc changed, or keep.
- [x] [Review][Patch] A failed zero-items alert write leaves no alert at all (the `zero-items:` prefix also skips the dlq alert) [backend/src/worker/source-sync.ts:42]
- [x] [Review][Patch] Zero-items alert context has no `runId` (Decision 3) [backend/src/worker/source-sync.ts:45]
- [x] [Review][Patch] Zero-items alert repeats on every scheduled run; skip when an unresolved one exists for the adapter [backend/src/worker/source-sync.ts:42]
- [x] [Review][Patch] A worker killed mid-run leaves the UpdateRun `running` and its PENDING proposals block re-proposal forever; sweep stale runs of the source at run start, give the worker a stop grace period [backend/src/lib/updater/run.ts, docker-compose.vm.yml]
- [x] [Review][Patch] Zero-items check and `itemCount` count raw parse output, not valid entries [backend/src/lib/updater/run.ts:67]
- [x] [Review][Patch] One bad adapter schedule aborts the rest of registration and stale removal [backend/src/worker/source-sync.ts:58]
- [x] [Review][Patch] Worker starts before schedules are reconciled, so a waiting job of a removed adapter raises a critical alert [backend/src/worker/index.ts]
- [x] [Review][Patch] An error from `finishRun` in the catch path replaces the original error (hides `ZeroItemsError`) [backend/src/lib/observability/instrumentation.ts]
- [x] [Review][Patch] `adapterById` is exported but unused [backend/src/lib/updater/adapters/index.ts]
- [x] [Review][Patch] Stale references to removed ingestors/scheduler/queues: ARCHITECTURE.md, CONTRIBUTING.md, .claude/instructions/AI_MANDATE.md, docker-compose.vm.yml header, `api-fetch` comment in queue.ts, KEDA triggers in infra/k8s/worker/keda-scaledobject.yaml
- [x] [Review][Patch] "Runs never overlap" holds only for one worker process; state the single-worker assumption [deferred-work.md, docs/etl-pipelines.md]
- [x] [Review][Defer] A run held by the guard raises no alert [backend/src/worker/source-sync.ts] — deferred, Story 5.3 owns review alerts
- [x] [Review][Defer] Failure between `saveSnapshots` and the final `updateRun.update` leaves the run `running` and the retry sees unchanged docs [backend/src/lib/updater/run.ts] — deferred, pre-existing order from 5.1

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

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Tests were written right after the code, not before it (red phase skipped). They cover every new path.

### Completion Notes List

- `source-sync` queue in `lib/etl/queue.ts` (default options: 3 attempts, exponential 5 s). `worker/source-sync.ts` holds `processSourceSync`, `deadLettered`, `registerSourceSchedules` and `startSourceSyncWorker` (concurrency 1). Deviation from Decision 6: the scheduler code went into `source-sync.ts` and `worker/scheduler.ts` was deleted, not rewritten. That saves one module, and nothing else imported it.
- Unknown or missing `adapterId` → `UnrecoverableError` → no retry, `dlq` and `dlq.source-sync` alert (`deadLettered` routes unrecoverable errors at once). Zero-items → one `updater.zero-items` critical alert, then `UnrecoverableError` with the `zero-items:` prefix, which `deadLettered` skips so the alert is not doubled. Other errors are retried by BullMQ.
- `run.ts`: `ZeroItemsError` is thrown after parsing and before any proposal is stored. The trigger is `expectsItems` and changed docs > 0 and parsed = 0 and the latest counted run had `itemCount > 0`. `UpdateRun.itemCount` = items parsed when at least one doc changed, else null. Failed runs leave it null. The existing hash-skip test sets `expectsItems = false` on its second adapter, because an empty new doc after a run with items now trips the check by design.
- `fake-prisma.ts` findFirst supports a one-key `orderBy`.
- Removed: 5 ingestors, `normalization.ts`, `reconciliation.service.ts`, `worker/scheduler.ts`, the `prs-mp-track` / `india-code-act` handlers, and the `scrape-html` / `pdf-ocr` workers and queues. Recovery, diagnostics, Bull Board, `VALID_QUEUES` and the admin dashboard now list `source-sync`. `cheerio` and `pdf-parse` have no imports now. They were kept because the MyNeta (5.6) and judgments (5.11) adapters will need them.
- Docs: `docs/etl-pipelines.md` was rewritten for the updater flow. Root `CLAUDE.md` structure notes were updated and two Known Gaps were removed: the ingestor `$transaction` gap and the missing DLQ handling. `project-context.md` ingestor rules were replaced with updater rules. Two `deferred-work.md` items were resolved: the run-overlap item and the legacy `parseAssets` shape.
- Checks: `npm test -w backend` 623 passed, 8 skipped. Backend and frontend typecheck clean. `check:boundaries` ok.
- Prod (2026-12-16): dump `~/backups/loktantra/pre-5.2-20261216-1522.dump`. Backend and worker were built at 345b264. `prisma db push` added `UpdateRun.itemCount`, and 57 Persons are intact. The empty `scrape-html` / `pdf-ocr` queues were obliterated (all counts 0 first). The worker log shows `source-sync schedules registered {"adapters":[]}`. `/api/health` ok, `/api/graph/temporal` 200, and the logs have no errors. Nothing is scheduled until Story 5.4 adds `wikidata-offices`.

- Code review 2026-12-16: the zero-items check is now per document. `SourceSnapshot.itemCount` stores the valid items parsed from each doc, and `UpdateRun.itemCount` is dropped (prod table was empty). A changed doc that parses to no valid item, when its previous parse had items, fails the run. `ZeroItemsError` carries `runId` and the affected docs. There is one open `updater.zero-items` alert per adapter. If that alert cannot be written, the job fails without the prefix, so the dlq alert fires instead. A run still `running` from a killed worker is closed at the next run start, and its unapplied proposals are marked FAILED (`run interrupted`). The worker has `stop_grace_period: 5m`. Schedules register per adapter (a failure raises an `updater.schedule` alert) before the worker starts (`autorun: false`). `withJobInstrumentation` always rethrows the job's own error. `adapterById` was removed. Stale ingestor/scheduler text was fixed in ARCHITECTURE.md, CONTRIBUTING.md, AI_MANDATE.md, the compose header and the queue.ts comment. The scrape-html/pdf-ocr KEDA triggers are gone, and source-sync is deliberately not autoscaled. The single-worker assumption is documented. Backend: 629 passed, 8 skipped; typecheck clean. Prod: 4379b10 deployed, `SourceSnapshot.itemCount` added, 57 Persons intact, worker log `schedules registered {"adapters":[],"failed":0}`, StopTimeout 300, health ok, graph 200.

### File List

- CLAUDE.md
- docs/etl-pipelines.md
- _bmad-output/project-context.md
- _bmad-output/implementation-artifacts/deferred-work.md
- _bmad-output/implementation-artifacts/sprint-status.yaml
- backend/prisma/schema.prisma
- backend/src/lib/etl/queue.ts
- backend/src/lib/etl/ingestors/adr.ingestor.ts (deleted)
- backend/src/lib/etl/ingestors/eci.ingestor.ts (deleted)
- backend/src/lib/etl/ingestors/india-code.ingestor.ts (deleted)
- backend/src/lib/etl/ingestors/prs.ingestor.ts (deleted)
- backend/src/lib/etl/ingestors/supreme-court.ingestor.ts (deleted)
- backend/src/lib/etl/normalization.ts (deleted)
- backend/src/lib/etl/reconciliation.service.ts (deleted)
- backend/src/lib/observability/diagnostics.ts
- backend/src/lib/observability/recovery.ts
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/index.ts
- backend/src/lib/updater/run.ts
- backend/src/lib/updater/__tests__/run.test.ts
- backend/src/routes/admin.ts
- backend/src/routes/admin-queues.ts
- backend/src/routes/__tests__/admin.test.ts
- backend/src/worker/index.ts
- backend/src/worker/scheduler.ts (deleted)
- backend/src/worker/source-sync.ts
- backend/src/worker/__tests__/source-sync.test.ts
- backend/src/lib/updater/fetch.ts
- backend/src/lib/observability/instrumentation.ts
- backend/src/lib/observability/__tests__/instrumentation.test.ts
- ARCHITECTURE.md
- CONTRIBUTING.md
- .claude/instructions/AI_MANDATE.md
- docker-compose.vm.yml
- infra/k8s/worker/keda-scaledobject.yaml
- frontend/src/components/admin/ObservabilityDashboard.tsx

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented and deployed (dev-story). Status → review.
- 2026-12-16: Code review (3 layers): 1 decision (per-doc zero-items count), 11 patches applied, 2 deferred, 11 dismissed. Status → done.
