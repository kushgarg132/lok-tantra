---
baseline_commit: b46541b
---

# Story 6.2: Port All API Routes to the Backend

Status: done

<!-- Created by bmad-create-story 2026-12-14 from epics.md Epic 6 and sprint-change-proposal-2026-12-07 (Decision 9). -->

## Story

As a frontend developer,
I want every existing `/api/*` endpoint served by the backend with the same contract,
so that the frontend can drop its API routes.

**Implements:** AR-16 (Architecture Decision 9).

## Acceptance Criteria

1. Every route under `frontend/src/app/api/` except `auth/*` (Story 6.3) has a Fastify route with the same path, the same method, Zod validation, pagination where it lists, and the same response envelope. The inventory below lists 33 route files and 37 handlers.
2. Bull Board is served by `@bull-board/fastify` at the same path (`/api/admin/queues`), behind the ADMIN guard.
3. Each route group has a parity test (`app.inject`) covering the happy path, a 400 for invalid params, and a 404 where the route has one. Groups: constitution, elections, parties, institutions, representatives, search, judiciary, timeline, learn, simulator, citizen-action, sources, media, graph, assistant, moderation, admin, plus bureaucracy and health.
4. `frontend/src/app/api/` holds only `auth/` (NextAuth and register, which Story 6.3 moves). No other Next route handler remains.
5. The CLAUDE.md API rules hold for every ported route:
   - errors go through the central envelope;
   - inputs are validated with Zod through the type provider;
   - pagination: `limit` max 100 plus `offset` on lists that can grow;
   - list queries select only the fields they need.
6. The backend enforces roles:
   - `/api/admin/*` (Bull Board included) needs `ADMIN`;
   - `/api/moderation/queue` needs `MODERATOR` or `ADMIN`.

   With no valid session the backend answers 401 `{ error }`, and with the wrong role 403 `{ error }`. Until Story 6.3, the session is the existing NextAuth JWT cookie.
7. In the frontend:
   - `next.config` rewrites `/api/:path*` to `BACKEND_URL`, so the NextAuth routes still in Next keep working.
   - The frontend middleware no longer rate-limits or role-checks `/api/*` routes the backend now serves. It keeps the CSP and security headers, the `/admin` page gate, and the `/api/auth/*` rate limit until 6.3.
8. `npm test -w backend`, the type-checks of all three workspaces, `npm run build -w frontend` and the `backend/Dockerfile` build all pass. The frontend drops the dependencies only the deleted routes used (`hono`, `@bull-board/*`).

## Tasks / Subtasks

- [x] Task 1: Foundations (AC 3, 5, 6)
  - [x] 1.1 `backend/src/lib/auth/session.ts`: `getSessionUser(req): Promise<{ id: string; role: Role; email?: string } | null>`.
    - **Transitional until 6.3:** read the NextAuth cookie (`__Secure-next-auth.session-token`, or `next-auth.session-token` in dev) and decode it with `decode({ token, secret: process.env.NEXTAUTH_SECRET })` from `next-auth/jwt`. The token carries `id` and `role` (see `lib/auth/options.ts` callbacks).
    - Return null on a missing, expired or tampered token. Never throw.
    - Declare `next-auth` in `backend/package.json` (TEMP until 6.3, same version as the frontend).
    - Story 6.3 replaces only the inside of this function.
  - [x] 1.2 `backend/src/lib/auth/guard.ts`: `requireRole(...roles: Role[])` returns a Fastify `onRequest` hook.
    - It uses `hasRole` from `lib/auth/permissions.ts`.
    - No user: 401 `{ error: "Authentication required." }`. Wrong role: 403 `{ error: "Admin access required." }` or `{ error: "Moderator access required." }` (the messages from the old middleware).
    - It decorates `req.user`. Add a `declare module "fastify"` augmentation for `user`.
    - The 401 replaces the old middleware's 302 redirect for `/api/admin`. API callers get JSON, and the `/admin` pages are still gated by the frontend middleware.
  - [x] 1.3 Test helpers in `backend/src/routes/__tests__/helpers.ts`:
    - `testApp()` = `buildApp({ rateLimit: false })`;
    - a `sessionCookie(role)` helper that encodes a real NextAuth JWT with `encode()` from `next-auth/jwt` and a test secret;
    - a typed Prisma mock pattern: `vi.mock("@/lib/db", ...)` with only the delegates a test needs.
  - [x] 1.4 `buildApp` registers each route group plugin under the `/api` prefix: one file per group in `backend/src/routes/`, named after the URL segment (`constitution.ts`, `elections.ts`, ..., `admin.ts`, `moderation.ts`).
  - [x] 1.5 Keep `buildApp` free of import-time side effects in tests. `lib/etl/queue.ts` opens a BullMQ Redis connection when imported, so route files that need queues import them lazily inside handlers (`await import("@/lib/etl/queue")`), as the old media DELETE route already does, or tests `vi.mock` it. Running `npm test` without Redis must not print ECONNREFUSED spam or hang.
