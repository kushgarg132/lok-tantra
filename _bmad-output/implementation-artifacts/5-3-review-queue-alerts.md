# Story 5.3: Review Queue & Alerts

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As an admin,
I want one screen to review every held change,
so that uncertain or AI-written data never reaches users unchecked.

Implements: FR-11. Closes the 5.1/5.2/5.4 deferrals listed under "Deferred items this story owns".

## Acceptance Criteria

1. `/admin/updates` (ADMIN only, through the existing `/admin` middleware gate and `requireRole("ADMIN")` on the API) lists `NEEDS_REVIEW` proposals. The list can be filtered by source and by entity type, and it is paginated.
2. Each item shows:
   - before and after
   - the source link
   - the failed checks
   - an "AI-generated" label when `aiGenerated` is set
3. Actions on an item:
   - approve
   - reject
   - edit then approve (text fields)
   - pick a match candidate (saves an `ExternalId`)
   - undo an applied proposal
4. A held run appears as one item with approve-all and reject-all.
5. Every action writes an `AuditLog` row, on success and on failure.
6. The API routes under `/api/admin/updates` follow the repo rules: error envelope, Zod and pagination.
7. An `AlertEvent` is raised when a review item is older than 7 days. Updater alerts appear in `/admin/observability`.
8. Vitest covers:
   - approve
   - reject
   - edit then approve
   - a candidate pick that creates an `ExternalId`
   - approve-all on a held run

## Tasks / Subtasks

- [x] **Task 1: Review service `backend/src/lib/updater/review.ts`** (AC: 1–4)
  - [x] 1.1 `listProposals({ view, source?, entityType?, limit, offset })`:
    - `view: "review"` lists `status NEEDS_REVIEW`, excluding guard-held rows (see Decision 2).
    - `view: "applied"` lists `AUTO_APPLIED | APPROVED`, newest `appliedAt` first, for undo.
    - `select` is explicit. It returns `{ data, total, limit, offset }` via `prisma.$transaction([findMany, count])`.
  - [x] 1.2 `listHeldRuns({ limit, offset })`:
    - Lists `UpdateRun` rows with `status: "held"`.
    - Each row carries `heldReason`, `startedAt`, `source`, a count of its open proposals by `op`, and the first 20 proposals (`id, entityType, op, matchKey, after, before, sourceUrl`).
  - [x] 1.3 `approve(id, reviewer, edits?)`: applies Decision 3 (edits) and Decision 4 (a failed approval goes back to the queue).
  - [x] 1.4 `reject(id, reviewer, note?)`: a guarded `updateMany` with `where { id, status: "NEEDS_REVIEW", appliedAt: null }` that sets `REJECTED`, `reviewedBy` and `reviewNote`. When the count is 0 it throws `ReviewConflict`.
  - [x] 1.5 `pickCandidate(id, personId, reviewer)` (Decision 5).
  - [x] 1.6 `approveRun(runId, reviewer)` / `rejectRun(runId, reviewer, note?)` (Decision 2).
  - [x] 1.7 Undo uses the existing `undo(proposalId, reviewedBy)` from `apply/undo.ts` unchanged. Do not write a second undo.
  - [x] 1.8 After any action that resolves a person, call `refreshSource(source)` (Decision 6).
  - [x] 1.9 Export the service from `lib/updater/index.ts` only if that file already re-exports similar functions. Otherwise import `@/lib/updater/review` directly.
