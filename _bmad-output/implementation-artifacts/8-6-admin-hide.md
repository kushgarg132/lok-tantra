---
baseline_commit: 7738b966ce10d68e9ada0c2409bf2ef913368fde
---

# Story 8.6: Admin Hide

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Part II (Story 8.6), architecture.md Part II (D14, D27, P3, P5), CV-PRD CV-FR-20 / CV-FR-21, the "From Story 8.5 review" section of deferred-work.md, and a read of backend/src/lib/data/suppression.ts, routes/admin.ts, routes/admin-updates.ts (+ its test), lib/audit/service.ts, lib/updater/apply/apply.ts (EntityEvent write), lib/search/{retriever,indices}.ts, frontend/src/lib/api/server.ts, the Fact pages and the admin screens on 2026-12-16. Depends on 8.5 (Suppression table and readers, done). Independent of 8.7. -->

## Story

As Kush,
I want to hide any Fact everywhere in one action,
so that I can act on a notice at once.

## Acceptance Criteria

1. ADMIN `POST /api/admin/suppressions` creates a Suppression and `DELETE /api/admin/suppressions/:id` removes it (deleting is the undo); `GET /api/admin/suppressions` lists them, paginated. Zod on params, query and body; 401 without a session, 403 for non-ADMIN (`requireRole("ADMIN")` through `adminRoutes`); error envelope `{ error }`.
2. The create body names the Fact by reference `Entity.field#id` (P5; field `*` hides the whole row) plus `reason` (required) and `noticeRef` (optional). `Entity` must be in `FACT_ENTITIES` and `field` must be `*` or a real scalar field of that Prisma model (read from `Prisma.dmmf`); anything else is 400. A duplicate (same entity, id, field) is 409. `createdBy` is the session user, never taken from the body.
3. Each create and each delete writes one `auditEvent` (action `suppression.create` / `suppression.delete`, resource `Suppression`, resourceId = the Suppression id, payload with the Fact reference, reason and noticeRef; failures are audited too) and one `EntityEvent` (entityType/entityId of the hidden Fact, eventType `suppression.created` / `suppression.deleted`, source `admin`, payload with field, reason, noticeRef, suppressionId). The Suppression write and its `EntityEvent` are one transaction.
4. A hide applies at once in the API: after `POST`, a reader from `lib/data` no longer returns the Fact (the 8.5 contract test already proves this for any Suppression row); after `DELETE` it returns again. A new `app.inject` test creates a Suppression through the admin route and then reads a public route with the hidden id (404 or absent), then deletes it and reads it again.
5. Cached pages: hide shows on Next pages within 10 minutes (CV-FR-20). Every `apiGet`/`apiGetOr` call that reads Fact data uses `revalidate` of at most 600 s (decision in Dev Notes, "Cached pages"); a frontend test fails when a Fact view page sets a longer value.
6. Search index: hiding a Fact (whole or field) drops its search document when the Elasticsearch client is configured; with ES off (the VM today) the hide succeeds without error. Unhide needs no ES call (next reindex restores the document, built from the readers).
7. Minimal admin screen `/admin/suppressions`, linked from the admin dashboard: a table of Suppressions (reference, reason, notice, who, when, Unhide button) and a form with one Fact reference input, reason and notice reference. Server errors (400/409) are shown as text; a created or removed row appears without a reload.
8. The 8.5 contract test (`suppression.contract.test.ts`) stays green; the new writer module is classified `NOT_FACT` with a reason.

## Tasks / Subtasks

- [x] Task 1: Fact reference and validation (AC: 2)
  - [x] 1.1 New `backend/src/lib/data/suppression-admin.ts` with `parseFactRef(ref): { entityType: FactEntity; field: string; entityId: string }` (regex `^([A-Za-z]+)\.([A-Za-z0-9_*]+)#(.+)$`, id max 64 chars, no whitespace) and `assertHideable(entityType, field)` that checks `FACT_ENTITIES` and the model's scalar field names from `Prisma.dmmf.datamodel.models` (kind `scalar` or `enum`; relation fields refused with a message naming the FK to use). Throws a typed `SuppressionInvalid` (message becomes the 400 `reason`).
  - [x] 1.2 Unit test `lib/data/__tests__/suppression-admin.test.ts`: good refs (`Person.photoUrl#c1`, `Tenure.*#t1`), unknown entity (`Constitution.*#x`), editorial model, unknown field, relation field, missing `#id`, junk characters, over-long id.