- [x] Task 2: Port the public read routes (AC 1, 3, 5). One plugin file per group, with a parity test each:
  - [x] 2.1 constitution (`GET /constitution`, `GET /constitution/search`, `POST /constitution/explain`)
  - [x] 2.2 elections, parties, judiciary, timeline, learn
  - [x] 2.3 institutions (keeps the `slug` → single + 404 branch)
  - [x] 2.4 representatives (`GET /representatives`, `GET /representatives/:id`, `GET /representatives/discover`)
  - [x] 2.5 bureaucracy, simulator, citizen-action (no validation or try/catch today: add Zod for the params they read; see "Pagination on routes that have none" below)
  - [x] 2.6 graph: add `/graph/hierarchy`, `/graph/network` and `/graph/path` to the existing `routes/graph.ts`
  - [x] 2.7 sources (`GET /sources/verify`)
  - [x] 2.8 health: see "Health" below
- [x] Task 3: Port the search, AI and media routes (AC 1, 3, 5)
  - [x] 3.1 search: `GET /search`, plus `POST`/`GET /search/index` (bearer `SEARCH_INDEX_SECRET` guard kept as is, open when unset)
  - [x] 3.2 assistant `POST /assistant`. Use `getSessionUser` for the role multiplier and `userId`, and `req.ip` for the anonymous `rlId`. The per-user AI limit from `enforceRateLimit` stays, on top of the route-class limit.
  - [x] 3.3 media: `GET` and `DELETE /media/entity/:type/:id`, and `POST /media/ingest`. Auth is an open question: see "Decisions for Kush".
- [x] Task 4: Port the moderation and admin routes (AC 1, 2, 3, 6)
  - [x] 4.1 moderation:
    - `POST /moderation/flag` stays public. It keeps the optional session, its own `enforceRateLimit`, and the 409 on a duplicate.
    - `GET` and `PATCH /moderation/queue` use `requireRole("MODERATOR", "ADMIN")`.
  - [x] 4.2 admin plugin, registered at prefix `/api/admin` with `onRequest: requireRole("ADMIN")` for the whole plugin:
    - `GET /audit`
    - `GET /observability`, plus `GET /observability/alerts`, `/diagnostics` and `/logs`
    - `POST /observability/recovery`
    - `POST /scrapers/:source/run`
  - [x] 4.3 Bull Board:
    - Use `@bull-board/fastify` and `@bull-board/api` at 9.14.x (Fastify 5 line, needs bullmq ≥ 5.56; installed 5.78).
    - Use `FastifyAdapter` with `setBasePath("/api/admin/queues")`, registered inside the ADMIN-guarded plugin so the UI and its JSON API are both guarded.
    - Queues: `apiFetchQueue`, `scrapeHtmlQueue` and `pdfOcrQueue`, imported lazily or at plugin registration (see 1.5).
    - Test: 401 without a session; with an ADMIN session, `GET /api/admin/queues` returns 200 HTML.
  - [x] 4.4 `logs`: it opens a fresh ioredis client per request today. Keep the behaviour (500-entry cap, `level` and `source` filters), with Zod for `limit`, `level` and `source`.
- [x] Task 5: Frontend cut-over (AC 4, 7, 8)
  - [x] 5.1 Delete every `frontend/src/app/api/*` route except `auth/` with `git rm`. Delete the `__tests__` left there, if any.
  - [x] 5.2 `next.config.mjs`: replace the two graph rewrites with one `{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }`. Plain array rewrites run after the filesystem routes, so `/api/auth/*` (NextAuth, register) are still served by Next. Keep the Cache-Control `headers()` tiers as they are.
  - [x] 5.3 `frontend/src/middleware.ts`:
    - Keep the security headers and CSP, and the `/admin` page gate (redirect to sign-in).
    - Rate limiting and the API role checks now apply only to `/api/auth/*`. Remove the `/api/admin` and `/api/moderation/queue` checks, which the backend now does.
    - Update the comment on the route table so it says which copy is live.
  - [x] 5.4 Remove `hono`, `@bull-board/api` and `@bull-board/hono` from `frontend/package.json`. Remove any other server dep that no remaining frontend file imports. Grep before removing: pages still import Prisma, and 6.4 handles that.
  - [x] 5.5 Update `frontend/package.json`'s `"//"` TEMP note and the CLAUDE.md "Transitional (Epic 6)" section: the only Next routes left are `auth/*`.
- [x] Task 6: Docs (AC 5)
  - [x] 6.1 `docs/api-reference.md`: note that the API is served by the Fastify backend, and add the 401/403 behaviour on admin and moderation. Add the health change if Kush keeps the default.
  - [x] 6.2 `_bmad-output/project-context.md`: the guard and session helper, the lazy queue import rule, and the test helpers.
