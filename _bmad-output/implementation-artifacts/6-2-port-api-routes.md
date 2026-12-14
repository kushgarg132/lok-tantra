---
baseline_commit: b46541b
---

# Story 6.2: Port All API Routes to the Backend

Status: in-progress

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

- [ ] Task 1: Foundations (AC 3, 5, 6)
  - [ ] 1.1 `backend/src/lib/auth/session.ts`: `getSessionUser(req): Promise<{ id: string; role: Role; email?: string } | null>`.
    - **Transitional until 6.3:** read the NextAuth cookie (`__Secure-next-auth.session-token`, or `next-auth.session-token` in dev) and decode it with `decode({ token, secret: process.env.NEXTAUTH_SECRET })` from `next-auth/jwt`. The token carries `id` and `role` (see `lib/auth/options.ts` callbacks).
    - Return null on a missing, expired or tampered token. Never throw.
    - Declare `next-auth` in `backend/package.json` (TEMP until 6.3, same version as the frontend).
    - Story 6.3 replaces only the inside of this function.
  - [ ] 1.2 `backend/src/lib/auth/guard.ts`: `requireRole(...roles: Role[])` returns a Fastify `onRequest` hook.
    - It uses `hasRole` from `lib/auth/permissions.ts`.
    - No user: 401 `{ error: "Authentication required." }`. Wrong role: 403 `{ error: "Admin access required." }` or `{ error: "Moderator access required." }` (the messages from the old middleware).
    - It decorates `req.user`. Add a `declare module "fastify"` augmentation for `user`.
    - The 401 replaces the old middleware's 302 redirect for `/api/admin`. API callers get JSON, and the `/admin` pages are still gated by the frontend middleware.
  - [ ] 1.3 Test helpers in `backend/src/routes/__tests__/helpers.ts`:
    - `testApp()` = `buildApp({ rateLimit: false })`;
    - a `sessionCookie(role)` helper that encodes a real NextAuth JWT with `encode()` from `next-auth/jwt` and a test secret;
    - a typed Prisma mock pattern: `vi.mock("@/lib/db", ...)` with only the delegates a test needs.
  - [ ] 1.4 `buildApp` registers each route group plugin under the `/api` prefix: one file per group in `backend/src/routes/`, named after the URL segment (`constitution.ts`, `elections.ts`, ..., `admin.ts`, `moderation.ts`).
  - [ ] 1.5 Keep `buildApp` free of import-time side effects in tests. `lib/etl/queue.ts` opens a BullMQ Redis connection when imported, so route files that need queues import them lazily inside handlers (`await import("@/lib/etl/queue")`), as the old media DELETE route already does, or tests `vi.mock` it. Running `npm test` without Redis must not print ECONNREFUSED spam or hang.
- [ ] Task 2: Port the public read routes (AC 1, 3, 5). One plugin file per group, with a parity test each:
  - [ ] 2.1 constitution (`GET /constitution`, `GET /constitution/search`, `POST /constitution/explain`)
  - [ ] 2.2 elections, parties, judiciary, timeline, learn
  - [ ] 2.3 institutions (keeps the `slug` → single + 404 branch)
  - [ ] 2.4 representatives (`GET /representatives`, `GET /representatives/:id`, `GET /representatives/discover`)
  - [ ] 2.5 bureaucracy, simulator, citizen-action (no validation or try/catch today: add Zod for the params they read; see "Pagination on routes that have none" below)
  - [ ] 2.6 graph: add `/graph/hierarchy`, `/graph/network` and `/graph/path` to the existing `routes/graph.ts`
  - [ ] 2.7 sources (`GET /sources/verify`)
  - [ ] 2.8 health: see "Health" below
- [ ] Task 3: Port the search, AI and media routes (AC 1, 3, 5)
  - [ ] 3.1 search: `GET /search`, plus `POST`/`GET /search/index` (bearer `SEARCH_INDEX_SECRET` guard kept as is, open when unset)
  - [ ] 3.2 assistant `POST /assistant`. Use `getSessionUser` for the role multiplier and `userId`, and `req.ip` for the anonymous `rlId`. The per-user AI limit from `enforceRateLimit` stays, on top of the route-class limit.
  - [ ] 3.3 media: `GET` and `DELETE /media/entity/:type/:id`, and `POST /media/ingest`. Auth is an open question: see "Decisions for Kush".
