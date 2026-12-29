# API Reference

LokTantra exposes REST API routes at `/api/*`. Since Story 6.2 they are served by the Fastify backend (`backend/src/routes/`). The browser still calls same-origin `/api/*`: Next rewrites it to the backend (`BACKEND_URL`). Since Story 6.3 Next serves no API route itself.

### Authentication and roles

Protected routes read the `lt_session` cookie that the auth routes below set: a JWT (HS256, `AUTH_JWT_SECRET`, 30 days) with `sub`, `role` and `email`, httpOnly, SameSite=Lax, Secure in production. A missing or invalid session gets 401 `{ "error": "Authentication required." }`; a lower role gets 403. The role is checked against the database on every protected request, so a demotion or deletion applies at once. Every auth POST must be sent as `application/json` (otherwise 415), so another site cannot post a sign-in form.

| Routes | Role needed |
|---|---|
| `/api/admin/*` (Bull Board at `/api/admin/queues` included) | `ADMIN` |
| `/api/moderation/queue` | `MODERATOR` or `ADMIN` |
| `POST /api/media/ingest`, `DELETE /api/media/entity/:type/:id` | `ADMIN` |

- No valid session: `401 { "error": "Authentication required." }`.
- Signed in with a lower role: `403 { "error": "Admin access required." }` (or `"Moderator access required."`).

## Conventions

### Response Envelope

All list endpoints return:
```json
{ "data": [...], "total": 100, "limit": 50, "offset": 0 }
```

Single-resource and aggregate endpoints return:
```json
{ "data": { ... } }
```

Error responses:
```json
{ "error": "Human-readable message", "details": [...] }
```
HTTP status codes: `400` (bad input), `401` (unauthenticated), `403` (forbidden), `429` (rate limited), `500` (server error).

### Pagination

All list endpoints accept:

| Param | Type | Default | Max | Description |
|-------|------|---------|-----|-------------|
| `limit` | integer | 50 | 100 | Records per page |
| `offset` | integer | 0 | — | Records to skip |

### Rate Limiting

| Route class | Limit | Window |
|-------------|-------|--------|
| `POST /api/reports` | 5 req | 60s |
| `/api/assistant` | 10 req | 60s |
| `/api/search` | 60 req | 60s |
| `/api/admin/*` | 300 req | 60s |
| `/api/*` (general) | 200 req | 60s |

Rate-limited responses return HTTP 429 with `Retry-After: 60` header.

---

## Core Data APIs

### `GET /api/institutions`

Retrieves institutional nodes from the governance hierarchy.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `slug` | string | Fetch a single institution by slug (returns full detail with positions and children) |
| `level` | string | Filter by level (e.g., `union`, `state`, `local`) |
| `branch` | `legislative \| executive \| judicial \| independent` | Filter by branch |
| `q` | string (max 200) | Full-text search on name and description |
| `limit` | integer | Default 50, max 100 |
| `offset` | integer | Default 0 |

**Response** (list): `{ data: Institution[], total, limit, offset }`  
**Response** (slug): `{ data: Institution }` — includes `children` (up to 20), `parent`, `positions` (up to 10, each with `currentHolder` and party).

---

### `GET /api/constitution`

Retrieves constitutional content.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `type` | `parts \| amendments \| cases \| writs` | Selects the content type (default: articles) |
| `q` | string (max 200) | Search query (applies to title, text, number for articles; name/summary for cases; description for amendments) |
| `category` | string | Filter articles by category (e.g., `fundamental_rights`, `dpsp`) |
| `limit` | integer | Default 50, max 100 |
| `offset` | integer | Default 0 |

**Note**: Article list responses intentionally omit `text` (full article body) to reduce payload size. Fetch a single article via its `id` through a dedicated endpoint or include it via the `/api/constitution/explain` route.