- [x] Task 2: Writer functions (AC: 2, 3, 4)
  - [x] 2.1 In the same module: `createSuppression({ ref, reason, noticeRef, userId })` runs `prisma.$transaction`: `suppression.create` then `entityEvent.create` (pattern: `lib/updater/apply/apply.ts`, `tx.entityEvent.create`). Maps Prisma `P2002` to `SuppressionConflict`. Returns the row plus `entityFound` (a `findUnique` by id on the model delegate named from the entity, in camelCase; `false` is returned, not refused, see Open Question 2).
  - [x] 2.2 `deleteSuppression(id, userId)`: read the row (`SuppressionNotFound` if missing), `$transaction` of `suppression.delete` and `entityEvent.create`; returns the deleted row.
  - [x] 2.3 `listSuppressions({ entityType?, limit, offset })` returns `{ data, total, limit, offset }` ordered by `createdAt desc` (list shape as `listProposals` in `lib/updater/review.ts`).
  - [x] 2.4 After a create, call `dropSearchDocs(entityType, entityId)` (Task 5), after the transaction and outside it; a failure there is logged, never fails the hide.
- [x] Task 3: Admin routes (AC: 1, 2, 3)
  - [x] 3.1 New `backend/src/routes/admin-suppressions.ts` (`FastifyPluginAsyncZod`), registered in `routes/admin.ts` next to `adminUpdatesRoutes` with prefix `/suppressions` (see how `/updates` is registered there; the parent `requireRole("ADMIN")` hook covers it).
  - [x] 3.2 `GET /` (querystring: `entityType` optional enum of `FACT_ENTITIES`, `limit` 1..100 default 50, `offset`), `POST /` (body: `ref` string max 200, `reason` string 1..500, `noticeRef` string max 200 optional), `DELETE /:id` (params id 1..64).
  - [x] 3.3 Same JSON content-type hook for POST as `admin-updates.ts` (415; a cross-site form cannot send JSON) and the same `act(...)` wrapper idea: run the action, `auditEvent` on success and on failure, map `SuppressionInvalid` 400, `SuppressionConflict` 409, `SuppressionNotFound` 404, anything else 500 through the central handler. Lift `act`/`outcome` into a shared helper only if the copy would exceed ~25 lines; otherwise copy the 10 lines (two callers do not justify an abstraction).
  - [x] 3.4 `userId` and `ipAddress` for `auditEvent` come from `req.user!.id` and `req.ip`.
- [x] Task 4: Route tests (AC: 1-4)
  - [x] 4.1 `backend/src/routes/__tests__/admin-suppressions.test.ts`, modelled on `admin-updates.test.ts` (`testApp`, `sessionCookie("ADMIN" | "MODERATOR")`, `vi.mock("@/lib/audit/service")`): guard table (401 without cookie, 403 MODERATOR, no writer called), 415 for a non-JSON POST, validation (bad ref, editorial entity, unknown field, missing reason, reason 501 chars), 409 duplicate, 404 delete, success paths assert `auditEvent` calls (success and failure) and the `EntityEvent` write.
  - [x] 4.2 End-to-end hide test (AC 4): a stateful fake Prisma (the `suppression`, `entityEvent` and one Fact model; pattern of the fake in `lib/data/__tests__/suppression.contract.test.ts`) so that `POST` then `GET /api/timeline` (or `/api/parties`) drops the row and `DELETE` brings it back.
- [x] Task 5: Search index drop (AC: 6)
  - [x] 5.1 `dropSearchDocs(entityType, entityId)` in `backend/src/lib/search/` (new small file `drop.ts`): `getESClient()` returns null when ES is off, then return. Otherwise `client.delete({ index, id, ignore_unavailable })` ignoring 404, for the entity types the indexers cover. Reuse the retriever's `HIT_ENTITY` mapping (doc-id prefix to `FactEntity`, `person-<id>` etc.) rather than a second table; export it if it is not exported. `Tenure`, `Position` and other entities that are indexed only as part of another doc (Person roles) drop nothing: they are covered by the hit filter plus the indexers' reader-based filtering at the next reindex (accepted, Open Question 4).
  - [x] 5.2 Test with a fake client (as `search` tests do): null client = no throw; hit = `delete` called with the right index and id; 404 ignored.