- [x] **Task 2: Routes `backend/src/routes/admin-updates.ts`** (AC: 3, 5, 6)
  - [x] 2.1 Register it inside `adminRoutes` (`routes/admin.ts`) with `await app.register(adminUpdatesRoutes, { prefix: "/updates" })`, next to the queues plugin. It inherits the ADMIN `onRequest` hook, so do not add a second guard.
  - [x] 2.2 Endpoints (all bodies and params are Zod; ids are `z.string().min(1).max(64)`):
    - `GET    /api/admin/updates?view=review|applied&source=&entityType=&limit=&offset=` (limit 1–100, default 50)
    - `GET    /api/admin/updates/runs?limit=&offset=`
    - `POST   /api/admin/updates/:id/approve`, body `{ after?: Record<string, string | boolean | null>, note?: string(max 500) }`
    - `POST   /api/admin/updates/:id/reject`, body `{ note?: string(max 500) }`
    - `POST   /api/admin/updates/:id/candidate`, body `{ personId: string }`
    - `POST   /api/admin/updates/:id/undo`
    - `POST   /api/admin/updates/runs/:runId/approve`
    - `POST   /api/admin/updates/runs/:runId/reject`, body `{ note?: string(max 500) }`
  - [x] 2.3 Map service errors to responses:
    - `ReviewConflict` returns 409 `{ error: "Already handled" }`.
    - `ReviewRejected` returns 422 `{ error: "Not applied", reason }`. Here `reason` is the applier's message, such as `tenure: create needs startDate`. It is an admin-only route, so the domain message is fine to show, but never show raw Prisma errors.
    - Not found returns 404 `{ error: "Not found" }`.
    - Anything else throws to the central handler (500).
  - [x] 2.4 Every POST calls `auditEvent` (`lib/audit/service.ts`) with these fields:
    - `action`: one of `updates.approve`, `updates.edit_approve`, `updates.reject`, `updates.pick_candidate`, `updates.undo`, `updates.run_approve`, `updates.run_reject`
    - `resource`: `"ChangeProposal"` or `"UpdateRun"`
    - `resourceId`
    - `userId: req.user!.id`
    - `ipAddress: req.ip`
    - `payload`: the edits, note, personId, or counts
    - `result`: `"success"`, or `"failure"` with `reason` on 409/422/404
    Use try/finally or explicit branches so failures are audited too.
  - [x] 2.5 Do not import `@/lib/etl/queue` at the top. `review.ts` → `apply.ts` → `apply/tenure.ts` already loads the sync queue lazily. Keep it that way: no top-level import of `@/lib/neo4j/sync-queue` anywhere in this chain.
- [x] **Task 3: Alerts** (AC: 7)
  - [x] 3.1 Add `raiseReviewAlerts(now)` in `review.ts`:
    - When any `NEEDS_REVIEW` proposal has `createdAt < now − 7 days` and no `AlertEvent` with `rule: "updater.review-stale", resolvedAt: null` exists, create one: severity `warning`, message `N review item(s) older than 7 days`, context `{ count, oldest }`.
    - When none is older, set `resolvedAt` on the open one.
    - This follows the one-open-alert pattern of `updater.zero-items` in `worker/source-sync.ts`.
  - [x] 3.2 Held-run alert (deferred from 5.2):
    - When `runAdapter` returns `status: "held"`, `processSourceSync` creates `AlertEvent` `rule: "updater.held"`, severity `warning`, message `<adapter> run held: <heldReason>`, context `{ adapterId, runId }`.
    - Only one open alert per adapter, same lookup as zero-items.
    - `approveRun` and `rejectRun` set `resolvedAt` on the open `updater.held` alert for that adapter once it has no other held run.
  - [x] 3.3 Call `raiseReviewAlerts(new Date())` at the end of `processSourceSync`, on success and failure alike, wrapped in try/catch so an alert error never fails the job. With every adapter on a 6-hourly schedule, that is the check cadence.
  - [x] 3.4 Check that `/admin/observability` → Alerts shows these rows. It renders `getRecentAlerts(50)` from `AlertEvent`, so no change is expected. Confirm `AlertList` copes with the new rule ids. Do not add an `ALERT_RULES` entry: those re-create an `AlertEvent` every 15 minutes while the dashboard is open.