**List fields** (Story 6.4): lists return summary fields only.
- `type=amendments` → `{ data, total, limit, offset }`, each `{ id, number, year, dateEnacted, description, significance }` (no `fullText`).
- `type=cases` → `{ data, total, limit, offset }`, each `{ id, name, citation, year, dateDecided, significance, court: { id, name, type }, articlesInterpreted: [{ id, number, title }] }`. The case bodies (`summary`, `impact`) are not in the list; the page views `GET /api/views/constitution` and `GET /api/views/judiciary` carry them.
- `type=parts`, `type=writs` → `{ data }` (fixed sets, not paginated).

---

### `GET /api/elections`

Retrieves election data.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `type` | `current \| party-results \| history \| states` | Selects data type |
| `year` | integer (1952–2030) | Filter `current`/`party-results` to a specific election year |

**Responses by type**:
- `current` / `party-results` → `{ data: PartyElectionResult[] }` (sorted by seats desc)
- `history` → `{ data: ElectionSummary[] }` (all Lok Sabha elections asc)
- `states` → `{ data: StateUT[] }` (sorted by LS seats desc)
- *(no type)* → `{ data: { history, partyResults, states } }` — aggregate (partyResults capped at 500)

---

### `GET /api/representatives`

Retrieves MPs and MLAs.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `id` | CUID | Fetch a single representative by ID (returns full detail with party and current position) |
| `state` | string | Filter by state name |
| `party` | string | Filter by party name or abbreviation |
| `chamber` | `lok_sabha \| rajya_sabha \| state_assembly \| state_council` | Filter by chamber |
| `q` | string (max 200) | Search name, constituency, state, designation |
| `limit` | integer | Default 50, max 100 |
| `offset` | integer | Default 0 |

**Response** (list): `{ data: PersonSummary[], total, limit, offset }` — includes `party` (id, name, abbreviation, color).  
**Response** (id): `{ data: Person }` — includes `party` and `currentPosition.institution`.

---

### `GET /api/parties`

Retrieves political party profiles.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `abbr` | string (max 20) | Fetch a single party by abbreviation (returns up to 50 members) |
| `type` | `ideology` | Returns the ideology spectrum instead of parties |

**Response** (list): `{ data: PartySummary[] }` — includes `_count.members`, excludes full member list.  
**Response** (abbr): `{ data: PoliticalParty }` — includes up to 50 members (id, name, designation, constituency, state, thumbnailUrl).

---

### `GET /api/judiciary`

Retrieves judicial entities.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `type` | `courts \| cases \| writs` | Selects content type (default: all three combined) |
| `limit` | integer | Default 100, max 100 (applies to cases; was 200 before Story 6.4) |
| `offset` | integer | Default 0 |

**Response** (type=cases): `{ data: LandmarkCaseSummary[], total, limit, offset }` — the same summary fields as `GET /api/constitution?type=cases` (`id, name, citation, year, dateDecided, significance`, `court` (id, name, type), `articlesInterpreted` (id, number, title)); no `summary` or `impact`.
**Response** (no type): `{ data: { courts, cases, writs } }` — cases capped at 100, same summary fields.

---

### `GET /api/timeline`

Retrieves political history events.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `category` | `constitution \| elections \| legislation \| judiciary \| foreign_policy \| emergency \| governance \| independence` | Filter by category |
| `limit` | integer | Default 100, max 100 |
| `offset` | integer | Default 0 |

**Response**: `{ data: TimelineEvent[], total, limit, offset }` — summary fields only: `id`, `date`, `displayDate`, `title`, `description` (one or two sentences), `category`, `significance` (no `relatedData`, `createdAt`).

---

### `GET /api/learn`

Retrieves learning paths and modules.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `slug` | string (max 100) | Fetch a single learning path with all modules |

**Response** (slug): `{ data: LearningPath }` — includes modules ordered by `order`.  
**Response** (list): `{ data: LearningPath[] }` — all paths with modules ordered by `estimatedHours`.

---

### `GET /api/citizen-action`

Retrieves citizen action guides (RTI, PIL, grievances).

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `slug` | string (max 100) | Fetch one guide in full (with `steps` and `template`); unknown slug answers `{ data: null }` |
| `limit` | integer | Default 100, max 100 |
| `offset` | integer | Default 0 |