- [x] Task 6: Cached pages (AC: 5)
  - [x] 6.1 Lower `revalidate` to 600 on the Fact-bearing views: `frontend/src/app/{representatives,parties,elections}/page.tsx` (3600 now), `{timeline,bureaucracy,judiciary}/page.tsx` and `constitution/page.tsx` (86400 now; the constitution page also lists LandmarkCases, a Fact entity). Leave `learn`, `citizen-action` (editorial, 86400) and `a/[slug]` (AnswerCard, not a Fact) as they are.
  - [x] 6.2 Add a named constant in `frontend/src/lib/api/server.ts`, `export const FACT_REVALIDATE = 600;` with a comment pointing at CV-FR-20 and 8.6, and use it in the pages above (one source for the number). Do not add a clamp inside `apiGet`: pages that are not Fact pages must stay free to cache longer.
  - [x] 6.3 Frontend test (`frontend/src/lib/api/__tests__/` or beside the pages; vitest) that reads the six page sources and asserts none contains a numeric `revalidate:` over 600 on a `/api/views/` path, so a later page cannot regress it. A cheap source grep is enough; no render needed.
  - [x] 6.4 Update D27 in `_bmad-output/planning-artifacts/architecture.md` is out of scope for this story file; note the decision in Completion Notes and `docs/` (see Task 8).
- [x] Task 7: Admin screen (AC: 7)
  - [x] 7.1 `frontend/src/app/admin/suppressions/page.tsx` (server component, metadata title, same layout as `admin/updates/page.tsx`) rendering `SuppressionAdmin`.
  - [x] 7.2 `frontend/src/components/admin/SuppressionAdmin.tsx` (`"use client"`, `apiFetch` from `@/lib/api/client`, error text helper as in `UpdateReview.tsx`): list from `GET /api/admin/suppressions?limit=50&offset=`, form (ref, reason, noticeRef; a hint line with the format `Person.photoUrl#<id>` and `Person.*#<id>`), `POST` then reload the list, Unhide button with a confirm, `DELETE` then reload. Types in `frontend/src/types/suppression.ts`.
  - [x] 7.3 Add a card to `CARDS` in `frontend/src/app/admin/page.tsx` ("Hidden facts").
  - [x] 7.4 Component test (vitest + testing-library, as the other admin components are tested if any; otherwise a render test with a mocked `apiFetch`): list renders, a 409 shows its message, create refreshes the list, Unhide calls DELETE with the id.
- [x] Task 8: Docs and DoD
  - [x] 8.1 `docs/api-reference.md`: the three endpoints; `CLAUDE.md` "Architecture Notes": one line that hiding goes through `/api/admin/suppressions` and Fact pages revalidate at most every 600 s (`FACT_REVALIDATE`).
  - [x] 8.2 `deferred-work.md`: mark the 8.6 items from the 8.5 review done (a "Resolved in 8.6" line); keep the not-done ones (probing through a hidden field, per-request memo, transitive Institution hide).
  - [x] 8.3 `classify` the new `lib/data/suppression-admin.ts` exports as `NOT_FACT` ("writer / admin API, returns Suppression rows, no Fact") in `suppression.contract.test.ts`.
  - [x] 8.4 lint, typecheck and tests green in both workspaces; frontend `npm run build`; `check:boundaries`. No migration in this story (the table exists).

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 0 decision-needed, 11 patch, 4 defer, 10 dismissed.

