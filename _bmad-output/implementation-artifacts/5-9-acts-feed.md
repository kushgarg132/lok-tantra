# Story 5.9: Acts Feed

Status: done

## Story

As a user, I want newly enacted Acts to appear on their own, so that the legislation pages stay current.

**Implements:** FR-10

## Acceptance Criteria

1. Adapter `india-code` reads the India Code act listing; weekly.
2. Proposes new Act; links to a Bill on exact normalized title match; AI summary (reviewed).
3. Rule: `year` equals the year of `enactedOn`.
4. Vitest with saved listing: new act, act linked to bill, year mismatch rejected.
5. The existing acts page shows each record's source link and last-updated date, read from `DataProvenance`.

## Context (from the codebase, 2026-12-18, base bb31809)

- **Models** (`backend/prisma/schema.prisma`): `Act { id, title, year Int, enactedOn DateTime, bill Bill?, createdAt }`, no summary, no source columns, no rows seeded. `Bill { ..., summary String?, actId String? @unique → Act (ON DELETE SET NULL) }`: the link lives on Bill. Story 5.8 (`prs-bills`, in parallel) fills Bills; this story uses the Bill model as it is.
- **"Existing acts page"**: there is none. No Act route in `backend/src/routes/`, no acts page in `frontend/src/app/` (the Parliament panel's bills are static data). AC 5 therefore needs a small read route and page (D-5).
- **DataProvenance** (deprecated by 8.4 for Tenures/Persons, still written by `apply/apply.ts` for every applied proposal): `entityType`, `entityId`, `sourceId → Source`, `fetchedAt` (run start), `rawData: { sourceUrl, proposalId }`. Acts have no row-level provenance columns, so AC 5 reads this table, as the AC says.
- **Source register** (`DataSource`): rows are upserted by adapter id on first apply (`permissionStatus: "unknown"`). Story 5.6 registered `myneta` by migration; this story registers `india-code` the same way.
- **Updater**: `SourceAdapter` (`updater/types.ts`), strict schemas (`proposalSchema` in `contract.ts`), runner `run.ts`, appliers `apply/` keyed by entityType, rules `rules/` keyed by entityType. AI (Story 5.7, `docs/etl-pipelines.md` §4c): the feed adds `ai: [{ kind: "act", field: "summary", text }]` and opts in with the 5th `proposalSchema` argument; the runner fills `after.summary` (or sets it to null while pending), adds `ai_review`, keeps the row in review. The applier must accept `summary` null or absent. No `latestWins`.
- **Network**: only `httpGet` (`fetch.ts`): robots.txt per origin, 1 req/s, generic project User-Agent. A robots.txt answering 5xx disallows the whole origin (retried after 5 min).
- **Probe (2026-12-18)**: `indiacode.nic.in` and `www.indiacode.nic.in` answer 301 → `https://indiacode.gov.in`; `https://indiacode.gov.in/robots.txt` answered **HTTP 500**. Under RFC 9309 and `httpGet` that disallows the site, so no listing or act page was fetched (3 requests in total). The fixtures are hand-written from India Code's DSpace layout (browse table: Enactment Date | Act Number | Short Title | View; item page: label/value metadata table with Long Title). They must be checked against real pages before the first run.

## Decisions

- **D-1 Fetch.** One listing page (Central Acts, newest first, 20 rows), then the item page of each row. `fetch()` reduces each item page to `{ handle, title, number, enactedOn, longTitle }` (JSON doc `act:<handle>`), as `myneta` does: snapshots and `parse()` never see the page. The listing doc carries the rows only, for the zero-items check. Weekly, Monday 05:15.
- **D-2 Identity.** `ExternalId { entityType: "act", system: "india-code", value: <handle> }`, written by the Act applier on create and removed by apply.ts on undo (delete). `parse()` reads Prisma (as `wikidata-offices` and `myneta` do, never writes): an Act already mapped, or an Act with the same normalized title and year, is not proposed. matchKey `india-code:<handle>`.
- **D-3 Bill link.** `normTitle`: lower case, no leading "the", the trailing `, YYYY` dropped, the word "bill" read as "act", punctuation and extra spaces dropped. A Bill links when it is the only unlinked Bill (`actId` null) with the same normalized title whose title year (if any) is not after the Act's year. Then `after.billId`; otherwise `billId: null`. The applier re-checks that the Bill exists and is unlinked; undo unlinks it.
- **D-4 AI summary.** Text for the model: the short title and the Long Title ("An Act to ..."), official text. Always reviewed (runner). Summaries stay pending on the VM until an OmniRoute key exists.
- **D-5 Acts page (AC 5).** `GET /api/acts` (limit ≤ 100, offset; no large text beyond the summary) with, per Act, `source: { url, lastUpdated }` from its latest DataProvenance row (`rawData.sourceUrl`, else the Source URL; `fetchedAt`). A small `/acts` page lists them. Not added to the main navigation (shared file; owner call).
- **D-6 Rules** (`rules/act.ts`): `no_title` (empty title), `year_mismatch` (`year` ≠ UTC year of `enactedOn`).
- **D-7 Schema.** Additive: `Act.summary String?`; Source row `india-code` (`permissionStatus: "open"`, no licence stated), `ON CONFLICT DO NOTHING`.

## Tasks

- [x] T1 Migration `20261218192000_act_summary_india_code`: `Act.summary`, Source row (D-7)
- [x] T2 Adapter `india-code`: `listingOf`, `actPageOf`, `normTitle`, fetch/parse, registered (D-1–D-4)
- [x] T3 Rules `act` + applier `act` (create, delete for undo; bill link) (D-2, D-3, D-6)
- [x] T4 Tests: fixtures (listing + act pages), new act, linked to bill, year mismatch rejected, applier + undo, privacy allow-list entry
- [x] T5 `GET /api/acts` + test; `/acts` page (D-5)
- [x] T6 Docs (`docs/etl-pipelines.md` §2)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- AC 1: adapter `india-code`, cadence `15 5 * * 1`, registered in `ADAPTERS`. Listing + item pages through `httpGet`; `fetch()` reduces each item page to JSON (D-1). A failing item page is skipped; a robots refusal or a 429/503 with Retry-After stops the run.
- AC 2: `act` create with `ai: [{ kind: "act", field: "summary" }]` (schema opts in with the 5th `proposalSchema` argument; `summary` optional/nullable; no `latestWins`). Bill link by `normTitle` (D-3). Already mapped or stored Acts are not proposed (D-2).
- AC 3: rules `no_title`, `no_enacted`, `year_mismatch` (`rules/act.ts`).
- AC 4: `adapters/__tests__/india-code.test.ts` (11 tests): pages parsed, fetch reduction, skip/stop on errors, contract, new act, act linked to bill (and the later-year / linked / ambiguous Bills not linked), year mismatch rejected, mapped/stored acts skipped, run → review with summary pending (AI off) → approve → Act, ExternalId, Bill link and DataProvenance → undo removes all; reviewer's summary stored; a Bill linked meanwhile fails the apply. Privacy allow-list has the adapter's fixture.
- AC 5: there was no acts page. Added `GET /api/views/acts` (`limit` ≤ 100, `offset`; source link = `rawData.sourceUrl` of the latest DataProvenance row, else the Source URL; last updated = its `fetchedAt`) and a server-rendered `/acts` page (newest 100). `Act` joined `FACT_ENTITIES` so it can be hidden (Story 8.5); the contract test covers `acts.getActsView` and the view.
- Migration `20261218192000_act_summary_india_code`: `Act.summary TEXT` + Source row `india-code` (`open`, no licence text, `ON CONFLICT DO NOTHING`). Additive only. Checked on a throwaway Postgres 16: `migrate deploy` of all migrations, then `migrate diff` against the schema was empty.
- **Fixtures are hand-written.** Probe: `indiacode.nic.in` → 301 → `indiacode.gov.in`, whose `robots.txt` answered HTTP 500 (3 requests in total, no listing fetched). `httpGet` treats that as "disallow all", so on the VM the run fails with a robots refusal until India Code fixes it. `LISTING_URL`, `listingOf` and `actPageOf` must be checked against real pages first (`docs/etl-pipelines.md` `#india-code`).
- AI is off on the VM (no OmniRoute key), so every Act proposal waits with "AI summary pending"; a reviewer may write one or use "Approve without AI field".
- Not done (owner call): `/acts` is not in the main navigation; the review screen's entity-type filter (`UpdateReview.tsx` `ENTITY_TYPES`) does not list `act` (the queue still shows the rows); the worker's legacy `INDIA_CODE_API` health probe still points at `api.indiacode.nic.in`.
- Checks: `npm test -w backend` 1379 passed / 27 skipped; `npm run typecheck -w backend` and `-w frontend` clean; `npm test -w frontend` 288 passed; `check:boundaries` ok; `next build --webpack` ok (`ƒ /acts`).

### Review Findings (2026-12-18)

**Decision (owner default):** the parser was never checked against real India Code pages (robots.txt answered 500). `india-code` is taken off the weekly schedule (`manualOnly`: no job scheduler, a run only through `scripts/source-job.ts run india-code`). `docs/etl-pipelines.md#india-code` says how to check the parser against real pages and re-enable the schedule.

- [x] [Review][Patch] A hidden `Act.enactedOn` or `Act.year` 500'd the view: `Act: enactedOn, year, title` added to `WHOLE_ROW_FIELDS`; contract test for a field-hidden Act.
- [x] [Review][Patch] Bill link: only a Bill whose title year is the Act year or the year before; a yearless Bill title is ambiguous (no link); lapsed, withdrawn or negatived Bills skipped; `after.billTitle` shown to the reviewer (an input key, not stored).
- [x] [Review][Patch] Year: falls back to the UTC year of `enactedOn`; the applier takes a numeric-string year; a null year is `no_year`, not `year_mismatch`; the title duplicate check is skipped when the year is unknown (the Act goes to review).
- [x] [Review][Patch] Robots refusals and HTTP 401/403/451 no longer burn retries or raise a dlq alert each run: `UnrecoverableError` with prefix `fetch-refused:` and one open `updater.fetch-refused` warning per adapter (generic, `worker/source-sync.ts`; shared `alertOnce` with zero-items). Tested.
- [x] [Review][Patch] More than half the item pages failing (or all of them) fails the run.
- [x] [Review][Patch] Paging: listing pages read back until a page holds a known row (mapped or proposed), at most `MAX_PAGES` = 5 (100 Acts); docs `listing:<n>`.
- [x] [Review][Patch] Duplicates at apply: the applier re-checks the India Code id and title + year before `act.create`.
- [x] [Review][Patch] Bill link race: `bill.updateMany({ where: { id, actId: null } })`, count 0 fails the apply.
- [x] [Review][Patch] Undo unlinks only the Bill the original create linked (`after.billId` of the undone proposal).
- [x] [Review][Patch] Summary later: a mapped Act with a null summary is read again (`refresh` doc) and gets a summary-only `update` (`after: { label, summary }`, same AI request, reviewed). The applier writes only a missing summary; undo sets it back to null. Limit: after a rejected or failed summary update, the next one comes only when the item page changes.
- [x] [Review][Patch] Dates: `isoDate` and the applier use the round-trip check (`day()`), so 31-Feb is refused.
- [x] [Review][Patch] A whitespace-only summary becomes null in the DB and in the proposal's `after`, so undo's comparison holds.
- [x] [Review][Patch] Bounded queries in parse: Acts by year (`take` 500), Bills by title year (`endsWith`, `take` 200); fetch's lookups are by the page's handles.
- [x] [Review][Patch] No Long Title: no AI request from the short title alone; the create goes to review with `no_long_title`.

Dismissed: the migration's `ON CONFLICT ("name")` safety (the unique name index exists; verified on a throwaway Postgres in 5.6); DSpace nested-table parsing (re-checked against real pages before the schedule is re-enabled, per the Decision).

Checks after the patches: `npm test -w backend` 1385 passed / 27 skipped; `npm run typecheck -w backend` clean. Frontend and migration unchanged.

### Change Log

- 2026-12-18: Story created and implemented (india-code feed, Act applier and rules, `/api/views/acts`, `/acts`).
- 2026-12-18: Review patches applied (14); feed made manual-only (owner default decision); status done.

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261218192000_act_summary_india_code/migration.sql
- backend/src/lib/updater/adapters/india-code.ts
- backend/src/lib/updater/adapters/index.ts
- backend/src/lib/updater/adapters/__fixtures__/india-code/listing.html
- backend/src/lib/updater/adapters/__fixtures__/india-code/act-19868.html
- backend/src/lib/updater/adapters/__fixtures__/india-code/act-19842.html
- backend/src/lib/updater/adapters/__fixtures__/india-code/act-20001.html
- backend/src/lib/updater/adapters/__tests__/india-code.test.ts
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts
- backend/src/lib/updater/apply/act.ts
- backend/src/lib/updater/apply/index.ts
- backend/src/lib/updater/rules/act.ts
- backend/src/lib/updater/rules/index.ts
- backend/src/lib/updater/types.ts
- backend/src/worker/source-sync.ts
- backend/src/worker/__tests__/source-sync.test.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/data/acts.ts
- backend/src/lib/data/suppression.ts
- backend/src/lib/data/__tests__/suppression.contract.test.ts
- backend/src/routes/views/acts.ts
- backend/src/routes/views/index.ts
- backend/src/routes/__tests__/acts-view.test.ts
- shared/src/types/views/acts.ts
- frontend/src/app/acts/page.tsx
- docs/etl-pipelines.md
