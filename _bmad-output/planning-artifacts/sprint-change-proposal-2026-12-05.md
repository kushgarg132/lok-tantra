# Sprint Change Proposal — Continuous Data Updater

Date: 2026-12-05
Author: Kush (with Developer agent, Correct Course workflow)
Mode: Batch
Status: approved by Kush 2026-12-07; edits applied to PRD, architecture, epics
Source design: `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`

## 1. Issue Summary

**Type:** new requirement.

LokTantra's civic data is static. `prisma/seed-political.ts` is hand-curated
current-day data, the ETL ingestors in `src/lib/etl/ingestors/` use
placeholder selectors, and five scheduled jobs in `src/worker/scheduler.ts`
(`adr-myneta-sync`, `prs-mp-track-sync`, `india-code-poll`,
`supreme-court-weekly`, `reconciliation-pipeline`) have no handler in
`src/worker/index.ts`. Nothing keeps the data current.

Kush wants all civic data to update continuously: office holders,
accountability data, elections, bills, acts, and Constitution Bench
judgments. Updates must come from deterministic code first; AI is allowed
only where code cannot do the job, and kept to a minimum.

## 2. Impact Analysis

### Epic impact

| Epic | Impact |
|---|---|
| Epic 1 | No story changes. Story 1.2 (Neo4j sync) gains a producer: updater Tenure writes must publish `Neo4jSyncEvent`. Covered by an acceptance criterion in Story 5.3, not by changing 1.2. |
| Epic 2 | No story changes. Story 2.4 reads `Person.assets` / `criminalCases`, which Story 5.5 keeps current. |
| Epic 3 | Unblocked. PRD Open Question #3 (no historical Tenure dataset) gets a resolution path: Story 5.3 backfills Tenures from Wikidata `P39` back to 1947 and reports coverage, and the Time Travel start date is set from that report. |
| Epic 4 | None. |
| **Epic 5 (new)** | Continuous Data Updater, 10 stories. |

### Artifact conflicts

| Artifact | Change |
|---|---|
| PRD | New §4.6 Data Freshness (FR-9..FR-11), new NFR on AI use, MVP scope line, OQ#3 resolution path, non-goal on AI deciding facts. |
| Architecture | New Decision 8 (staged updater pipeline), new data contracts, file list additions, Neo4j sync producer rule, Gap #2 updated, deployment note. |
| UX | N/A. The review screen is admin-only and uses the existing `/admin` styling; Power Explorer UX is unchanged. |
| Epics | FR-9..FR-11, NFR-7, AR-11..AR-15, coverage map, Epic 5 with stories 5.1–5.10, epic sequencing note. |
| sprint-status.yaml | N/A: the file does not exist yet. Sprint planning creates it with Epic 5 included. |

### Technical impact

- New Prisma models: `SourceSnapshot`, `ExternalId`, `UpdateRun`, `ChangeProposal`.
- New module `src/lib/updater/`; placeholder ingestors and dead cron entries removed.
- New admin route `/admin/updates`.
- OmniRoute dependency (already running on the VM).
- First real deployment of LokTantra on the VM (Postgres, Redis, worker, app) plus Vercel frontend.

## 3. Recommended Approach

**Direct Adjustment:** add Epic 5; no rollback, no MVP reduction.

- Effort: High (10 stories). Risk: Medium (source sites change layout; mitigated by fixture tests, zero-item alerts and the run guard).
- Rollback: not viable; nothing built conflicts with the change.
- MVP review: not needed. The change widens data coverage and removes the PRD's largest risk (OQ#3).

**Sequencing:**

1. Epic 1 → Epic 2 (as planned)
2. Stories 5.1–5.4: core pipeline, review screen, office-holders feed with history backfill, deployment
3. Epic 3 (Time Travel, now on real historical data) → Epic 4
4. Stories 5.5–5.10: remaining feeds

## 4. Detailed Change Proposals

