---
baseline_commit: a2ac54a14070685eb7634934e6cd8a00d425dc31
---

# Story 1.2: Neo4j Sync Worker

Status: done

## Story

As a developer,
I want Tenure changes in PostgreSQL to automatically propagate to Neo4j,
so that graph queries always reflect the latest temporal data without manual sync.

## Acceptance Criteria

1. BullMQ queue `neo4j-sync` created with the existing Redis connection (`redisConnection` from `src/lib/etl/queue.ts`).
2. On Tenure create/update/delete, a `Neo4jSyncEvent` (`{ action: 'upsert' | 'delete', entityType: 'tenure', entityId, timestamp, data }`) is published to the queue.
3. Worker consumes events and upserts/deletes `HOLDS_POSITION` temporal edges in Neo4j with `startDate`, `endDate`, `mechanism` properties.
4. Failed events retry 3× with exponential backoff, then move to `neo4j-sync-dlq`.
5. Dead-letter queue is consumable for manual inspection (no auto-retry from DLQ).
6. Worker logs every processed event at `info` level and every DLQ move at `error` level.
7. Vitest coverage: successful sync, retry on transient Neo4j failure, DLQ after 3 failures, idempotent upsert (processing same event twice produces same state).

## Tasks / Subtasks

- [x] Task 1: Fix the Neo4j driver singleton (prerequisite for a long-running worker) (AC: #3)
  - [x] 1.1: In `src/lib/neo4j/driver.ts`, cache the driver in `global.__neo4j_driver` in **every** environment, not only `development`. Today `getNeo4jDriver()` calls `createDriver()` on every call in production — a new 100-connection pool per call. Keep the dev hot-reload behaviour.

- [x] Task 2: Sync queue and publisher (AC: #1, #2)
  - [x] 2.1: Create `src/lib/neo4j/sync-queue.ts` exporting `neo4jSyncQueue` (`new Queue("neo4j-sync", …)`) and `neo4jSyncDlq` (`new Queue("neo4j-sync-dlq", …)`), reusing `redisConnection` from `@/lib/etl/queue`. Job options: `attempts: 3`, `backoff: { type: "exponential", delay: 5000 }`, `removeOnComplete: 100`, `removeOnFail: 1000` (same defaults as `queue.ts`).
  - [x] 2.2: Export `publishTenureSync(action, tenure)` that builds the `Neo4jSyncEvent` (type in `src/types/power-explorer.ts`, do not redefine) and calls `neo4jSyncQueue.add("tenure", event)` **fire-and-forget**: `void neo4jSyncQueue.add(...).catch((e) => log.error(...))`. Never `await` it in a request path (Architecture §5.4).
  - [x] 2.3: `data` for `upsert`: `{ personId, positionId, startDate, endDate, startDateApproximate, mechanism }` with dates as `YYYY-MM-DD` strings (`date.toISOString().slice(0, 10)`; `endDate` → `null` when open). For `delete`: `data` omitted.
  - [x] 2.4: Leave BullMQ `jobId` unset. Setting it to the tenure id would make BullMQ silently drop a later update for the same tenure while the first job is still queued.

- [x] Task 3: Tenure write service that always publishes (AC: #2; enables AR-14 for Epic 5)
  - [x] 3.1: Create `src/lib/services/tenure.service.ts` with `createTenure(data)`, `updateTenure(id, data)`, `deleteTenure(id)`. Each does the Prisma write, then calls `publishTenureSync` **after** the write resolves (never inside a `$transaction` callback — publish only once the row is committed).
  - [x] 3.2: `deleteTenure` publishes `{ action: "delete", entityType: "tenure", entityId: id }`.
  - [x] 3.3: Keep the API minimal (no transaction-client parameter). Story 5.1's applier will call these functions (Architecture §5.4 producer rule).
  - [x] 3.4: `prisma/seed.ts` tenure upsert stays as is (bulk initial load is handled by Task 5, not by events).

- [x] Task 4: Sync worker (AC: #3, #4, #5, #6)
  - [x] 4.1: Create `src/worker/neo4j-sync.ts` exporting:
    - `applyTenureEvent(run, event)` — pure-ish function that takes a `run(cypher, params)` callback and an event; this is what the tests drive.
    - `startNeo4jSyncWorker()` — creates the BullMQ `Worker("neo4j-sync", …)` with `concurrency: 1` (ordering per tenure matters more than throughput; Tenure changes are rare).
  - [x] 4.2: Upsert Cypher (one statement, keyed by tenure id so a person can hold the same Position more than once):
    ```cypher
    MERGE (p:Person {id: $personId})
    MERGE (pos:Position {id: $positionId})
    WITH p, pos
    OPTIONAL MATCH ()-[old:HOLDS_POSITION {tenureId: $tenureId}]->()
    WITH p, pos, old
    FOREACH (_ IN CASE WHEN old IS NOT NULL AND (startNode(old) <> p OR endNode(old) <> pos) THEN [1] ELSE [] END | DELETE old)
    MERGE (p)-[r:HOLDS_POSITION {tenureId: $tenureId}]->(pos)
    SET r.startDate = date($startDate),
        r.endDate = CASE WHEN $endDate IS NULL THEN null ELSE date($endDate) END,
        r.startDateApproximate = $startDateApproximate,
        r.mechanism = $mechanism
    ```
    The delete-if-moved branch handles an update that changes `personId` or `positionId`. `MERGE` only, never `CREATE` (Architecture §5.4).
  - [x] 4.3: Delete Cypher: `MATCH ()-[r:HOLDS_POSITION {tenureId: $tenureId}]->() DELETE r`. Deleting a missing edge is a no-op, not an error.
  - [x] 4.4: Events with `entityType !== "tenure"` are logged at `warn` and completed (not failed) — person/position/institution sync is out of scope for this story.
  - [x] 4.5: Logging via `createLogger("QUEUE:neo4j-sync")` from `@/lib/observability/logger`: `info` per processed event (`action`, `entityId`, `jobId`); `error` on each DLQ move.
  - [x] 4.6: DLQ: on the worker `failed` event, when `job.attemptsMade >= (job.opts.attempts ?? 3)`, add `{ originalJobId, event: job.data, errorMessage, failedAt }` to `neo4jSyncDlq` and write a `prisma.alertEvent` (`rule: "dlq.neo4j-sync"`, `severity: "critical"`) — same shape as `handleExhaustedJob` in `src/worker/index.ts`. Extract the decision into an exported `shouldMoveToDlq(job)` for testing. **Nothing consumes `neo4j-sync-dlq`** (AC #5: manual inspection only).
  - [x] 4.7: Start it from `src/worker/index.ts` (import and call `startNeo4jSyncWorker()`), add it to the `SIGINT` graceful-shutdown list, and close the Neo4j driver there (`closeNeo4jDriver`).

- [x] Task 5: Initial load from the Tenure table (keeps Neo4j consistent before any event fires)
  - [x] 5.1: In `scripts/seed-neo4j.ts`, replace the "Person HOLDS_POSITION at Institution (by designation keyword match)" block with: load all `prisma.tenure` rows and apply each through `applyTenureEvent` (same Cypher as the worker — one code path). Also MERGE `Position` nodes from `prisma.position` (`id`, `title`, `constitutionalBasis`) with `(pos)-[:PART_OF]->(i:Institution {id: institutionId})`.
  - [x] 5.2: Add the missing constraint and index to the script's constraint list: `CREATE CONSTRAINT position_id IF NOT EXISTS FOR (p:Position) REQUIRE p.id IS UNIQUE` and `CREATE INDEX holds_position_dates IF NOT EXISTS FOR ()-[r:HOLDS_POSITION]-() ON (r.startDate, r.endDate)` (docs/graph-ontology.md §4), plus `CREATE INDEX holds_position_tenure IF NOT EXISTS FOR ()-[r:HOLDS_POSITION]-() ON (r.tenureId)`.
  - [x] 5.3: `--reset` removes the old keyword-matched `Person→Institution` `HOLDS_POSITION` edges; without `--reset`, delete them explicitly: `MATCH (:Person)-[r:HOLDS_POSITION]->(:Institution) DELETE r`.

- [x] Task 6: Tests (AC: #7)
  - [x] 6.1: `src/worker/__tests__/neo4j-sync.test.ts` (unit, always runs):
    - successful sync: upsert event calls `run` once with the upsert Cypher and params (`startDate` as `YYYY-MM-DD`, `endDate` null when open); delete event calls `run` with the delete Cypher.
    - retry on transient failure: `run` rejects once → `applyTenureEvent` throws (BullMQ retries); `shouldMoveToDlq` is false for `attemptsMade` 1 and 2 with `opts.attempts` 3.
    - DLQ after 3 failures: `shouldMoveToDlq` true at `attemptsMade` 3; the DLQ handler adds to the DLQ queue and writes the alert (mock both).
    - non-tenure event: completes without calling `run`.
    - publisher: `publishTenureSync` builds the exact event shape and does not throw when `queue.add` rejects (mock the queue).
  - [x] 6.2: `src/worker/__tests__/neo4j-sync.integration.test.ts` — runs only when `NEO4J_TEST_URI` is set (`describe.skipIf(!process.env.NEO4J_TEST_URI)`): apply the same upsert twice → exactly one `HOLDS_POSITION` edge with the expected properties; update moving the tenure to another position → old edge gone, one new edge; delete → zero edges. Use a unique id prefix per run and clean up after.
  - [x] 6.3: Run once locally against a throwaway container and record the result in Completion Notes:
    `docker run -d --rm --name lt-neo4j-test -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/testpassword neo4j:5`
    then `NEO4J_TEST_URI=bolt://127.0.0.1:7688 NEO4J_TEST_PASSWORD=testpassword npm test`, then `docker stop lt-neo4j-test`. Port 7688 bound to localhost only.
  - [x] 6.4: `npm test` and `npx tsc --noEmit` both pass (vitest does not type-check).

### Review Findings

- [x] [Review][Patch] Daily full reconcile job: upsert every Postgres tenure, delete edges whose tenureId is gone (D1 resolved: option 1) [src/worker/neo4j-sync.ts]
- [x] [Review][Patch] Retried stale event can resurrect a deleted edge or overwrite a newer one (backoff reorders events) [src/worker/neo4j-sync.ts]
- [x] [Review][Patch] Upsert MERGE leaves bare Person/Position stub nodes with no name or title [src/lib/neo4j/tenure-sync.ts:12]
- [x] [Review][Patch] neo4j-sync worker has no `error` listener; a Redis error event can crash the worker process [src/worker/neo4j-sync.ts]
- [x] [Review][Patch] `moveToDlq` logs the move before writing; a DLQ add failure also skips the alert [src/worker/neo4j-sync.ts]
- [x] [Review][Patch] `tenureId` has only an index, not a uniqueness constraint; duplicate edges possible [scripts/seed-neo4j.ts:63]
- [x] [Review][Patch] Seed deletes old Person→Institution edges before the rebuild; a mid-run failure leaves no HOLDS_POSITION edges [scripts/seed-neo4j.ts:229]
- [x] [Review][Patch] Seed Position with a missing Institution silently gets no PART_OF edge [scripts/seed-neo4j.ts:217]
- [x] [Review][Patch] Service accepts endDate before startDate and invalid dates [src/lib/services/tenure.service.ts]
- [x] [Review][Patch] Shutdown handles only SIGINT (docker stop sends SIGTERM); sync queues never closed [src/worker/index.ts:236]
- [x] [Review][Patch] Ontology doc omits the Position node and PART_OF edge [docs/graph-ontology.md]
- [x] [Review][Defer] Person delete cascades Tenure rows without publishing delete events [prisma/schema.prisma:338] — deferred, pre-existing (no person delete path yet)
- [x] [Review][Defer] Direct `prisma.tenure` writes bypass sync; no lint guard [prisma/seed.ts:775] — deferred, pre-existing
- [x] [Review][Defer] Constraint-creation loop swallows every error, not just "already exists" [scripts/seed-neo4j.ts:65] — deferred, pre-existing
- [x] [Review][Defer] `@/lib/etl/queue` opens Redis at import; matters once web routes import tenure.service [src/lib/etl/queue.ts] — deferred, pre-existing

## Dev Notes

### Current state of files this story touches

| File | Today | This story | Preserve |
|---|---|---|---|
| `src/lib/neo4j/driver.ts` | Caches the driver only in `development`; production creates a new driver per call | Cache in all envs | Env vars `NEO4J_URI/USER/PASSWORD`, production password check, `closeNeo4jDriver` |
| `src/lib/etl/queue.ts` | Exports `redisConnection` + 4 ETL queues | **Not modified** — import `redisConnection` only | Everything |
| `src/worker/index.ts` | 4 workers, generic `dlq` queue, `handleExhaustedJob`, `SIGINT` shutdown | Start neo4j-sync worker, add to shutdown | Existing workers; Story 5.2 later replaces the ETL workers, not this one |
| `src/types/power-explorer.ts` | Defines `Neo4jSyncEvent` | Import it; do not change the shape | Shape is the architecture contract (§5.4) |
| `scripts/seed-neo4j.ts` | Person→Institution `HOLDS_POSITION` by designation keyword match; no `Position` nodes | Position nodes + Tenure-based edges via the shared Cypher | All other node/edge seeding |

### Architecture rules (must follow)

- Queue name `neo4j-sync`; DLQ `neo4j-sync-dlq`; payload = `Neo4jSyncEvent` [Source: architecture.md §5.4].
- Publish fire-and-forget, never `await` in the request path; worker is idempotent, `MERGE` never `CREATE` [Source: architecture.md §5.4].
- Dates are date-precision `YYYY-MM-DD`; store as Neo4j `date()` so Story 1.3 can compare with `date($queryDate)` [Source: architecture.md §5.1].
- Temporal rules (start and end inclusive, latest start wins) are applied at **query** time in Story 1.3; the sync writes raw tenure facts and must not resolve or drop overlapping tenures.
- Every variable-length Cypher path needs a hop limit [Source: CLAUDE.md, Graph Query Safety] — this story has none; keep it that way.
- The updater (Epic 5, Story 5.1) is a producer: it must write Tenures through `tenure.service.ts` [Source: architecture.md §5.4, AR-14].

### Edge identity

`HOLDS_POSITION` carries `tenureId` and is matched on it. A Person who held the same Office twice (e.g. two non-consecutive terms) has two edges. Never MERGE the edge on `(person, position)` alone — that would collapse terms and break Time Travel.

### Libraries (installed — do not add or upgrade)

- `bullmq` 5.78.0: `Worker` `failed` event gives `(job, err)`; `job.attemptsMade` counts finished attempts; `job.opts.attempts` holds the limit.
- `neo4j-driver` 5.28.3: `session.executeWrite(tx => tx.run(cypher, params))`; close sessions in `finally`.
- `ioredis` 5.x via the existing `redisConnection` (`maxRetriesPerRequest: null`, required by BullMQ).
- `vitest` 1.6: `describe.skipIf`, `vi.fn`, `vi.mock`.

### Out of scope

- Person/Position/Institution property sync (events logged and skipped).
- DLQ replay tooling or admin UI (Story 5.3 shows alerts generally).
- Neo4j in production (Story 5.5).
- Any change to the Tenure Prisma model.

### Previous story intelligence (Story 1.1)

- `src/lib/data/tenure.ts` holds the pure resolvers and DB helpers; tests import via `@/lib/data/tenure` and live in `__tests__/` beside the module.
- Review found that naive `endDate === null` checks are wrong; do not add similar shortcuts here.
- `@@unique([personId, positionId, startDate])` now exists on Tenure.
- `vitest run` does not type-check; always run `npx tsc --noEmit` as well.
- Commit style: `feat(...)` / `fix(...)` with a body; HEAD of a push ends `[skip ci]`.

### Project Structure Notes

- `src/worker/neo4j-sync.ts` matches architecture §6.1.
- `src/lib/neo4j/sync-queue.ts` and `src/lib/services/tenure.service.ts` are new; they follow the existing `src/lib/neo4j/` and `src/lib/services/` folders. Named exports only; `@/*` imports only.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.2]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 3, §5.1, §5.4, §6.1]
- [Source: docs/graph-ontology.md §2.1, §3.6, §4]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/1-1-tenure-data-model-and-test-harness.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `neo4j-driver` `executeWrite` retries a refused connection for ~30 s (default `maxTransactionRetryTime`) before failing, so one BullMQ attempt against a down Neo4j takes ~30–40 s; three attempts reach the DLQ after ~80 s.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Driver now cached in every environment (was a new pool per call in production).
- Deviation from Task 4.1 (structure only): the Cypher and `applyTenureEvent` live in `src/lib/neo4j/tenure-sync.ts` and the event builder in `src/lib/neo4j/tenure-event.ts`, so `scripts/seed-neo4j.ts` and the integration test use the same code without opening a Redis connection. `src/worker/neo4j-sync.ts` re-exports `applyTenureEvent`.
- Tests: 32 unit tests pass (`npm test`), `npx tsc --noEmit` clean.
- Integration (Task 6.3): `neo4j:5` container on 127.0.0.1:7688 — 3/3 passed: double upsert leaves one edge, moving update replaces the edge, delete removes it. Container stopped.
- End-to-end DLQ check with a real Redis (`redis:7-alpine` on 127.0.0.1:6390) and Neo4j unreachable: job failed at attempts 1, 2, 3, then one `dead-event` entry in `neo4j-sync-dlq` and an `error` log. The `alertEvent` write failed only because that run had no Postgres; the log message now says "DLQ entry or alert". Containers stopped.
- `scripts/seed-neo4j.ts` was not run against a live database (no Postgres or Neo4j deployed yet; Story 5.5). Its new path reuses the integration-tested `applyTenureEvent`.
- `docs/graph-ontology.md` documents the `HOLDS_POSITION` edge properties (`tenureId`, `startDate`, `endDate`, `startDateApproximate`, `mechanism`).

### File List

- src/lib/neo4j/driver.ts (modified)
- src/lib/neo4j/tenure-sync.ts (new)
- src/lib/neo4j/tenure-event.ts (new)
- src/lib/neo4j/sync-queue.ts (new)
- src/lib/services/tenure.service.ts (new)
- src/worker/neo4j-sync.ts (new)
- src/worker/index.ts (modified)
- scripts/seed-neo4j.ts (modified)
- docs/graph-ontology.md (modified)
- src/worker/__tests__/neo4j-sync.test.ts (new)
- src/worker/__tests__/neo4j-sync.integration.test.ts (new)
- src/lib/services/__tests__/tenure.service.test.ts (new)

### Change Log

- 2026-12-07: Implemented Story 1.2 (neo4j-sync queue, worker, DLQ, tenure write service, Tenure-based Neo4j seeding).
- 2026-12-07: Code review fixes: the worker re-reads the Tenure row for each event (missing row = delete), a daily reconcile job, node names set on upsert, a unique tenureId constraint, DLQ/alert written independently, a worker error listener, SIGTERM shutdown, tenure date guards, and seed ordering and warnings.
