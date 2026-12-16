# ETL Pipelines & Data Ingestion

LokTantra does not rely on user-generated content. Civic data comes from official sources through the
data updater (Epic 5, Architecture Decision 8), run by the BullMQ worker. Full design:
[`docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`](superpowers/specs/2026-12-05-continuous-data-updater-design.md).

---

## 1. Pipeline Architecture

```
Job scheduler, one per adapter (registered at worker start, backend/src/worker/source-sync.ts)
    │  enqueues { adapterId } on the adapter's cron pattern
    ▼
BullMQ queue `source-sync` (backend/src/lib/etl/queue.ts)
    │  concurrency 1 in the single worker, so runs of one adapter never overlap
    ▼
processSourceSync (worker) → runAdapter (backend/src/lib/updater/run.ts)
    ├── fetch     HTTP; content hash per document, unchanged → not parsed
    ├── parse     adapter code → proposals (no DB writes, no AI)
    ├── match     ExternalId → exact name + one agreeing field → review with candidates
    ├── validate  per-entity rule functions + run guard (mass changes hold the run)
    └── apply     one $transaction with DataProvenance + EntityEvent, or queue for review
    ▼
PostgreSQL (source of truth); tenure writes publish Neo4j sync events after commit
```

The worker runs separately from the API: `npm run worker -w backend` (compose service `worker` on the VM). Run one worker only: nothing but `concurrency: 1` keeps two runs of an adapter apart.

---

## 2. Adapters

Registered in `backend/src/lib/updater/adapters/index.ts` (`ADAPTERS`). None yet: Story 5.4 adds
`wikidata-offices`; Stories 5.6–5.11 add `myneta`, `prs-bills`, `india-code`, `eci-results` and `sci-judgments`.
Media ingestion (profile photos, logos) is separate: queue `image-ingest`, on demand.

---

## 3. Queues (`backend/src/lib/etl/queue.ts`)

| Queue | Jobs |
|---|---|
| `source-sync` | `run` `{ adapterId }`, one per scheduled adapter run |
| `api-fetch` | `manual-sync` (admin "run" button: HEAD probe of a source), `dummy-job` |
| `image-ingest` | `ingest-entity`, `refresh-stale` |
| `neo4j-sync` | tenure sync events and the daily reconcile (own DLQ `neo4j-sync-dlq`) |

Default job options: 3 attempts, exponential backoff from 5 s, keep the last 100 completed and 1000 failed jobs.

---

## 4. Failures

| Failure | Result |
|---|---|
| A run throws (HTTP error, timeout, DB) | retried 3×; then a tombstone in the `dlq` queue and a critical `AlertEvent` `dlq.source-sync` |
| Unknown adapter id in a job | fails at once (no retry), `dlq` + alert |
| A changed document parses to no valid item when its previous parse had items (`expectsItems`; count kept per document on `SourceSnapshot`) | run failed, nothing applied, snapshots not saved (the next run checks again), one open critical `AlertEvent` `updater.zero-items` per adapter, no retry |
| Worker killed mid-run | the next run of that adapter closes the stale run and its unapplied proposals (`run interrupted`) |
| A schedule cannot be registered | the other adapters still register; `AlertEvent` `updater.schedule` |
| A rule fails, a person is unmatched, or the run guard holds the run | proposals go to the Review Queue (`NEEDS_REVIEW`, Story 5.3) |

Every attempt writes a `ScraperRun` under the adapter's `scraperSource`; the admin observability dashboard
(`/admin/observability`) shows source health, alerts and queue depths.

---

## 5. Adding an adapter

1. Implement `SourceAdapter` (`backend/src/lib/updater/types.ts`) in `backend/src/lib/updater/adapters/<id>.ts`: `fetch()` (use `httpGet` from `fetch.ts`), `parse(doc)` returning proposals, `recordCounts()` for the run guard, a cron `schedule`, `expectsItems`.
2. Add rules for any new entity type in `backend/src/lib/updater/rules/` and an applier in `apply/`.
3. Add it to `ADAPTERS`. The worker registers its schedule at the next start and removes schedules of adapters taken out.
4. Test `parse` with saved source responses in `adapters/__fixtures__/` (no live network in tests).