### 4.1 PRD (`prds/prd-lok-tantra-2026-06-08/prd.md`)

**§3 Glossary — ADD after "Accountability Data":**

```
- **Data Updater** — The background system that keeps LokTantra's data current by fetching official and structured public sources on a schedule, checking each detected change against fixed rules, and applying it or holding it for human review.
- **Review Queue** — The admin list of detected changes that failed a rule, could not be matched to an existing record, or contain AI-written text; nothing in it is visible to users until approved.
```

**§4 — ADD new feature §4.6 after §4.5:**

```
### 4.6 Data Freshness
**Description:** LokTantra's data stays current without manual edits. A background Data Updater checks official and structured public sources on a schedule, applies changes that pass fixed rules, and holds everything else in a Review Queue. Facts are only ever extracted by deterministic code; AI writes plain-language summaries and, as a last resort, reads fields from judgment PDFs, and every AI output is reviewed before it is shown.

#### FR-9: Office holders stay current
When a national-layer Office changes hands, the Power Graph reflects it without manual data entry.

**Consequences (testable):**
- A change recorded in the source is applied, or placed in the Review Queue, within 24 hours.
- Each applied Tenure carries its source link and fetch date, consistent with §5 Source-Verifiability.
- Historical Tenures for mapped Offices are backfilled from the same source, with a coverage report per Office (earliest covered date, gaps).

#### FR-10: Civic records stay current
Accountability Data, election results, bills, acts, and Constitution Bench judgments are refreshed from their official sources on a fixed schedule.

**Consequences (testable):**
- Each record shows its source and last-updated date.
- A source that stops returning data raises an admin alert and leaves existing data untouched.

#### FR-11: Uncertain changes wait for review
An admin can review, approve, edit, reject, or undo any detected change.

**Consequences (testable):**
- Changes that fail a rule, cannot be matched to an existing record, or contain AI-written text are never shown to users before approval.
- A run that would change an unusually large share of records is held as a whole.
- Every applied change can be undone, and every review action is logged.
```

**§5 Constraints — ADD bullet under Source-Verifiability & Privacy:**

```
- **AI never decides a fact.** Who holds an Office, dates, figures, counts, and statuses come only from deterministic parsing of the source. AI output is limited to plain-language summaries and fallback PDF field reading, always marked as AI-generated internally and always human-reviewed before publication.
```

**§7 Non-Goals — ADD:**

```
- The Data Updater does not select, rank, or "curate" content. Inclusion rules are factual (e.g. a judgment is included only if decided by a Constitution Bench of five or more judges), never editorial.
```

**§8.1 In Scope — ADD:**

```
- Data Freshness: continuous updates for office holders (with historical backfill), Accountability Data, elections, bills, acts, and Constitution Bench judgments, with an admin Review Queue — FR-9, FR-10, FR-11
```

**§10 Open Question #3 — ADD at end:**

```
**Resolution path (2026-12-05):** Story 5.3 backfills national-layer Tenures from Wikidata (`P39` position held, with start/end qualifiers) and produces a per-Office coverage report. The Time Travel start date is chosen from that report: 1947 if coverage is complete for the mapped Offices, otherwise the earliest date with full coverage.
```

### 4.2 Architecture (`architecture.md`)

**§4 Decision Priority Analysis — ADD under Important Decisions:**

```
8. Continuous data updates (Decision 8)
```

**§4 — ADD new section after Decision 7:**

