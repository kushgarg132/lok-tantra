---
baseline_commit: 1737d72
---

# Story 5.1: Updater Core Pipeline & Data Model

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Epic 5 (Story 5.1, AR-11, AR-12, NFR-7), architecture.md Decision 8, §5.4 (Neo4j sync contract), §6.1 (updater layout), docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md (§3 components, §6 errors, §7 testing), the Story 1.1/1.2 tenure service and sync queue, the Story 2.4 accountability shapes (Story 5.6 writes them through this pipeline), and the live DB (57 Persons, 0 Tenures, pg_trgm available on shared-postgres but not needed). -->

## Story

As a developer,
I want a staged change pipeline that any source adapter plugs into,
so that every feed shares one set of checks, one audit trail and one undo path.

## Acceptance Criteria

1. Prisma models `SourceSnapshot` (unique `[source, key]`), `ExternalId` (unique `[system, value]`), `UpdateRun`, `ChangeProposal` are added as in Architecture Decision 8 (field list: design spec §3.2). The schema change applies cleanly with `prisma db push` (this repo has no migrations folder; additive only).
2. `SourceAdapter` interface in `backend/src/lib/updater/types.ts`: `id`, `scraperSource`, `schedule`, `expectsItems`, `fetch()`, `parse(doc)`, plus `recordCounts()` for the run guard (Decision 3).
3. `fetch.ts` stores a content hash per document; a document whose hash is unchanged is not parsed.
4. `match.ts` resolves a person by `ExternalId`, then by exact normalized name (honorifics stripped) plus one agreeing field (DOB, state code, constituency); otherwise the proposal is `NEEDS_REVIEW` with failed check `unmatched` and the 3 closest candidates by trigram similarity. No AI.
5. Rules are pure functions `(proposal, context) => failedCheckCode | null`; any failed check sets `NEEDS_REVIEW`.
6. The run guard holds the whole run (`UpdateRun.status = "held"`, all its proposals `NEEDS_REVIEW`) when `close` proposals exceed max(3, 10%) of the source's active records or `update` proposals exceed 25% of its records.
7. The applier applies all passing proposals in one `prisma.$transaction`; a proposal that throws is marked `FAILED` and the rest still apply. Each applied proposal writes `DataProvenance` and `EntityEvent` (with before/after).
8. Undo creates and applies a reverse proposal through the same path.
9. `run.ts` runs one adapter end to end (fetch → parse → match → validate → apply/queue) and is callable directly (no queue yet).
10. Vitest: hash skip, each match path, guard thresholds, applier partial failure, undo round-trip, using a test adapter.

## Engineering decisions (made in this story)

1. **Proposal shape.** `types.ts`:
   ```ts
   type ProposalOp = "create" | "update" | "close" | "delete"; // "delete" only from undo of a create
   type ProposalStatus = "PENDING" | "AUTO_APPLIED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED" | "FAILED";
   interface PersonHint { system: string; value: string; name: string; dateOfBirth?: string; stateCode?: string; constituency?: string }
   interface Proposal {               // what parse() returns; no DB ids except entityId when the adapter already knows it
     entityType: string;              // "person" in this story; "tenure" etc. in 5.4+
     op: ProposalOp;
     matchKey: string;                // adapter's natural key, e.g. "myneta:12345"
     entityId?: string;
     person?: PersonHint;             // set when the target (or a referenced person) must be matched
     after: Record<string, unknown>;  // JSON-safe field values (dates as YYYY-MM-DD strings)
     sourceUrl: string;
   }
   interface RawDoc { key: string; url: string; body: string; contentType: string }
   ```
   Columns stay `String` as in the design spec (no Prisma enums): the TS unions are the contract. `ChangeProposal.op` accepts `"delete"` (design spec lists create/update/close; undo of a create needs the inverse).