- [x] **Task 4: Admin UI** (AC: 1–4)
  - [x] 4.1 `frontend/src/app/admin/updates/page.tsx`: a server shell with `metadata` (`"Data updates — LokTantra Admin"`) that renders `<UpdateReview />`. Follow `app/admin/moderation/page.tsx`.
  - [x] 4.2 `frontend/src/components/admin/UpdateReview.tsx` (`"use client"`, default export like its siblings `ModerationQueue` and `AuditLog`):
    - Tabs "Review" and "Applied".
    - Filters: a source select fed from the distinct sources in the results, plus `wikidata-offices`; an entity type select (`person`, `tenure`).
    - Prev/next pagination (50 per page).
    - The Held runs section sits above the list: one card per run with reason, counts, the first 20 rows collapsed, and Approve all / Reject all.
  - [x] 4.3 Item card:
    - source, entity type, op, `matchKey`, created date
    - failed-check chips with plain labels (Decision 7)
    - "AI-generated" badge when `aiGenerated`
    - a before/after table, by key: changed rows highlighted, `before` empty for creates
    - source link (`target="_blank" rel="noreferrer"`)
    - candidates as buttons ("This is <name>", score) when `candidates` is set
  - [x] 4.4 Edit then approve:
    - An "Edit" toggle turns every editable `after` value into an `<input>`. Editable means a string, boolean or null value whose key is not locked (Decision 3).
    - A boolean becomes a checkbox.
    - It submits only the changed keys.
  - [x] 4.5 Applied tab: rows with an Undo button. Confirm with `window.confirm` first, because undo deletes created rows.
  - [x] 4.6 After each action, show the API error text (`error`, plus `reason` when present) inline on the card, then refetch. Buttons are disabled while a request is in flight.
  - [x] 4.7 Add a card to `app/admin/page.tsx` `CARDS`: href `/admin/updates`, title "Data updates", desc "Review held source changes, approve or reject, undo applied ones.". Add the new endpoints to the API list at the bottom.
  - [x] 4.8 Wire types go in `shared/src/types/updater.ts` (new): `ReviewProposal`, `HeldRun`, `ProposalListResponse`, with dates as ISO strings. The backend route return types and the component both import them.
  - [x] 4.9 Styling: the admin pages use the dark slate palette (`bg-slate-950`, `border-slate-800`). Match it; the public Gazette design does not apply to `/admin`.
- [x] **Task 5: Tests** (AC: 8)
  - [x] 5.1 `backend/src/lib/updater/__tests__/review.test.ts` on `fakePrisma` (`__tests__/fake-prisma.ts`), the same way `run.test.ts` wires it. Extend the fake if it lacks `lt` or `orderBy` (keep it minimal and say so in its header comment). Cases:
    - approve applies a `NEEDS_REVIEW` tenure create: `APPROVED`, `reviewedBy` set, Tenure row exists.
    - approve whose applier throws: proposal back to `NEEDS_REVIEW`, `reviewNote` holds the reason, `ReviewRejected` thrown.
    - reject: `REJECTED`; a second reject throws `ReviewConflict`.
    - edit then approve: a `no_start` tenure gets `startDate`, applies, stored `after` holds the edit and the original is kept in `reviewNote`/the audit payload. Editing a locked key (`personQid`) throws 400-class `ReviewInvalid`.
    - candidate pick on a person create (`possible_duplicate`): `ExternalId` `wikidata:<QID>` → picked person, proposal `APPROVED` with `entityId` = picked id, no new Person row.
    - candidate pick when the ExternalId already maps elsewhere: `ReviewRejected`, nothing written.
    - held run approve-all: guard-held proposals `APPROVED`, rows written, run `applied`, proposals with their own failed checks left in review.
    - held run reject-all: all open proposals of the run `REJECTED`, run `rejected`.
    - `raiseReviewAlerts`: creates one alert, does not duplicate it, resolves it when the old items are gone.
    - `refreshSource` deletes the source's `SourceSnapshot` rows.
  - [x] 5.2 `backend/src/routes/__tests__/admin-updates.test.ts`, with `vi.mock("@/lib/updater/review")`, `vi.mock("@/lib/updater/apply/undo")` and `vi.mock("@/lib/audit/service")`:
    - 401 without a session and 403 for MODERATOR
    - 400 on a bad body (an `after` value that is an object, a `limit` of 101)
    - 409 and 422 mapping
    - an audit row on success and on failure
    - pagination defaults
    - The existing `admin.test.ts` mocks must still pass. Add the new module mock there if `admin.ts` now imports it.
  - [x] 5.3 `worker/__tests__` (or wherever `processSourceSync` is tested): a held run raises one `updater.held` alert; a `raiseReviewAlerts` failure does not fail the job.
  - [x] 5.4 Run `npm test -w backend`, `npm run typecheck -w backend`, `npm run typecheck -w frontend` and `npm run check:boundaries -w frontend`. All must be green.
