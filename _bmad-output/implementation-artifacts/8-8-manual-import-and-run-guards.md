---
baseline_commit: 0962126a01e5ee421ffde9c20a2cac2b35027ef9
---

# Story 8.8: Manual Import and Run Guards

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Part II (Story 8.8), architecture.md Part II (D34 manual import, P4, V5, D35 for what comes later), CV-PRD CV-FR-18 and CV-NFR-14, review-epics-part2-quality.md (M3, M7), implementation-readiness-report-2026-12-16-rev2.md, the 8.6 and 8.7 story files and their reviews, deferred-work.md, and a read of backend/src/lib/updater/{run,guard,types,contract,fetch,review}.ts, backend/src/worker/source-sync.ts, routes/admin*.ts, prisma/schema.prisma (UpdateRun, SourceSnapshot, Source, ChangeProposal) and docker-compose.vm.yml on 2026-12-16. Depends on 8.7 (adapter contract, done). 8.13 (Rajya Sabha seeded roster), 11.1 (`lgd`), 9.x/11.x (`expansion` configs) build on it. -->

## Story

As Kush,
I want to load a file by hand and have bad runs held,
so that unreachable Sources still get in and no bad run lands.

## Acceptance Criteria

1. **Manual import.** ADMIN `POST /api/admin/imports` (multipart: one `file` part plus fields `adapter`, `url`, optional `key`; file at most 20 MB; type one of csv, json, html, pdf, xlsx, checked by declared MIME, extension and content) runs the named adapter's own `parse()` and then the normal run pipeline (schema check, redaction, rules, guard, apply or Review Queue). An unknown adapter, an adapter that does not accept that file type, a file whose content does not match its type, or a file the adapter cannot parse (throws, schema violation, or zero proposals) is 400 `{ error, reason }`; over 20 MB is 413. 401 without a session, 403 for non-ADMIN.
2. **Import record.** Each import, accepted or refused after the guard, writes one `auditEvent` (action `updater.import`, resource `UpdateRun`, payload: adapter, file name, size, sha256, url, key; never the file content). An accepted import is a run like a scheduled one: an `UpdateRun` with `trigger: "import"` and `importMeta` (file name, size, sha256, url, key, uploadedBy), a `SourceSnapshot` for its document, and `Source.lastFetchedAt`/`fetchCount` bumped (the "Source retrieval record": the date of the import is on the Source and on the run).
3. **Row-count hold (V5, CV-FR-18).** A run whose changed document parses to fewer than 80% of the items that document had at its previous parse (same adapter, same document key, i.e. the same query) is held: status `held`, `heldReason` naming the document and both counts, its clean proposals go to review, and the snapshot of that document is not saved (the next run checks it again). Zero items stays the existing zero-items failure. Applies to imports and scheduled runs alike. A held run with no proposals can still be approved or rejected from `/admin/updates`.
4. **Queue-size pause (CV-NFR-14, M7).** An adapter marked `expansion: true` does not run on schedule while the Review Queue has at least `REVIEW_QUEUE_PAUSE_AT` open items (`NEEDS_REVIEW` proposals; env, default 50, invalid value = 50). The paused job finishes without an `UpdateRun`, logs the count and returns `{ status: "paused", openReview }`. Non-expansion adapters and manual imports are never paused.
5. Existing updater and worker tests stay green with unchanged assertions (M3's regression gate); `wikidata-offices` behaves as before.

## Tasks / Subtasks

- [x] Task 1: Schema (AC: 2)
  - [x] 1.1 Migration (additive, no backup needed): `UpdateRun.trigger String @default("schedule")`, `UpdateRun.importMeta Json?` and `UpdateRun.shrunk Json?` (`[{ key, items, prevItems }]`, the docs the row-count hold fired on). `npm run db:migrate -w backend -- --create-only --name update_run_trigger` against a local DB, review the SQL, commit it.
  - [x] 1.2 `RunStatus` / types: nothing new for `held`; add `trigger` to the run create in `runAdapter` from an option.
- [x] Task 2: Row-count hold (AC: 3, 5)
  - [x] 2.1 `guard.ts`: pure `shrinkHold(docs: { key: string; items: number; prevItems: number | null }[]): string | null`, constant `MIN_ROW_RATIO = 0.8`. Held when `prevItems > 0 && 0 < items < 0.8 * prevItems` for any doc; reason `rows <items> < 80% of <prev> (<key>)` (first doc, `+N more` if several). `items === 0` is not this rule's (ZeroItemsError keeps it).
  - [x] 2.2 `run.ts`: after the zero-items check, compute `shrinkHold` from `changed` (`prevItems`) and `items`. Combine with `guardRun`: the run is held if either returns a reason (join both with `; `). Today `heldReason` is computed only when `clean.length > 0`; the shrink rule must hold the run even with no clean proposals (a shrinking page may emit nothing but closes, or nothing at all).
  - [x] 2.3 `saveSnapshots`: skip the docs that triggered the shrink (they are re-checked next run; their open proposals dedupe the re-parse). Keep the existing behaviour for every other doc. `markChecked` for a held run already excludes changed docs; keep that.
  - [x] 2.4 `run.ts` writes `shrunk` on the held run. `review.ts`: `approveRun` on a run with `shrunk` also sets `SourceSnapshot.itemCount = items` for those `(source, key)` rows (the hash stays old, so the next run re-parses the doc, now compares against the accepted lower count, and does not hold again); `rejectRun` changes no snapshot (the next run holds again until the source recovers, which is the point). Both must settle a held run that has no held proposals (a shrink can emit none): check `heldRun`/`settleRun` and fix if they assume proposals. Tests for approve, reject and the empty run.
  - [x] 2.5 Tests in `__tests__/guard.test.ts` (pure cases: 79/100 held, 80/100 not, prev null or 0 not, items 0 not) and `__tests__/run.test.ts` (a doc that drops from 10 to 7 items holds the run, its snapshot is not saved, other docs' snapshots are; a run with no clean proposals but a shrink is held; scheduled and import runs both).
- [x] Task 3: Queue-size pause (AC: 4)
  - [x] 3.1 `types.ts`: `expansion?: boolean` on `SourceAdapter` ("new State or District configs: paused while the Review Queue is full, CV-NFR-14").
  - [x] 3.2 `review.ts`: `openReviewCount()` = `changeProposal.count({ where: { status: "NEEDS_REVIEW" } })` (reuse the existing `OPEN` filter if it is that; check it).
  - [x] 3.3 `worker/source-sync.ts` `processSourceSync`: before `processRun`, for an `expansion` adapter on a scheduled job, read the count; at or over `reviewQueuePauseAt()` (env `REVIEW_QUEUE_PAUSE_AT`, parse int >= 1, else 50) return `{ status: "paused", openReview }` and log. Import jobs (Task 4) skip this check. Add `REVIEW_QUEUE_PAUSE_AT=50` to `backend/.env.example` with a comment.
  - [x] 3.4 Tests in `worker/__tests__/source-sync.test.ts`: expansion + 50 open = paused, no run; 49 = runs; non-expansion with 500 open runs; env 10 honoured, env "x" = 50; import job of an expansion adapter runs.
- [x] Task 4: Import path through the queue (AC: 1, 2)
  - [x] 4.1 Why the queue: `runAdapter` closes any `running` run of the same adapter as interrupted (one-worker shortcut in `run.ts`), so an import run inside the API process could kill a scheduled run, or be killed by one. The `source-sync` worker has concurrency 1, so imports and scheduled runs of an adapter never overlap if the import is a job on that queue.
  - [x] 4.2 Shared file volume: add a named volume `imports` mounted at `/data/imports` in both `backend` and `worker` in `docker-compose.vm.yml`; env `IMPORT_DIR` (default `./tmp/imports` for local dev, `/data/imports` on the VM via compose `environment`). The API writes the upload there as `<random uuid>.<ext>` (never the client's file name in the path), enqueues, and the worker deletes it in a `finally` after the run.
  - [x] 4.3 `runAdapter(adapter, { now, docs?, trigger?, importMeta? })`: when `docs` is given, use it instead of `adapter.fetch()`; `trigger` and `importMeta` go on the `UpdateRun`. Nothing else in the pipeline changes (schema, redaction, rules, guard, apply all run).
  - [x] 4.4 `RawDoc` gains `bytes?: Uint8Array` for pdf and xlsx (body `""`); text types (csv, json, html) are decoded as UTF-8 into `body` (a decode error is a 400). `SourceAdapter` gains `importTypes?: readonly ImportType[]` (`"csv" | "json" | "html" | "pdf" | "xlsx"`); an adapter without it does not accept imports. `wikidata-offices` declares `["json"]` (its doc is the SPARQL JSON; a saved query result can be imported) and an `importKey` hint in the docs: its document key is the office QID (`key` field required for it). `checkAdapter` checks `importTypes` values.
  - [x] 4.5 New `lib/updater/import.ts`: `checkUpload({ adapter, file, fileName, declaredMime, url, key })` (pure-ish, no DB write) does: adapter exists in `ADAPTERS` and lists the type; type agrees across extension, declared MIME and content (`%PDF-` for pdf, `PK\x03\x04` for xlsx, `JSON.parse` for json, valid UTF-8 and no NUL for csv and html); `url` is http(s), max 500; `key` 1..200 `[\w.:/-]`, default the file name without extension; then builds the `RawDoc` and runs `adapter.parse(doc)` + `assertProposals` (the adapter may read Prisma, as `wikidata-offices` does; it never writes). Zero proposals is "nothing to import" (400). Returns the doc metadata and proposal count. Typed `ImportInvalid` for 400.
  - [x] 4.6 Worker: `processSourceSync` accepts job name `import` with data `{ adapterId, path, key, url, contentType, ext, importMeta }`; reads the file, builds the doc as in 4.5, calls `runAdapter(adapter, { docs: [doc], trigger: "import", importMeta })` inside the same instrumentation and error mapping as a scheduled run (AdapterSchemaError unrecoverable, held alert, zero-items alert), deletes the file in `finally`. Import jobs use `attempts: 1` (a retry would need the file, which is gone).
  - [x] 4.7 Route `backend/src/routes/admin-imports.ts`, registered in `admin.ts` under the ADMIN guard with prefix `/imports`: `@fastify/multipart` registered in this plugin's scope only, limits `{ fileSize: 20 MB, files: 1, fields: 5, fieldSize: 1 KB, parts: 6 }`. Require header `x-loktantra-import: 1` (415/400 otherwise: a cross-site form cannot set a custom header, the same CSRF reasoning as the JSON check in `admin-updates.ts`). Read the file to a buffer (stream, stop at the limit: the plugin's `RequestFileTooLargeError`/`truncated` flag → 413), run `checkUpload`, write the file, enqueue on `sourceSyncQueue` (import `@/lib/etl/queue` lazily inside the handler, repo rule), answer 202 `{ jobId, adapter, proposals, sha256 }`. Audit success and failure (AC 2).
  - [x] 4.8 `GET /api/admin/imports` (paginated, `limit` max 100, `offset`): recent `UpdateRun`s with `trigger: "import"` (id, source, status, heldReason, startedAt, finishedAt, importMeta) so Kush sees how an import went.
  - [x] 4.9 Route tests `routes/__tests__/admin-imports.test.ts` (`testApp`, `sessionCookie`, mock `@/lib/audit/service`, `@/lib/etl/queue`, the file write): 401/403/no-header, 413 at 20 MB + 1 byte, 400 for: unknown adapter, type not accepted, extension/MIME/content mismatch (a `.pdf` that is JSON, a `.json` that is not JSON), invalid UTF-8 csv, parse throws, schema violation (name the path, never the value), zero proposals, bad url, missing key for `wikidata-offices`; 202 with the `wikidata-offices` fixture `Q192711.json` (job enqueued with attempts 1, file written under a uuid name, audit payload has sha256 and no content). `import.test.ts` for `checkUpload` pure cases.
  - [x] 4.10 Worker test: an `import` job runs `runAdapter` with the doc and `trigger: "import"`, deletes the file on success and on failure; a missing file fails unrecoverably with a clear message.
- [x] Task 5: Admin screen (small; AC 1)
  - [x] 5.1 `frontend/src/app/admin/imports/page.tsx` + `components/admin/ImportAdmin.tsx` (`"use client"`): adapter select (from a new `GET /api/admin/imports/adapters` returning `{ id, importTypes, needsKey }` for adapters with `importTypes`), file input (`accept` from the types), url, key; `fetch` with `FormData` and the `x-loktantra-import` header (do not set content-type by hand); show 400/413 reason text; list of recent imports from 4.8. Card "Manual import" on `/admin`.
  - [x] 5.2 Model module + test as in 8.6 (`import-model.ts`: request building, error text, size check before upload with the same 20 MB limit); no jsdom in this repo.
- [x] Task 6: Docs and DoD
  - [x] 6.1 `docs/etl-pipelines.md`: manual import (who, how, what is checked, where the file goes, that it is a normal run), the 80% hold row in the failure table, the queue pause, `REVIEW_QUEUE_PAUSE_AT`. `docs/api-reference.md`: the import endpoints. `docs/deployment.md`: the `imports` volume. `CLAUDE.md` Architecture Notes: one line on manual import through the queue and the two guards.
  - [x] 6.2 `deferred-work.md`: resolve the 8.7 item "`retryAfterSec` ... Pick up with the run guards in 8.8" either by using it (a 429/503 with Retry-After sets the BullMQ job's delay for the retry, `job.moveToDelayed` / custom backoff) or by moving it on with a reason; do not leave it silently.
  - [x] 6.3 Typecheck, tests, lint in both workspaces; frontend build; `check:boundaries`; `prisma migrate deploy` in the VM deploy command already runs the migration.

### Review Findings

Code review 2026-12-17 (three lenses run inline, no subagents). Baseline: 1002 backend and 195 frontend tests pass.

- [x] [Review][Decision] A person approval switches off the row-count hold and the zero-items check for the whole source — `refreshSource` deletes every other `SourceSnapshot` row, so the next run has no previous count. Reproduced: after a refresh, 10 → 3 items and 10 → 0 items both end `applied`. Fix: keep the rows and clear only `contentHash`. That changes two existing assertions in `review.test.ts` (they expect the rows to be deleted), which AC 5 says stay unchanged. **Kush, 2026-12-17: fix it** (AC 5 exception approved). [backend/src/lib/updater/review.ts:117]
- [x] [Review][Patch] Approving an old held run after the source recovered lowers the newer baseline: 10 → 7 held, 10 applied, approve sets 7, then 6 rows pass [backend/src/lib/updater/review.ts:265]
- [x] [Review][Patch] Re-importing a file that was already processed answers 202 "N proposed changes", then the run skips the unchanged document and shows `applied` with nothing done (e.g. after a rejected held run) [backend/src/lib/updater/import.ts:74]
- [x] [Review][Patch] Import files are left in `IMPORT_DIR` for good when the job never reaches `processImport`: queue drained from admin, adapter removed, or job stalled twice. Sweep files older than 7 days at worker start [backend/src/worker/source-sync.ts:73]
- [x] [Review][Patch] The worker reads and then deletes whatever path the job data holds; resolve the file name inside `IMPORT_DIR` instead [backend/src/worker/source-sync.ts:76]
- [x] [Review][Defer] An import sets `Tenure.lastCheckedAt` to the import time even when the file was saved long before [backend/src/lib/updater/run.ts:206] — deferred, follows AC 2 ("a run like a scheduled one"); needs a "file saved on" field

## Dev Notes

### What exists (read 2026-12-16)

- `runAdapter` (`lib/updater/run.ts`): fetch → `changedDocs` (content hash per doc key vs `SourceSnapshot`, with `prevItems` = item count stored at the previous parse) → parse + `assertProposals` + `redactFreeText` per changed doc → zero-items check (`expectsItems`, `ZeroItemsError`, run failed, snapshots not saved) → dedupe vs open proposals → match → validate → store proposals (PENDING or NEEDS_REVIEW) → `guardRun(clean, recordCounts())` → held (clean → NEEDS_REVIEW) or apply → `saveSnapshots(changed, items)` → `markChecked` → run row. Unchanged docs are not parsed: their count did not change, so the 80% rule only needs the changed docs. Preserve all of this; the import path only swaps where the docs come from.
- `guardRun` (`guard.ts`) is pure (close and update ratios against `recordCounts`). Keep it pure; the new rule is a second pure function.
- Held runs: `listHeldRuns`, `approveRun`, `rejectRun`, `settleRun` in `lib/updater/review.ts`; held-run alert `HELD_RULE` raised by `alertHeld` in `worker/source-sync.ts` when `r.status === "held"`. An import run that is held raises the same alert (it goes through `processRun`).
- Worker `source-sync`: concurrency 1 (comment says why), job data `{ adapterId }`, `UnrecoverableError` for unknown adapter, schema error and zero items; `deadLettered` decides the dlq alert. Job name today is `run` (from the scheduler).
- No multipart support in the backend yet (`lenientJson` in `lib/http/lenient-json.ts` adds a `*` string parser for its own scope only: register multipart in a separate plugin scope so the two do not meet).
- `Source` (`@@map("DataSource")`) has `lastFetchedAt`/`fetchCount`, bumped by `markChecked` (upsert by `name = adapter.id`). An accepted import gets it the same way through `runAdapter`.
- Docker: backend and worker share no volume today (`docker-compose.vm.yml`); both read `backend/.env`.

### Decisions in this story

- **Import as a queue job, not inline:** see 4.1. The API still parses once (4.5) so a bad file is a synchronous 400, as AC 1 asks; the worker parses again inside the real run.
- **Row-count "same query" = same document key** of the same adapter: the stored per-doc item count (`SourceSnapshot.itemCount`, Story 5.2) is exactly "the previous run's rows for the same query". No new table.
- **Shrunk docs keep their old snapshot** so the shrink is re-checked; open proposals stop duplicates. This mirrors the zero-items rule.
- **Queue "open items" = `NEEDS_REVIEW`** (PENDING proposals live only inside a run). Pause is checked when a scheduled job starts, not mid-run.
- **New dependency `@fastify/multipart`** (latest is 10.1.10 on 2026-12-16; the repo runs Fastify 5.12.8: confirm in the package README's compatibility table which major supports Fastify 5 before installing, and pin that range): AC 1 names multipart, and hand-parsing multipart is not worth writing. Approved by this story; no other new dependency (xlsx/pdf parsing belongs to the adapters that need it, later).
- **No file kept after the run**: the sha256, size and name are in `importMeta` and the audit row; the parsed content is in the proposals. Keeping originals (for 13.x audits) is Open Question 2.

### Security

- ADMIN only (parent `requireRole("ADMIN")`), custom header against cross-site forms, size limits enforced while streaming, content sniffed (not trusted from the client), stored under a uuid name inside `IMPORT_DIR` only, deleted after the run. Never log or audit file content. Proposals still pass the adapter's strict schema and `redactPII` on free text (8.7), so an uploaded file cannot carry fields the adapter would not emit.

### Previous story intelligence (8.6, 8.7)

- 8.7 review: `httpGet` is the only network path; the import path does not fetch, so robots/politeness do not apply; `checkAdapter` now validates schemas strictly at load: add `importTypes` validation there.
- 8.7: `AdapterSchemaError` messages name the deepest path, never the value; reuse it for the 400 `reason`.
- 8.6 pattern for admin routes: own `act()`-style audit wrapper (success and failure), typed errors mapped to codes, tests with `testApp` + `sessionCookie` + mocked audit, frontend logic in a model module tested without a DOM.
- 8.6 review lesson: Python `open(p, "w").write(open(p).read()...)` truncates first; never edit tracking files that way.

### Testing standards

- Backend vitest with the fake Prisma in `lib/updater/__tests__/fake-prisma.ts` for run tests; route tests through `app.inject`. Fixtures in `adapters/__fixtures__/wikidata-offices/`. No live network.
- One test per AC at least; the M3 gate is that the existing updater and worker tests pass with unchanged assertions.

### Project Structure Notes

- New: `backend/prisma/migrations/<ts>_update_run_trigger/`, `backend/src/lib/updater/import.ts` (+ test), `backend/src/routes/admin-imports.ts` (+ test), `frontend/src/app/admin/imports/page.tsx`, `frontend/src/components/admin/{ImportAdmin.tsx,import-model.ts}` (+ test), `shared/src/types/import.ts`.
- Edit: `prisma/schema.prisma`, `lib/updater/{run,guard,types,contract,review}.ts`, `lib/updater/adapters/wikidata-offices.ts` (`importTypes`), `worker/source-sync.ts`, `routes/admin.ts`, `docker-compose.vm.yml`, `backend/.env.example`, `backend/package.json` (+ lockfile), `frontend/src/app/admin/page.tsx`, docs listed in 6.1.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.8]
- [Source: _bmad-output/planning-artifacts/architecture.md#D34, #P4, #V5, #D35]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md#CV-FR-18; epics.md requirements list CV-NFR-14]
- [Source: _bmad-output/planning-artifacts/review-epics-part2-quality.md#M3, #M7]
- [Source: _bmad-output/implementation-artifacts/8-7-adapter-contract-privacy-test-and-polite-fetch.md, 8-6-admin-hide.md, deferred-work.md]
- [Source: backend/src/lib/updater/run.ts, guard.ts, review.ts, types.ts; backend/src/worker/source-sync.ts; docker-compose.vm.yml]

## Open Questions

1. Import parse in the API and again in the worker: acceptable double work (files are small, parse is cheap)? Proposed default: yes.
2. Keep the uploaded original? Proposed default: no (sha256 + name + size recorded); revisit for legal audits in Epic 13.
3. Should an import of an adapter that has a scheduled run due soon wait or run? Proposed default: it simply queues; concurrency 1 orders them.
4. 80% rule for a document seen for the first time (no previous count): not applicable (no hold). Proposed default: as stated.
5. Pause alert: a paused expansion adapter only logs. Proposed default: no alert (the 7-day review alert already tells Kush the queue is old); add one in 13.3 (feed health alerts) if needed.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Migration generated with `prisma migrate diff` and applied on a throwaway Postgres 16; no drift afterwards.
- End to end on a throwaway Postgres + Redis with the real API and worker: import applied; a file with 2 of 4 rows held (`rows 2 < 80% of 4 (Q192711)`), alert raised; approve accepted the count and resolved the alert; the next import of 2 rows was not held; 21 MB answered 413; no file left in `IMPORT_DIR`.

### Completion Notes List

- Task 1: `UpdateRun.trigger`, `importMeta`, `shrunk` (additive migration).
- Task 2: `shrinkHold`/`shrunkDocs` (pure). Ratio compared by division, so exactly 80% is never held by float error. `settleRun` no longer closes a run held for its row count when its proposals are handled one by one: it needs the run-level decision. `refreshSource` keeps the count (and clears the hash) of a document whose lower count was not accepted; deleting it would have switched the hold off. Approve lowers a snapshot only while it still has the count that was compared.
- Task 3: `expansion` flag, `openReviewCount`, `REVIEW_QUEUE_PAUSE_AT`.
- Task 4: upload checks, shared `imports` volume (both images create `/data/imports` owned by `node`), `import` jobs with one attempt, routes, audit of every admin attempt. A parser's own error text is not returned or audited, because it can quote the file. A database error during the trial parse is a 500, not a 400. `importKey` on the adapter (a description) makes `key` required.
- Task 5: `/admin/imports`. `/admin/updates` asks a fitting question for a held run with no changes.
- Task 6: docs; `retryAfterSec` is used as the retry wait on `source-sync` (custom BullMQ backoff, at most 24 h).
- Not in the story, needed for AC 1 in production: `/api/admin/imports` is excluded from the Next middleware matcher (Vercel answered 413 to a 5 MB body on `/api`), and Nginx needs `client_max_body_size 21m` for that path.
- A file that holds no change (all rows already known) is refused with "nothing to import" even when it lost rows, as AC 1 says for zero proposals; the row-count hold for an empty run therefore only happens on scheduled runs.

### File List

New: `backend/prisma/migrations/20261217074232_update_run_trigger/migration.sql`, `backend/src/lib/updater/import.ts`, `backend/src/lib/updater/__tests__/import.test.ts`, `backend/src/routes/admin-imports.ts`, `backend/src/routes/__tests__/admin-imports.test.ts`, `frontend/src/app/admin/imports/page.tsx`, `frontend/src/components/admin/ImportAdmin.tsx`, `frontend/src/components/admin/import-model.ts`, `frontend/src/components/admin/__tests__/import-admin.test.tsx`, `shared/src/types/import.ts`

Modified: `.dockerignore`, `.gitignore`, `CLAUDE.md`, `backend/.env.example`, `backend/Dockerfile`, `backend/Dockerfile.worker`, `backend/package.json`, `package-lock.json`, `backend/prisma/schema.prisma`, `backend/src/lib/etl/queue.ts`, `backend/src/lib/updater/{contract,fetch,guard,review,run,types}.ts`, `backend/src/lib/updater/adapters/wikidata-offices.ts`, `backend/src/lib/updater/__tests__/{contract,guard,review,run}.test.ts`, `backend/src/routes/admin.ts`, `backend/src/worker/source-sync.ts`, `backend/src/worker/__tests__/source-sync.test.ts`, `docker-compose.vm.yml`, `docs/{api-reference,deployment,etl-pipelines}.md`, `frontend/src/app/admin/page.tsx`, `frontend/src/components/admin/UpdateReview.tsx`, `frontend/src/middleware.ts`, `_bmad-output/implementation-artifacts/{deferred-work.md,sprint-status.yaml}`

### Change Log

- 2026-12-17: Story 8.8 implemented; status review.
- 2026-12-17: Code review: 1 decision (fixed), 4 patches applied, 1 deferred; 1007 backend and 195 frontend tests pass; status done.