- [x] [Review][Patch] DELETE audit row has an empty payload (AC 3): audit success payload from the returned row (`ref`, `field`, `reason`, `noticeRef`) for create and delete [backend/src/routes/admin-suppressions.ts:66]
- [x] [Review][Patch] Hiding a foreign key (`Person.partyId`, as the 400 message suggests) leaves the nested relation object (`party`) visible in readers and the search doc: a hidden `<x>Id` also hides `<x>` [backend/src/lib/data/suppression.ts:36]
- [x] [Review][Patch] Equivalent hides both accepted (`Person.name#c1` and `Person.*#c1`), so Unhide of one leaves the row hidden: store whole-row fields as `*` (409 on the second) [backend/src/lib/data/suppression-admin.ts:52]
- [x] [Review][Patch] Search drop has no timeout: a hung ES stalls the POST after the commit (retry then gets 409) [backend/src/lib/search/drop.ts:18]
- [x] [Review][Patch] `entityFound` lookup error reported as false ("no row exists yet"): return null when unknown, warn only on false [backend/src/lib/data/suppression-admin.ts:68]
- [x] [Review][Patch] Revalidate guard only sees pages with a literal `/api/views/`, reads `revalidate: 60 * 60` as 60, ignores `export const revalidate`: scan every page/opengraph file that calls `apiGet`/`apiGetOr`, list non-Fact pages by name with a reason [frontend/src/lib/api/__tests__/fact-revalidate.test.ts:14]
- [x] [Review][Patch] Stale cache comments ("cached for a day", "at most every hour") next to `FACT_REVALIDATE` [frontend/src/app/{bureaucracy,parties,representatives,timeline}/page.tsx]
- [x] [Review][Patch] Screen hint and API doc list the whole-row and twin rules incompletely (`id`, Tenure `personId`/`positionId`, `photoUrl` also hides `thumbnailUrl`; doc says "dates or ends") [frontend/src/components/admin/SuppressionAdmin.tsx:101]
- [x] [Review][Patch] Screen: an unhide 404 leaves a stale row (reload on error); pager vanishes on a later page when total drops; one `busy` slot lets a second action re-enable buttons early (disable all while busy); times shown in UTC without a label [frontend/src/components/admin/SuppressionAdmin.tsx:85]
- [x] [Review][Patch] Reference id accepts any non-space (`#`, quotes, `%`): restrict to `[\w.:-]{1,64}`; `ref` not trimmed in the route, so the audit ref can differ from the stored one [backend/src/lib/data/suppression-admin.ts:21]
- [x] [Review][Patch] Hide-flow test fake reads `where.AND[1].id.notIn`; a shape change could pass it vacuously: assert the hidden row really is filtered by the fake (non-empty notIn) [backend/src/routes/__tests__/admin-hide-flow.test.ts:20]
- [x] [Review][Defer] Stored Ask answer cards (`/a/[slug]`, 3600 s, `GET /answers/:slug` has no suppression step) can still quote a Fact hidden later — deferred: AnswerCards are out of 8.6 scope, Story 12.7 (fresh answer cards)
- [x] [Review][Defer] A Fact copied into another entity's search document (party name, institution name or current role inside a person doc) stays searchable until a reindex; nothing schedules a reindex after a hide — deferred: ES is off on the VM (D15 moves search to Postgres)
- [x] [Review][Defer] A failed search drop after a field hide is logged, not retried; field-hidden docs pass the whole-row hit filter — deferred: ES off on the VM
- [x] [Review][Defer] Requests refused by Zod or the 415 hook are not audited — deferred: same as admin-updates.ts, the model the story names

## Dev Notes

### What exists (8.5)

- `Suppression` (`backend/prisma/schema.prisma`): `entityType` (Prisma model name), `entityId`, `field` (`*` or a field), `reason`, `noticeRef?`, `createdBy`, `createdAt`; `@@unique([entityType, entityId, field])`; no FK on `entityId`.
- `backend/src/lib/data/suppression.ts`: `FACT_ENTITIES`, `loadSuppressions` (one query, no cache), `withSuppression`, `withNested`, `notHidden`. The reader side already hides at once, so this story is the writer plus the two things 8.5 deferred to it: the page cache and the search index. Rules the writer must not break: some fields hide the whole row (`id`, `name`, `title`, a Tenure's `startDate`/`endDate`/`personId`/`positionId`) and `photoUrl` also hides `thumbnailUrl` (`WHOLE_ROW_ANY`, `WHOLE_ROW_FIELDS`, `TWINS`). The admin screen should say so in a hint ("hiding name, title or a Tenure's dates hides the whole row"); do not duplicate that logic in the writer.
- Admin API pattern: `routes/admin.ts` is registered with prefix `/api/admin` and adds `requireRole("ADMIN")` as an `onRequest` hook; sub-plugins register under it (`adminUpdatesRoutes` at `/updates`, `adminQueuesRoutes`). `admin-updates.ts` is the model: Zod schemas inline, `FastifyPluginAsyncZod`, JSON content-type hook for POST (415), `act()` wrapping the action with `auditEvent` for success and failure, and typed errors mapped to 400/404/409/422. `auditEvent(input)` (`lib/audit/service.ts`) writes `AuditLog` and swallows its own errors.
- `EntityEvent` (`entityType`, `entityId`, `eventType`, `payload Json`, `source`, `timestamp`) is written in a transaction in `lib/updater/apply/apply.ts` as `tx.entityEvent.create`. Use the same shape; `eventType` namespace `suppression.*`, `source: "admin"`.
- Repo `CLAUDE.md` route rules: Zod on every input, `{ error }` envelope, paginated lists (limit capped at 100), tests with `app.inject`, no `prisma.<factModel>` in `routes/` (the 8.5 scan). The `entityFound` lookup in 2.1 touches a Fact model, so it lives in `lib/data/suppression-admin.ts`, not in the route; the contract test's route scan and its export classification both apply.

### Fact reference and field validation (deferred from 8.5)

Reference `Entity.field#id`, e.g. `Person.photoUrl#clx123`, `Tenure.*#clx456`. Validation order: shape (regex) then entity in `FACT_ENTITIES` then field is `*` or in the model's scalar fields from `Prisma.dmmf.datamodel.models.find((m) => m.name === entity).fields.filter((f) => f.kind !== "object")`. `Prisma.dmmf` is exported by `@prisma/client` (5.15) and needs no DB. A relation field is refused (hide the relation's own entity, or its FK scalar). The `POST` response echoes the stored row and `entityFound`.