- [x] **Task 6: Deploy and process the real queue** (AC: 1, 7)
  - [x] 6.1 Take a dump first: `~/backups/loktantra/pre-5.3-<stamp>.dump` (the same command as 5.4). The schema is unchanged: no `db push`.
  - [x] 6.2 Commit, push (HEAD subject ends `[skip ci]`), then pull the deploy clone. Run `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker` in `/home/ubuntu/deploys/lok-tantra`. Vercel builds the frontend on push.
  - [x] 6.3 Smoke test:
    - `GET https://loktantra.161.118.167.148.nip.io/api/admin/updates` returns 401 without a cookie.
    - With Kush's admin session, `https://lok-tantra-iota.vercel.app/admin/updates` lists the 18 open items (13 `no_start,overlap`, 4 `overlap`, 1 `no_start`).
  - [x] 6.4 Do **not** approve or reject prod items on Kush's behalf. Those are editorial calls: the two open CJI and CEC terms on Wikidata are real data conflicts. Leave the queue to him and list what is in it in the completion notes.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor) of `3f65974`.

- [x] [Review][Patch] Undo of a candidate-matched person create deletes a person who already existed (the proposal is `create` with `entityId` = the picked person). `undoProposal` must refuse it, and the UI must hide Undo for it [backend/src/lib/updater/review.ts:pickCandidate, undoProposal]
- [x] [Review][Patch] A reviewer note can forge the `undo of <id>` marker and block a real undo. Store reviewer notes as `note: <text>` [backend/src/lib/updater/review.ts:approve, reject, rejectRun]
- [x] [Review][Patch] The edit allow-list uses `k in after`, so prototype keys (`constructor`, `toString`) pass. Use an own-key check [backend/src/lib/updater/review.ts:approve]
- [x] [Review][Patch] An edit can change a value's type (number to string, boolean to "true"). Require the same type unless the old value is null, and the UI must not offer numbers as text [review.ts:approve, UpdateReview.tsx]
- [x] [Review][Patch] If `applyProposals` throws after an edit, the edited `after` stays saved with no record. Restore it and reopen the row on any throw [backend/src/lib/updater/review.ts:applyReviewed]
- [x] [Review][Patch] The original values of an edit are not saved in the same guarded update as the edit (Decision 3) [backend/src/lib/updater/review.ts:approve]
- [x] [Review][Patch] A successful approve keeps an older failure reason in `reviewNote`. Always rewrite the note on success [backend/src/lib/updater/review.ts:approve]
- [x] [Review][Patch] `pickCandidate` puts a person id into `entityId` of a proposal for another entity type. Allow it only for `entityType === "person"` [backend/src/lib/updater/review.ts:pickCandidate]
- [x] [Review][Patch] A pick can give one person two QIDs from the same system (two real people merged). Refuse when the picked person already has a different id in that system [backend/src/lib/updater/review.ts:pickCandidate]
- [x] [Review][Patch] A guard-held proposal that fails during approve-all is stuck: it appears only in the run card (no reason, no single actions), and the run and alert stay held. Mark it `apply_failed` so it moves to the review list, also when `applyProposals` throws partway [backend/src/lib/updater/review.ts:approveRun]
- [x] [Review][Patch] A held run whose rows are all handled one by one through the API stays `held`, and its alert never resolves. Settle the run after a single approve or reject [backend/src/lib/updater/review.ts:approve, reject]
- [x] [Review][Patch] `undoProposal` turns non-Prisma-coded errors (PrismaClientValidationError, TypeError) into a 422 that carries the raw message. Map only plain `Error` refusals [backend/src/lib/updater/review.ts:undoProposal]
- [x] [Review][Patch] The undo and run POST routes accept any content type. Require `application/json` (415 otherwise), as the auth routes do, for cross-site request protection [backend/src/routes/admin-updates.ts]
- [x] [Review][Patch] When the last items of a page are handled, the list shows "Nothing waiting for review" with no pager. Clamp the offset [frontend/src/components/admin/UpdateReview.tsx]
- [x] [Review][Patch] Held runs past the first 20 are invisible. Show the total and the count not shown [frontend/src/components/admin/UpdateReview.tsx]
- [x] [Review][Patch] The list is not refetched after a failed action, so a 409 item looks stale (Task 4.6) [frontend/src/components/admin/UpdateReview.tsx]
- [x] [Review][Patch] Held-run rows have no source link (AC 2) [frontend/src/components/admin/UpdateReview.tsx:HeldRunCard]
- [x] [Review][Patch] `admin.test.ts` does not mock the review service it now imports (Task 5.2) [backend/src/routes/__tests__/admin.test.ts]
- [x] [Review][Defer] Two admins editing the same item at once can overwrite each other's edits (no optimistic version check) [backend/src/lib/updater/review.ts:approve] — deferred, single admin today
- [x] [Review][Defer] `updater.held` / `updater.review-stale` use find-then-create with no unique key, so they can duplicate if worker concurrency grows past 1 [backend/src/worker/source-sync.ts, review.ts:raiseReviewAlerts] — deferred, same one-worker shortcut as run.ts
- [x] [Review][Defer] `listProposals` / `listHeldRuns` have no automated test: fakePrisma has no `NOT` or relation filters. They were checked read-only against prod Postgres [backend/src/lib/updater/review.ts] — deferred, needs the real-Postgres test DB (open since 5.1)
- [x] [Review][Defer] The backend route does not type its responses with `shared/src/types/updater.ts` (Task 4.8): the service returns Prisma `Date`s, while the wire types use ISO strings [backend/src/routes/admin-updates.ts] — deferred, would need response schemas