**Response** (slug): `{ data: CitizenAction | null }`.  
**Response** (list): `{ data, total, limit, offset }` — summary fields only, ordered by title: `id`, `slug`, `title`, `description`, `icon`, `difficulty`, `cost`, `timeline`, `legalBasis` (no `template`, `steps`).

---

### `GET /api/simulator`

Retrieves governance processes for the simulator.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `slug` | string (max 100) | Fetch one process with its full steps (ordered by `order`); unknown slug answers `{ data: null }` |
| `limit` | integer | Default 100, max 100 |
| `offset` | integer | Default 0 |

**Response** (slug): `{ data: GovernanceProcess | null }` — full steps (description, actor, outcomes, options, fact, ...).  
**Response** (list): `{ data, total, limit, offset }` — ordered by name: `id`, `slug`, `name`, `description`, `category`, `difficulty`, `estimatedTime`, `constitutionalBasis` and `steps: { order, title }[]` only (step count = `steps.length`).

---

## Search API

### `GET /api/search`

Unified search across all entity types using Elasticsearch.

**Query params**

| Param | Type | Description |
|-------|------|-------------|
| `q` | string | Search query (required) |
| `type` | string | Optional entity type filter |
| `domain` | string | Optional domain filter |

**Response**: `{ hits: SearchResult[], total, took, query, domains, intent?, answer? }`

---

## AI / RAG API

### `POST /api/assistant`

Generates a civic governance response via the LLM behind OmniRoute with RAG retrieval.

**Auth**: Optional — authenticated users receive higher rate limits.

**Request body**
```json
{
  "message": "What is Article 21?",
  "history": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ]
}
```

| Field | Type | Constraints |
|-------|------|------------|
| `message` | string | Required; 1–2000 chars |
| `history` | array | Optional; max 12 turns; each turn has `role` and `content` |

**Response**
```json
{
  "answer": "Article 21 guarantees the Right to Life and Personal Liberty...",
  "sources": ["Article 21, Constitution of India", "Maneka Gandhi v. Union of India (1978)"],
  "disclaimer": "LokTantra provides constitutionally grounded, politically neutral civic information."
}
```

**Error responses**: 400 (invalid JSON or schema), 429 (rate limit), 500 (generation failure).

**Note**: Responses are not currently streamed — the full response is buffered before returning. Streaming via SSE is on the roadmap (see AUDIT.md).

---

### `GET /api/constitution/explain`

Generates a simplified, politically neutral explanation of a specific constitutional article using the LLM behind OmniRoute.

**Query params**: article `id` or `number`.

---

## Graph APIs

No page uses these since the Power board (redesign phase 3): `GET /api/graph/temporal`, `/api/graph/expand`, `/api/graph/search`, `/api/graph/office/:id`, `/api/graph/person/:id` (`backend/src/routes/graph.ts`). The untimed `/graph/hierarchy`, `/network` and `/path` were removed in Story 8.5: no page used them and they returned hidden Facts.

### `GET /api/graph/search`

Story 4.1. Offices by title, Institutions by name, and the Office a matching Person (by name) or Party member (by name or abbreviation) holds, each at `date`. Never cached; hidden Facts never match.

| Param | Rule |
|---|---|
| `q` | required, trimmed, 2 to 100 characters (else 400) |
| `date` | `YYYY-MM-DD`, a real date; default today in India |
| `limit` | 1 to 50, default 20 |
| `offset` | ≥ 0, default 0 |

Response `{ data: GraphSearchResult[], meta: { total, limit, offset } }` (`shared/src/types/power-explorer.ts`). Each result: `nodeId`, `type` (`office` or `institution`), `label`, `state` at `date` (`occupied`, `vacant`, `not-established`, `discontinued`), `occupantName`, `partyAbbreviation`, `matchField` (`title`, `name`, `person`, `party`), `tenureStartDate`, `tenureEndDate`, `startDateApproximate`.