The list endpoint's `entityType` filter reuses `z.enum(FACT_ENTITIES)`.

### Audit and EntityEvent (AC 3)

Two different records on purpose: `AuditLog` says who did what through the admin API (including failed attempts, with `reason`); `EntityEvent` is the Fact's own history (what happened to this Fact), written only for successful changes and inside the same transaction as the Suppression row so the two never disagree. `payload` for both carries `{ ref, field, reason, noticeRef }`; never put the Fact's content in either (a hidden Fact must not leak through the log of its own hiding).

### Cached pages (deferred from 8.5): decision

Facts: Next pages are `force-dynamic` but read through `apiGet`/`apiGetOr`, which wrap the backend call in `unstable_cache` with `revalidate` of 3600 (representatives, parties, elections) or 86400 (timeline, bureaucracy, judiciary, constitution). CV-FR-20 needs a hidden Fact gone from cached pages within 10 minutes.

Options:
- A. On-demand revalidation: the backend calls a secret-protected Next route handler (`revalidateTag("api:/api/views/...")`; `apiGet` already tags each entry `api:${path}`) after a hide or unhide.
- B. Cap `revalidate` at 600 on Fact views.

Chosen: B. Reasons: D27 already sets 600 s for Person, Office and Jurisdiction and says "no on-demand revalidation" (on-demand is listed as post-MVP), so B matches the architecture; A adds a shared secret in two environments (Vercel and the VM), a public Next endpoint that must be rate-limited and tested, a failure mode (backend cannot reach Vercel, hide silently stale) and a list of tags that must be kept in step with the views; B is five constants and a test. Cost: each Fact view path is fetched from the backend at most once per 10 minutes per Vercel region instead of once per hour or day, which is trivial load. Ceiling: 10 minutes is the worst case, exactly CV-FR-20's bound, with no margin for the Vercel data cache's own staleness; if a notice ever needs "now", add A then (the `api:<path>` tags are already in place). Also check that no other layer caches Fact responses longer: backend routes set no `Cache-Control` (only `health` does, `no-store`); grep `routes/` and `lib/` for Redis caches of Fact responses (8.5 already moved `/media/entity` ahead of its Redis cache) and report any found.

### Search index (deferred from 8.5)

ES is not configured on the VM (D15 drops it for Postgres search later), so this is a small, best-effort step: `getESClient()` returns null there. When ES is on, a hide deletes the document by id (`person-<id>` etc., the same ids `retriever.ts` filters on through `HIT_ENTITY`). Dropping instead of reindexing is simpler and safe: the doc is rebuilt by the indexers (which read through `lib/data` readers, so they already apply the Suppression) at the next reindex, which is also how an unhide restores it. The retriever's hit filter (8.5) already hides results before any of this; the drop only removes stale text/snippets from the index. Field-level hides drop the whole doc (conservative: ES cannot null a field inside already-analysed text).

### Project Structure Notes