## Dev Notes

### Decisions (defaults applied; Kush can overrule in review)

1. **Placement.**
   - Service: `lib/updater/review.ts`, so routes stay thin and tests run on `fakePrisma`.
   - Routes: a separate plugin `routes/admin-updates.ts` registered under the admin plugin, the same way `admin-queues.ts` is (it inherits the guard).
2. **Held runs.**
   - A guard hold sets every clean proposal of the run to `NEEDS_REVIEW` with `failedChecks: []` (`run.ts` after `guardRun`). Proposals with their own failed checks stay individual.
   - So `view=review` excludes rows where `failedChecks` is empty **and** `run.status = "held"`. Those rows show only inside their held-run card (AC 4).
   - `approveRun`: `applyProposals(ids of that run with NEEDS_REVIEW and failedChecks = [], { status: "APPROVED", reviewedBy })`. It then sets run `status: "applied"`, `finishedAt` unchanged, `heldReason` kept as history.
   - If any id fails, the run stays `held`. Failed ids go back to `NEEDS_REVIEW` (Decision 4), and the response lists `{ applied, failed, skipped }`.
   - `rejectRun`: `updateMany` of the run's NEEDS_REVIEW + `failedChecks = []` rows to `REJECTED`, then run `status: "rejected"`.
   - Add `"rejected"` to `RunStatus` in `types.ts`. The column is a `String`, so no migration is needed.
   - Prisma cannot filter `failedChecks = []` with `equals: []` on all versions. Use `failedChecks: { isEmpty: true }`, which works for Postgres scalar lists. Extend `fakePrisma` for `isEmpty`.
3. **Edit then approve.**
   - The body `after` may only change keys already present in the proposal's `after`, with `string | boolean | null` values.
   - Locked keys (identity and inputs, never editable): `personQid`, `personId`, `positionId`, `statementId`, `invalid`. Anything else returns `ReviewInvalid` → 400.
   - The service writes the merged `after` and records the original under `reviewNote: "edited: <json of the original keys>"` in the same `update` as the status check. The update is guarded `where { id, status: "NEEDS_REVIEW", appliedAt: null }`. It then calls `applyProposals`.
   - The applier keeps the hard invariants (`assertTenureDates`, the person field whitelist), so an edit cannot write a bad row.
   - Do not re-run the rules on approval: approving is the human overriding them (Story 5.1 Decision 9, undo skips rules for the same reason).