```
### Data Freshness

#### Decision 8: Continuous Data Updater — Staged Change Pipeline ✅

**Choice:** Source adapters never write domain tables. Each adapter fetches and parses with deterministic code and emits `ChangeProposal` rows; fixed rule functions and a run-level guard decide whether a proposal is applied automatically or held in the Review Queue; one applier writes domain tables inside a transaction with provenance and an event record.

**Rationale:** One audit trail, one review surface and one undo path for six heterogeneous sources. A broken source page cannot silently overwrite data, because zero-item runs fail and mass changes are held.

**Pipeline:** cron (BullMQ repeatable job per adapter, queue `source-sync`) → fetch (content hash per document; unchanged → stop) → parse → match (ExternalId → exact normalized name + one agreeing field → review with candidates) → validate (per-entity rules + run guard) → apply or queue.

**AI:** one wrapper, `src/lib/updater/ai.ts`, calling OmniRoute's OpenAI-compatible API with a Redis daily call cap. Only two callers: plain-language summaries (Bill, Act, Constitution Bench case) and fallback judgment-PDF field reading. All AI output is `aiGenerated` and always reviewed.

**Run guard:** hold the whole run if `close` proposals exceed max(3, 10%) of the source's active records, or `update` proposals exceed 25% of its records.

**Affects:** Prisma schema (4 new models), worker, scheduler, admin routes, removal of `src/lib/etl/ingestors/*` placeholders.

**Full design:** `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`.
```

**§5.4 Neo4j Sync Event Contract — ADD rule:**

```
- The Data Updater's applier is a producer: every Tenure, Person or Position it creates, updates or closes is written through the same service functions that publish `Neo4jSyncEvent`, after the transaction commits. Until Story 1.2 lands, publishing is a no-op.
```

**§6.1 New Files & Directories — ADD:**

```
src/lib/updater/
  types.ts            SourceAdapter, RawDoc, Proposal
  fetch.ts            HTTP fetch + SourceSnapshot hash check
  match.ts            person/office matching (no AI)
  rules/              per-entity rule functions
  guard.ts            run-level change limits
  apply/              per-entity apply + undo
  ai.ts               OmniRoute wrapper, daily cap
  run.ts              one adapter run
  adapters/           wikidata-offices, myneta, eci-results, prs-bills, india-code, sci-judgments
src/app/admin/updates/        Review Queue page
src/app/api/admin/updates/    Review Queue API
prisma/seed-external-ids.ts   Position ↔ Wikidata QID mapping
```

**§7.3 Gap #2 — REPLACE recommendation:**

OLD: `Treat data sourcing as parallel workstream. Architecture is data-agnostic.`

NEW: `Resolved by Decision 8: the wikidata-offices adapter (Story 5.3) backfills historical Tenures and reports coverage per Office. Architecture stays data-agnostic; the Time Travel start date is set from the coverage report.`

**§4 Deferred Decisions — ADD:**

```
- Neo4j and Elasticsearch on the production VM (the Data Updater writes only to PostgreSQL; graph services are added when Story 1.2 deploys)
- Alert delivery beyond the admin dashboard (email/Telegram)
```

### 4.3 Epics (`epics.md`)

**Requirements Inventory — ADD to Functional Requirements:**

```
FR-9: When a national-layer Office changes hands, the change is applied or queued for review within 24 hours, with source link and fetch date. Historical Tenures for mapped Offices are backfilled with a per-Office coverage report.

FR-10: Accountability Data, election results, bills, acts, and Constitution Bench judgments refresh from official sources on a fixed schedule. Each record shows source and last-updated date. A source that stops returning data raises an alert and leaves data untouched.

FR-11: An admin can review, approve, edit, reject, or undo any detected change. Changes failing a rule, unmatched records, and AI-written text are never shown before approval. Mass-change runs are held as a whole. Every review action is logged.
```

**ADD to Non-Functional Requirements:**

```
NFR-7: Deterministic first, minimal AI — facts (holders, dates, figures, counts, statuses) come only from deterministic parsing. AI is limited to plain-language summaries and fallback PDF field reading, capped per day, and always human-reviewed.
```

**ADD to Additional Requirements:**

```
AR-11: New Prisma models `SourceSnapshot`, `ExternalId`, `UpdateRun`, `ChangeProposal` (Architecture Decision 8).

AR-12: `SourceAdapter` interface and `src/lib/updater/` pipeline: fetch with content hash, deterministic matching, rule functions, run guard, transactional applier with `DataProvenance` + `EntityEvent`, undo (Architecture Decision 8).

AR-13: Single AI wrapper `aiComplete()` → OmniRoute with Redis daily call cap; only summary and fallback PDF-field callers (Architecture Decision 8).

AR-14: Updater Tenure/Person/Position writes publish `Neo4jSyncEvent` through the existing service path (Architecture §5.4).

AR-15: Remove placeholder ingestors in `src/lib/etl/ingestors/` and scheduler entries with no handler; replace with one `source-sync` queue.
```

**FR Coverage Map — ADD rows:**

```
| FR-9, FR-10, FR-11 | Epic 5 | Continuous data updates and Review Queue |
| AR-11..AR-15 | Epic 5 | Data Updater pipeline |
| NFR-7 | Epic 5 | Deterministic first, minimal AI |
```

**Epic List — ADD:**

```
### Epic 5: Continuous Data Updater
LokTantra's data stays current on its own: office holders (with historical backfill), Accountability Data, elections, bills, acts, and Constitution Bench judgments are refreshed from official sources by deterministic code, with an admin Review Queue for anything uncertain and AI used only for reviewed plain-language summaries.
**FRs covered:** FR-9, FR-10, FR-11
**ARs covered:** AR-11, AR-12, AR-13, AR-14, AR-15
**NFRs covered:** NFR-7

**Sequencing:** Stories 5.1–5.4 run after Epic 2 and before Epic 3 (Time Travel needs the historical backfill). Stories 5.5–5.10 run after Epic 4.
```

**Stories — ADD after Epic 4:**

```
### Epic 5: Continuous Data Updater

#### Story 5.1 — Updater Core Pipeline & Data Model

**As a** developer,
**I want** a staged change pipeline that any source adapter plugs into,
**so that** every feed shares one set of checks, one audit trail and one undo path.

**Implements:** AR-11, AR-12, AR-15

##### Acceptance Criteria

1. Prisma models `SourceSnapshot` (unique `[source, key]`), `ExternalId` (unique `[system, value]`), `UpdateRun`, `ChangeProposal` added as in Architecture Decision 8; migration applies cleanly.
2. `SourceAdapter` interface in `src/lib/updater/types.ts`: `id`, `scraperSource`, `schedule`, `expectsItems`, `fetch()`, `parse(doc)`.
3. `fetch.ts` stores a content hash per document; a document whose hash is unchanged is not parsed.
4. `match.ts` resolves a person by `ExternalId`, then by exact normalized name (honorifics stripped) plus one agreeing field (DOB, state code, constituency); otherwise the proposal is `NEEDS_REVIEW` with failed check `unmatched` and the 3 closest candidates by trigram similarity. No AI.
5. Rules are pure functions `(proposal, context) => failedCheckCode | null`; any failed check sets `NEEDS_REVIEW`.
6. Run guard holds the whole run (`UpdateRun.status = held`) when `close` proposals exceed max(3, 10%) of the source's active records or `update` proposals exceed 25%.
7. Applier applies all passing proposals in one `prisma.$transaction`; a proposal that throws is marked `FAILED` and the rest still apply. Each applied proposal writes `DataProvenance` and `EntityEvent` (with before/after).
8. Undo creates and applies a reverse proposal through the same path.
9. Worker has one `source-sync` queue whose handler runs `run.ts` for the adapter named in the job; the scheduler registers one repeatable job per registered adapter. Fetch failures retry 3× with backoff, then go to the existing `dlq`; each run writes a `ScraperRun`.
10. Zero parsed items when the previous run had items fails the run, raises an `AlertEvent`, and changes no data.
11. Placeholder ingestors in `src/lib/etl/ingestors/` and the five scheduler entries without handlers are removed; media ingestion jobs are unchanged.
12. Vitest: hash skip, each match path, guard thresholds, applier partial failure, undo round-trip, zero-item failure — using a test adapter.

---

#### Story 5.2 — Review Queue & Alerts

**As an** admin,
**I want** one screen to review every held change,
**so that** uncertain or AI-written data never reaches users unchecked.

**Implements:** FR-11

##### Acceptance Criteria

1. `/admin/updates` (ADMIN only via existing middleware) lists `NEEDS_REVIEW` proposals, filterable by source and entity type, paginated.
2. Each item shows before/after, source link, failed checks, and an "AI-generated" label when `aiGenerated`.
3. Actions: approve, reject, edit-then-approve (text fields), pick a match candidate (saves an `ExternalId`), undo an applied proposal.
4. A held run appears as one item with approve-all / reject-all.
5. Every action writes an `AuditLog` row.
6. API routes under `/api/admin/updates` follow the repo rules: try/catch, Zod, pagination.
7. `AlertEvent` raised when a review item is older than 7 days; updater alerts appear in `/admin/observability`.
8. Vitest: approve, reject, edit-approve, candidate pick creates `ExternalId`, held-run approve-all.

---

#### Story 5.3 — Office Holders Feed with Historical Backfill

**As a** user,
**I want** the Power Graph to show who holds each Office now and in the past,
**so that** the graph and Time Travel reflect real, current, sourced data.

**Implements:** FR-9, AR-14

##### Acceptance Criteria

1. `prisma/seed-external-ids.ts` maps every national-layer Position to its Wikidata QID.
2. Adapter `wikidata-offices` queries Wikidata SPARQL for `P39` (position held) with `P580` start and `P582` end for mapped Offices only; runs every 6 hours.
3. Proposals: Tenure create, Tenure close, new Person (name, DOB, Wikidata photo URL); `ExternalId` system `wikidata` stored for each Person.
4. Rules: start ≤ end; start not in the future; no two open Tenures on a single-holder Office; a close requires Wikidata's end date on the previous holder. Year-only dates set `startDateApproximate = true` on 1 January.
5. First run backfills all recorded Tenures for mapped Offices; a coverage report (per Office: earliest Tenure, gaps > 30 days, count) is written to `_bmad-output/implementation-artifacts/tenure-coverage-report.md`.
6. Tenure, Person and Position writes go through the service functions that publish `Neo4jSyncEvent` (no-op until Story 1.2 is deployed).
7. Vitest with saved SPARQL responses: new appointment, resignation closing a Tenure, overlap rejected, year-only date, unmatched person to review.

---

#### Story 5.4 — Deploy LokTantra and the Updater on the VM

**As** Kush,
**I want** the app and updater running on the VM,
**so that** data updates happen continuously in production.

**Implements:** FR-9 (operational)

##### Acceptance Criteria

1. Deployed per `/home/ubuntu/docs/host/adding-a-backend.md` and `nginx-tls.md`: Compose services `postgres`, `redis` (no host port), `worker`, `app`; host ports chosen after `docker ps -a`.
2. Nginx site `loktantra.161.118.167.148.nip.io` with a Let's Encrypt certificate.
3. Frontend on Vercel with `/api` rewritten to the VM.
4. Worker joins `ai-gateway` to reach OmniRoute; secrets only in the deploy clone's gitignored `.env`.
5. `/api/health` returns 200 through the public URL; one `wikidata-offices` run completes in production and its `ScraperRun` shows `success`.
6. Root `CLAUDE.md` "Currently deployed" table updated.

---

#### Story 5.5 — Accountability Feed (MyNeta)

**As a** user,
**I want** a Person's declared assets and criminal cases to stay current,
**so that** Accountability Data reflects the latest affidavit.

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `myneta` fetches MyNeta candidate pages for Persons with an `ExternalId` (system `myneta`); weekly.
2. Proposes `Person.assets` and `Person.criminalCases` with affidavit year and source URL.
3. Rules: numeric totals; case counts ≥ 0; affidavit year ≥ stored year.
4. Unmatched MyNeta candidates go to review with candidates.
5. Vitest with saved pages: full record, record with no cases, malformed figure rejected.

---

#### Story 5.6 — AI Wrapper & Plain-Language Summaries

**As a** developer,
**I want** one capped entry point for AI,
**so that** AI use stays minimal, swappable and always reviewed.

**Implements:** AR-13, NFR-7

##### Acceptance Criteria

1. `src/lib/updater/ai.ts` exports `aiComplete({ purpose, prompt, maxTokens })` calling OmniRoute (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL`).
2. Redis counter per date enforces `AI_DAILY_CALL_CAP` (default 50); at cap or on error it returns `null` and logs.
3. `summarize(kind, sourceText)` and `readJudgmentFields(pdfText)` are the only callers; the summary prompt requires plain language, no opinion, no characterization beyond the source.
4. A proposal whose AI field could not be filled is created with `aiPending = true`; a later run fills it.
5. Every proposal with AI output has `aiGenerated = true` and status `NEEDS_REVIEW`.
6. Vitest with stubbed fetch: success, cap reached, provider error, pending fill on next run.

---

#### Story 5.7 — Bills Feed

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `prs-bills` reads the PRS bill tracker and sansad.in bill pages; daily.
2. Proposes new Bill and Bill status changes; new Bills get an AI summary via Story 5.6 (reviewed).
3. Rules: status moves only forward in the defined order; non-empty title.
4. Vitest with saved pages: new bill, status advance, backward status rejected.

---

#### Story 5.8 — Acts Feed

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `india-code` reads the India Code act listing; weekly.
2. Proposes new Act; links to a Bill on exact normalized title match; AI summary (reviewed).
3. Rule: `year` equals the year of `enactedOn`.
4. Vitest with saved listing: new act, act linked to bill, year mismatch rejected.

---

#### Story 5.9 — Elections Feed

**Implements:** FR-10

##### Acceptance Criteria

1. Adapter `eci-results` checks the ECI statistical reports index weekly and imports new XLS/CSV reports.
2. Proposes `ElectionResult` and `ElectionCandidate` rows; candidates matched to Persons via `match.ts`.
3. Rules: per-constituency votes sum to the reported total; exactly one winner; seat count equals the Election's `totalSeats`.
4. Vitest with a saved report: clean import, sum mismatch rejected, two-winner rejected.

---

#### Story 5.10 — Constitution Bench Judgments Feed

**Implements:** FR-10, NFR-7

##### Acceptance Criteria

1. Adapter `sci-judgments` reads the Supreme Court judgments listing daily.
2. Only judgments with bench size ≥ 5 become `LandmarkCase` proposals; always `NEEDS_REVIEW`.
3. Bench size and date come from listing metadata; only when missing, `readJudgmentFields` (Story 5.6) reads them from the PDF text, and the proposal is marked `aiGenerated`.
4. AI summary (reviewed); PDF URL required.
5. Vitest with saved listing: 5-judge bench included, 2-judge bench excluded, missing metadata uses fallback.
```

## 5. Implementation Handoff

**Scope: Moderate** — backlog addition (new epic) with architecture additions; no replan of existing epics.

| Role | Responsibility |
|---|---|
| Developer agent | Apply the edits in §4 to the PRD, architecture and epics; then build stories in the sequence in §3 via `bmad-create-story` → `bmad-dev-story` → `bmad-code-review`. |
| Kush (PO) | Approve this proposal; pick the Time Travel start date from the Story 5.3 coverage report; work the Review Queue. |

**Success criteria:**

- PRD, architecture and epics contain the §4 changes.
- Sprint planning includes Epic 5 in the stated sequence.
- After Story 5.4: an Office change in Wikidata appears in the Power Graph or Review Queue within 24 hours.
