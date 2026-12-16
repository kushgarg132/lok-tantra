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
    ├── apply     one $transaction with the row's Source + lastCheckedAt, DataProvenance (deprecated) + EntityEvent, or queue for review
    └── checked   rows of every fetched doc not disputed by an open proposal get lastCheckedAt = run start (Story 8.4), even when unchanged
    ▼
PostgreSQL (source of truth); tenure writes publish Neo4j sync events after commit
```

The worker runs separately from the API: `npm run worker -w backend` (compose service `worker` on the VM). Run one worker only: nothing but `concurrency: 1` keeps two runs of an adapter apart.

---

## 2. Adapters

Registered in `backend/src/lib/updater/adapters/index.ts` (`ADAPTERS`). Registered: `wikidata-offices` (Story 5.4; it also reads Prisma to decide create/update/close, a known exception to "adapters never write Prisma": it never writes). Stories 5.6–5.11 add `myneta`, `prs-bills`, `india-code`, `eci-results` and `sci-judgments`.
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
| A proposal does not match its adapter's strict `schema` (Story 8.7) | run failed, nothing stored, no retry (the same output fails the same way): straight to `dlq`, which raises the alert; the error names the field path, never the value |
| robots.txt disallows the URL, or cannot be read (5xx, 403, network) | `RobotsDisallowedError` before the request, run failed, ordinary retry; a 404 robots.txt allows all |
| URL is a listed API exception (`ROBOTS_API_EXCEPTIONS` in `fetch.ts`; today only `query.wikidata.org/sparql`, owner decision 2026-12-16: no robots-allowed Wikidata route answers "who held office X") | fetched despite robots.txt (also when robots.txt cannot be read), still 1 req/s and identified; add an exception only with the owner's sign-off |
| A rule fails, a person is unmatched, or the run guard holds the run | proposals go to the Review Queue (`NEEDS_REVIEW`, Story 5.3) |

Every attempt writes a `ScraperRun` under the adapter's `scraperSource`; the admin observability dashboard
(`/admin/observability`) shows source health, alerts and queue depths.

---

## 4a. Review Queue (Story 5.3)

`/admin/updates` (ADMIN) lists `NEEDS_REVIEW` proposals. The service is `lib/updater/review.ts` and the API is `/api/admin/updates` (`routes/admin-updates.ts`). Every action writes an `AuditLog` row (`updates.*`), whether it succeeds or fails.

- **Approve** applies the proposal through `applyProposals` as `APPROVED`. The rules are not re-run, because approving is the human override. The applier still refuses bad rows; when it does, the item goes back to review with the reason (HTTP 422).
- **Edit then approve** may only change keys already in `after` whose value is text, boolean or null, and must keep the type. An empty value may take text or a boolean. The identity keys `personQid`, `personId`, `positionId` and `statementId` are locked. The original values are kept in `reviewNote` (`edited: {...}`). An edit that does not apply is put back. Reviewer notes are stored as `note: <text>`.
- **Reject** sets the item to `REJECTED`. Rejection is not sticky: the next changed doc can propose the same change again.
- **Pick a candidate** (person proposals only) saves the `ExternalId` for the person hint. It is refused when the person already has another id in that system. A person create becomes `APPROVED` against the picked person, with no new row; it cannot be undone, because nothing was created. A person update is then applied to that person. An ExternalId that points at a deleted person can be re-pointed.
- **Undo** (Applied tab) calls `apply/undo.ts`.
- **Held runs** appear as one card each. Approve all applies the run's guard-held proposals, which are the ones with no failed checks. Proposals with their own failed checks stay in the list. A proposal that fails to apply moves to the list as `apply_failed`, with its reason in the note. Reject all rejects the guard-held ones and marks the run `rejected`. A run whose guard-held proposals were all handled one by one is closed too, and its alert is resolved.
- Resolving a person clears that source's `SourceSnapshot` rows. The next scheduled run then re-parses every doc, and held `overlap`/`person_pending` tenures are re-checked.

Alerts appear in `/admin/observability` → Alerts:

| Rule | When | Resolved |
|---|---|---|
| `updater.held` (warning) | a run is held, one open alert per adapter | when that adapter has no held run left |
| `updater.review-stale` (warning) | any review item is older than 7 days; checked after every `source-sync` job | when none is |

## 5. Adding an adapter

1. Implement `SourceAdapter` (`backend/src/lib/updater/types.ts`) in `backend/src/lib/updater/adapters/<id>.ts`: `id` (kebab-case), `cadence` (5-field cron), a strict Zod `schema` for the proposals `parse()` returns (`proposalSchema()` in `contract.ts`; `.strict()` everywhere, aliases as `after.aliases` via `aliasSchema`), `fetch()`, `parse(doc)`, `recordCounts()` for the run guard, `expectsItems`, and `freeTextFields` (top-level `after` keys holding free text; the runner passes them through `redactPII()`). The runner rejects any proposal outside the schema.
   Network access is only through `httpGet` (`fetch.ts`): at most 1 request/s per host (a `Crawl-delay` raises it, cap 30 s), `robots.txt` read once per origin and cached 24 h (first 512 KB; our `LokTantraUpdater` group, else `*`, same-agent groups merged), redirects followed by hand (at most 5) with each hop checked against its own robots.txt and host gap, `User-Agent` = project name and URL only. No conditional GET or in-fetch retries: the content hash and the queue retries cover them.
2. Add rules for any new entity type in `backend/src/lib/updater/rules/` and an applier in `apply/`.
3. Add it to `ADAPTERS`. The worker registers its schedule at the next start and removes schedules of adapters taken out.
4. Add the adapter to `FIXTURES` in `adapters/__tests__/privacy-allowlist.test.ts` (the test fails until it has fixtures): `parse()` output must carry no phone, email, address, Aadhaar or PAN outside `freeTextFields`.
5. Test `parse` with saved source responses in `adapters/__fixtures__/` (no live network in tests).