4. **A failed approval returns to the queue.**
   - When it cannot apply, `applyProposals` marks the proposal `FAILED` with the error in `reviewNote`. From review this would drop the item silently.
   - After a failed approve, `review.ts` runs `updateMany({ where: { id, status: "FAILED", appliedAt: null }, data: { status: "NEEDS_REVIEW" } })`, keeps `reviewNote` (the reason) and throws `ReviewRejected(reason)`.
   - `skipped` (already handled) → `ReviewConflict`.
5. **Candidate pick.** `personId` must exist (`person.findUnique`) and the proposal must carry a `person` hint. One `$transaction` does the following:
   - If `ExternalId(hint.system, hint.value)` exists and points to another entity, throw `ReviewRejected` (`ExternalId <system>:<value> already maps to person <id>`). Otherwise create it if it is missing.
   - For a **person create** (`exists` / `possible_duplicate`), the source record is that existing person:
     - Do not create a row.
     - Set the proposal to `status: "APPROVED"`, `entityId: personId`, `appliedAt: now`, `reviewedBy`, `reviewNote: "matched to existing person <id>"`.
     - The update is guarded on `NEEDS_REVIEW`.
   - For any other op (an `unmatched` update): set `entityId: personId` (guarded), commit, then go through `approve(id, reviewer)` so the change applies with provenance.
   - The picked person need not be one of the `candidates` (the admin may know better). The audit payload records whether it was.
6. **`refreshSource(source)`** (deferred from 5.4):
   - `prisma.sourceSnapshot.deleteMany({ where: { source } })` after an approve, edit-approve or candidate pick that resolved a **person**.
   - The next scheduled run then re-parses every doc. The existing supersede logic in `run.ts` (`RECHECK`: `overlap`, `person_pending`) then re-checks held tenures that waited on that person.
   - Cost: 9 SPARQL queries at the next 6-hourly run, so the job is not enqueued now.
   - Clearing all snapshots of a source is the simplest correct move. Leave `// shortcut: clears every doc of the source, per-doc keys when a source has hundreds of docs`.
7. **Failed-check labels** (UI only; codes stay as stored):

   | Code | Label |
   |---|---|
   | `no_start` | No start date |
   | `start_future` | Start in the future |
   | `close_without_end` | Close without end date |
   | `end_invalid` | Invalid end date |
   | `end_before_start` | Ends before it starts |
   | `overlap` | Office already has an open holder |
   | `person_pending` | Person not yet approved |
   | `exists` | Person already exists |
   | `possible_duplicate` | Same name as an existing person |
   | `unmatched` | No matching person |
   | `no_hint` | No source id for person |
   | `name_empty` | Empty name |
   | `dob_invalid` | Invalid date of birth |
   | `assets_invalid` | Assets data invalid |
   | `cases_invalid` | Criminal cases data invalid |
   | `after_invalid` | Unreadable source record |
   | `op_not_allowed` | Operation not allowed |

   Unknown codes show raw.

### What exists (read before changing)

- `lib/updater/apply/apply.ts`, `applyProposals(ids, { status, reviewedBy })`:
  - Claims rows by `appliedAt` (concurrency-safe) and applies them in one transaction.
  - Writes provenance, `EntityEvent` and the ExternalId for person hints.
  - Marks failures `FAILED` with `reviewNote` and returns `{ applied, failed, skipped }`.
  - `APPLICABLE` already includes `NEEDS_REVIEW`. Reuse it; do not copy it.
- `lib/updater/apply/undo.ts` `undo(id, reviewedBy)`: complete (refusals, new `UpdateRun`, reverse proposal). Route errors: its throws are plain `Error`s with readable messages. Map them to 422 with that message (admin-only); "not found" becomes 404 via `findUniqueOrThrow`'s Prisma `P2025` code.
- `lib/updater/run.ts`:
  - The guard hold flips the clean rows to `NEEDS_REVIEW` (Decision 2).
  - Dedupe skips a re-proposal identical to an open one, so a rejected item is re-proposed on the next changed doc. That is expected: rejection is not sticky, see Out of scope.