- [x] Task 7: Verify (AC 3, 8)
  - [x] 7.1 `npm test -w backend`: all 101 existing tests plus the new parity tests.
  - [x] 7.2 `tsc --noEmit` for `backend`, `frontend` and `shared`. Then `npm run build -w frontend`: the build output must list no `/api/*` route except `auth`.
  - [x] 7.3 Boot check:
    - Start the backend against a temporary Redis and Postgres (or Redis only, with routes that need Postgres expected to return 500).
    - `curl` a public route, `/api/admin/queues` without a session (expect 401), and `/api/health`.
    - Then run `next dev` with `BACKEND_URL` and `curl` one route through the Next rewrite.
  - [x] 7.4 `docker build -f backend/Dockerfile .` builds. Then `docker rmi` it and `docker builder prune -f`.

### Review Findings

- [x] [Review][Decision] List endpoints fetch large text columns, and two keep limits over 100 — `GET /constitution?type=amendments` returns `fullText`; citizen-action, simulator (steps), timeline and judiciary/constitution cases return every column; judiciary (200) and timeline (500) exceed the max-100 rule. Trimming changes response bodies that the 6.4 pages will consume. Options: trim now, or keep parity and settle fields and limits in 6.4 when the pages call these endpoints. **Kush (2026-12-14): defer to 6.4**, logged in deferred-work.md.
- [x] [Review][Patch] `getSessionUser` throws `URIError` on a malformed %-encoded cookie, so guarded routes and the public assistant/flag routes answer 500 [backend/src/lib/auth/session.ts:15]
- [x] [Review][Patch] NextAuth chunked session cookies (`.0`, `.1`, ...) are not reassembled, so large sessions get 401 [backend/src/lib/auth/session.ts:9]
- [x] [Review][Patch] A stale or empty first cookie hides a valid one (only the first candidate is decoded) [backend/src/lib/auth/session.ts:24]
- [x] [Review][Patch] Role claim is cast, not checked against the role set [backend/src/lib/auth/session.ts]
- [x] [Review][Patch] Missing `NEXTAUTH_SECRET` silently makes every guarded route 401; warn once [backend/src/lib/auth/session.ts]
- [x] [Review][Patch] `POST /search/index` is open when `SEARCH_INDEX_SECRET` is unset, even in production, and compares the bearer with `!==`; fail closed in production, constant-time compare [backend/src/routes/search.ts]
- [x] [Review][Patch] Unbounded public inputs reach the LLM and ES: assistant `history[].content`, explain `query`, search `q` and filter strings [backend/src/routes/assistant.ts, constitution.ts, search.ts]
- [x] [Review][Patch] `PATCH /moderation/queue` and `POST /admin/observability/recovery` have no Zod; recovery `limit` is unbounded; recovery loads the BullMQ module before checking the action [backend/src/routes/moderation.ts, admin.ts]
- [x] [Review][Patch] `lenientJson` uses bare `JSON.parse`, dropping Fastify's prototype-poisoning protection [backend/src/lib/http/lenient-json.ts]
- [x] [Review][Patch] Lenient routes reject bodies the old `req.json()` accepted: no content type (415), `application/*+json` (415), `text/plain` (parsed as a string) [backend/src/lib/http/lenient-json.ts]
- [x] [Review][Patch] Recovery with an empty or malformed JSON body gets Fastify's message instead of the old "Unknown action" [backend/src/routes/admin.ts:128]
- [x] [Review][Patch] `/admin/observability/logs` creates an ioredis client per request with no `error` listener (unhandled error log on every call while Redis is down) [backend/src/routes/admin.ts]
- [x] [Review][Patch] The Next rewrite proxy times out at 30 s (default `proxyTimeout`); reindex, batch ingest and assistant can exceed it [frontend/next.config.mjs]
- [x] [Review][Patch] Middleware `startsWith("/api")` also matches pages like `/apidocs`, and `/api/authx` gets the Next auth class though the rewrite sends it to the backend [frontend/src/middleware.ts]
- [x] [Review][Patch] `/representatives/discover` passes NaN coordinates downstream for non-numeric `lat`/`lng` [backend/src/routes/representatives.ts]
- [x] [Review][Patch] `frontend/package.json` keeps `bullmq`, `neo4j-driver`, `fuse.js` though nothing in the frontend (bridge included) imports them; TEMP notes in package.json/tsconfig are stale [frontend/package.json, frontend/tsconfig.json]
- [x] [Review][Patch] `closeQueues` closes queues one by one, so one rejection skips the rest and the connection; the shutdown comment overstates what closes [backend/src/lib/etl/queue.ts, backend/src/server.ts]
- [x] [Review][Patch] Tests: `admin.test.ts` "never loads the queue" depends on test order, and a `console.error` spy is never restored [backend/src/routes/__tests__/admin.test.ts]
- [x] [Review][Patch] Unrecorded deviations: audit `result`/`since`/`until` now 400; content-type parity (after the fix above); add them to the Dev Agent Record [story file]
- [x] [Review][Defer] Client IP through the Next rewrite: Next keeps a client-sent `X-Forwarded-For` (no `xfwd`), so behind Next alone a client can choose its rate-limit bucket and flag-dedup IP; without XFF all users share Next's IP [frontend/next.config.mjs, backend/src/app.ts] — deferred: the production chain (Vercel → Nginx → backend, `real_ip`) is Stories 6.4/5.5; dev-only exposure today
- [x] [Review][Defer] Destructive admin actions (drain, requeue, scraper run, media delete/ingest) write no audit event [backend/src/routes/admin.ts, media.ts] — deferred, pre-existing (old routes had none)
- [x] [Review][Defer] Unknown `party` filter on `/representatives` is ignored (returns unfiltered list) [backend/src/routes/representatives.ts] — deferred, pre-existing behaviour
- [x] [Review][Defer] Bull Board shows 3 queues, not `image-ingest` [backend/src/routes/admin-queues.ts] — deferred, pre-existing (old board had the same 3)
- [x] [Review][Defer] `/api/health/ready` opens a Redis connection and runs a DB query per anonymous call and exposes `version` [backend/src/routes/health.ts] — deferred, pre-existing (same as the old `/api/health`); revisit with the VM deploy (5.5)

