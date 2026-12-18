# Story 5.9: Acts Feed

Status: in-progress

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

- [ ] T1 Migration `20261218192000_act_summary_india_code`: `Act.summary`, Source row (D-7)
- [ ] T2 Adapter `india-code`: `listingOf`, `actPageOf`, `normTitle`, fetch/parse, registered (D-1–D-4)
- [ ] T3 Rules `act` + applier `act` (create, delete for undo; bill link) (D-2, D-3, D-6)
- [ ] T4 Tests: fixtures (listing + act pages), new act, linked to bill, year mismatch rejected, applier + undo, privacy allow-list entry
- [ ] T5 `GET /api/acts` + test; `/acts` page (D-5)
- [ ] T6 Docs (`docs/etl-pipelines.md` §2)

## Dev Agent Record

### Completion Notes List

### File List
