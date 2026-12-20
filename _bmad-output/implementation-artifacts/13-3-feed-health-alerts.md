# Story 13.3: Feed Health Alerts

Status: review

## Story

As Kush,
I want to know at once when a Source breaks,
so that stale or wrong data does not pile up.

Implements: CV-FR-18 (alerts); D39.

## Acceptance Criteria

1. Alerts on the admin observability page for: a failed run, a schema mismatch, a held run, and a Source silent for more than twice its cadence.
2. Manual task (outside the repo): add LokTantra API health to deskpet `CHECKS`.

## State on 2026-12-20 (repo)

- The alert engine (`backend/src/lib/observability/alert-engine.ts`, `ALERT_RULES`) is evaluated by `GET /api/admin/observability` and `/observability/alerts`; the Alerts tab of `/admin/observability` (`AlertList`) shows every fired rule with its message, and the stored `AlertEvent` history.
- The worker already writes per-adapter `AlertEvent`s: `updater.held` (open until the run is reviewed), `updater.zero-items`, `updater.fetch-refused`, and `dlq.source-sync` after retries. A schema violation (`AdapterSchemaError`, Story 8.7) went straight to the dlq alert, indistinguishable from any other dead job.
- Nothing watched for a feed that stops running. The `stale-data` rule uses `Source.lastFetchedAt` with a fixed 7 days, whatever the cadence.
- `UpdateRun` has `source`, `status` (`running | applied | held | failed | rejected`), `trigger` and `startedAt`, enough for every check; no migration needed.

## Decisions

- **D-1 Four engine rules, one per kind** (`feed-failed`, `feed-schema-mismatch`, `feed-held`, `feed-silent`), each listing its adapters in the message and `context`. They show on the existing Active Alerts panel; no frontend change.
- **D-2 Failed = the adapter's latest `UpdateRun` (any trigger) is `failed`.** A later good run clears it. A schema mismatch is reported only under its own rule.
- **D-3 Schema mismatch: one open `updater.schema-mismatch` alert per adapter**, written by the worker (`alertOnce`, as zero-items), resolved by the adapter's next run that gets through parsing. The job fails without retry and skips the dlq alert (prefix `schema-mismatch:`); if the alert cannot be written, the dlq path alerts as before.
- **D-4 Held = the adapter has an `UpdateRun` still `held`.** Review moves it to `applied`/`rejected`, which clears the rule.
- **D-5 Silent = last scheduled run (`trigger: "schedule"`) started more than 2 × the cadence's longest gap ago.** The gap comes from the cron pattern (`cronMaxGapMs`, a small parser, no new dependency): weekly 14 days, daily 2 days, every 6 h 12 h. Import-only and manual-only adapters are never silent; an adapter that never ran has no anchor and is skipped; a `requiresPermission` adapter still locked is skipped. An `expansion` adapter paused by the full Review Queue makes no run, so it does show as silent (its data is going stale).

## Tasks / Subtasks

- [x] T1 `lib/observability/feed-health.ts`: `cronMaxGapMs`, `failedFeeds`, `schemaMismatches`, `heldFeeds`, `silentFeeds` (AC 1).
- [x] T2 Four rules in `ALERT_RULES` (AC 1).
- [x] T3 Worker: schema mismatch alert once per adapter, resolved on the next parsing run, no dlq alert (D-3).
- [x] T4 Tests: cron gaps, each rule, never-silent cases, worker schema path.
- [x] T5 `docs/etl-pipelines.md`: failures table row and a feed-health table.
- [ ] T6 (host, outside the repo, AC 2) Add a LokTantra line to `CHECKS` in `/home/ubuntu/deskpet/status.py`, checking `https://loktantra.161.118.167.148.nip.io/api/health` (or the `loktantra-backend` container's docker health, as the other projects). Not done by the dev agent: it only edits the repo.

## Dev Notes

- Queries go through `prisma.updateRun.findMany` with `distinct: ["source"]` and `orderBy: { startedAt: "desc" }`; the code also reduces to the latest row per source in JS, so it holds whatever order the rows come in (and the test fake, which ignores `distinct`/`orderBy`).
- `cronMaxGapMs` walks the minutes of one week (cached per pattern); day-of-month and month must be `*`, otherwise null (never silent). Every adapter cadence today is hourly, daily or weekly.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 13.3. Architecture D39.
- `docs/etl-pipelines.md` section 4 (Failures).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Backend: 1590 passed, 27 skipped before the final cleanup; observability + worker suites 51 passed after it. Frontend: 294 passed. Typecheck clean (backend and frontend).

### Completion Notes List

- No migration and no frontend change: the rules reuse `UpdateRun`, `AlertEvent` and the Alerts tab.
- Pre-existing, not changed: `evaluateAlerts` writes a new `AlertEvent` for a firing rule each time its 15-minute Redis key expires, so a long-firing feed rule repeats in the history (as every engine rule does today).
- On deploy, expect `feed-held` at once (the held `sansad-ls-history` first import and other held first runs) and `feed-failed` for `wikidata-offices` if its 429 streak continues.

### File List

- backend/src/lib/observability/feed-health.ts (new)
- backend/src/lib/observability/__tests__/feed-health.test.ts (new)
- backend/src/lib/observability/alert-engine.ts
- backend/src/worker/source-sync.ts, backend/src/worker/__tests__/source-sync.test.ts
- docs/etl-pipelines.md
- _bmad-output/implementation-artifacts/sprint-status.yaml