## Dev Notes

### Route inventory (from `frontend/src/app/api`, 2026-12-14)

| Group | Route (under `/api`) | Methods | Auth today | Backend deps | Frontend caller | Notes |
|---|---|---|---|---|---|---|
| admin | `/admin/audit` | GET | session + `isAdmin` in route, middleware ADMIN | audit/service | `components/admin` | |
| admin | `/admin/observability` | GET | middleware ADMIN | observability/* | yes | |
| admin | `/admin/observability/alerts` | GET | middleware ADMIN | alert-engine | yes | |
| admin | `/admin/observability/diagnostics` | GET | middleware ADMIN | diagnostics | yes | |
| admin | `/admin/observability/logs` | GET | middleware ADMIN | ioredis (per request) | yes | manual `parseInt`, no Zod |
| admin | `/admin/observability/recovery` | POST | middleware ADMIN | recovery | yes | custom 400 messages |
| admin | `/admin/queues/*` | GET, POST, PUT | middleware ADMIN | bull-board + hono, etl/queue | — | → `@bull-board/fastify` |
| admin | `/admin/scrapers/:source/run` | POST | middleware ADMIN | etl/queue | yes | 400 uses `error.flatten()` |
| assistant | `/assistant` | POST | optional session | rag, moderation, rate-limiter, audit, permissions | GovernanceAssistant | per-user AI limit with role multiplier |
| bureaucracy | `/bureaucracy` | GET | — | db | — | no Zod, no try/catch |
| citizen-action | `/citizen-action` | GET | — | db | — | no Zod, no try/catch, unpaginated |
| constitution | `/constitution` | GET | — | db | — | |
| constitution | `/constitution/explain` | POST | — | static data, Anthropic `fetch` | yes | custom 400 messages |
| constitution | `/constitution/search` | GET | — | fuse.js, static data, db | yes | |
| elections | `/elections` | GET | — | db | — | |
| graph | `/graph/hierarchy`, `/graph/network`, `/graph/path` | GET | — | graph.service | — | join `routes/graph.ts` |
| health | `/health` | GET | — | db, ioredis | — | see "Health" |
| institutions | `/institutions` | GET | — | db, data/institutions | — | slug → 404 |
| judiciary, learn, parties, timeline | each | GET | — | db | — | |
| media | `/media/entity/:type/:id` | GET, DELETE | **none** | db, media/cache | — | DELETE soft-deletes, unauthenticated |
| media | `/media/ingest` | POST | **none** | etl/queue, media/ingestion | — | enqueues downloads, unauthenticated |
| moderation | `/moderation/flag` | POST | optional session | moderation, rate-limiter, audit, sanitizer | yes | 409 on duplicate |
| moderation | `/moderation/queue` | GET, PATCH | session + `isModerator`, middleware | moderation, audit | yes (3) | |
| representatives | `/representatives`, `/representatives/:id`, `/representatives/discover` | GET | — | db, data/tenure, discovery.service | yes | |
| search | `/search` | GET | — | search/* | yes | 500 body has extra fields |
| search | `/search/index` | GET, POST | bearer `SEARCH_INDEX_SECRET` | search/* | — | 401, 503 |
| simulator | `/simulator` | GET | — | db | — | no Zod, no try/catch |
| sources | `/sources/verify` | GET | — | integrity/source-registry | — | |
| *(stays in Next until 6.3)* | `/auth/[...nextauth]`, `/auth/register` | — | — | — | — | not in scope |

"Frontend caller" counts `fetch("/api/...")` calls in `frontend/src` (pages query Prisma directly until 6.4). Routes with no caller have no client to break, but their contract still must not change.

### Contract parity rules

- **Success bodies and status codes stay identical**, field for field. Port the handler logic as is and only change the transport (`NextResponse.json(x, { status })` → `reply.code(status).send(x)`, or return `x`).
- **Errors the old route returned on purpose keep their status and body.** Examples:
  - `search`'s 500 with `hits: []`
  - `recovery`'s "Unknown action" 400
  - `moderation/flag`'s 409
  - `search/index`'s 401/503
  - `representatives/discover`'s "No valid search parameters provided"

  Do this with explicit `reply.code(...).send(...)` inside the handler, not by throwing.
- **Validation 400s.**
  - Where the route used `parsed.error.issues`: declare the Zod schema on the route. The central handler produces the same `{ error: "Invalid query parameters", details: <issues> }`. For a body schema the label is "Invalid request body".
  - Where the route returned its own message or `error.flatten()` (`scrapers`, `moderation/flag`, `constitution/explain`, `assistant`, `media`, `recovery`, `moderation/queue`, `sources/verify`): keep it, with `safeParse` inside the handler, because the admin and assistant UIs show some of these strings. Check the caller in `frontend/src/components` before deciding a message doesn't matter.
- **Unexpected throws.** Remove the per-route `try { } catch { 500 }` where it only produced `{ error: "Internal server error" }`. The central handler does exactly that. Keep the explicit catches that return something else.
- **Query parsing.** The app parses query strings with `Object.fromEntries(new URLSearchParams(...))`, as the old routes did, so `z.coerce` behaves the same. A repeated key keeps its last value.
- **Path params.** Next `[id]`/`[type]` becomes `:id`/`:type`, validated with a `params` Zod schema. `[...bull-board]` is handled by the Bull Board adapter.
- **`export const dynamic`, `runtime` and `revalidate`** are Next-only: drop them. Cache-Control still comes from `next.config` `headers()`, which also applies to rewritten requests.

### Pagination on routes that have none

`citizen-action` and `simulator` lists, the `bureaucracy` lists and `admin/audit` may grow without bound.
- Add `limit` (default 100, max 100) and `offset` (default 0), and return the same `{ data }` envelope plus `total`, `limit` and `offset`, as the other list routes do.
- Check the seed counts (`backend/prisma/seed*.ts`): if a table is under 100 rows, the default returns the same rows as today. If one is bigger, note it in the Completion Notes, since a caller that expected everything now gets one page.
- Where a route returns a fixed small set (bureaucracy `type=services`, for example), check the seed. If it is bounded by design, say so in a comment instead of paginating.

### Auth during the transition (until Story 6.3)

- **Request path.** Browser → Next (same origin) → Next middleware → rewrite → backend. Cookies are forwarded by the rewrite proxy, so the backend sees the NextAuth session cookie.
- **Session decoding.** NextAuth v4 with `strategy: "jwt"` stores an encrypted JWE. `decode()` from `next-auth/jwt` with `NEXTAUTH_SECRET` reads it, so the backend needs the same `NEXTAUTH_SECRET` in `backend/.env` (already in `backend/.env.example`).
- **The backend is now the security boundary for `/api/*`.** The Next middleware stops checking API roles: that would double the work, and an admin's `fetch` after a 302 got HTML. Story 6.3 swaps the token format to `lt_session`. The guard, the 401/403 bodies and the tests stay.
- **Role messages** are the old middleware's: "Authentication required.", "Admin access required." and "Moderator access required.".

### Health

The old Next `/api/health` is a readiness check: Postgres `SELECT 1`, a Redis ping, `{ status: "healthy"|"degraded"|"unhealthy", version, checks, ts }`, and 503 when Postgres is down. The backend's `/api/health` (6.1) is liveness only, which the Docker HEALTHCHECK uses.

Default for this story (see "Decisions for Kush"):
- `/api/health` stays liveness;
- the old readiness body moves to `/api/health/ready`, with the same body and 503 rule;
- `docs/api-reference.md` notes the change.

Only legacy k8s files and scripts call `/api/health`.

### Rate limiting after the cut-over

- **Backend.** The route-class limits run in the backend on Redis. After this story the frontend middleware rate-limits only `/api/auth/*` (still Next routes) and plain pages ("global" class, in memory, unchanged).
- **`enforceRateLimit` per-user limits.** These are in `lib/security/rate-limiter.ts` (assistant, flag) and stay inside those handlers.
- **Client IP in dev.** Next's rewrite proxy keeps an incoming `X-Forwarded-For` (Next 14 only sets it when absent), and the backend trusts loopback. In dev, a client-sent XFF therefore reaches `req.ip`. That is acceptable for local dev.
- **Client IP in production.** The production path (Vercel → Nginx → backend) is Story 5.5's job. Nginx must pass the real client IP (`real_ip` from Vercel's header), or every user shares Vercel's egress IP bucket. Record this for 5.5; don't solve it here.

### Fastify specifics

- `FastifyPluginAsyncZod` for every group, as in `routes/graph.ts`.
- A body schema needs `content-type: application/json`. The old routes parsed `req.json()` themselves and returned "Invalid JSON" 400s, and the central handler keeps Fastify's 400 for a bad body.
- `@bull-board/fastify` 9.x brings `@fastify/static` 10 and `@fastify/view` 12 (Fastify 5). If 9.x fails to load under tsx/CJS, fall back to the 6.21 line (`@fastify/static` 8, `@fastify/view` 11; also Fastify 5) and note it.
- Shutdown (`server.ts`): once the API imports `lib/etl/queue`, the BullMQ connection and the queues are open in the API process. Close them in the shutdown sequence:
  - `queue.close()` for each of the queues created;
  - `redisConnection.quit()`.

  Do this only if the module was loaded: keep a lazy getter or a "loaded" flag. Don't import it at shutdown just to close it.

### Security notes

- `media/ingest` and `media/entity DELETE` have no auth today: anyone can enqueue image downloads or hide an entity's media. See "Decisions for Kush". The default in this story is to put both behind `requireRole("ADMIN")`. `GET /media/entity` stays public.
- `search/index` keeps its bearer guard and is still open when `SEARCH_INDEX_SECRET` is unset (dev). Deferred: fail closed in production (Story 5.5).
- `constitution/explain` calls Anthropic with `fetch` and `claude-haiku-4-5-20251001`. Keep the call as is; a model change is not part of this story.

### Previous story intelligence (6.1 and its review)

- **Envelopes.** Fastify 4xx keep their status. Validation labels come from the validation context. Malformed URLs get the `{ error: "Bad request" }` envelope.
- **Rate limits.** They are classified on the matched route. Unknown routes are rate-limited.
- **Client IP.** `req.ip` trusts only loopback and private hops (`TRUSTED_PROXIES`). Never read `X-Forwarded-For` in a handler: use `req.ip`.
- **Tests.**
  - `buildApp({ rateLimit: false })` + `app.inject`.
  - `rateLimit: "memory"` runs the real limiter.
  - Route tests mock the service layer (`vi.mock("@/lib/services/graph.service", ...)` in `graph.test.ts`).
  - Neo4j integration tests are gated by `NEO4J_TEST_URI`.
- **Env.** `backend/.env` is loaded by `src/env.ts`, which entrypoints import first.
- **Aliases.** In the backend, `@/lib/*` resolves to the backend lib. The frontend bridge alias stays until 6.4: the pages still import backend code.
- **Disk.** It was tight, so remove verification images.
- **Review lesson.** Verify behaviour against the old route body, not only the status code. The 6.1 review caught a `details` shape drift that tests had not covered.

### Git intelligence (recent commits)

- `53ba998` fix(backend): the 6.1 review fixes (app.ts: proxies, envelopes, limiter; tests in `routes/__tests__/app.test.ts`)
- `6b0c279` chore: per-workspace env, Docker/CI fixes
- `0533b4f` feat(backend): workspace split + Fastify (the pattern to copy is `routes/graph.ts`)
- Commit style: `feat(backend): ...` for code, `docs(bmad): ... [skip ci]` for story files. Direct deploy mode: HEAD of a push ends with `[skip ci]`.

### Suggested work order (route groups are independent files)

1. Task 1 alone first: the guard, session, helpers and lazy queue rule are shared by everything.
2. Tasks 2, 3 and 4 by group. Each group is one plugin file plus one test file, and only `buildApp`'s registration list is shared. With parallel implementers, give each wave its own worktree and add the `app.register` lines when merging.
3. Task 5 (frontend cut-over) only after every group is ported. Then Tasks 6 and 7.

### Guardrails

- Use `git mv` for each route into `backend/src/routes/<group>.ts` only where a single route file maps to a single plugin file. Most groups merge several Next files into one plugin, so a new file plus `git rm` is expected there.
- Don't change service, data or lib code beyond what the transport needs. This story moves routes; it does not refactor them.
- Don't upgrade zod (fastify-type-provider-zod 4.x needs zod 3).
- Don't touch `auth/*` routes, NextAuth options or the sign-in page (Story 6.3).
- Don't change pages to fetch from the API (Story 6.4).

### Decisions for Kush (all three defaults confirmed by Kush 2026-12-14)

1. **Health:** `/api/health` stays liveness, and the readiness check moves to `/api/health/ready`. The alternative is to keep the old readiness body at `/api/health` and point the Docker HEALTHCHECK at a new `/api/health/live`.
2. **Media writes:** put `POST /media/ingest` and `DELETE /media/entity/:type/:id` behind ADMIN. The alternative is to port them unauthenticated as today and defer.
3. **Session bridge:** the backend decodes the NextAuth JWT (`next-auth/jwt`) until 6.3. The alternative is to keep the role checks in the Next middleware during 6.2, with no backend enforcement until 6.3.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 6.2]
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-07.md §2 Technical impact, §4.1 Decision 9]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 9]
- [Source: _bmad-output/implementation-artifacts/6-1-workspaces-and-backend-skeleton.md] (Fastify patterns, review findings)
- [Source: frontend/src/middleware.ts] (route classes, role messages)
- [Source: backend/src/lib/auth/options.ts] (JWT callbacks: `id`, `role`)
- [Source: backend/src/app.ts, backend/src/routes/graph.ts, backend/src/routes/__tests__/app.test.ts]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5): lead (Task 1, merges, Tasks 5–7) plus four parallel implementers in git worktrees (waves A–D for Tasks 2–4).

### Debug Log References

- `npm test -w backend`: 368 passed, 7 skipped (Neo4j integration gated). Each wave saw its tests fail before implementing.
- `tsc --noEmit` backend, frontend, shared: clean. `npm run build -w frontend`: succeeds; the only API routes in its output are `/api/auth/[...nextauth]` and `/api/auth/register`.
- Route parity: `app.printRoutes()` lists a backend route for all 37 old handlers, plus `/api/health/ready` and the Bull Board API.
- Boot check (temporary Redis, no Postgres):
  - backend direct: `/api/health` 200 `{status:"ok"}`; `/api/health/ready` 503 unhealthy (postgres error, redis ok); `/api/admin/queues` and `/api/moderation/queue` 401 without a session; `POST /api/constitution/explain {}` 400 "Query is required"; `/api/parties` 500 envelope (no DB).
  - through `next dev` with `BACKEND_URL`: `/api/health` 200 from the backend; `/api/auth/providers` still served by NextAuth; `/api/admin/queues` 401 without a session and 200 HTML with a real NextAuth ADMIN cookie, the same as direct.
- `docker build -f backend/Dockerfile .`: built. The container served `/api/health` 200, and `/api/admin/queues` returned 401 without a session. Image removed, `docker builder prune -f` freed 3.2 GB.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Kush's decisions (2026-12-14), all defaults:
  - `/api/health` stays liveness, and readiness moved to `/api/health/ready`;
  - media writes are ADMIN-only;
  - the backend decodes the NextAuth JWT (`next-auth/jwt`) until 6.3.
- Task 1:
  - `lib/auth/session.ts` (`getSessionUser`) and `lib/auth/guard.ts` (`requireRole`, with the 401/403 messages of the old middleware, sets `req.user`).
  - `lib/lifecycle/closers.ts`: `lib/etl/queue` registers `closeQueues`, and `server.ts` runs the closers on shutdown, so the API closes BullMQ only if a route loaded it.
  - Test helpers `testApp()` and `sessionCookie(role)`.
  - `next-auth` declared in the backend (TEMP until 6.3).
- Tasks 2–4 ran as parallel waves A–D, one plugin file and one test file per group, merged with no conflicts.
  - Wave C added `lib/http/lenient-json.ts` so routes keep their own "Invalid JSON" messages. `constitution/explain` uses its own any-content-type parser, because the old route also read `text/plain` bodies.
  - Bull Board: `@bull-board/fastify` and `@bull-board/api` 9.14.0, with `setBasePath("/api/admin/queues")`, inside the ADMIN-guarded admin plugin. The queues are attached on the first allowed request, so `buildApp` opens no Redis connection.
- `querystringParser` moved under `routerOptions` (Fastify deprecation FSTDEP022).
- Task 5:
  - All `frontend/src/app/api/*` deleted except `auth/`.
  - `next.config` rewrites `/api/:path((?!auth(?:/|$)).*)` to `BACKEND_URL`. Array rewrites run before dynamic routes, so `/api/auth/[...nextauth]` has to be excluded in the pattern. Verified through `next dev`.
  - The middleware keeps the headers/CSP, the `/admin` page gate, and the in-memory limits for pages and `/api/auth`. The API role checks are gone; the backend enforces them.
  - `hono` and `@bull-board/*` are removed from the frontend.
- **Contract deviations (accepted; no frontend caller affected):**
  - stricter validation now returns 400 where a bad value used to fail silently or 500, for example: unknown bureaucracy `type`, graph `depth` (1–5), numeric params on search/moderation/audit/logs, length caps on ids, `q` and `url`;
  - `citizen-action` and `simulator` lists gained `total`, `limit` and `offset`;
  - the moderation queue limit cap went from 200 to 100 (clamped), and `/admin/audit` `limit` over 100 is now a 400 (the only caller sends 100);
  - no session on `/api/moderation/queue` gives 401 instead of 403, and `/api/admin` gives 401 JSON instead of the old 302 redirect;
  - judiciary (max 200) and timeline (max 500, default 200) keep their old caps for parity, against the max-100 rule; this is commented in the code and is a two-line change if the rule should win;
  - a malformed JSON body on `/admin/observability/recovery` gets Fastify's 400 instead of "Unknown action"; `constitution/explain` with a primitive body gets "Invalid request body" instead of "Query is required".
- Review patches (2026-12-14, all 19 applied; backend 397 passed, 7 skipped):
  - **Session reader:** a malformed %-encoded cookie now gives 401, not 500. NextAuth chunked cookies (`.0`, `.1`, ...) are reassembled. Every candidate cookie is tried, so a stale first one no longer hides a valid one. An unknown role claim becomes USER. A missing `NEXTAUTH_SECRET` logs one warning.
  - **Body parsing:** `lenientJson` reads any content type as JSON (none, `text/plain`, `application/*+json`), like `req.json()` did, using `secure-json-parse`. A `__proto__` or `constructor.prototype` key counts as a malformed body. `constitution/explain` and `admin/observability/recovery` use it too, so recovery's malformed or empty body gets "Unknown action" again.
  - **Validation:**
    - recovery has Zod, with `limit` 1–500, where 0, null or empty mean 50 as before;
    - moderation PATCH has Zod after the old presence and status messages: `flagId` ≤ 64, `note` ≤ 2000 as a string;
    - caps: assistant `history[].content` 4000, explain `query` 500, search `q` 500 and filters 100;
    - discover `lat`/`lng` must be numeric and in range (400).
  - **Search index:** closed (503) in production when `SEARCH_INDEX_SECRET` is unset; the bearer is compared in constant time.
  - **Other fixes:**
    - the `/observability/logs` client gets an `error` listener;
    - `closeQueues` closes the queues with allSettled;
    - the Next rewrite `proxyTimeout` is 120 s;
    - middleware API matching is `/api` or `/api/...`, and the auth test is `auth` or `auth/...`, the same as the rewrite;
    - `bullmq`, `neo4j-driver` and `fuse.js` are removed from the frontend.
  - **Tests:** admin tests no longer depend on test order, and the console spy is restored.
- Further accepted deviations, recorded after review: audit `result` must be success/failure/blocked and `since`/`until` must be dates (400, were passed through); the content types above are parsed again, so they are no longer a deviation.
- Not paginated, because the sets are bounded by design (commented in the code): bureaucracy, election party results (capped at 500), constitution parts/writs, judiciary courts/writs. Seed counts are all under 100.

### File List

- .gitignore (modified)
- CLAUDE.md (modified)
- backend/package.json (modified)
- backend/src/app.ts (modified)
- backend/src/lib/auth/__tests__/guard.test.ts (new)
- backend/src/lib/auth/guard.ts (new)
- backend/src/lib/auth/session.ts (new)
- backend/src/lib/etl/queue.ts (modified)
- backend/src/lib/http/lenient-json.ts (new)
- backend/src/lib/lifecycle/closers.ts (new)
- backend/src/lib/security/route-class.ts (modified)
- backend/src/routes/__tests__/admin.test.ts (new)
- backend/src/routes/__tests__/assistant.test.ts (new)
- backend/src/routes/__tests__/bureaucracy.test.ts (new)
- backend/src/routes/__tests__/citizen-action.test.ts (new)
- backend/src/routes/__tests__/constitution.test.ts (new)
- backend/src/routes/__tests__/elections.test.ts (new)
- backend/src/routes/__tests__/graph.test.ts (modified)
- backend/src/routes/__tests__/health.test.ts (new)
- backend/src/routes/__tests__/helpers.ts (new)
- backend/src/routes/__tests__/institutions.test.ts (new)
- backend/src/routes/__tests__/judiciary.test.ts (new)
- backend/src/routes/__tests__/learn.test.ts (new)
- backend/src/routes/__tests__/media.test.ts (new)
- backend/src/routes/__tests__/moderation.test.ts (new)
- backend/src/routes/__tests__/parties.test.ts (new)
- backend/src/routes/__tests__/representatives.test.ts (new)
- backend/src/routes/__tests__/search.test.ts (new)
- backend/src/routes/__tests__/simulator.test.ts (new)
- backend/src/routes/__tests__/sources.test.ts (new)
- backend/src/routes/__tests__/timeline.test.ts (new)
- backend/src/routes/admin-queues.ts (new)
- backend/src/routes/admin.ts (new)
- backend/src/routes/assistant.ts (new)
- backend/src/routes/bureaucracy.ts (new)
- backend/src/routes/citizen-action.ts (new)
- backend/src/routes/constitution.ts (new)
- backend/src/routes/elections.ts (moved from frontend/src/app/api/elections/route.ts)
- backend/src/routes/graph.ts (modified)
- backend/src/routes/health.ts (modified)
- backend/src/routes/institutions.ts (new)
- backend/src/routes/judiciary.ts (new)
- backend/src/routes/learn.ts (new)
- backend/src/routes/media.ts (new)
- backend/src/routes/moderation.ts (new)
- backend/src/routes/parties.ts (new)
- backend/src/routes/representatives.ts (new)
- backend/src/routes/search.ts (new)
- backend/src/routes/simulator.ts (new)
- backend/src/routes/sources.ts (new)
- backend/src/routes/timeline.ts (new)
- backend/src/server.ts (modified)
- docs/api-reference.md (modified)
- frontend/next.config.mjs (modified)
- frontend/package.json (modified)
- frontend/src/middleware.ts (modified)
- package-lock.json (modified)
- _bmad-output/project-context.md (modified)
- _bmad-output/implementation-artifacts/6-2-port-api-routes.md (new)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

**Deleted (`git rm`), 34 files:** every `frontend/src/app/api/**/route.ts` except `auth/[...nextauth]` and `auth/register`.

## Change Log

- 2026-12-14: Code review (Blind Hunter, Edge Case Hunter, Acceptance Auditor): 1 decision (deferred to 6.4), 19 patches applied, 5 deferred, 6 dismissed. Status → done.
- 2026-12-14: Story 6.2 implemented: 37 handlers on Fastify, backend role guard on the NextAuth session, Bull Board on Fastify, frontend cut-over. Status → review.