2. **Entity appliers are a registry.** `apply/index.ts` maps `entityType` → `{ load(tx, id) → before | null, apply(tx, proposal) → { entityId, after }, remove?(tx, id) }`. This story ships only the `person` applier (create, update of the whitelisted fields `name`, `dateOfBirth`, `photoUrl`, `stateCode`, `constituency`, `assets`, `criminalCases`; delete refused when the Person has Tenures or ElectionCandidate rows). Tenure/Position appliers arrive with Story 5.4, which must publish `Neo4jSyncEvent` **after commit** (§5.4): the registry entry returns an optional `afterCommit()` the applier calls once the transaction resolves. The person applier needs none (no person sync event exists yet).
3. **Guard counts come from the adapter.** The guard needs "the source's active records" and "its records", which only the adapter's domain knows (open Tenures on mapped Offices for 5.4, Persons with a `myneta` ExternalId for 5.6). Hence `recordCounts(): Promise<{ active: number; total: number }>` on `SourceAdapter`. The test adapter returns fixed numbers. Limits are constants in `guard.ts`: `close > Math.max(3, 0.1 * active)` or `update > 0.25 * total` → held.
4. **Trigram similarity in TypeScript, not pg_trgm.** `match.ts` loads `{ id, name, dateOfBirth, stateCode, constituency }` for all Persons once per run (57 rows today; a few thousand once MPs/MLAs land) and ranks candidates with a small pure `trigramSimilarity(a, b)` (pg_trgm's definition: padded 3-grams of the normalized name, |A∩B| / |A∪B|). No extension, no raw SQL, testable without a DB. `shortcut:` comment: full person scan per run; move to `pg_trgm` + a GIN index if Persons pass ~50k.
5. **Hash bookkeeping only after the run is stored.** `fetch.ts` `changedDocs(source, docs)` returns docs whose SHA-256 differs from `SourceSnapshot`; `saveSnapshots(source, docs)` upserts them, called by `run.ts` only after all proposals of the run are persisted. A crash mid-run therefore re-parses next time instead of losing changes. `fetch.ts` also exports `httpGet(url)` (global `fetch`, 30 s `AbortSignal.timeout`, `User-Agent: LokTantraUpdater/1.0 (+https://loktantra.161.118.167.148.nip.io)`, throws on non-2xx) for adapters.
6. **Partial failure = retry without the failed one.** Postgres aborts a transaction on the first error, so the applier runs `prisma.$transaction(async (tx) => …)` over the passing proposals; if proposal *k* throws, the transaction rolls back, *k* is marked `FAILED` (`reviewNote` = error message, never shown to users), and the transaction is re-run with the rest. At most n+1 attempts. Proposals that applied get `AUTO_APPLIED` (or `APPROVED` when applied from review/undo) and `appliedAt` inside the same transaction.
7. **No duplicate review items.** Before creating a proposal, `run.ts` skips it when an open one (`NEEDS_REVIEW` or `PENDING`) exists with the same `source`, `matchKey`, `op` and identical `after`. Changed content for the same key creates a new proposal (5.3 shows both).
8. **Provenance and event rows.** Per applied proposal, inside the transaction: `DataSource` upserted by `name = source` (url = the adapter's first doc URL or `sourceUrl`); `DataProvenance { entityType, entityId, sourceId, fetchedAt: run.startedAt, confidence: 1.0, verificationStatus: "VERIFIED", rawData: { sourceUrl, proposalId } }`; `EntityEvent { entityType, entityId, eventType: "updater.<op>", payload: { before, after, proposalId, runId }, source }`.
9. **Undo.** `undo(proposalId, reviewedBy)` on an applied proposal (`AUTO_APPLIED` or `APPROVED`): update/close → new proposal `op: "update"`, `after` = original `before` (only the keys the original changed); create → `op: "delete"` of the created `entityId`. It is stored in a new `UpdateRun` (`source` = original source, status from the apply result) with `status: "APPROVED"`, `reviewedBy`, `reviewNote: "undo of <id>"`, and applied through the same applier (rules and guard skipped: it is a human action). Undoing an undo works the same way.

## Tasks / Subtasks

- [x] **Task 1: Data model** (AC: 1)
  - [x] 1.1 `backend/prisma/schema.prisma`: add the four models from design spec §3.2 verbatim, with `op` comment listing `delete` (Decision 1). Section banner `// ─── DATA UPDATER (Epic 5) ───`.
  - [x] 1.2 `npm run db:generate -w backend`; `npx prisma db push` against the local dev DB (`backend/.env`), confirm only four new tables.
- [x] **Task 2: Types, fetch, hash** (AC: 2, 3)
  - [x] 2.1 `backend/src/lib/updater/types.ts`: `SourceAdapter` (AC 2 + `recordCounts`), `RawDoc`, `Proposal`, `PersonHint`, `ProposalOp`, `ProposalStatus`, `RuleContext`, `Rule`. `scraperSource: ScraperSource` from `@/types/observability`.
  - [x] 2.2 `fetch.ts`: `hashDoc(doc)` (sha256 of `body`), `changedDocs`, `saveSnapshots`, `httpGet` (Decision 5).
- [x] **Task 3: Matching** (AC: 4)
  - [x] 3.1 `match.ts`: `normalizeName` (lowercase, NFKD + strip combining marks, strip honorifics `shri smt sri shrimati kumari km dr dr. prof adv mr mrs ms late` as whole tokens, drop punctuation, collapse spaces), `trigramSimilarity`, `loadPeople(tx|prisma)`, `matchPerson(hint, people, externalIds)` → `{ personId } | { personId, saveExternalId: true } | { failed: "unmatched", candidates: [{ personId, name, score }] x3 }`. Rule 2 needs exactly one person with the same normalized name **and** at least one of DOB (same YYYY-MM-DD), `stateCode` (case-insensitive) or `constituency` (normalized) equal; two or more hits = unmatched.
  - [x] 3.2 Saving the `ExternalId` on a rule-2 match happens inside the apply transaction of that proposal (so an unapplied proposal leaves no mapping).
- [x] **Task 4: Rules and guard** (AC: 5, 6)
  - [x] 4.1 `rules/index.ts`: `rulesFor(entityType): Rule[]` registry and `validate(proposal, ctx) → string[]` (all failed codes, in rule order). `rules/person.ts`: `after.name` non-empty when present; `dateOfBirth` valid YYYY-MM-DD not in the future; `assets`/`criminalCases` pass `assetsSchema`/`casesSchema` from `@/lib/data/accountability` (reuse, don't copy).
  - [x] 4.2 `guard.ts`: `MAX_CLOSE_MIN = 3`, `MAX_CLOSE_RATIO = 0.1`, `MAX_UPDATE_RATIO = 0.25`, `guardRun(proposals, counts) → null | heldReason` (reason names the count and limit, e.g. `"close 5 > max(3, 10% of 20)"`).
- [x] **Task 5: Applier and undo** (AC: 7, 8)
  - [x] 5.1 `apply/person.ts` (Decision 2) and `apply/index.ts` registry; unknown `entityType` throws (→ `FAILED`).
  - [x] 5.2 `apply/apply.ts`: `applyProposals(ids, { status: "AUTO_APPLIED" | "APPROVED", reviewedBy? })` with the retry loop (Decision 6), provenance + event (Decision 8), `before` captured from `load()` inside the transaction and stored on the proposal, then each entry's `afterCommit?.()`.
  - [x] 5.3 `apply/undo.ts` (Decision 9). Refuse (throw) when the proposal is not applied.
- [x] **Task 6: Run** (AC: 9)
  - [x] 6.1 `run.ts` `runAdapter(adapter, { now? })`: create `UpdateRun` (`running`) → `adapter.fetch()` → `changedDocs` → `parse` each → for each proposal: dedupe (Decision 7), match persons (rule 1/2/3), `validate`; store all as `ChangeProposal` (`PENDING` when clean, else `NEEDS_REVIEW` with `failedChecks` and `candidates`) → `guardRun` over the clean ones with `adapter.recordCounts()`: held → all `NEEDS_REVIEW`, run `held`, `heldReason`; else `applyProposals(clean, AUTO_APPLIED)`, run `applied` → `saveSnapshots` → `finishedAt`. Any throw before apply: run `failed`, snapshots not saved, error rethrown (5.2 wraps it in `ScraperRun`/retries). Returns `{ runId, status, counts: { docs, skipped, proposals, applied, review, failed } }`.
  - [x] 6.2 `backend/src/lib/updater/index.ts` exports `runAdapter`, `undo`, types. Nothing registers adapters or queues yet (Story 5.2).
- [x] **Task 7: Tests** (AC: 10)
  - [x] 7.1 Pure: `__tests__/match.test.ts` (normalize, trigram ordering, rule 1, rule 2 by each of DOB/state/constituency, ambiguous name → unmatched, top-3 candidates), `guard.test.ts` (3 closes of 20 active ok, 4 held; 10% of 100 = 10 ok, 11 held; update 25% boundary), `rules.test.ts` (person rules, reuse of accountability schemas).
  - [x] 7.2 Mocked Prisma (pattern: `vi.mock("@/lib/db")` as in `profiles.test.ts`): `fetch.test.ts` (unchanged hash skipped, changed parsed, snapshots not saved when the run throws), `apply.test.ts` (proposal 2 of 3 throws → it is `FAILED`, 1 and 3 applied in the retry, provenance + event per applied one), `run.test.ts` with `__tests__/test-adapter.ts` (clean run applies, unmatched goes to review with candidates, guard holds the run, duplicate open proposal not recreated).
  - [x] 7.3 Real Postgres round trip `__tests__/updater.integration.test.ts`, `describe.skipIf(!process.env.UPDATER_TEST_DATABASE_URL)`: test adapter creates a Person, updates its assets, undo restores the previous assets, undo of the create deletes the Person; asserts `DataProvenance` and `EntityEvent` rows. Run it once locally against a throwaway database (create `loktantra_updater_test` on shared-postgres with the `LOKTANTRA_*` creds if allowed, `prisma db push --skip-generate` to it, drop it afterwards) and record the result in Completion Notes.
  - [x] 7.4 `npm test -w backend`, `npm run typecheck -w backend`.
- [x] **Task 8: Deploy** (AC: 1)
  - [x] 8.1 Prod: DB dump to `~/backups/loktantra/pre-5.1-<stamp>.dump`; in `/home/ubuntu/deploys/lok-tantra` after `git pull --ff-only`: rebuild backend + worker (`export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker`), then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (plan must show only the four new tables). Check `/api/health` and one existing route. Nothing runs an adapter in prod yet.

### Review Findings

- [x] [Review][Patch] A crashed run leaves its proposals PENDING; dedupe then hides the re-parsed ones forever (high) [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] applyProposals applies any status (REJECTED, FAILED, already applied); no claim against concurrent approvals (high) [backend/src/lib/updater/apply/apply.ts]
- [x] [Review][Patch] An adapter can emit op `delete`: not guarded, auto-applied (high) [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] Non-Latin names normalize to an empty string, so rule 2 can match unrelated people (high) [backend/src/lib/updater/match.ts]
- [x] [Review][Patch] Rule 2 matches even when another set field contradicts (e.g. state agrees, DOB differs) [backend/src/lib/updater/match.ts]
- [x] [Review][Patch] Person `create` is checked only against ExternalId: rule-2 namesakes, two creates with one hint in a run, and creates without a hint make duplicate Persons [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] Identical proposals inside one run are not deduplicated [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] ExternalId upsert with `update: {}` silently keeps a mapping to another entity [backend/src/lib/updater/apply/apply.ts]
- [x] [Review][Patch] Person `close` silently runs as a field update [backend/src/lib/updater/apply/person.ts]
- [x] [Review][Patch] Undo of a create/delete loses the ExternalId (reverse proposal carries no person hint) [backend/src/lib/updater/apply/undo.ts]
- [x] [Review][Patch] Undo can run twice and overwrites newer values of the same fields [backend/src/lib/updater/apply/undo.ts]
- [x] [Review][Patch] Undo leaves its UpdateRun `running` when apply throws; error drops the cause [backend/src/lib/updater/apply/undo.ts]
- [x] [Review][Patch] A throwing afterCommit hook marks a committed run failed [backend/src/lib/updater/apply/apply.ts]
- [x] [Review][Patch] Transaction timeout or closed transaction is blamed on the current proposal (marked FAILED) [backend/src/lib/updater/apply/apply.ts]
- [x] [Review][Patch] Person delete refuses only on Tenures/ElectionCandidate; PersonPartyHistory and PersonRole cascade, ElectionResult winner raises a raw FK error [backend/src/lib/updater/apply/person.ts]
- [x] [Review][Patch] No-op updates (after equals current values) are applied and count toward the 25% guard [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] guardRun never holds when recordCounts returns NaN or negative numbers [backend/src/lib/updater/guard.ts]
- [x] [Review][Patch] `after` that is null or not an object throws a TypeError in the rules and fails the whole run [backend/src/lib/updater/rules/index.ts]
- [x] [Review][Patch] DOB rule accepts implausible years (0000, 1800) [backend/src/lib/updater/rules/person.ts]
- [x] [Review][Patch] ExternalId lookup ignores entityType and keys on `system:value` (`:` collisions) [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] Accent-strip regex holds literal combining characters [backend/src/lib/updater/match.ts]
- [x] [Review][Patch] httpGet buffers any response size [backend/src/lib/updater/fetch.ts]
- [x] [Review][Patch] UpdateRun read once per proposal inside the apply transaction [backend/src/lib/updater/apply/apply.ts]
- [x] [Review][Patch] Integration test wipes whole shared tables with no check that the DB is a test DB; fake `delete` removes the last row when nothing matches [backend/src/lib/updater/__tests__/updater.integration.test.ts]
- [x] [Review][Defer] One transaction per run with a full retry per failed proposal (O(n²)) can hit the 60 s timeout on large runs [backend/src/lib/updater/apply/apply.ts] — deferred, fine at current sizes; batch when an adapter proposes thousands
- [x] [Review][Defer] Every run with a hint loads the whole Person table [backend/src/lib/updater/run.ts] — deferred, shortcut noted in Decision 4; pg_trgm when Persons pass ~50k
- [x] [Review][Defer] Two runs of the same adapter can overlap [backend/src/lib/updater/run.ts] — deferred, Story 5.2 owns scheduling: one job per adapter, concurrency 1
- [x] [Review][Defer] An ExternalId pointing at a Person deleted outside the updater makes that record FAIL on every run (no FK) [backend/prisma/schema.prisma] — deferred, rare; 5.3 review can re-pick the match
- [x] [Review][Defer] Over ~16k hints in one run exceeds the Postgres bind-parameter limit in the ExternalId query [backend/src/lib/updater/run.ts] — deferred, no source is near that size

## Dev Notes

### What already exists (reuse, don't rebuild)

- `DataSource`, `DataProvenance` (needs `sourceId` → `DataSource`), `EntityEvent`, `ScraperRun`, `AlertEvent` models (`schema.prisma` ~185–226, ~894–941). `DataProvenance.verificationStatus` defaults to `PENDING`; set `VERIFIED`.
- `tenure.service.ts` (`createTenure`/`updateTenure`/`deleteTenure` + `assertTenureDates`) publishes `Neo4jSyncEvent` after the write via `publishTenureSync` (`lib/neo4j/sync-queue.ts`, which opens Redis at import: never import it at the top of anything a route loads). The 5.4 tenure applier must reuse `assertTenureDates` and publish after commit; not this story.
- `assetsSchema` / `casesSchema` in `backend/src/lib/data/accountability.ts` (Story 2.4) are the shapes 5.6 proposes: person rules reuse them.
- `createLogger(source)` in `lib/observability/logger.ts` for logs (`"UPDATER"`), not bare `console`.
- `ScraperSource` union in `shared/src/types/observability.ts`; `startRun`/`finishRun` in `lib/observability/scraper-run.ts` (5.2 uses them, not this story).

### Guardrails

- Adapters never write domain tables and never call AI (Decision 8, NFR-7). Only `apply/` writes, only inside `$transaction`.
- No network in tests; `httpGet` is not called by the test adapter.
- `prisma` singleton from `@/lib/db` only; the transaction client `tx` is passed down, never a new client.
- Don't touch `src/lib/etl/ingestors/*`, the scheduler or `worker/index.ts`: Story 5.2 removes and rewires them.
- Don't seed or write updater data to prod; prod only gets the four empty tables.
- JSON values in `before`/`after`: plain JSON (dates as `YYYY-MM-DD`); convert `Date` from `load()` with the same `ymd` rule as `profiles.ts`.
- Error text from a failed apply goes to `reviewNote` and logs only, never to a public route.

### Interfaces later stories rely on

- 5.2: `runAdapter(adapter)` throws on fetch failure (so BullMQ retries) and returns counts; zero parsed items when `expectsItems` is checked by 5.2 using `counts.proposals` and the previous run. Note: an all-unchanged-hash run parses nothing on purpose; 5.2 must not alert on `counts.skipped === counts.docs`.
- 5.3: `ChangeProposal` statuses, `candidates` (`[{ personId, name, score }]`), `applyProposals(ids, { status: "APPROVED", reviewedBy })`, `undo(id, reviewedBy)`, held runs via `UpdateRun.status`.
- 5.4: tenure applier with `afterCommit` publishing; `recordCounts` = open Tenures on mapped Positions.
- 5.6: person `update` of `assets`/`criminalCases` with `person` hint `{ system: "myneta", … }`.

### Previous story intelligence

- 2.3/2.4: Zod read side + logging pattern; deploy = dump → rebuild → `db push` → live route checks; report plainly what prod cannot show yet.
- 1.1/1.2: tenure writes only through `tenure.service.ts`; Neo4j integration tests use `describe.skipIf(!env)`; same pattern for 7.3.
- Review patterns caught before: assertions drifting between tests, regexes that accept impossible dates, `toISOString()` throwing on Invalid Date (guard with `isNaN(d.getTime())`).

### Questions for Kush (defaults applied; the story proceeds with them)

1. Undo of a `create` deletes the created row (default), refused when the Person already has Tenures or elections. Alternative: creates are not undoable, only rejectable before apply.
2. Trigram matching in TypeScript (default) rather than enabling `pg_trgm` in the `loktantra` DB.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.1, AR-11, AR-12, NFR-7]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 8, §5.4, §6.1 Data Updater]
- [Source: docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md §3, §6, §7]
- [Source: backend/prisma/schema.prisma, backend/src/lib/services/tenure.service.ts, backend/src/lib/neo4j/sync-queue.ts, backend/src/lib/data/accountability.ts]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Code was written before its tests (red phase skipped); every path is covered by the tests below.

### Completion Notes List

- Schema: the four models from design spec §3.2, plus three deviations: `ChangeProposal.person Json?` (the PersonHint, so a review pick in 5.3 can save the `ExternalId`), `op` also takes `"delete"` (undo of a create), and indexes `UpdateRun[source, startedAt]`, `ChangeProposal[source, matchKey]` (dedupe lookup).
- `backend/src/lib/updater/`: `types.ts` (adapter interface + `recordCounts`), `fetch.ts` (sha256 per doc, `changedDocs`, `saveSnapshots` only after proposals are stored, `httpGet`), `match.ts` (normalize, pg_trgm-style trigram in TS, rules 1–3), `rules/` (registry, person rules reusing the 2.4 accountability schemas), `guard.ts`, `apply/` (registry, person applier, `applyProposals` with retry-without-the-failed-one, `undo`), `run.ts`, `index.ts`.
- ExternalId is written by the applier for person proposals that carry a hint (rule-2 match, new person, later a review pick), inside the same transaction; a delete removes the entity's ExternalIds. A `create` whose ExternalId already exists fails with `exists`.
- Proposal hints are matched only for `update`/`close`/`delete`; for other entity types referencing a person (tenures, 5.4) the adapter story decides how the hint maps.
- Tests: `match`, `guard`, `rules` (pure); `run.test.ts` covers hash skip, snapshot not saved on failure, rule 1, rule 2, unmatched with 3 candidates, rule failure, held run, duplicate skip, create-exists, partial failure (rows and rolled-back writes), undo update, undo-of-undo, undo create + re-create, refused undo, delete refused with tenures. It uses an in-memory Prisma fake with rollback (`fake-prisma.ts`) instead of separate `fetch.test.ts`/`apply.test.ts` files. `updater.integration.test.ts` (skipped without `UPDATER_TEST_DATABASE_URL`) passed once on 2026-12-16 against a throwaway `loktantra_updater_test` DB on shared-postgres (schema pushed, DB dropped after): create, ExternalId, update + a failing proposal in one run, provenance/events, undo update, undo create.
- Task 1.2: no local dev DB (`backend/.env` absent); `db push` was checked on the throwaway DB and then in prod.
- `npm test -w backend`: 602 passed, 8 skipped; `npm run typecheck -w backend` clean.
- Prod (2026-12-16): dump `~/backups/loktantra/pre-5.1-20261216-1049.dump`; backend + worker built at abadbd6; `prisma db push` created `SourceSnapshot`, `ExternalId`, `UpdateRun`, `ChangeProposal` (57 Persons intact); `/api/health` ok, person profile route 200, no errors in backend/worker logs. Nothing runs an adapter yet (Story 5.2).
- The code commit abadbd6 was pushed without `[skip ci]`: `cd.yml` (fully commented out) failed at once and deployed nothing; the CI run was cancelled.

- Code review 2026-12-16: 24 patches applied. Changed behaviour: person creates need a hint and go to review (`exists`) when rule 1, rule 2 or an earlier create in the run already names the person (`no_hint` without a hint); adapter `delete` and non-object `after` go to review; rule 2 needs an agreeing field and no conflicting one, and never matches an empty normalized name (Indic letters are kept); no-op updates and in-run repeats are dropped (`unchanged`, `duplicates` counts); a failed run closes its PENDING proposals as FAILED; `applyProposals` skips anything not PENDING/NEEDS_REVIEW/APPROVED or already applied (returns `skipped`) and claims each row inside the transaction; a P2028 transaction error fails the attempt, not a proposal; afterCommit hooks are isolated; an ExternalId that maps elsewhere fails the proposal; person `close` is refused and delete also checks election wins, party history and roles; undo refuses a second undo or fields changed since, carries the person hint (ExternalId restored on re-create) and closes its run on failure; guard holds on invalid counts; DOB year >= 1850; `httpGet` 20 MB cap. Integration test refuses a DB not named `*_test`; passed again against a throwaway DB. Backend: 615 passed, 8 skipped; typecheck clean.

### File List

- backend/prisma/schema.prisma
- backend/src/lib/updater/types.ts
- backend/src/lib/updater/fetch.ts
- backend/src/lib/updater/match.ts
- backend/src/lib/updater/guard.ts
- backend/src/lib/updater/run.ts
- backend/src/lib/updater/json.ts
- backend/src/lib/updater/index.ts
- backend/src/lib/updater/rules/index.ts
- backend/src/lib/updater/rules/person.ts
- backend/src/lib/updater/apply/types.ts
- backend/src/lib/updater/apply/index.ts
- backend/src/lib/updater/apply/person.ts
- backend/src/lib/updater/apply/apply.ts
- backend/src/lib/updater/apply/undo.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/__tests__/test-adapter.ts
- backend/src/lib/updater/__tests__/match.test.ts
- backend/src/lib/updater/__tests__/guard.test.ts
- backend/src/lib/updater/__tests__/rules.test.ts
- backend/src/lib/updater/__tests__/run.test.ts
- backend/src/lib/updater/__tests__/updater.integration.test.ts

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented and deployed (dev-story). Status → review.
- 2026-12-16: Code review (3 layers): 24 patches applied, 5 deferred, 3 dismissed. Status → done.