- `lib/audit/service.ts` `auditEvent(input)`: never throws. `routes/moderation.ts` shows the call shape.
- `worker/source-sync.ts`: has the `updater.zero-items` one-open-alert lookup (`context: { path: ["adapterId"], equals }`). Copy that pattern for `updater.held`.
- `routes/admin.ts`:
  - The ADMIN hook sits on the whole plugin; `admin-queues.ts` shows how a child plugin is registered.
  - `routes/__tests__/admin.test.ts` mocks every module `admin.ts` imports. Add a mock for the new routes' imports, or the test hits the real DB.
- `frontend/src/middleware.ts` gates `/admin/*` pages (ADMIN). `/admin/updates` is covered with no change.
- Prod queue today (2026-12-16): 18 `NEEDS_REVIEW` tenure creates from `wikidata-offices` and no held runs. Two `UpdateRun` rows, both `applied`.

### Guardrails

- All writes to domain tables go through `applyProposals` (or the ExternalId write in a candidate pick). No direct `tenure`/`person` writes in `review.ts`.
- Every status change is guarded by its expected current status (`updateMany ... where status`), so two admins cannot double-apply.
- No AI in this story. `aiGenerated` is only displayed; nothing sets it yet (5.7).
- Neutral UI copy: describe what the data says, with no judgement words.
- Do not show `reviewNote` text from `FAILED` rows to non-admins. All of this is admin-only anyway.

### Deferred items this story owns (from `deferred-work.md`)

- 5.2: held runs raise no alert → Task 3.2.
- 5.4: a held `person_pending` tenure is re-checked only when its doc changes → Decision 6.
- 5.1: an ExternalId pointing at a deleted Person fails every run → the candidate pick (Decision 5) lets the admin re-pick; the ExternalId conflict check must allow re-pointing when the mapped person no longer exists. Make that one exception explicit and test it.

### Out of scope (record in `deferred-work.md` at review)

- Sticky rejection and undo tombstones: a rejected or undone change is re-proposed on the next changed doc (5.4 deferral). This needs a tombstone table and is not in the 5.3 ACs.
- A review-only proposal type for deleted or deprecated Wikidata statements (5.4 deferral).
- Start corrections overwriting human edits (5.4 deferral). Edits in review go through the same `after`, so the next source run may re-propose the source value. Note it; no human-edit lock yet.
- Alert delivery beyond the dashboard (architecture: deferred post-MVP).

### Testing standards

- Vitest per workspace, tests in `__tests__/` beside the code, no live network.
- Route tests use `testApp()` + `sessionCookie(role)` from `routes/__tests__/helpers.ts` and `app.inject`.
- Service tests use `fakePrisma` (the real-Postgres applier test stays deferred, as in 5.1/5.4).
- Previous run: `npm test -w backend` 643 passed, 8 skipped. Nothing may regress.

### Previous story intelligence (5.4)

- Review findings across 5.1/5.2/5.4 clustered on these, so test them:
  - transaction boundaries
  - duplicate creates
  - stale state after crashes
  - alerts that repeat or vanish
- The `sync-queue` import must stay lazy and cached (vitest opened Redis through three concurrent imports in 5.4).
- `undo` compares only the keys the applier loads (`inputKeys`); a tenure create is undoable since `1be8d1b`.
- The HEAD commit subject of every push ends with `[skip ci]` (Direct deploy mode).

### Project Structure Notes

- New files:
  - `backend/src/lib/updater/review.ts`
  - `backend/src/lib/updater/__tests__/review.test.ts`
  - `backend/src/routes/admin-updates.ts`
  - `backend/src/routes/__tests__/admin-updates.test.ts`
  - `shared/src/types/updater.ts`
  - `frontend/src/app/admin/updates/page.tsx`
  - `frontend/src/components/admin/UpdateReview.tsx`
- Changed files:
  - `backend/src/routes/admin.ts` (register)
  - `backend/src/lib/updater/types.ts` (`rejected`)
  - `backend/src/worker/source-sync.ts` (held alert, review alerts)
  - `backend/src/lib/updater/__tests__/fake-prisma.ts` (`isEmpty`, `lt` if needed)
  - `frontend/src/app/admin/page.tsx` (card)
  - `docs/etl-pipelines.md` (a "Review queue" section: actions, alerts, `refreshSource`)