- The graph has no Person nodes, so a person or party match returns the Office that person holds at `date`; a Person holding nothing then gives no result.
- An Office or Institution matched by title or name is always returned, with its state (a vacant Office is not dropped).
- A party match is the party the result shows (the holder's current party; party history is not modelled yet).
- One result per Node. Ranked exact > prefix > word start > substring, then title/name over person over party, then label, then id (stable for paging).

## Error Reports (Story 13.4)

Public, no login. A report on one Fact becomes a held `ChangeProposal` (`kind: "error_report"`, `source: "error-reports"`) on the day's synthetic `UpdateRun` (`error-reports-YYYY-MM-DD`, IST day) and shows in the Review Queue (`/api/admin/updates`). No email or IP is stored; report text is never published.

### `POST /api/reports`

`Content-Type: application/json` only (415 otherwise). Rate class `report`: 5 per minute per IP.

| Field | Type | Notes |
|-------|------|-------|
| `ref` | string | Fact reference `Entity.field#id` (P5): Entity is a Fact model (`Person`, `Tenure`, `Position`, ...), field one of its columns or `*` (whole row). Required |
| `value` | string ≤ 500 | The correct value |
| `link` | http(s) URL ≤ 2000 | A source for it |
| `note` | string ≤ 2000 | Free text. `value` or `note` is required |
| `website` | string | Honeypot: leave empty. Filled → `204`, nothing stored |

Responses: `201 { "token": "<43 chars>" }` (the private status token, shown only once; stored as a sha256 hash), `400` invalid body or ref, `404` no such Fact, `409` the Fact already has 20 open reports, `429` rate limit.

### `GET /api/reports/:token`

`200 { "ref": "Person.name#clx123", "status": "open" | "accepted" | "rejected", "createdAt": "<ISO>" }`; `404` unknown token; `400` malformed token. Never returns the report text.

In the Review Queue an error report is accepted (`approve`, no data change: the fix goes in by hand entry) or rejected; edit, Pick and Undo are refused. Open reports do not count toward the expansion pause (`REVIEW_QUEUE_PAUSE_AT`).

---

## Admin APIs (ADMIN role required)

All admin routes are protected by the middleware ADMIN role check. Requests without a valid ADMIN session token receive HTTP 403.

### `GET /api/admin/audit`

Returns paginated audit log entries.

**Query params**: `limit` (default 50), `offset`, `action`, `userId`, `resource`.

### `GET /api/admin/observability`

Returns scraper health, data freshness, active alerts, queue depths, and run counters in one response.

### `GET /api/admin/observability/logs`

Streams recent log entries from Redis (`obs:logs` list).

**Query params**: `limit` (max 500), `level`, `source`.

### `GET /api/admin/observability/alerts`

Returns active and historical alert evaluations.

### `POST /api/admin/observability/recovery`

Triggers manual queue recovery for a stalled ETL source.

### `GET /api/admin/observability/diagnostics`

Returns system diagnostics (database connectivity, Redis ping, Elasticsearch status).

---

### `GET /api/admin/suppressions` · `POST /api/admin/suppressions` · `DELETE /api/admin/suppressions/:id`

Admin Hide (Story 8.6). Hides a Fact everywhere: every `lib/data` reader leaves it out at once, Fact pages drop it
within 10 minutes (`FACT_REVALIDATE`), and its search document is deleted when Elasticsearch is configured.

- `GET` query: `entityType` (optional, a Fact entity), `limit` (1-100, default 50), `offset`. Returns `{ data, total, limit, offset }`, newest first; each row has `ref`.
- `POST` body (JSON only, else 415): `ref` (`Entity.field#id`, P5; field `*` hides the whole row, e.g. `Person.photoUrl#clx123`, `Tenure.*#clx456`), `reason` (1-500), `noticeRef` (optional, max 200). 201 with the row plus `entityFound` (false when no row has that id yet: the hide still applies if it appears). 400 `{ error, reason }` for a non-Fact entity, an unknown or relation field or a malformed reference; 409 if already hidden. Hiding `id`, `name`, `title`, or a Tenure's `startDate`, `endDate`, `personId` or `positionId` hides the whole row, and such a hide is stored as `*` (so `Person.name#x` after `Person.*#x` is a 409); `photoUrl` also hides `thumbnailUrl`; a foreign key `<x>Id` also hides the relation `<x>` shown with it. The id part is letters, digits and `_ . : -`, at most 64.
- `DELETE` is the undo; 404 if missing.
- Each create and delete writes an `AuditLog` row (`suppression.create` / `suppression.delete`, failures too) and an `EntityEvent` on the Fact (`suppression.created` / `suppression.deleted`, source `admin`); neither carries the Fact's content.

### Bulk approval: `/api/admin/updates/runs/:runId/spot-check` · `/api/admin/updates/batches`

Story 8.10. ADMIN only; POSTs need a JSON content type (else 415). Each POST writes one `AuditLog` row.

- `POST /runs/:runId/spot-check` body `{ entityType, op, reviewGroup? }`: draws the group's sample. Returns `{ batchId, sample, total }`. 404 for an unknown run or empty group, 409 when already drawn or the run is not held.
- `POST /batches/:id/approve`: applies the rest of the group. Returns `{ applied, failed, total }` (`total`: the whole batch, also after an interrupted call). 422 with the reason while the spot-check is open or after it failed.
- `POST /batches/:id/undo`: returns `{ undone, failed, reasons }` (`reasons`: the first 20). 409 when nothing is left to undo, or while a run of the source is in progress.
- `GET /batches` (`limit` 1-100, `offset`): bulk approvals with changes that still stand.
- `GET /runs` rows carry `groups`: `{ entityType, op, reviewGroup, open, batch }`, with `batch.state` `checking`, `passed` or `blocked` and the sampled proposals still `pending`.
- `POST /runs/:runId/approve` no longer applies changes: it accepts a run whose changes are all handled, else 422.

### `GET /api/admin/updates/report-counts`

Story 13.6 (D19). ADMIN only. Open error reports (`kind: error_report`, `NEEDS_REVIEW`) grouped by the reported Person's current party: `{ data: [{ party, open }], notAboutPerson, total }`, most reports first, `party: null` (no party recorded) last. A report on a Person, a Tenure or an ActivityRecord counts for that Person; reports on other Facts, or on a Person since deleted, count in `notAboutPerson`.

### `GET /api/admin/coverage`

Coverage (Story 8.9): Offices with a sourced current holder ÷ (Offices − vacant Offices). ADMIN only.

- Query: `institution` (optional slug; 404 if unknown) limits the report to one Institution; `seats=true` counts only seats, e.g. `?institution=lok-sabha&seats=true` leaves out the Speaker's Office.
- Returns `{ generatedAt, layers, tiers, states }`. Every row has `positions`, `vacant`, `covered` and `coverage` (0 to 1, not rounded; null when there is nothing to cover). `layers` adds `oldestLastChecked` of the counted holders; `tiers` is per Layer and Tier; `states` is per State, Layer and Tier, with `state: null` for India-wide Offices.
- Sourced means a Source and a `lastCheckedAt`. A Vacancy without both does not count as vacant. Closed Offices and hidden Facts are left out.

### `GET /api/places/lookup?pin=`

The Lok Sabha constituencies a PIN area lies in (Story 12.10), behind the same gate as `?q=`; the two do not mix. Not 6 digits, or a first digit 0: 400. Returns `PinLookupResult` (`shared/src/types/people-search.ts`): `approximate: true`, `results` with `share` (percent of the area, largest first) and `provenance`. An unknown PIN: 200, no results and a `message`.

### `GET /api/groups/:kind/:id`

A group as a table (Story 12.8). 404 unless `COVERAGE_PUBLIC` is on or the caller is an ADMIN.

- `kind`/`id`: `council` (`IN` or a State code), `offices` (`governor`, `chief-minister`, `speaker`, `chief-secretary`, `police-head`, `chief-justice`), `mps` (`lok-sabha`, `rajya-sabha` or a State code), `party` (the folded party name, `bharatiya-janata-party`).
- `sort`: `name`, `party`, `constituency`, `tenure`, `assets`, `attendance`, each also with `-` in front; anything else is 400. `limit` 1 to 100 (default 50), `offset`.
- Returns `GroupView` in `shared/src/types/views/group.ts`. Declared cases are never part of it.

### `GET /api/groups/:kind/:id.csv`

The whole group as a CSV file (Story 12.9), behind the same gate. Only `sort` is accepted. UTF-8 with a byte order mark; Source columns on every row; a cell that would start a formula gets a `'` in front. Over 5,000 rows: the first 5,000, `X-Truncated: true` and a last note row.

### `GET /api/coverage`

Public Coverage (Story 13.1): the latest daily snapshot of the report above, for the whole country (no institution scope).

- No query parameters (400 on any). Returns `{ generatedAt, layers, tiers, states, accuracy }`; the first four as `GET /api/admin/coverage`; `generatedAt` is the snapshot time, null (with empty lists) before the first snapshot. Type `CoverageView` in `shared/src/types/views/coverage.ts`.
- The worker writes one `CoverageSnapshot` row a day at 03:30 IST (queue `coverage-snapshot`), and one at start when the table is empty. Rows are kept as history.
- `accuracy` (Story 13.2) is read live: per Layer the latest month whose every sampled holder has a verdict, `{ layer, month, correct, checked, unverified, interval, tierA: { correct, checked } }`. `checked` is correct + wrong; `interval` is the Wilson 95% interval of correct ÷ checked, null when nothing could be verified. A Layer without a completed month has no row.
- A State hidden after the snapshot is dropped at read time; its Offices stay in the Layer and Tier totals until the next snapshot.
- Cached like the read-only Fact APIs (`FACT_CACHE`); the `/coverage` page revalidates every `FACT_REVALIDATE` seconds.

### `GET /api/admin/audit-samples` · `PATCH /api/admin/audit-samples/:id`

Monthly accuracy audit (Story 13.2) and District Audit Gate (Story 11.3). ADMIN only; the screen is `/admin/audit-samples`.

- `GET` query: `limit` (1-100, default 30), `offset`, and `state` (`IN-RJ`) for the District samples of that State, newest first; without it only the monthly draws, newest month first, then by Layer: `{ data, total, open, limit, offset }` (`open`: samples without a verdict). A row is `{ id, month, drawnAt, layer, tier, verdict, checkedAt, claim }`; `claim` holds what was shown at the draw plus `secondSourceUrl` and `note`, and is null when the holder, term or Office was hidden or deleted since.
- `PATCH` body `{ verdict, secondSourceUrl?, note? }`, JSON content type (else 415). `verdict` is `CORRECT`, `WRONG` or `UNVERIFIED`; the link (http(s)) is required for the first two. Returns the row. 404 for an unknown sample, 409 when its claim is hidden and the verdict is not `UNVERIFIED`. Writes one `AuditLog` row without the link or note.

### `GET /api/admin/audit-samples/districts` · `POST /api/admin/audit-samples/districts`

District Audit Gate (Story 11.3). ADMIN only.

- `GET`: `{ data }`, one row per State with District holders or a sample: `{ state, holders, open, result }`. `open` is the sample still being checked; `result` is the newest sample with every verdict in: counts, the Wilson 95% interval of correct ÷ total, and `passed` (at least 90% correct; "could not verify" is not correct). District holders of the State are public while `passed` is true.
- `POST` body `{ state: "IN-RJ" }`, JSON content type (else 415): draws 30 of its current District holders with a Source, all if fewer. 201 `{ drawn }`; 404 for an unknown State; 409 while a sample is open or when nobody can be drawn. Writes one `AuditLog` row (`audit-sample.draw`), refusals too.

### `POST /api/admin/imports` · `GET /api/admin/imports` · `GET /api/admin/imports/adapters`

Manual import of a source file (Story 8.8; how it runs: `docs/etl-pipelines.md`, section 4b).

- `POST` is `multipart/form-data` with the header `x-loktantra-import: 1` (the CSRF defence; 400 without it, 415 when not multipart): one `file` part (at most 20 MB, else 413; csv, json, html, pdf or xlsx) and the fields `adapter`, `url` (http(s), max 500) and `key` (letters, digits, `_ . : / -`, max 200; default the file name without its extension; required when the adapter says `needsKey`). 202 `{ jobId, adapter, proposals, sha256 }`: checked and queued, not yet applied. 400 `{ error, reason }` for an unknown adapter, a type it does not take, content that does not match the type, or a file it cannot parse or that holds no change.
- `GET` query: `limit` (1-100, default 50), `offset`. Returns the import runs, newest first: `{ data: [{ id, source, status, heldReason, startedAt, finishedAt, importMeta }], total, limit, offset }`.
- `GET /adapters` returns `{ data: [{ id, importTypes, needsKey, keyHint }] }`, the adapters that take imports.
- Every `POST` by an admin writes an `AuditLog` row (`updater.import`, refusals too), never with file content.

## Moderation APIs

### `GET /api/moderation/queue`

Returns content flags pending review. Requires MODERATOR or ADMIN role.

**Query params**: `status`, `reason`, `limit` (default 50), `offset`.

### `POST /api/moderation/flag`

Submits a content flag from any user.

**Request body**: `{ contentType, contentId, reason, details?, contentSnippet? }`.

---

## Auth APIs

Served by the backend (`backend/src/routes/auth.ts`) since Story 6.3. `login`, `register` and `google` are in the `auth` rate-limit class (15/min per IP); `me` and `logout` are ordinary API routes. A user object is `{ id, email, name, image, role }` (`shared/src/types/auth.ts`). Sign-in endpoints answer 503 `{ "error": "Sign-in is not configured." }` when `AUTH_JWT_SECRET` (or, for Google, `GOOGLE_CLIENT_ID`) is unset.

### `POST /api/auth/register`

**Request body**: `{ name?, email, password }`. The password needs 10+ characters and a mix of cases, digits or symbols (`checkPasswordStrength`), and at most 72 bytes (bcrypt's limit).

- 201 `{ message, user }` and sets `lt_session` (signed in).
- 200 `{ message: "If this email is available, your account has been created." }` with no cookie when the email is taken. The body does not name the account, but the status still differs (known gap until email verification).
- 400 `{ error }` for an invalid email, a weak password or a malformed body.

### `POST /api/auth/login`

**Request body**: `{ email, password }`. 200 `{ user }` and sets `lt_session`; 401 `{ "error": "Invalid email or password." }` (also for Google-only accounts, which have no password).

### `POST /api/auth/google`

**Request body**: `{ credential }`, the ID token from Google Identity Services. The backend verifies it with `google-auth-library` (signature, issuer, expiry, audience = `GOOGLE_CLIENT_ID`, verified email), then uses the linked Google account, else links the user with that email (marking it verified and removing any password, since Google proves the address), else creates one. 503 when Google's certificates cannot be fetched. 200 `{ user }` and sets `lt_session`; 401 `{ "error": "Google sign-in failed." }`.

### `POST /api/auth/logout`

Clears `lt_session`. 200 `{ ok: true }`.

### `GET /api/auth/me`

200 `{ user }` for a valid session (read fresh from the database), else `{ user: null }`.

---

## Utility APIs

### `GET /api/health`

Liveness only. It makes no database calls, so a dependency outage never restarts the API. Used by the Docker HEALTHCHECK.

**Response**: `{ "status": "ok" }`.

### `GET /api/health/ready`

Readiness: it checks Postgres (`SELECT 1`) and Redis (ping).

**Response**: `{ status: "healthy" | "degraded" | "unhealthy", version, checks: { postgres, redis }, ts }`.
- Redis down: `degraded` (still 200).
- Postgres down: `unhealthy`, with HTTP 503.

Before Story 6.2 this body was served at `/api/health`.

### `GET /api/sources/verify`

Returns trusted data source status.

### `GET/DELETE /api/media/entity/[type]/[id]`

Media asset management for an entity. `GET` is public. `DELETE` (soft delete) requires the `ADMIN` role.

### `POST /api/media/ingest`

Triggers a media ingestion job for an entity. Requires the `ADMIN` role.
