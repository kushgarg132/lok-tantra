# Story 5.8: Bills Feed

Status: done

## Story

As a user,
I want new bills and bill status changes to appear on their own,
so that the bills pages stay current.

**Implements:** FR-10 (Architecture Decision 8; AI per Story 5.7 / NFR-7).

## Acceptance Criteria

1. Adapter `prs-bills` reads the PRS bill tracker and sansad.in bill pages; daily.
2. Proposes new Bill and Bill status changes; new Bills get an AI summary via Story 5.7 (reviewed).
3. Rules: status moves only forward in the defined order; non-empty title.
4. Vitest with saved pages: new bill, status advance, backward status rejected.
5. The existing bills page shows each record's source link and last-updated date, read from `DataProvenance`.

## Decisions

- **D-1 Source: PRS Bill Track only; sansad.in not read (deviation from AC 1, owner to confirm).** `https://prsindia.org/billtrack` is one server-rendered page with every tracked bill (980 rows on 2026-12-18: title, link, PRS status). Each bill page (`/billtrack/<slug>`) gives the Ministry, a dated timeline ("Introduced / Lok Sabha / Aug 10, 2026", "Passed / Rajya Sabha / …"), PRS's description and the "Bill Text" PDF link. sansad.in's bill list (`/ls/legislation/bills`) is a Next.js page whose server HTML holds only labels; the bills load from an undocumented API in the browser, so there is no page to read and no shape to write a fixture from. PRS takes its dates from Parliament's records. Owner may later ask for a sansad.in cross-check once its API is documented.
- **D-2 Scope: Parliament bills titled 2024 or later** (the 18th Lok Sabha onward, as the existing page's "Recent Bills — 18th Lok Sabha"). PRS statuses kept: Pending, Introduced, In Committee, Passed, Lapsed, Withdrawn, Negatived, Introduced-Negatived. Not bills: Draft, Rules, Model Act, Ordinance: In force, Repromulgated, Replaced by an Act (ordinances), Report, Infructuous. On 2026-12-18 that is ~73 bills.
- **D-3 Polite fetch.** PRS's robots.txt sets `Crawl-delay: 10`; `httpGet` honours it. One listing request a day, plus a bill page only for a bill that is new to us or whose stored status can still move (not `passed`, `enacted`, `lapsed`, `withdrawn`, `negatived`) and is not already the listing's. Cap 60 bill pages a run (10 minutes); the rest wait for the next day. The first run reads ~73 pages over two days.
- **D-4 Status order** (`BILL_STATUSES`, the existing page's vocabulary plus `passed` and `negatived`): `introduced` < `committee` < `passed-ls` | `passed-rs` < `passed` (both Houses) < `enacted`; `lapsed`, `withdrawn`, `negatived` are final. Derived from the bill page: a House with a "Passed" entry wins over committee (a bill passed by one House and sent to the other's committee is `passed-<house>`); both Houses passed is `passed`; PRS's Lapsed / Withdrawn / Negatived labels are final. The feed never writes `enacted` (PRS does not report assent apart from the Act link); Story 5.9 links Acts.
- **D-5 Rule `status_backward`:** an update whose status ranks below the stored one, the other House at the same rank (`passed-ls` to `passed-rs`), or any change out of a final status. Rule `title_empty`: a blank title. Both send the proposal to review. The applier repeats the order check on every non-undo update, since an approval may come after a later status applied.
- **D-6 Identity.** A bill's PRS slug is its id: `ExternalId(entityType "bill", system "prs-bill", value <slug>)`, written by the applier on create (and removed by apply.ts on an undo's delete). `matchKey` is `prs-bill:<slug>`. No Bill schema change.
- **D-7 Proposals.** New bill: `create` with `title`, `type`, `introducedIn`, `introducedOn`, `status`, `ministry`, `fullTextUrl`, plus `ai: [{ kind: "bill", field: "summary", text }]`; always reviewed (`ai_review`). Known bill: `update` with `{ status }` only; the runner drops it when unchanged.
- **D-8 What the model reads.** `httpGet` returns text, so the Bill Text PDF cannot be read yet. The model reads the bill's title and PRS's description from the bill page (CC BY 4.0), which restates the bill's provisions. shortcut: upgrade to the PDF text once `httpGet` can return bytes (Story 5.11 needs the same for judgments). A bill page without a description gets no AI request; the create is then not reviewed for AI.
- **D-9 Type.** Bill.type from the title only: `constitutional` ("Constitution (…Amendment) Bill"), `money` ("Appropriation"), `finance` ("The Finance Bill"), else `bill` (not classified: a Money Bill certificate is not read). The page shows no type badge for `bill`.
- **D-10 AC 5 page.** The "existing bills page" is the Parliament tab of `/democracy-live` (`ParliamentPanel`, static `BILLS` from `shared/src/data/live`). New view `GET /api/views/bills` (bills with their latest `DataProvenance`: `rawData.sourceUrl` and `fetchedAt`, plus the Source's publisher); the page fetches it server-side and the panel shows stored bills with "Source: PRS Legislative Research · Updated <date>". With no stored bills it keeps the static list, labelled as sample data. Bill becomes a Fact entity (`FACT_ENTITIES`), read through `lib/data/bills.ts` with `withSuppression()`.
- **D-11 Source row** `prs-bills` by data migration `20261218190000_prs_bills_source` (publisher PRS Legislative Research, CC BY 4.0, `permissionStatus: "open"`, as `activity`).
- **D-12 Cadence** daily 05:15 (`15 5 * * *`).

## Tasks / Subtasks

- [x] T1 Adapter `prs-bills`: listing parse, bill page reduce, fetch selection and cap, parse to create/update proposals with AI request (AC 1, 2; D-1–D-3, D-6–D-9)
- [x] T2 Rules `bill` (`title_empty`, `status_backward`) with a prepare step loading stored statuses (AC 3; D-4, D-5)
- [x] T3 Applier `bill`: load/create/update/delete, ExternalId on create, forward check (D-5, D-6)
- [x] T4 Register adapter, rules, applier; Source row migration (D-11)
- [x] T5 Tests with saved PRS pages: new bill, status advance, backward status rejected, listing filter, fetch selection, applier; privacy allowlist fixture (AC 4)
- [x] T6 `GET /api/views/bills`, `lib/data/bills.ts` (suppression), shared type, ParliamentPanel shows source link and updated date (AC 5; D-10)
- [x] T7 `docs/etl-pipelines.md` adapter section

## Dev Notes

- Updater: `backend/src/lib/updater/` (`run.ts`, `types.ts`, `contract.ts` `proposalSchema(entityType, op, after, person, ai)`); adapters registry `adapters/index.ts`, appliers `apply/index.ts`, rules `rules/index.ts`. Pattern to copy: `adapters/activity.ts` (PRS, CSV) and `adapters/myneta.ts` (cheerio, page reduce in `fetch()`, skip-and-log failed pages).
- AI (Story 5.7, `docs/etl-pipelines.md` §4c): `ai: [{ kind: "bill", field: "summary", text }]` with `proposalSchema(..., true)`; never `latestWins`; `after` must not require `summary`; the applier accepts `summary: null` or missing. The runner fills it; AI is off on the VM, so summaries stay pending.
- apply.ts writes `DataProvenance` (`fetchedAt` = run start, `rawData.sourceUrl`) for every applied proposal: AC 5 reads the latest row per bill.
- Tests: `__tests__/fake-prisma.ts` (no orderBy), `adapters/__tests__/privacy-allowlist.test.ts` needs a fixture per adapter; `lib/data/__tests__/suppression.contract.test.ts` classifies every `lib/data` export and hits every `/api/views/*`.
- Fixtures: `adapters/__fixtures__/prs-bills/` from pages fetched 2026-12-18 (generic UA, Crawl-delay honoured, 3 PRS requests + 2 sansad.in requests); trimmed to the parts parsed. Variants for status cases are edits of the real page (README there).
- Parallel stories 5.9 (`india-code`) and 5.11 (`sci-judgments`) also add to the registries: keep edits to appended lines.

### References

- `_bmad-output/planning-artifacts/epics.md` Story 5.8, FR-10
- `_bmad-output/implementation-artifacts/5-7-ai-wrapper-plain-language-summaries.md`
- `docs/etl-pipelines.md` §2, §4c, §5

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- Adapter `prs-bills` (`adapters/prs-bills.ts`): `listingOf`, `inScope`, `pageOf` (reduce), `statusOf`, `typeOf`, `needsPage`, `isBackward`; `fetch()` reads the listing and at most `MAX_PAGES` (60) bill pages; `parse()` gives a `create` with `ai` (summary) for a new bill, an `update { status }` for a known one. Not `latestWins`; schema built with `proposalSchema(..., false, true)`.
- Rules `rules/bill.ts` (`title_empty`, `status_backward`, prepare loads stored statuses); applier `apply/bill.ts` (create + `ExternalId prs-bill:<slug>`, update with the order check on non-undo writes, delete for undo). Registered by appended lines in `adapters/index.ts`, `apply/index.ts`, `rules/index.ts`; `fake-prisma.ts` gains a `bill` model.
- The run guard's default 25% update ratio applies to the feed's bill count: while few bills are stored, a status change holds the run for a human. Left as is.
- Known limit: if a bill's status moves while its `create` still waits for review, the next run proposes a second `create`; approving the newer one and then the older fails cleanly (`ExternalId … already maps`), so reject the older one.
- Fixtures: 3 PRS requests (robots.txt, listing, one bill page) and 2 sansad.in requests (robots.txt: 404; the bill list page: labels only, JS-loaded data). No sansad.in fixture (D-1).
- Migration `20261218190000_prs_bills_source`: data only (Source row, idempotent upsert). Checked on a throwaway `postgres:16-alpine` (127.0.0.1:5451): `migrate deploy` applies all migrations, `migrate diff` against the schema is empty, row present; container stopped. No schema change.
- AC 5: `lib/data/bills.ts` `getBillsView()` (suppression via `Bill` in `FACT_ENTITIES`, classified in the contract test with a hidden fixture), `GET /api/views/bills`, `shared/src/types/views/bills.ts`; `/democracy-live` is now `force-dynamic` and passes the bills to `ParliamentPanel`, which shows each with "Source: <publisher link> · Updated: <date>"; with none stored it keeps the static list, marked "Sample list".
- Tests: `prs-bills.test.ts` 16 (listing/page/status/order, fetch selection, cap, failures, new bill with AI pending + approve + provenance, no description, status advance auto-applied, backward status to review, unchanged not proposed, rules, older approval refused + undo, undo of create); `lib/data/__tests__/bills.test.ts` 1; privacy allow-list fixture; contract test (+Bill). Frontend `parliament-panel.test.tsx` 3.
- Checks: backend 1383 passed, 27 skipped; backend typecheck clean; frontend 291 passed; frontend typecheck clean; `check:boundaries` ok; `next build --webpack` ok (`/democracy-live` dynamic).
- Owner decisions: (1) D-1, sansad.in not read (AC 1 deviation); (2) D-8, the model reads PRS's description, not the Bill Text PDF, until `httpGet` returns bytes; (3) D-2 scope from 2024.
- Deploy: pull the deploy clone, build backend + worker, `prisma migrate deploy` (adds the `prs-bills` Source row), `up -d backend worker`. The worker registers the daily 05:15 schedule at start. First run reads ~60 bill pages (~10 min), the rest the next day; every new bill waits in `/admin/updates` with "AI summary pending" (AI off) until approved (or "Approve without AI field").

### Review Findings (2026-12-18)

Decisions (owner defaults; the owner may revisit):
- D-1: sansad.in is not read (its bill list is browser-only, from an undocumented API). PRS only.
- D-2: scope is bills titled 2024 or later.
- D-8: the AI reads the title plus PRS's description, not the Bill Text PDF.

- [x] [Review][Patch] No duplicate creates. A slug with an open (PENDING / NEEDS_REVIEW) proposal is not fetched. The reduced doc carries the stored status, so a decision makes the next read count as changed.
  - Chosen option: emit nothing while a create waits, rather than supersede. After approval, the next run reads the page and proposes the current status, so no stale state stays.
  - A rejected create comes back only when the page changes: the snapshot hash and `turnedDown`.
  - Tests: page changed while waiting, then approval, then update; rejected create, unchanged, changed.
- [x] [Review][Patch] Page cap fairness: pages never read come first, then a daily rotation over the rest (`pickPages`).
  - Deviation: rotation, not "oldest `SourceSnapshot.fetchedAt`". `saveSnapshots` only moves `fetchedAt` when a page changes, so oldest-first would read the same unchanged pages every day.
  - Test: the bills past 60 are read on the next run, and all are read within two days.
- [x] [Review][Patch] Run guard: `maxUpdateRatio: 1`. The test padding of extra ids is dropped.
- [x] [Review][Patch] `status_backward` override: the applier skips the order check when the approved proposal carries `status_backward`. Tests: the flagged correction applies; an unflagged backward update is refused.
- [x] [Review][Patch] A page without a description still goes to review, with a title-only `ai` request.
- [x] [Review][Patch] The update op carries `title`, `ministry` and `fullTextUrl` as well as `status`, and `title_empty` still guards it. The applier also refuses a blank title on update. Stored slugs missing from the listing are counted in a log warning (UpdateRun has no note field).
- [x] [Review][Patch] Status codes during page reads:
  - 429 / 503 mid-run stops the page reads and returns the pages read so far; it throws only when none were read.
  - Robots and 401/403/451 are rethrown to the worker's fetch-refused path.
- [x] [Review][Patch] The applier's create checks `status` ∈ `BILL_STATUSES` and `type` ∈ `BILL_TYPES`.
- [x] [Review][Patch] A dangling ExternalId (its Bill deleted) is re-pointed on create or attach, not refused.
- [x] [Review][Patch] `getBillsView` reads the latest provenance row per bill (`distinct: ["entityId"]`, `orderBy` entityId, fetchedAt desc).
- [x] [Review][Patch] Frontend:
  - A `null` fallback when the backend is down shows "Live list unavailable. Showing example bills."; an empty list shows "No bills from the source yet. Showing example bills."
  - `status`, `introducedIn` and `type` are `string | null`; null parts are left out.
  - The AI label shows only when `summaryAi` is set: an approved, `aiGenerated` bill proposal wrote the summary.
  - The page comment now says 360 s.
- [x] [Review][Patch] A Bill stored before the feed with the same title (`billKey`: case, punctuation and leading "The" ignored, year kept) gets an attach `update` with `possible_duplicate` for review. Approving it saves the PRS id on that Bill. Two same-title Bills make a `create` with `possible_duplicate`.
  - shortcut: an undo of an attach leaves the PRS id on the Bill.
- Dismissed:
  - Crawl-delay: `httpGet` honours the robots `Crawl-delay`.
  - Undo after a later applied change: `undo.ts` refuses "changed since".
  - Missing Bill columns: the schema already has them.
  - Hidden Bills still updated: suppression only hides, by design.

Patch checks:
- Backend: 1430 passed, 27 skipped; `prs-bills.test.ts` has 25 tests, `bills.test.ts` 2. Typecheck clean.
- Frontend: 293 passed; typecheck clean; `check:boundaries` ok; `next build --webpack` ok.
- Merged `integ` (5.9, 5.11 and the 5.9 review patches) before patching; the merge had no conflicts.

### Change Log

- 2026-12-18: story created, implemented, to review.
- 2026-12-19: integ merged; review patches (one create per bill, page rotation, guard ratio, backward override, attach of stored Bills, frontend states); done.

### File List

- backend/src/lib/updater/adapters/prs-bills.ts (new)
- backend/src/lib/updater/apply/bill.ts (new)
- backend/src/lib/updater/rules/bill.ts (new)
- backend/src/lib/updater/adapters/__tests__/prs-bills.test.ts (new)
- backend/src/lib/updater/adapters/__fixtures__/prs-bills/ (new: billtrack.html, the-tribunals-reforms-bill-2026.html, README.md)
- backend/src/lib/updater/adapters/index.ts, apply/index.ts, rules/index.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts
- backend/prisma/migrations/20261218190000_prs_bills_source/migration.sql (new)
- backend/src/lib/data/bills.ts (new), backend/src/lib/data/__tests__/bills.test.ts (new)
- backend/src/lib/data/suppression.ts, backend/src/lib/data/__tests__/suppression.contract.test.ts
- backend/src/routes/views/bills.ts (new), backend/src/routes/views/index.ts
- shared/src/types/views/bills.ts (new)
- frontend/src/app/democracy-live/page.tsx
- frontend/src/components/live/LiveDashboard.tsx, ParliamentPanel.tsx, __tests__/parliament-panel.test.tsx (new)
- docs/etl-pipelines.md