- Admin components use default exports (`ModerationQueue`, `AuditLog`); this is a local variance from the named-export rule, so match the siblings.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.3, FR-11]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 8]
- [Source: docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md §3.3, §5, §6]
- [Source: _bmad-output/implementation-artifacts/5-1-updater-core-pipeline-data-model.md (Decisions 6, 7, 9)]
- [Source: _bmad-output/implementation-artifacts/5-4-office-holders-feed-with-historical-backfill.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md (5.1, 5.2, 5.4)]
- [Source: backend/src/lib/updater/{run,apply/apply,apply/undo,types}.ts, backend/src/worker/source-sync.ts, backend/src/routes/{admin,admin-queues,moderation}.ts, backend/src/lib/audit/service.ts]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- fakePrisma: created `alertEvent` rows had no `resolvedAt`, so `resolvedAt: null` lookups missed them; added defaults. Filters `isEmpty`, `lt` and JSON `path`/`equals` were added to the fake.
- The real Prisma queries the fake cannot run (`NOT` with a `run` relation filter, `failedChecks: { isEmpty }`, `distinct`, `groupBy` with `orderBy`) were run read-only against the prod DB through `tsx`: review 18 (all `wikidata-offices` tenure creates), applied 299, held runs 0.

### Completion Notes List

- Service `lib/updater/review.ts` (errors in `review-errors.ts`, so route tests can mock the service) and routes `routes/admin-updates.ts` under the admin plugin. Every action is audited (`updates.*`), success or failure; 404/409/422/400 mapped, other errors stay the 500 envelope.
- Decisions 1-7 implemented as written. Extras:
  - Approving a held run applies person creates first, so tenures of the same run resolve their holder.
  - A failed edit-then-approve puts the original `after` back.
  - `undoProposal` maps Prisma `P2025` to 404, keeps other Prisma errors as 500, and turns undo's refusals into 422.
- Worker:
  - `processSourceSync` raises `updater.held` (one open per adapter) and runs `raiseReviewAlerts` after every job (in `finally`, errors logged only).
  - `raiseReviewAlerts` is injectable through `SourceSyncDeps`.
- UI:
  - `/admin/updates` has Review and Applied tabs, source and type filters, 50 per page, held-run cards with confirm dialogs, inline edit and candidate buttons, and inline errors.
  - There is a card on `/admin`.
- Tests: `npm test -w backend` 695 passed, 8 skipped (was 643). Backend and frontend typechecks are clean, and `check:boundaries` is ok.
- Deploy 2026-12-16:
  - Dump `~/backups/loktantra/pre-5.3-20261216-1714.dump`; schema unchanged.
  - Backend and worker rebuilt at `3f65974`. The worker registered the schedules.
  - `/api/admin/updates` answers 401 without a session, both direct and through Vercel.
  - The Vercel deployment of `3f65974` succeeded.
- Not checked: the page rendered with an admin session (no admin cookie available here); Kush to open `/admin/updates`.
- Prod queue left untouched for Kush (Task 6.4): 13 `no_start,overlap`, 4 `overlap`, 1 `no_start`, all `wikidata-offices` tenure creates, mostly two open CJI/CEC terms and Cabinet Secretary/CAG statements without a start date.

### File List

- backend/src/lib/updater/review.ts (new)
- backend/src/lib/updater/review-errors.ts (new)
- backend/src/lib/updater/__tests__/review.test.ts (new)
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/types.ts
- backend/src/routes/admin-updates.ts (new)
- backend/src/routes/__tests__/admin-updates.test.ts (new)
- backend/src/routes/admin.ts
- backend/src/worker/source-sync.ts
- backend/src/worker/__tests__/source-sync.test.ts
- shared/src/types/updater.ts (new)
- frontend/src/app/admin/updates/page.tsx (new)
- frontend/src/components/admin/UpdateReview.tsx (new)
- frontend/src/app/admin/page.tsx
- docs/etl-pipelines.md

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev. Ultimate context engine analysis completed - comprehensive developer guide created.
- 2026-12-16: Implemented and deployed (`3f65974`). Status → review.
- 2026-12-16: Code review (3 layers): 18 patches applied, 4 deferred, 7 dismissed. `npm test -w backend` 704 passed, 8 skipped. Status → done.
