# Story 8.4: Sources, Provenance, Aliases and Freshness

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Part II (Story 8.4), architecture.md Part II (D11, D13, P1, P2, P8, P11, V8, II-6), CV-PRD CV-FR-16 / CV-NFR-12 / §6.3 / §6.4, CLAUDE.md, and a read of schema.prisma, lib/updater/*, lib/observability/*, and a repo-wide grep for DataSource / DataProvenance on 2026-12-16. Depends on Story 8.1 (migrations), 8.2 (Person.contact dropped) and 8.3 (Position.layer / tier / jurisdictionId). -->

## Story

As Aman,
I want every Fact to carry where it came from and when it was checked,
so that I can trust it without cross-checking.

## Acceptance Criteria

1. The existing `DataSource` table is extended into the `Source` register (publisher, URL pattern, licence, attribution text, permission status, fallback) by one reviewed migration, keeping its rows; `DataProvenance` stays for entity-level legacy data and is marked deprecated in the schema comment; its consumers are listed in "Consumer inventory" below and in the schema comment.
2. `Tenure` gains `sourceId`, `sourceUpdatedAt`, `lastCheckedAt`; `Person` gains `fieldProvenance` (JSON, incl. `photo: { licence, author, url }`, V8).
3. `PersonAlias` (personId, name, lang, script, sourceId) is added by migration; the adapter contract (8.7) lets adapters emit aliases (this story ships the table, the applier path and the `Proposal` shape; 8.7 wires the adapter-contract field).
4. Existing `wikidata-offices` Tenures are backfilled with the Wikidata Source and their last run time as `lastCheckedAt`.
5. `shared/src/types/provenance.ts` (P1), `shared/src/freshness.ts` (P2, `freshness(layer, tier, lastChecked, now)` with the CV-PRD §6.3 thresholds) and `shared/src/copy.ts` (P11), each unit-tested.
6. `backend/src/lib/data/provenance.ts` builds `Provenance` objects and applies `freshness()` using the Position's Layer and Tier (8.3).
7. The applier sets `lastCheckedAt` only after a fetch-and-compare; unchanged Facts bump it without a `ChangeProposal`.

## Tasks / Subtasks

- [x] Task 1: Source register migration (AC: 1)
  - [x] 1.1 Edit `backend/prisma/schema.prisma`: rename model `DataSource` to `Source` with `@@map("DataSource")` (keeps the table, rows and FK), add columns per "Schema" below, keep `name @unique`, `url`, `lastFetchedAt`, `status`, `fetchCount`. Keep the relation field `provenance DataProvenance[]`.
  - [x] 1.2 `cd backend && npx prisma migrate dev --create-only --name provenance_and_source`; REVIEW the SQL: it must be `ALTER TABLE ... ADD COLUMN` only, no `DROP`/`CREATE TABLE "Source"` (if Prisma emits a rename or drop, hand-edit it; a `@@map` rename must produce no SQL for the table). Append the seed `UPDATE`/`INSERT` of known Sources and the Tenure backfill (Task 4) to the same file.
  - [x] 1.3 Backup first: run `backend/scripts/backup-db.sh` (8.1) and verify before applying on prod. This migration adds nullable columns and updates rows, so it is not destructive, but the Tenure backfill rewrites rows: back up anyway (8.1 rule).
  - [x] 1.4 Update every consumer of the model name (see inventory): `prisma.dataSource` becomes `prisma.source` in 4 files.
  - [x] 1.5 Mark `DataProvenance` deprecated in a schema comment (see "Schema").
- [x] Task 2: Tenure + Person columns, PersonAlias (AC: 2, 3)
  - [x] 2.1 Add Tenure `sourceId`, `sourceUpdatedAt`, `lastCheckedAt` (+ relation, index) and Person `fieldProvenance Json?`.
  - [x] 2.2 Add `PersonAlias` model, migration SQL includes the unique and index below. No `pg_trgm` index here (D15 is a later story).
  - [x] 2.3 `Proposal` gets optional `aliases?: { name; lang; script }[]` (updater `types.ts`); `applyOne` writes them for person create/update (see Task 5).
- [x] Task 3: Shared types, freshness, copy (AC: 5)
  - [x] 3.1 `shared/src/types/provenance.ts` (P1), exported from `shared/src/types/index.ts`.
  - [x] 3.2 `shared/src/freshness.ts` with thresholds as exported constants and `freshness()`.
  - [x] 3.3 `shared/src/copy.ts` with the fixed strings.
  - [x] 3.4 Unit tests (vitest) beside them; check how `shared/` is tested today (see Project Structure Notes: it has no runtime deps and no test script, so decide: add a `test` script to `shared/package.json` using the backend's vitest, or place the tests in `backend/src/lib/data/__tests__/` importing `@/types/...`). Pick the first if `vitest` resolves from the root `node_modules` with no new dependency.
- [x] Task 4: Backfill wikidata-offices (AC: 4) in the migration SQL (see "Backfill")
- [x] Task 5: Applier and run changes (AC: 7, 3)
  - [x] 5.1 `apply/apply.ts`: resolve the Source with `tx.source.upsert` (unchanged behaviour: key `name = p.source`) and pass `sourceId` + `checkedAt` into the entity appliers; tenure create/update/close sets `sourceId`, `sourceUpdatedAt` (null for Wikidata, see Dev Notes), `lastCheckedAt = run start`. Keep the `DataProvenance` write for now (legacy, tests assert it).
  - [x] 5.2 `Source.lastFetchedAt` and `fetchCount` are never written today (verified by grep: only read by observability). Write them at the end of a successful `runAdapter` (see 5.4) so the admin freshness table and the `stale-data` alert become true.
  - [x] 5.3 Person applier: when `after` carries `photoUrl`, write `fieldProvenance.photo` (see JSON shape) and `fieldProvenance.name` / `dateOfBirth` source ids; add `fieldProvenance` handling to `FIELDS`/`load` without making it adapter-writable (it is set by the applier, so reject it in `after`).
  - [x] 5.4 `run.ts`: add the "touch unchanged" step (see "lastCheckedAt rule") and a new optional `SourceAdapter.checkedScope(doc)`; for `wikidata-offices` it returns the Tenure ids of the doc's Position that have a `wikidata-stmt` ExternalId.
  - [x] 5.5 Alias writes (create `PersonAlias` rows, dedupe by `(personId, name, lang)`), idempotent; undo of a person create deletes its aliases (`onDelete: Cascade` covers it).
- [x] Task 6: `lib/data/provenance.ts` (AC: 6)
  - [x] 6.1 `buildProvenance(row, source)` returns P1 `Provenance`; `provenanceFor(tenure)` selects `source` + position layer/tier, calls `freshness()`, returns `{ provenance, freshness }`.
  - [x] 6.2 Handle null `sourceId` (manual or seeded Tenures): see Open Questions 2.
  - [x] 6.3 Tests with the repo's fake-Prisma style.
- [x] Task 7: Existing tests and docs
  - [x] 7.1 Update `fake-prisma.ts` model names (`dataSource` to `source`), `updater.integration.test.ts` cleanup list and `run.test.ts` / `review.test.ts` only if they touch renamed names (their `dataProvenance` assertions stay).
  - [x] 7.2 New tests for AC 7 (see Testing), `docs/database-schema.md` rows for `Source`, `PersonAlias`, deprecation note; `docs/etl-pipelines.md` line 23 mention.
  - [x] 7.3 Definition of Done: lint, `tsc`, tests green in both workspaces; no new endpoint, so no `app.inject` test is owed by this story.

## Dev Notes

### Consumer inventory (grep of `backend/src`, `backend/prisma`, `backend/scripts`, `shared/src`, `frontend/src`, `docs/`, repo-wide, 2026-12-16)

`DataSource` (renamed `Source`, table name kept):
- `backend/src/lib/updater/apply/apply.ts:53` `tx.dataSource.upsert({ where: { name: p.source }, create: { name: p.source, url: p.sourceUrl } })`. Note the bug-in-waiting: `url` is the first proposal's per-item URL (e.g. a holder page), not a source URL. The migration seeds `urlPattern`; keep `url` as the register's base URL and stop overwriting it.
- `backend/src/lib/observability/freshness.ts:11` `getDataFreshness()` lists every row for the admin dashboard (`routes/admin.ts:66`, `lib/observability/diagnostics.ts:92`, `frontend/src/components/admin/FreshnessTable.tsx` through `FreshnessEntry` in `shared/src/types/observability.ts:24`). Reads `name`, `url`, `lastFetchedAt`, `fetchCount`, `status`. Must keep working: keep those columns and their meaning.
- `backend/src/lib/observability/alert-engine.ts:85` `stale-data` alert reads `lastFetchedAt` (null or older than 7 days). Today `lastFetchedAt` is never written, so it fires for every row: fixed by 5.2.
- `backend/src/lib/audit/service.ts:6` only a comment string ("DataSource"); no change.
- Tests: `updater/__tests__/fake-prisma.ts:78` (model list), `updater.integration.test.ts:22` (cleanup list), plus indirect use through `applyProposals`.
- Docs: `docs/database-schema.md:52-56`, `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`, `_bmad-output/implementation-artifacts/5-1-updater-core-pipeline-data-model.md` (history, leave).

`DataProvenance` (kept, deprecated):
- Writer: `apply/apply.ts:61` creates one row per applied proposal (`verificationStatus: "VERIFIED"`, `rawData: { sourceUrl, proposalId }`).
- Reader: `observability/freshness.ts:46` `getProvenanceSummary()` (group by entityType/verificationStatus), exported from `observability/index.ts:12`. No route or UI consumes it today (grep: only the index re-export).
- Tests: `run.test.ts:33,212`, `review.test.ts:47`, `updater.integration.test.ts:22,44`.
- Docs: `docs/database-schema.md`, `docs/etl-pipelines.md:23`.
- NOT a consumer: `backend/src/lib/data/accountability.ts` (the epic names it, but it only validates a `sourceUrl` field of its own Zod schema; no `DataSource`/`DataProvenance` reference). Do not touch it. No frontend or `shared/` code references either model.

Decision: DataProvenance keeps being written by the applier (cheap, tests and admin summary rely on it) and is never read for display. New code reads row-level columns only. Removal is a later story, not this one.

### Schema (target `schema.prisma`)

```prisma
/// Source register (D11, Story 8.4). Table "DataSource" kept so rows and the DataProvenance FK survive.
model Source {
  id               String   @id @default(cuid())
  name             String   @unique            // stable id used as ChangeProposal.source / adapter id, e.g. "wikidata-offices"
  url              String                      // register base URL (kept from DataSource)
  publisher        String?                     // "Wikidata", "Election Commission of India"
  urlPattern       String?                     // e.g. "https://www.wikidata.org/wiki/{id}"
  licence          String?                     // "CC0 1.0"
  attributionText  String?
  permissionStatus String   @default("unknown") // "open" | "granted" | "pending" | "unknown" (CV-PRD 6.4)
  fallback         String?                     // what to use if this Source is blocked (text)
  lastFetchedAt    DateTime?
  status           String   @default("active")
  fetchCount       Int      @default(0)
  provenance       DataProvenance[]
  tenures          Tenure[]
  aliases          PersonAlias[]

  @@map("DataSource")
}

/// DEPRECATED (Story 8.4): entity-level legacy provenance. New code uses row-level columns
/// (Tenure.sourceId/sourceUpdatedAt/lastCheckedAt, Person.fieldProvenance). Still written by
/// updater/apply/apply.ts and read by observability/freshness.ts getProvenanceSummary().
model DataProvenance { ... unchanged, relation target becomes Source ... }

model PersonAlias {
  id        String   @id @default(cuid())
  personId  String
  person    Person   @relation(fields: [personId], references: [id], onDelete: Cascade)
  name      String
  lang      String                 // BCP 47 primary subtag: "en", "hi"
  script    String                 // ISO 15924: "Latn", "Deva"
  sourceId  String?
  source    Source?  @relation(fields: [sourceId], references: [id], onDelete: SetNull)
  createdAt DateTime @default(now())

  @@unique([personId, name, lang])
  @@index([personId])
  @@index([name])
}
```
Tenure additions: `sourceId String?`, `source Source? @relation(..., onDelete: SetNull)`, `sourceUpdatedAt DateTime?`, `lastCheckedAt DateTime?`, `@@index([sourceId])`. Person: `fieldProvenance Json?` and `aliases PersonAlias[]`. All new columns nullable so the migration is purely additive; existing `@@unique([personId, positionId, startDate])` and indexes untouched.

Why `@@map` rename and not a new table: keeps rows (AC 1), the `DataProvenance.sourceId` FK, and `name @unique`; Prisma emits no table SQL for a model rename with `@@map` to the same table name. Verify with `prisma migrate diff` (must show only the ADD COLUMNs, `PersonAlias`, and index SQL).

### Person.fieldProvenance JSON shape

```ts
type FieldProvenance = {
  [field in "name" | "dateOfBirth" | "photo" | "party" ]?: { sourceId: string; sourceUpdated: string | null; lastChecked: string };
} & {
  photo?: { sourceId: string; sourceUpdated: string | null; lastChecked: string;
            licence: string; author: string | null; url: string };   // V8: licence, author, file URL
};
```
Dates ISO 8601. Define the type in `shared/src/types/provenance.ts` as `FieldProvenance` (exported next to `Provenance`) so the Person page (8.14) and the PersonTemplate attribution share it. `photo.licence`/`author` come from Commons file metadata; the wikidata-offices adapter today only has the image URL (`photoUrl` = `Special:FilePath/<file>?width=400`). For this story: write `photo.url` = the Commons file page URL (`https://commons.wikimedia.org/wiki/File:<file>`), `licence` = `"unknown"` and `author` = null until fetched, and expose the gap to 8.14 (open question 3). Do not invent a licence. Validate the shape with a Zod schema in `shared/` only if `shared/` already depends on zod (it has no runtime deps: then validate in the backend applier instead).

### Source rows to seed in the migration

Idempotent `INSERT ... ON CONFLICT (name) DO UPDATE` (do not clobber `lastFetchedAt`/`fetchCount`):
- `wikidata-offices`: publisher `Wikidata`, urlPattern `https://www.wikidata.org/wiki/{id}`, url `https://www.wikidata.org`, licence `CC0 1.0 Universal`, attributionText `Data from Wikidata (CC0).`, permissionStatus `open`, fallback `Official gazette or Parliament site (manual entry)`.
Other Sources (ECI, Sansad) are created by the stories that add their adapters; the register columns are nullable so `apply.ts`'s upsert-by-name path still works for an unregistered adapter (publisher/licence null, `permissionStatus` `unknown`). Per CV-PRD 6.4 a Source with `permissionStatus = unknown` must not show a licence claim: `buildProvenance` returns `licence: ""`-free output, see the type below.

### Backfill of wikidata-offices Tenures (migration SQL, same file)

Which Tenures: those with an `ExternalId` row `system = 'wikidata-stmt' AND entityType = 'tenure'` (that is how the applier marks Wikidata-managed Tenures; hand-seeded Tenures from `seed.ts:783` have none and stay null).
```sql
UPDATE "Tenure" t SET
  "sourceId" = (SELECT id FROM "DataSource" WHERE name = 'wikidata-offices'),
  "lastCheckedAt" = COALESCE(
    (SELECT MAX("finishedAt") FROM "UpdateRun" WHERE source = 'wikidata-offices' AND status = 'applied'),
    t."startDate")   -- never NULL for a Wikidata Tenure
FROM "ExternalId" e
WHERE e."entityType" = 'tenure' AND e."entityId" = t.id AND e.system = 'wikidata-stmt';
```
`sourceUpdatedAt` stays NULL: a Wikidata statement carries no change date the feed reads (do not substitute `startDate` or run time: "source updated" means the Source's own date, CV-FR-16; unknown renders as no Source Updated date). Run status values come from `UpdateRun.status` (`applied`, `held`, `failed`); only `applied` runs count as a successful check. Verify on a restored backup copy first: row count updated equals `SELECT count(*) FROM "ExternalId" WHERE system='wikidata-stmt'` (prod had Wikidata Tenures from the 5.4 run; confirm the number, do not hard-code it). The migration must be re-runnable safely (the `UPDATE` is idempotent except `lastCheckedAt` moving to a newer run, which is fine).

### lastCheckedAt rule (AC 7): where it must be set today

Facts of the current updater (`updater/run.ts`):
1. `adapter.fetch()` returns docs (one per office QID). `changedDocs()` compares each doc's SHA-256 with `SourceSnapshot`; unchanged docs are dropped before parse. So on most runs nothing is parsed and nothing is applied: with the current code there is no place where an unchanged Fact is touched. This is the main gap.
2. For changed docs, `parse()` emits proposals only for new statements, changed starts and open-to-closed ends; unchanged statements emit nothing. `isNoOp` (run.ts) additionally drops an `update` whose `after` equals the stored values.
3. `saveSnapshots` runs after apply and `updateRun` is set to `applied`/`held` last. A thrown error (`ZeroItemsError`, HTTP failure) skips both.

Rule to implement (a fetch-and-compare must have completed, and be trusted):
- Compute `checkedAt = run start (now)` once, as `apply.ts` already takes `startedAt` from the run.
- A doc counts as checked when it was fetched, parsed or hash-matched, the run did not throw, and `ZeroItemsError` did not fire. Apply this to the doc set `docs` (changed and unchanged), not only `changed`.
- After the proposals are applied (status `applied`, not `held`), run one `updateMany` on `Tenure` setting `lastCheckedAt = checkedAt` where `id IN scope(doc)` for every checked doc, via the adapter hook `checkedScope(doc): Promise<{ entityType: "tenure"; ids: string[] }>`. For `wikidata-offices`: Tenures whose `positionId` maps (ExternalId `wikidata`/`position`) to `doc.key` and that have a `wikidata-stmt` ExternalId (Wikidata-managed only; a hand-entered Tenure on the same Position is not confirmed by Wikidata).
- Exclude from the bump any Tenure that still has an open (`PENDING`/`NEEDS_REVIEW`) proposal for the same `matchKey`/`entityId`: the Source disagrees with the stored Fact and a human has not decided, so it was not confirmed. (Held runs: do not bump the held run's changed docs at all; unchanged docs of a held run may be bumped since they matched.)
- A Tenure created or updated by an applied proposal gets `lastCheckedAt = checkedAt` (and `sourceId`) inside the same transaction in `apply/tenure.ts`.
- Never bump on a failed run, on a doc that was not fetched, or from a manual import (8.8 sets its own file date).
- No `ChangeProposal`, no `EntityEvent`, no `DataProvenance` row, no Neo4j event for a pure bump (it is not a data change). Put the bump in one transaction with `saveSnapshots`-style writes if cheap, else a single `updateMany` after apply; the bump is idempotent, so a crash between apply and bump only delays the date.
- Also set `Source.lastFetchedAt = checkedAt` and `fetchCount + 1` on a successful run.

Rejected: bumping from `fetch()` success alone (a changed doc that fails rules would show "checked" while unconfirmed), and a global `UPDATE ... WHERE source = 'wikidata'` (it would bump Facts outside the fetched scope).

### Shared types and functions

`shared/src/types/provenance.ts` (P1, exact):
```ts
export type Provenance = {
  source: { id: string; publisher: string; url: string; licence: string };
  sourceUpdated: string | null;   // ISO 8601
  lastChecked: string;            // ISO 8601
};
```
The frontend never computes or guesses these dates (P1). `lastChecked` is non-null in the type: `buildProvenance` returns `null` (no Provenance) for a Fact with no `lastCheckedAt`, and callers show the P11 "not available" copy. `publisher`/`licence` fall back to `source.name` and `""`-free handling: if `Source.licence` is null use `"not stated"` from `copy.ts`.

`shared/src/freshness.ts` (P2). Thresholds from CV-PRD 6.3, exported constants and the only place with day counts:
```ts
export const FRESHNESS_DAYS = {
  UNION_A:  { flag: 14, hide: null }, // Union, Parliament, State Tier A: daily check, never hide
  UNION_B:  { flag: 30, hide: null }, // Union, State Tier B: weekly check
  DISTRICT: { flag: 60, hide: 180 },
} as const;
export type Freshness = "fresh" | "flagged" | "hidden";
export function freshness(layer: Layer, tier: Tier, lastChecked: string | Date | null, now: Date): Freshness
```
- `Layer` and `Tier` types come from Story 8.3 (`Position.layer`/`tier`); import or re-declare in `shared/src/types/` exactly as 8.3 names them (see Open Question 1). Lookup: Layer DISTRICT -> district row; tier B -> 30; otherwise (Union, Parliament, State, tier A) -> 14.
- Boundaries: age in whole days = `floor((now - lastChecked) / 86_400_000)`; `age > flag` -> `flagged` (so exactly 14 days is still `fresh`, "unconfirmed for 14 days" flags after 14); `hide` not null and `age > hide` -> `hidden`; `lastChecked` null or in the future -> `flagged` for null (never checked is not "fresh"), future clamps to age 0. State the chosen `>` vs `>=` in the test names; if the PRD reading is "after 14 days", `>` is right.
- Local Body is out of scope ("not covered" is a coverage concern, not a freshness one).
- Dates are UTC; tests pass an explicit `now`.

`shared/src/copy.ts` (P11): one exported const object, i18n-ready (key to string, `en` only now):
`notAvailable: "not available"`, `notPublished: "not published by this legislature"`, `noSourcedAnswer: "No sourced answer found"`, `approximate: "approximate"`, `beta: "beta"`, `affidavitCaseDisclaimer` (text per CV-PRD; copy it verbatim from the PRD/UX spec, do not paraphrase; if no final wording exists, flag it, Open Question 5), plus `mayBeOutdated: "may be outdated"` (CV-UJ-1) and `licenceNotStated`. Exact casing as in the architecture list. No function logic; tests assert the keys exist and the strings are unique and non-empty, and that nothing else in `backend/src`/`frontend/src` hard-codes them (a grep test for the three most reused literals is enough).

### lib/data/provenance.ts (AC 6)

Path `backend/src/lib/data/provenance.ts` (II-6.1). It is a data-layer reader (P3: later `withSuppression()` from 8.5 wraps fact reads; leave a clear seam, do not implement suppression here).
- `buildProvenance(src: { id, name, publisher, url, urlPattern, licence } | null, sourceUpdatedAt: Date | null, lastCheckedAt: Date | null): Provenance | null` pure.
- `tenureProvenance(tenureIds: string[], now = new Date())`: one query `tenure.findMany({ where: { id: { in } }, select: { id, sourceUpdatedAt, lastCheckedAt, source: { select: {...} }, position: { select: { layer: true, tier: true } } } })`, returns `Map<id, { provenance: Provenance | null; freshness: Freshness }>`. Selective `select` only. No N+1.
- Source URL for a Fact: `urlPattern` is for building per-item links later; P1 `source.url` = `Source.url` (the register base) for now.
- Freshness uses the Position's Layer and Tier; a Tenure whose Position has null layer/tier (pre-8.3 backfill gaps) defaults to Tier A rule only if 8.3 guarantees non-null (it backfills all Positions per its AC 3); otherwise throw in tests, do not guess.

### Alias handling

- `PersonAlias` keyed `(personId, name, lang)`; `script` records the writing system (P8: `Person.name` stays as the primary Source spells it; aliases never replace it).
- `Proposal.aliases?: { name; lang; script }[]` is an input key: the person applier lists `aliases` in `inputKeys` (like tenure's `personQid`, so undo ignores it), reads it from `after.aliases`, strips it before `toData`, and writes `PersonAlias` rows on person `create` and `update`. `after` otherwise stays limited to stored Person columns. Validate each alias: non-empty name (max 200), `lang` 2 to 3 letters, `script` 4 letters; dedupe via `normalizeName()` but store as given.
- Matching (`updater/match.ts`) is NOT changed here (D15 moves it to SQL later); optionally add alias names to the JS candidate pool, but only if trivial: otherwise leave and note in Completion Notes.
- 8.7 adds the `aliases` hook to the adapter contract; wikidata-offices emits none today (Wikidata labels in `hi` would be a follow-up: do not add a new SPARQL query here).

### Testing

- Vitest, existing style (`fake-prisma.ts`, `app.inject` not needed). Add:
  - `shared` or backend: `freshness.test.ts` all rows of §6.3 incl. boundary days (13/14/15, 29/30/31, 59/60/61, 179/180/181, never-hide for Union/State), null `lastChecked`, future date; `copy.test.ts`; `provenance` type test through `tsc`.
  - `data/__tests__/provenance.test.ts`: null source, null lastChecked, district hidden, Tier B flagged.
  - `updater/__tests__/run.test.ts` additions (extend the file's helpers): (a) unchanged doc (same hash) bumps `lastCheckedAt` of in-scope Tenures only, creates no proposal, no `DataProvenance`, no `EntityEvent`; (b) failed run (`ZeroItemsError`, HTTP error) bumps nothing; (c) held run does not bump changed docs; (d) Tenure with an open `NEEDS_REVIEW` proposal is not bumped; (e) applied create/close sets `sourceId` and `lastCheckedAt`; (f) `Source.lastFetchedAt`/`fetchCount` updated once per successful run.
  - Person applier: `photoUrl` writes `fieldProvenance.photo`; `fieldProvenance` in `after` is rejected; alias create is idempotent and cascades on person delete.
- Migration check (manual, in a scratch DB restored from a backup, not part of CI): `prisma migrate diff --from-schema-datasource --to-schema-datamodel --exit-code` is clean after `migrate deploy`; the backfill row count matches. The CI workflow from 8.1 (`migrate deploy` on an empty DB) must still pass: the seed `INSERT` and backfill `UPDATE` must tolerate empty tables.

### Project Structure Notes

- Backend paths under `backend/src/`, Prisma under `backend/prisma/`, shared under `shared/src/` (epics path note). `@/types/*` maps to `shared/src/types/*` in both apps; `shared/src/freshness.ts` and `shared/src/copy.ts` sit at `shared/src/` root (II-6.1), so the `@/types/*` and `@/data/*` aliases do not reach them: add a path alias (for example `@shared/*`) in both `tsconfig` files and the vitest config, or import by relative path. Check `backend/tsconfig.json` and `frontend/tsconfig.json` and keep `npm run check:boundaries -w frontend` green (shared is allowed, it has no server imports).
- `shared/` has "no runtime deps": `freshness.ts` and `copy.ts` must be pure TS with no imports beyond types.
- `backend/prisma/migrations/` does not exist yet (8.1 creates it); this story's migration directory name is `<ts>_provenance_and_source` (II-6.1). If 8.3 migration timestamps come later than this one, order by merge, not name: do not edit applied migrations.
- Variance from the epic text: the epic lists `data/accountability.ts` as a DataProvenance consumer; the grep shows it is not. Corrected here; the inventory lists the real ones (apply.ts, observability/freshness.ts, tests, docs).
- `Tenure` rows created by `tenure.service.ts` (manual API) and `prisma/seed.ts:783` have no Source: they stay null until Story 8.8 (hand entry) or a later seed pass sets them.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.4]
- [Source: _bmad-output/planning-artifacts/architecture.md#D11, D13, P1, P2, P8, P11, V8, II-6.1]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md#CV-FR-16, §6.3 Freshness thresholds, §6.4 Source terms]
- [Source: backend/prisma/schema.prisma#DataSource, DataProvenance, Tenure, Person, ExternalId, SourceSnapshot, UpdateRun]
- [Source: backend/src/lib/updater/run.ts, apply/apply.ts, apply/tenure.ts, apply/person.ts, adapters/wikidata-offices.ts, fetch.ts]
- [Source: backend/src/lib/observability/freshness.ts, alert-engine.ts]
- [Source: CLAUDE.md#API Route Requirements, Architecture Notes]

## Open Questions

1. **Layer and Tier type names.** 8.3 is not written yet: confirm the `Position.layer` enum values (UNION, PARLIAMENT, STATE, DISTRICT?) and tier values (A, B) and where the shared type lives, then use them verbatim in `freshness()`. Parliament is grouped with Union/State Tier A per §6.3 row 1.
2. **Tenures without a Source** (manual API, `seed.ts`): show no provenance line, or a "not available" line, or fail a check? Proposed: `buildProvenance` returns null and the Person page shows `copy.notAvailable`; `freshness` for a null `lastChecked` returns `flagged`. Confirm with Kush.
3. **Photo licence and author.** The updater has only the Commons file name. Fetching licence/author needs a Commons API call (new fetch path, 8.7 polite fetch). This story stores `licence: "unknown"`; is a follow-up story or an extra step in 8.14 preferred? PersonTemplate must not render a photo without a licence per V8.
4. **sourceUpdatedAt for Wikidata.** No per-statement modified date is read. Options: leave null (proposed), or add `schema:dateModified` of the holder item to the SPARQL (one more optional triple, changes the doc hash and the 5.4 fixtures). Confirm null is acceptable for CV-FR-16 ("when known").
5. **Affidavit-case disclaimer wording** for `copy.ts`: take it verbatim from the PRD/UX spec; if it does not exist yet, ship a placeholder key flagged TODO or defer the key to the story that needs it (Epic 10).
6. **Held and review interplay.** Proposed: a Tenure with an open review proposal is not bumped. If a Wikidata error (CJI and CEC have two open statements, per Story 5.4) leaves proposals open for weeks, those Tenures will flag "may be outdated" after 14 days. Is that desired (honest) or should the unaffected sibling Tenure be bumped? Proposed: honest.
7. **Applying the `DataProvenance` write:** keep writing it (proposed, zero risk) or stop now to avoid double bookkeeping? Stopping changes `run.test.ts`, `review.test.ts` and `getProvenanceSummary()`.
8. **Source rename approach.** `@@map("DataSource")` keeps the table name, but the Prisma model is `Source`; confirm Kush prefers that over a real `ALTER TABLE ... RENAME TO "Source"` (also safe, renames the FK constraint names, a bigger diff for the same result).

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 8 patch, 6 defer, rest dismissed.

- [x] [Review][Patch] `checkedScope` confirmed every Wikidata Tenure of the Position, even one whose statement the doc no longer has: now only statements present in the doc; query by Position first (no full ExternalId scan) [backend/src/lib/updater/adapters/wikidata-offices.ts]
- [x] [Review][Patch] A proposal approved days later moved `lastCheckedAt` back to its old run start: never moves backwards [backend/src/lib/updater/apply/tenure.ts]
- [x] [Review][Patch] Disputed-row check counted non-tenure proposals: filtered to `entityType: "tenure"` [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] A run with no docs could create a Source with an empty URL: no create without a doc URL [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] A `pending` Source showed its licence as if granted: licence only for `open`/`granted` [backend/src/lib/data/provenance.ts]
- [x] [Review][Patch] Null Position layer/tier silently took the Union rule: throws (Dev Notes "do not guess") [backend/src/lib/data/provenance.ts]
- [x] [Review][Patch] Undo marker was a string literal in two files: `UNDO_NOTE` constant [backend/src/lib/updater/apply/types.ts, apply.ts, undo.ts]
- [x] [Review][Patch] Missing test: alias cascade on person delete (real Postgres, `updater.integration.test.ts`); tests for each patch above
- [x] [Review][Defer] Aliases deduped by `normalizeName` in a proposal but keyed by the raw name in the DB: near-duplicates across runs — deferred to D15 (normalized search columns)
- [x] [Review][Defer] Undo leaves `fieldProvenance` of the reverted field as it was — deferred, low impact (undo is rare; the Source was still the last writer)
- [x] [Review][Defer] `LOCAL_BODY` uses the Union/State rule (never hidden): PRD §6.3 has no Local Body row — deferred until Local Body coverage exists
- [x] [Review][Defer] Backfill fallback `startDate` when no applied run exists — deferred, did not occur on prod (all 153 got the last applied run)
- [x] [Review][Defer] P11 hard-code guard scans the new files only; existing UI copy predates P11 — deferred
- [x] [Review][Defer] `fieldProvenance` merge is read-then-write (lost update if two applies hit one Person at once) — deferred, one worker (concurrency 1)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), 2026-12-16

### Debug Log References

- Migration `20261216205757_provenance_and_source` generated with `migrate dev --create-only` on a scratch Postgres 16: only `ADD COLUMN`, `CREATE TABLE "PersonAlias"`, indexes and FKs (the `@@map("DataSource")` rename emits no table SQL). Seed `INSERT ... ON CONFLICT (name)` and the Tenure backfill appended to the same file. Prisma rewrote `migration_lock.toml` again; reverted.
- Backup before prod: `~/backups/loktantra/loktantra-20261216-210152-pre-8-4.dump` (368K, 357 entries).
- Rehearsal on that dump restored into a scratch DB: migration applied, the existing `wikidata-offices` row kept its id (its per-item `url` became `https://www.wikidata.org`), 153 Tenures backfilled = 153 `wikidata-stmt` ExternalIds, `lastCheckedAt` = last applied run (2026-12-16 18:16:40), `sourceUpdatedAt` all null, 299 `DataProvenance` rows still joined, `migrate diff --exit-code` 0, re-run of `migrate deploy` a no-op.
- Integration tests on the scratch DB: `updater.integration.test.ts` + `seed-jurisdictions.integration.test.ts` 8/8.

### Completion Notes List

- Open questions, taken as proposed in the story (Kush may revise): Q1 enum names from 8.3 (`PositionLayer` UNION/PARLIAMENT/STATE/DISTRICT/LOCAL_BODY, `PositionTier` A/B), re-declared as string unions in `shared/src/types/provenance.ts`; Q2 no Source or no check gives `provenance: null` (show `copy.notAvailable`) and `freshness` flagged; Q3 photo `licence: "unknown"`, `author: null`, `url` = Commons file page (no Commons fetch yet); Q4 `sourceUpdatedAt` null for Wikidata; Q5 no affidavit disclaimer in `copy.ts` (no approved wording exists in the PRD/UX spec; add it with Epic 10); Q6 a Tenure with an open proposal is not bumped (honest flag); Q7 `DataProvenance` still written; Q8 `@@map` rename kept.
- `freshness()` boundaries: flagged when age > flag days (day 14 of Tier A is fresh), hidden when age > 180 (District). Never checked = flagged; future = age 0. `LOCAL_BODY` follows the Tier rule (out of scope per the story).
- `lastCheckedAt` (AC 7): `runAdapter` calls `markChecked()` after apply for every fetched doc (all docs of an applied run, unchanged docs only of a held run, nothing on a failed run): `SourceAdapter.checkedScope(doc)` lists the rows a doc confirms with their matchKey; rows with an open (PENDING/NEEDS_REVIEW) proposal or a FAILED one of this run are skipped. It also sets `Source.lastFetchedAt` and `fetchCount + 1`, so the admin freshness table and the `stale-data` alert are true now. Its errors are logged, not run failures. Applied writes set `sourceId` + `lastCheckedAt = run start` in the same transaction; an undo (`reviewNote` "undo of ...") is not a check and leaves `lastCheckedAt` alone.
- Fixed the bug-in-waiting: an unregistered Source is now created with its base URL (`origin(sourceUrl)`), not an item URL.
- Aliases: `Proposal.after.aliases` (person applier `inputKeys`), validated (name 1-200, lang 2-3 lowercase letters, script ISO 15924 shape), deduped by `normalizeName` + lang, upserted on `(personId, name, lang)`. `match.ts` unchanged (aliases not in the JS candidate pool; D15 moves matching to SQL later).
- `@shared/*` alias (backend/frontend tsconfig + vitest) for `shared/src/freshness.ts` and `copy.ts`; shared tests live in the backend (no new dependency or script).
- No new endpoint, so no `app.inject` test. Backend has no lint script.
- Deploy: migration applied on the VM with the direct-deploy command (backup above taken first).

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261216205757_provenance_and_source/migration.sql (new)
- backend/src/lib/data/provenance.ts (new)
- backend/src/lib/data/__tests__/provenance.test.ts (new)
- backend/src/lib/data/__tests__/freshness.test.ts (new)
- backend/src/lib/observability/alert-engine.ts
- backend/src/lib/observability/freshness.ts
- backend/src/lib/updater/types.ts
- backend/src/lib/updater/run.ts
- backend/src/lib/updater/apply/apply.ts
- backend/src/lib/updater/apply/types.ts
- backend/src/lib/updater/apply/person.ts
- backend/src/lib/updater/apply/tenure.ts
- backend/src/lib/updater/adapters/wikidata-offices.ts
- backend/src/lib/updater/adapters/__tests__/wikidata-offices.test.ts
- backend/src/lib/updater/__tests__/provenance.test.ts (new)
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/__tests__/run.test.ts
- backend/src/lib/updater/__tests__/updater.integration.test.ts
- backend/tsconfig.json, backend/vitest.config.ts, frontend/tsconfig.json, frontend/vitest.config.ts
- shared/src/types/provenance.ts (new), shared/src/types/index.ts, shared/src/freshness.ts (new), shared/src/copy.ts (new)
- docs/database-schema.md, docs/etl-pipelines.md

## Change Log

- 2026-12-16: Story 8.4 implemented: Source register, Tenure/Person provenance, PersonAlias, freshness and copy, lastCheckedAt rule, backfill of 153 Wikidata Tenures. Status review.