- New: `backend/src/lib/data/suppression-admin.ts` (+ test), `backend/src/routes/admin-suppressions.ts` (+ test), `backend/src/lib/search/drop.ts` (+ test), `frontend/src/app/admin/suppressions/page.tsx`, `frontend/src/components/admin/SuppressionAdmin.tsx`, `frontend/src/types/suppression.ts`.
- Edit: `backend/src/routes/admin.ts` (register), `backend/src/lib/data/__tests__/suppression.contract.test.ts` (classify), `backend/src/lib/search/retriever.ts` (export `HIT_ENTITY` if private), `frontend/src/lib/api/server.ts`, the six Fact `page.tsx` files, `frontend/src/app/admin/page.tsx`, `CLAUDE.md`, `docs/api-reference.md`, `deferred-work.md`.
- Writer in `lib/data/` follows 8.4's precedent (`closeJurisdiction` lives in `lib/data/jurisdiction.ts` as a classified non-reader).
- No migration. No change to `withSuppression` semantics.
- Sprint status (`sprint-status.yaml`) is moved by the dev workflow, not by this file.

### Testing standards

- Backend: vitest, `app.inject` against `testApp()`, `sessionCookie(role)`; mock `@/lib/audit/service`; DB-touching writer functions tested with the fake-Prisma style already used in `lib/data/__tests__`. Guard cases are exhaustive over the three endpoints. At least one test per AC.
- Frontend: vitest; run `npm run build` as well (vitest does not type-check fully).

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.6, #Story 13.4 (Fact reference format `Entity.field#id`, P5)]
- [Source: _bmad-output/planning-artifacts/architecture.md#D14, #D27, #P3, #P5]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md#CV-FR-20, #CV-FR-21]
- [Source: _bmad-output/implementation-artifacts/8-5-suppression-in-the-data-layer.md (Review Findings, Completion Notes)]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md#From Story 8.5 review]
- [Source: backend/src/lib/data/suppression.ts, routes/admin.ts, routes/admin-updates.ts, routes/__tests__/admin-updates.test.ts, lib/audit/service.ts, lib/updater/apply/apply.ts, lib/search/retriever.ts, lib/search/indices.ts]
- [Source: frontend/src/lib/api/server.ts, frontend/src/app/admin/*, frontend/src/components/admin/UpdateReview.tsx]

## Open Questions

1. Unhide vs delete: the epic says deleting is the undo. Proposed default: hard delete the row (the AuditLog and `EntityEvent` keep the history), no soft-delete flag.
2. Hide an id that does not exist (typo)? 8.5 allows a Suppression to predate its row. Proposed default: accept it and return `entityFound: false`, shown as a warning in the admin screen ("no such row yet; it will apply if it appears").
3. Cache decision B (cap `revalidate` at 600) instead of on-demand revalidation, against D27 text. Proposed default: B, as justified above; revisit with A only if 10 minutes becomes too slow.
4. Search drop covers only entities with their own documents (Person, Institution, election docs, constitution cases); Tenure/Position hides rely on the hit filter and the next reindex. Proposed default: accept, since ES is off on the VM.
5. Should a hide also be possible from the Review Queue / Error Report (13.5)? Proposed default: out of scope; 13.5 calls the same writer (`createSuppression`), which is why it is a plain function, not route-only code.
6. Admin screen scope: no search or picker for the id, the reference is typed or pasted. Proposed default: as the epic says, minimal; a picker waits for the profile pages (Epic 9), which can show a "Hide" link prefilling the form (`/admin/suppressions?ref=...`, optional prefill read from the query string if cheap).
7. Bulk or expiry (a hide "pending review" for N days)? Proposed default: none; reviewing is manual and the list screen is the reminder.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), 2026-12-16

### Debug Log References

- Frontend `tsc` refused iterating `String.matchAll` (TS2802, target below es2015): wrapped in `Array.from`.
- Guard test proven: setting `parties/page.tsx` back to `revalidate: 3600` fails it ("revalidate: 3600").

### Completion Notes List

- Open Questions: all seven proposed defaults taken (hard delete is the undo; unknown id accepted with `entityFound: false`; cache decision B; search drop only for entities with their own document; no Review Queue hook, no picker beyond an optional `?ref=` prefill, no bulk or expiry).
- Writer `lib/data/suppression-admin.ts`: `parseFactRef`/`assertHideable` (P5 reference, `FACT_ENTITIES`, scalar fields from `Prisma.dmmf`; a relation field names its FK), `createSuppression` (Suppression + EntityEvent in one `$transaction`, P2002 to 409, `entityFound`, search drop after commit, failure logged only), `deleteSuppression` (`deleteMany` in the transaction so a concurrent delete is a 404, not a 500), `listSuppressions`. EntityEvent and AuditLog payloads carry the reference, reason and notice, never Fact content (asserted in the flow test). Classified `NOT_FACT` in the 8.5 contract test.
- Routes `routes/admin-suppressions.ts` under `adminRoutes` (`/api/admin/suppressions`): own `act()` copy (the audit `resourceId` is the Suppression id, known only after a create), 415 for non-JSON POST, `createdBy` from the session only.
- Search: `lib/search/drop.ts` deletes by id across `ALL_INDICES` with `deleteByQuery` (`HIT_ENTITY` exported from the retriever), instead of `client.delete({ index, id })`: the id prefix is the shared contract, the index is the indexer's business, and a missing doc or index is not an error. ES is off on the VM, so this is a no-op there.
- Cache decision B: `FACT_REVALIDATE = 600` in `frontend/src/lib/api/server.ts`, used by representatives, parties, elections, timeline, bureaucracy, judiciary, constitution. The guard test covers every page reading `/api/views/` except the editorial `learn` and `citizen-action`, so a new view page is covered by default. Other caches checked: backend routes set no `Cache-Control` except `health` (`no-store`); the only Redis cache of entity data is media variants, behind the 8.5 check. Not covered: stored AnswerCards (`/a/[slug]`, 3600 s) may quote a Fact hidden after the answer was saved; they are not Fact readers (story scope) and are left for 12.7 (fresh answer cards).
- Screen `/admin/suppressions` + dashboard card "Hidden facts". The frontend has no jsdom/testing-library (adding one is a new dependency), so the API calls and texts live in `components/admin/suppression-model.ts` and are tested with a stubbed `fetch`; the table is tested with `renderToStaticMarkup`. Interactive create/unhide refresh is not exercised in a DOM.
- Wire types in `shared/src/types/suppression.ts` (`@/types/*` maps to `shared/src/types`), not `frontend/src/types/`.
- D27 text in architecture.md not edited (6.4 says out of scope); decision recorded here, in `docs/api-reference.md` and `CLAUDE.md`.
- Checks: backend typecheck, 934 tests pass (16 skipped); frontend typecheck, 189 tests, lint, `check:boundaries`, `next build` pass. No migration.

### File List

- new: `backend/src/lib/data/suppression-admin.ts`, `backend/src/lib/data/__tests__/suppression-admin.test.ts`, `backend/src/routes/admin-suppressions.ts`, `backend/src/routes/__tests__/admin-suppressions.test.ts`, `backend/src/routes/__tests__/admin-hide-flow.test.ts`, `backend/src/lib/search/drop.ts`, `backend/src/lib/search/__tests__/drop.test.ts`, `shared/src/types/suppression.ts`, `frontend/src/components/admin/SuppressionAdmin.tsx`, `frontend/src/components/admin/suppression-model.ts`, `frontend/src/components/admin/__tests__/suppression-admin.test.tsx`, `frontend/src/app/admin/suppressions/page.tsx`, `frontend/src/lib/api/__tests__/fact-revalidate.test.ts`
- changed: `backend/src/routes/admin.ts`, `backend/src/lib/search/retriever.ts` (export `HIT_ENTITY`), `backend/src/lib/data/__tests__/suppression.contract.test.ts`, `frontend/src/lib/api/server.ts`, `frontend/src/app/{representatives,parties,elections,timeline,bureaucracy,judiciary,constitution}/page.tsx`, `frontend/src/app/admin/page.tsx`, `docs/api-reference.md`, `CLAUDE.md`, `_bmad-output/implementation-artifacts/deferred-work.md`

### Change Log

- 2026-12-16: Admin Hide implemented (writer, admin API, search drop, 600 s Fact page cache, admin screen, docs).
- 2026-12-16: Code review: 11 patches applied (delete audit payload, FK hide hides its relation, whole-row hides stored as `*`, ES drop timeout, entityFound null, broader revalidate guard, screen fixes, id charset); 4 deferred.
