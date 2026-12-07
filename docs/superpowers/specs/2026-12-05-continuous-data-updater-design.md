# Continuous Data Updater — Design

Date: 2026-12-05
Status: approved in brainstorming, awaiting spec review

## 1. Goal

LokTantra keeps all of its civic data current without manual edits: office
holders, accountability data, elections, bills, acts, and Constitution Bench
judgments. Updates are found and applied by deterministic code. AI is used only
where plain code cannot do the job (plain-language summaries, and reading
fields from judgment PDFs when metadata is missing), and every AI output is
reviewed by a human before it is published.

### Decisions taken

| Question | Decision |
|---|---|
| Scope | All six feeds (office holders, accountability, elections, bills, acts, judgments) |
| Publishing | Deterministic changes that pass all rules go live automatically. Failed rules and all AI output wait for review. |
| Hosting | This VM: Postgres, Redis, worker and Next.js app in Docker Compose; frontend on Vercel. No Neo4j or Elasticsearch for now. |
| AI provider | OmniRoute (already on the VM), through one wrapper with a daily cap |
| Core approach | Staged changes: adapters propose, rules check, an applier writes |

### Out of scope

- Neo4j sync (Story 1.2 adds it later; the applier's `EntityEvent` rows are its hook).
- Email or Telegram alerts (alerts stay in `/admin/observability`).
- State-level offices, MPs/MLAs as office holders, voting records, speeches.
- Judgments other than Constitution Bench (five or more judges).

## 2. Architecture

```
cron (BullMQ repeatable job, one per adapter)
  -> fetch     HTTP; hash each document; unchanged hash -> stop
  -> parse     adapter code -> Proposal[]
  -> match     ExternalId -> exact name + one field -> review with candidates
  -> validate  per-entity rule functions + run guard
  -> apply     passed: one transaction, provenance, event
     or queue  failed rule / AI output / held run -> NEEDS_REVIEW
```

All new code lives under `src/lib/updater/`:

```
src/lib/updater/
  types.ts            SourceAdapter, RawDoc, Proposal
  fetch.ts            HTTP fetch + SourceSnapshot hash check
  match.ts            person/office matching
  rules/              one file per entity type, pure functions
  guard.ts            run-level change limits
  apply/              one apply function per entity type + undo
  ai.ts               aiComplete() -> OmniRoute, daily cap in Redis
  run.ts              orchestrates one adapter run
  adapters/
    wikidata-offices.ts
    myneta.ts
    eci-results.ts
    prs-bills.ts
    india-code.ts
    sci-judgments.ts
```

The worker (`src/worker/index.ts`) gets one queue, `source-sync`, whose
handler calls `run.ts` with the adapter id from the job. The scheduler
registers one repeatable job per adapter from the adapter's `schedule`.

### Removed

The current ingestors in `src/lib/etl/ingestors/` use placeholder selectors
and are replaced by the adapters. The scheduler entries without worker
handlers (`adr-myneta-sync`, `prs-mp-track-sync`, `india-code-poll`,
`supreme-court-weekly`, `reconciliation-pipeline`) are removed. The media
ingestion jobs stay unchanged.

## 3. Components

### 3.1 SourceAdapter

```ts
interface SourceAdapter {
  id: string;                       // "wikidata-offices"
  scraperSource: ScraperSource;     // for ScraperRun / health
  schedule: string;                 // cron pattern
  expectsItems: boolean;            // zero parsed items is a failure if last run had items
  fetch(): Promise<RawDoc[]>;       // RawDoc = { key, url, body, contentType }
  parse(doc: RawDoc): Promise<Proposal[]>;
}
```

An adapter has no database writes and no AI calls except through
`ai.ts`. It is unit-testable from saved source files.

### 3.2 Data model additions (Prisma)

```prisma
model SourceSnapshot {
  id          String   @id @default(cuid())
  source      String
  key         String               // stable document key, e.g. Wikidata office QID
  url         String
  contentHash String
  fetchedAt   DateTime
  @@unique([source, key])
}

model ExternalId {
  id         String @id @default(cuid())
  entityType String               // "person" | "position" | "bill" | "act" | "case"
  entityId   String
  system     String               // "wikidata" | "myneta" | "eci" | "prs" | "indiacode" | "sci"
  value      String
  @@unique([system, value])
  @@index([entityType, entityId])
}

model UpdateRun {
  id         String   @id @default(cuid())
  source     String
  status     String               // "running" | "applied" | "held" | "failed"
  heldReason String?
  startedAt  DateTime
  finishedAt DateTime?
  proposals  ChangeProposal[]
}

model ChangeProposal {
  id           String    @id @default(cuid())
  runId        String
  run          UpdateRun @relation(fields: [runId], references: [id], onDelete: Cascade)
  source       String
  entityType   String
  op           String              // "create" | "update" | "close"
  matchKey     String              // adapter's natural key for the record
  entityId     String?             // set once matched or created
  before       Json?
  after        Json
  status       String              // PENDING | AUTO_APPLIED | NEEDS_REVIEW | APPROVED | REJECTED | FAILED
  failedChecks String[]
  candidates   Json?               // top 3 match candidates when matching failed
  aiGenerated  Boolean  @default(false)
  aiPending    Boolean  @default(false)  // AI field still to be filled
  sourceUrl    String
  reviewedBy   String?
  reviewNote   String?
  createdAt    DateTime @default(now())
  appliedAt    DateTime?
  @@index([status, createdAt])
  @@index([entityType, entityId])
}
```

`ScraperRun` stays the per-fetch health record. `UpdateRun` groups the
proposals from one run so a held run can be approved or rejected as a whole.

### 3.3 Matching (`match.ts`)

No AI. In order:

1. An `ExternalId` row for the source's id: use its `entityId`.
2. An exact normalized name (lowercase, strip honorifics like "Shri", "Dr.",
   collapse spaces) plus one agreeing field: date of birth, state code, or
   constituency. Exactly one hit: use it and save the `ExternalId`.
3. Otherwise: status `NEEDS_REVIEW`, failed check `unmatched`, and
   `candidates` holds the three closest names by trigram similarity.
   Picking one in review saves the `ExternalId`, so the next run matches by
   rule 1.

Positions are mapped to Wikidata QIDs once, by hand, in a seed file
(`prisma/seed-external-ids.ts`). The Wikidata adapter only queries mapped
offices.

### 3.4 Rules and run guard

Each rule is a pure function `(proposal, context) => string | null`
returning a failed-check code. Rules per entity type are listed in §4.
A proposal with any failed check goes to `NEEDS_REVIEW`.

The run guard holds the whole run (status `held`, all proposals
`NEEDS_REVIEW`) if either is true:

- `close` proposals exceed `max(3, 10%)` of the source's currently active
  records, or
- `update` proposals exceed 25% of the source's existing records.

These limits are constants in `guard.ts`.

### 3.5 Applier and undo

Each entity type has `apply(proposal, tx)`. All auto-applicable proposals of
a run are applied inside one `prisma.$transaction`; if one throws, it is
marked `FAILED` with the error and the transaction is retried without it.
Every applied proposal writes:

- a `DataProvenance` row (source, `fetchedAt`, `confidence` 1.0 for
  deterministic, `verificationStatus` VERIFIED for auto-applied, and
  `rawData` = `{ sourceUrl, proposalId }`), and
- an `EntityEvent` row with `before` and `after`.

Undo creates a new proposal whose `after` is the original `before`, and
applies it through the same path, so undo is itself recorded.

### 3.6 AI wrapper (`ai.ts`)

`aiComplete({ purpose, prompt, maxTokens })` calls OmniRoute's
OpenAI-compatible endpoint (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`,
`OMNIROUTE_MODEL` from env). A Redis counter keyed by date caps calls per day
(`AI_DAILY_CALL_CAP`, default 50). When capped or when OmniRoute fails, it
returns `null` and logs; the caller creates the proposal with
`aiPending = true` and the field empty. The next run fills pending fields.

Only two callers exist:

- `summarize(kind, sourceText)` for Bill, Act, and Constitution Bench case
  summaries. The prompt requires plain language, no opinion, no party
  references beyond what the source states.
- `readJudgmentFields(pdfText)` returning `{ benchSize, dateDecided }`, called
  only when the listing metadata lacks them.

Every proposal with AI output has `aiGenerated = true` and always goes to
`NEEDS_REVIEW`.

## 4. Feeds

| Adapter | Source | Schedule | Proposes | Rules |
|---|---|---|---|---|
| `wikidata-offices` | Wikidata SPARQL: `P39` (position held) with `P580` start / `P582` end for mapped offices | every 6 hours | Tenure create and close; new Person (name, DOB, photo URL) | start <= end; start not in future; no two open tenures for a single-holder office; a close needs Wikidata's end date on the old holder |
| `myneta` | MyNeta candidate pages (HTML tables) for matched persons | weekly | `Person.assets`, `Person.criminalCases` with affidavit year | numeric totals; case counts >= 0; affidavit year >= stored year |
| `eci-results` | ECI statistical reports index; new XLS/CSV files | weekly index check | ElectionResult and ElectionCandidate rows | per-constituency votes sum to total; exactly one winner; seat count equals the election's `totalSeats` |
| `prs-bills` | PRS bill tracker, sansad.in bill pages | daily | new Bill; Bill status change; AI summary | status only moves forward in the known order; non-empty title |
| `india-code` | India Code act listing | weekly | new Act; link to Bill on exact title match; AI summary | `year` equals the year of `enactedOn` |
| `sci-judgments` | SCI judgments listing | daily | LandmarkCase for Constitution Bench judgments only; AI summary | bench size >= 5; PDF URL present; always reviewed |

Constitution Bench is the cut-off because bench size is a fact, while
choosing "landmark" cases would be an editorial judgment.

## 5. Review screen

`/admin/updates`, ADMIN only (existing middleware). It lists `NEEDS_REVIEW`
proposals, filterable by source and entity type, showing before/after, the
source link, and failed checks. Actions:

- approve, reject
- edit then approve (AI summaries)
- pick a match candidate (saves an `ExternalId`)
- undo an applied proposal
- approve all / reject all for a held run

Every action writes an `AuditLog` row. API routes follow the repo rules:
try/catch, Zod, pagination.

## 6. Error handling

| Failure | Result |
|---|---|
| HTTP error or timeout on fetch | 3 retries with exponential backoff, then the existing `dlq`; `ScraperRun` failed |
| Zero parsed items when the last run had items (`expectsItems`) | run failed, `AlertEvent` "source layout changed?", data untouched |
| One proposal throws on apply | that proposal `FAILED`, the rest apply |
| OmniRoute down or cap reached | proposal created with `aiPending`, filled on a later run |
| Review queue item older than 7 days | `AlertEvent` warning |

## 7. Testing

Vitest (already set up):

- Each adapter: 2-3 saved real responses in `src/lib/updater/adapters/__fixtures__/`, asserting the parsed proposals.
- Rules, guard and matching: pure-function tests.
- Applier and undo: against the compose Postgres test database.
- No live network calls in tests. `ai.ts` is tested with a stubbed `fetch`.

## 8. Deployment

On this VM, following `/home/ubuntu/docs/host/adding-a-backend.md` and
`nginx-tls.md`; ports confirmed with `docker ps -a` at deploy time.

- Compose services (since the 2026-12-07 backend/frontend split): `postgres`, `redis` (no host port),
  `neo4j` (no host port), `worker`, `backend` (Fastify, host port chosen at deploy).
- Nginx site `loktantra.161.118.167.148.nip.io` with Let's Encrypt.
- Frontend on Vercel with `/api` rewritten to the VM.
- The worker joins the `ai-gateway` network to reach OmniRoute.
- Secrets in the deploy clone's `.env` (gitignored).

## 9. Build order

1. Shared core: models, adapter interface, fetch/hash, matching, rules
   framework, guard, applier, undo, AI wrapper, review screen; remove the
   placeholder ingestors and dead cron entries.
2. `wikidata-offices`, proving the full pipeline end to end.
3. `myneta`, `prs-bills`, `india-code`, `eci-results`, `sci-judgments`.
4. Deployment on this VM.