- [ ] Task 4: Port the moderation and admin routes (AC 1, 2, 3, 6)
  - [ ] 4.1 moderation:
    - `POST /moderation/flag` stays public. It keeps the optional session, its own `enforceRateLimit`, and the 409 on a duplicate.
    - `GET` and `PATCH /moderation/queue` use `requireRole("MODERATOR", "ADMIN")`.
  - [ ] 4.2 admin plugin, registered at prefix `/api/admin` with `onRequest: requireRole("ADMIN")` for the whole plugin:
    - `GET /audit`
    - `GET /observability`, plus `GET /observability/alerts`, `/diagnostics` and `/logs`
    - `POST /observability/recovery`
    - `POST /scrapers/:source/run`
  - [ ] 4.3 Bull Board:
    - Use `@bull-board/fastify` and `@bull-board/api` at 9.14.x (Fastify 5 line, needs bullmq ≥ 5.56; installed 5.78).
    - Use `FastifyAdapter` with `setBasePath("/api/admin/queues")`, registered inside the ADMIN-guarded plugin so the UI and its JSON API are both guarded.
    - Queues: `apiFetchQueue`, `scrapeHtmlQueue` and `pdfOcrQueue`, imported lazily or at plugin registration (see 1.5).
    - Test: 401 without a session; with an ADMIN session, `GET /api/admin/queues` returns 200 HTML.
  - [ ] 4.4 `logs`: it opens a fresh ioredis client per request today. Keep the behaviour (500-entry cap, `level` and `source` filters), with Zod for `limit`, `level` and `source`.
- [ ] Task 5: Frontend cut-over (AC 4, 7, 8)
  - [ ] 5.1 Delete every `frontend/src/app/api/*` route except `auth/` with `git rm`. Delete the `__tests__` left there, if any.
  - [ ] 5.2 `next.config.mjs`: replace the two graph rewrites with one `{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }`. Plain array rewrites run after the filesystem routes, so `/api/auth/*` (NextAuth, register) are still served by Next. Keep the Cache-Control `headers()` tiers as they are.
  - [ ] 5.3 `frontend/src/middleware.ts`:
    - Keep the security headers and CSP, and the `/admin` page gate (redirect to sign-in).
    - Rate limiting and the API role checks now apply only to `/api/auth/*`. Remove the `/api/admin` and `/api/moderation/queue` checks, which the backend now does.
    - Update the comment on the route table so it says which copy is live.
  - [ ] 5.4 Remove `hono`, `@bull-board/api` and `@bull-board/hono` from `frontend/package.json`. Remove any other server dep that no remaining frontend file imports. Grep before removing: pages still import Prisma, and 6.4 handles that.
  - [ ] 5.5 Update `frontend/package.json`'s `"//"` TEMP note and the CLAUDE.md "Transitional (Epic 6)" section: the only Next routes left are `auth/*`.
- [ ] Task 6: Docs (AC 5)
  - [ ] 6.1 `docs/api-reference.md`: note that the API is served by the Fastify backend, and add the 401/403 behaviour on admin and moderation. Add the health change if Kush keeps the default.
  - [ ] 6.2 `_bmad-output/project-context.md`: the guard and session helper, the lazy queue import rule, and the test helpers.
- [ ] Task 7: Verify (AC 3, 8)
  - [ ] 7.1 `npm test -w backend`: all 101 existing tests plus the new parity tests.
  - [ ] 7.2 `tsc --noEmit` for `backend`, `frontend` and `shared`. Then `npm run build -w frontend`: the build output must list no `/api/*` route except `auth`.
  - [ ] 7.3 Boot check:
    - Start the backend against a temporary Redis and Postgres (or Redis only, with routes that need Postgres expected to return 500).
    - `curl` a public route, `/api/admin/queues` without a session (expect 401), and `/api/health`.
    - Then run `next dev` with `BACKEND_URL` and `curl` one route through the Next rewrite.
  - [ ] 7.4 `docker build -f backend/Dockerfile .` builds. Then `docker rmi` it and `docker builder prune -f`.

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

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created

### File List
