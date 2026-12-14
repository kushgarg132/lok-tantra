# Story 6.1: Workspaces and Backend Skeleton

Status: done

<!-- Created by bmad-create-story 2026-12-07 from sprint-change-proposal-2026-12-07 (Epic 6, Decision 9). -->

## Story

As a developer,
I want the repo split into `backend/`, `frontend/` and `shared/` workspaces with a running Fastify backend,
so that all later work lands in the right app.

**Implements:** AR-16 (Architecture Decision 9).

## Acceptance Criteria

1. Root `package.json` declares npm workspaces `backend`, `frontend` and `shared`. `npm install` at the root installs all three.
2. Code moves with `git mv`, so history is kept:
   - pages, components and stores go to `frontend/`;
   - `prisma/`, `src/lib/*` (except the UI helpers), `src/worker` and `scripts/` go to `backend/`;
   - cross-app types and static content go to `shared/`.
3. The backend is a Fastify 5 app. It has:
   - Zod validation through `fastify-type-provider-zod`;
   - the error envelope `{ error }`, with a 500 that hides internals and a 400 with `details` on validation errors;
   - `GET /api/health`;
   - graceful shutdown on SIGINT and SIGTERM.
4. `GET /api/graph/temporal` and `GET /api/graph/expand` are served by Fastify with Story 1.3's behaviour. Their route tests pass through `app.inject`. The Next.js versions are deleted.
5. The backend has a Redis-backed rate limiter (`@fastify/rate-limit`) with the same route classes and limits as `src/middleware.ts`. **The frontend middleware stays unchanged in this story**: Next API routes still run there until Story 6.2 and still need its limits and role checks. Story 6.2 strips it to the CSP and security headers once the last Next route is gone.
6. `npm test` passes in `backend/` (every existing unit test, with integration tests still gated by `NEO4J_TEST_URI`) and in `frontend/`.
7. Docs are updated for the new layout and commands: `CLAUDE.md`, `_bmad-output/project-context.md`, `README.md`. `infra/k8s`, `infra/terraform` and the root `Dockerfile` are marked legacy.
8. `backend/Dockerfile` (API) and `backend/Dockerfile.worker` build.
9. The app still works as before: `frontend` `next build` succeeds, and every page and every remaining Next API route compiles.

## Tasks / Subtasks

- [x] Task 1: Workspace layout (AC 1, 2)
  - [x] 1.1 Create `backend/`, `frontend/` and `shared/`, each with its own `package.json` and `tsconfig.json`, extending a root `tsconfig.base.json`. Root `package.json`: `"private": true`, `"workspaces": ["shared", "backend", "frontend"]`. Root scripts delegate, for example `npm run dev -w frontend` and `npm test -w backend`.
  - [x] 1.2 Moves (`git mv`):

    | From | To |
    |---|---|
    | `src/app`, `src/components`, `src/store`, `src/middleware.ts`, `src/types/next-auth.d.ts`, `public/`, `next.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs`, `next-env.d.ts` | `frontend/` (same relative paths under `frontend/src/` for `src/*`) |
    | `src/lib/utils.ts` (clsx/tailwind-merge UI helper) | `frontend/src/lib/utils.ts` |
    | every other `src/lib/*`, `src/worker`, `prisma/`, `scripts/`, `vitest.config.ts`, `Dockerfile.worker` | `backend/` (`src/*` → `backend/src/*`) |
    | `src/types/index.ts`, `src/types/power-explorer.ts`, `src/data/` | `shared/src/types/`, `shared/src/data/` |

  - [x] 1.3 Path aliases, with no mass import rewrites:
    - In both apps, `@/types/*` → `shared/src/types/*` and `@/data/*` → `shared/src/data/*`.
    - In the backend, `@/*` → `backend/src/*`.
    - In the frontend, `@/*` → `frontend/src/*`. The temporary bridge `@/lib/*` → `["./src/lib/*", "../backend/src/lib/*"]` lets the pages, components and Next API routes that still import backend code keep compiling until Stories 6.2–6.4 remove those imports. Mark it with `// TEMP until 6.4` in `tsconfig.json` (as a sibling `"//"` key, because JSON has no comments).
    - Next needs `experimental: { externalDir: true }` to compile TS outside `frontend/`.
    - vitest needs matching `resolve.alias` entries.
  - [x] 1.4 Dependencies:
    - The backend gets the server deps: `@prisma/client`, `prisma`, `bullmq`, `ioredis`, `neo4j-driver`, `@elastic/elasticsearch`, `cheerio`, `pdf-parse`, `sharp`, the AWS SDK, `bcryptjs`, `zod`, `hono` and `@bull-board/*` (still used by the Next bull-board route until 6.2), `dotenv`, `tsx` and `vitest`, plus the new Fastify packages.
    - The frontend gets the UI deps. **Transitional:** the frontend also keeps `@prisma/client`, `next-auth` and `@next-auth/prisma-adapter`, plus any server deps its remaining Next API routes need. Story 6.4 removes them and adds `check:boundaries`.
    - `shared` has no runtime deps.
  - [x] 1.5 `prisma` config: set `"prisma": { "schema": "prisma/schema.prisma", "seed": "tsx prisma/seed.ts" }` in `backend/package.json`. The frontend `build` script runs `prisma generate --schema ../backend/prisma/schema.prisma && next build` (transitional, until 6.4).
- [x] Task 2: Fastify skeleton (AC 3, 5)
  - [x] 2.1 `backend/src/app.ts` exports `buildApp(opts?)`, which returns a Fastify instance without listening:
    - `setValidatorCompiler` / `setSerializerCompiler` from `fastify-type-provider-zod@4` (the zod 3 line; v5+ needs zod 4);
    - `setErrorHandler`: a validation error returns 400 `{ error: "Invalid query parameters", details }`; anything else logs and returns 500 `{ error: "Internal server error" }`;
    - `setNotFoundHandler` returns 404 `{ error: "Not found" }`;
    - routes are registered under the prefix `/api`.
  - [x] 2.2 `backend/src/server.ts`: `buildApp()`, then `listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 4000) })`. On SIGINT and SIGTERM it closes the app, Prisma, Redis and the Neo4j driver. `npm run dev` runs `tsx watch src/server.ts`, and `npm start` runs `tsx src/server.ts`. No separate build step: the worker already runs on tsx.
  - [x] 2.3 `GET /api/health` returns `{ status: "ok" }` with no database calls (liveness only).
  - [x] 2.4 Rate limiter: register `@fastify/rate-limit` with `redis: redisConnection` (`backend/src/lib/etl/queue.ts`). Move `classifyRoute` from `middleware.ts` into `backend/src/lib/security/route-class.ts`; the frontend keeps its own copy until 6.2. Set `max: (req) => classifyRoute(req.url).limit`, `timeWindow: 60_000`, and `keyGenerator: (req) => `${classifyRoute(req.url).cls}:${req.ip}``. Set `trustProxy: true` in `buildApp`, because Nginx and Vercel sit in front. Tests pass `{ rateLimit: false }` to skip it.
- [x] Task 3: Graph routes on Fastify (AC 4)
  - [x] 3.1 `backend/src/routes/graph.ts` holds the `/graph/temporal` and `/graph/expand` handlers. Reuse the Zod schemas from the Next routes, with the same envelopes and the same 404. Keep `isRealIsoDate` and `todayInIndia` from `services/temporal-graph.ts`.
  - [x] 3.2 Delete `frontend/src/app/api/graph/temporal` and `frontend/src/app/api/graph/expand`.
  - [x] 3.3 Development wiring: frontend `next.config` `rewrites()` sends `/api/graph/temporal` and `/api/graph/expand` to `${process.env.BACKEND_URL ?? "http://localhost:4000"}`. Story 6.4 generalises this to `/api/:path*`.
  - [x] 3.4 Port `src/app/api/graph/__tests__/routes.test.ts` to `backend/src/routes/__tests__/graph.test.ts` using `buildApp({ rateLimit: false })` and `app.inject`, keeping every case. Add a health test and a 404 test for an unknown route.
- [x] Task 4: Docker (AC 8)
  - [x] 4.1 `backend/Dockerfile`:
    - Base `node:20-slim` (match `Dockerfile.worker`'s base if different), plus `openssl` for Prisma.
    - Build context = the repo root, so workspaces resolve: `docker build -f backend/Dockerfile .`.
    - Steps: `npm ci -w backend -w shared --include-workspace-root`, then `prisma generate`, then `CMD ["npx","tsx","backend/src/server.ts"]`.
    - `EXPOSE 4000`.
  - [x] 4.2 Move `Dockerfile.worker` to `backend/Dockerfile.worker` and fix its paths for the root context.
  - [x] 4.3 Root `docker-compose.yml` (dev): the `app` service becomes `backend` (port 4000) and `worker` builds from `backend/Dockerfile.worker`. Next runs on the host with `npm run dev -w frontend`. Add `neo4j:5` (bolt 7687), because Story 1.2/1.3 need it locally.
  - [x] 4.4 Disk is tight (about 2 GB free). Build each image once to verify it, then `docker rmi` it and `docker builder prune -f`.
- [x] Task 5: Docs (AC 7)
  - [x] 5.1 Repo `CLAUDE.md`: Project Structure (three workspaces), Commands (`npm run dev -w frontend`, `npm run dev -w backend`, `npm test -w backend`, `npm run worker -w backend`, `npm run db:* -w backend`), and API Route Requirements, which now apply to Fastify handlers (Zod via the type provider, the error envelope from `setErrorHandler`, pagination). Add a short "Transitional (Epic 6)" note listing the frontend bridge alias and the remaining Next API routes.
  - [x] 5.2 `_bmad-output/project-context.md`: stack (Fastify 5), structure, test locations, the alias table, and the transitional notes.
  - [x] 5.3 `README.md`: setup and run commands. Add a `LEGACY.md` note (or a header line) in `infra/` and the root `Dockerfile`, saying the VM deploy (Story 5.5) does not use them.
- [x] Task 6: Verify (AC 6, 9)
  - [x] 6.1 Run `npm test -w backend` (all existing tests plus the new route tests) and `npm test -w frontend` (`vitest run --passWithNoTests`).
  - [x] 6.2 `npx tsc --noEmit -p backend`, `-p frontend`, `-p shared`.
  - [x] 6.3 `npm run build -w frontend` must succeed.
  - [x] 6.4 Boot check: run `npm run start -w backend` against the Redis container, then `curl /api/health`, then stop it.
  - [x] 6.5 Integration tests against a temporary `neo4j:5` container, then `docker rm -fv` it and `docker rmi neo4j:5` (disk).

### Review Findings

- [x] [Review][Decision] Where env files live — Kush: per workspace. `backend/.env` (API, worker, scripts, Prisma CLI; `backend/src/env.ts`) and `frontend/.env.local` (Next), with `backend/.env.example` and `frontend/.env.example`; README, CONTRIBUTING, docs/deployment and compose (`env_file: backend/.env`, optional) updated.
- [x] [Review][Patch] `trustProxy: true` lets a client spoof `X-Forwarded-For` and get a fresh rate-limit bucket per request; trust only private/loopback hops [backend/src/app.ts:16]
- [x] [Review][Patch] Rate-limit Redis client has no `commandTimeout`: a connected but silent Redis hangs every request [backend/src/app.ts:40]
- [x] [Review][Patch] Error handler turns Fastify's own 4xx (bad JSON 400, 413, 415, thrown httpErrors) into a logged 500 [backend/src/app.ts:21]
- [x] [Review][Patch] Body/params validation errors are labelled "Invalid query parameters" [backend/src/app.ts:24]
- [x] [Review][Patch] Malformed URLs (`/api/%`) get Fastify's default body, not the `{ error }` envelope (`frameworkErrors`) [backend/src/app.ts:16]
- [x] [Review][Patch] Rate-limit class comes from the raw URL, so `/%61pi/...` lands in the looser `global` class; classify on the matched route [backend/src/app.ts:49]
- [x] [Review][Patch] Unknown routes are not rate-limited (404 handler has no `rateLimit` preHandler) [backend/src/app.ts:34]
- [x] [Review][Patch] `dotenv` runs after the hoisted imports in `server.ts`; load env in a first side-effect import [backend/src/server.ts:1]
- [x] [Review][Patch] `dotenv` is a devDependency but loaded at runtime [backend/package.json]
- [x] [Review][Patch] `.dockerignore` patterns are root-only: `backend/.env*`, tests and READMEs get into the images [.dockerignore]
- [x] [Review][Patch] Local media storage writes under `process.cwd()/public/media`, now `backend/public` (Next serves `frontend/public`) [backend/src/lib/media/storage.ts:33]
- [x] [Review][Patch] Shutdown: no force-exit timer, idle keep-alive sockets delay `close()` past Docker's 10 s grace, a second signal or a rejected `close()` is unhandled [backend/src/server.ts:13]
- [x] [Review][Patch] CI workflow still uses the old layout (root prisma, tsc, lint, `Dockerfile.worker`) [.github/workflows/ci.yml]
- [x] [Review][Patch] Docker HEALTHCHECK hard-codes port 4000 while `PORT` is configurable [backend/Dockerfile:24]
- [x] [Review][Patch] `npx` as PID 1 in the images; run tsx directly so SIGTERM reaches the server [backend/Dockerfile, backend/Dockerfile.worker]
- [x] [Review][Patch] Dev compose publishes neo4j (7474/7687) and backend (4000) on all interfaces; bind to 127.0.0.1 [docker-compose.yml]
- [x] [Review][Patch] `BACKEND_URL` with a trailing slash yields `//api/...` (404) [frontend/next.config.mjs]
- [x] [Review][Patch] Repeated query keys now 400 (array); old routes took the last value via `Object.fromEntries` [backend/src/app.ts]
- [x] [Review][Patch] 429 body differs from the old middleware (`Rate limit exceeded. Please slow down.`) [backend/src/app.ts:30]
- [x] [Review][Patch] Rate-limit Redis errors are silenced with no signal at all; log state changes [backend/src/app.ts:44]
- [x] [Review][Patch] No tests for route classes, client IP extraction or the 404/429 envelopes with the limiter on [backend/src/routes/__tests__]
- [x] [Review][Defer] Backend `lib/auth/options.ts` imports `next-auth`, declared only in the frontend (type-check works through hoisting; not on the server/worker import graph) [backend/src/lib/auth/options.ts] — deferred: Story 6.3 deletes it
- [x] [Review][Defer] `vitest.config.ts`, `Dockerfile.worker` and the graph route test lost `git log --follow` history (moved and edited too much in one commit) — deferred: already pushed; history can't be fixed without a rewrite
- [x] [Review][Defer] Frontend has no vitest config, so `@/` imports would not resolve in a future frontend test [frontend/package.json] — deferred, pre-existing (no frontend tests yet)
- [x] [Review][Defer] Worker HEALTHCHECK only pings Redis, not the BullMQ processor [backend/Dockerfile.worker] — deferred, pre-existing
- [x] [Review][Defer] `next.config` cache rule `/api/graph/:path*` gives proxied error responses `public, s-maxage=300` [frontend/next.config.mjs] — deferred, pre-existing rule
- [x] [Review][Defer] `BACKEND_URL` unset in production silently falls back to localhost; rewrites are fixed at build time [frontend/next.config.mjs] — deferred: Story 6.4 generalises the rewrite
- [x] [Review][Defer] Local media storage in the worker container: `/app/backend` is not writable by `node` and the files would not be served [backend/src/lib/media/storage.ts] — deferred: Story 5.5 decides media storage on the VM

## Dev Notes

### Why a bridge alias instead of moving everything at once

Stories 6.2 (routes), 6.3 (auth) and 6.4 (pages on the API) each remove one kind of frontend→backend coupling. Until they land, the frontend still imports backend modules: Prisma in 10 pages, 37 Next API routes, and NextAuth's Prisma adapter. The `@/lib/*` fallback alias keeps the app building after every story. Story 6.4 deletes it and adds `check:boundaries`.

### Placement rules

- **`shared/`:** anything both apps use with no server-only deps. That covers types (`power-explorer.ts`, `index.ts`) and the static content in `src/data/*`, which the frontend components use and which `rag/knowledge.ts`, the search indexers and `etl/normalization.ts` also use.
- **Type-only imports.** Components import some backend types: `observability/*`, `search/types` and `rag/types`. These keep working through the bridge. Story 6.4 moves those types into `shared/`.
- **Backend:** everything that touches a database, a queue, the network or secrets.

### Fastify specifics

- `fastify-type-provider-zod@4.x` is the zod 3 line (peer `zod ^3.14.2`, `fastify ^5`). v5 and later need zod 4; don't upgrade zod in this story.
- Validation errors surface as `error.validation` / `hasZodFastifySchemaValidationErrors(error)`. Map them to the existing 400 envelope with `details`.
- With `@fastify/rate-limit` on Redis, pass the existing ioredis instance (`redisConnection`). Don't open a second connection.

### Existing behaviour that must not change

- `/api/graph/temporal` returns `{ data: { nodes, edges, resolvedDate, tenures } }`. `/api/graph/expand` returns `{ data: { nodes, edges } }`, or a 404 `{ error: "Not found" }`. The date defaults to today in IST, and depth is 1–3, default 2.
- All 78 unit tests keep passing from `backend/`.

### Guardrails

- `git mv` only, never copy-then-delete, so history is kept.
- Don't rewrite imports file by file; let the aliases do it. Rewrite an import only when a moved file used a relative path that crosses the new boundary (for example `scripts/seed-neo4j.ts` uses `../src/lib/neo4j/...`; check it still resolves from `backend/scripts/`).
- No new features. Behaviour is unchanged apart from the two graph routes moving.

### References

- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-07.md]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 9]
- [Source: _bmad-output/planning-artifacts/epics.md#Story 6.1]
- [Source: _bmad-output/implementation-artifacts/1-3-temporal-graph-api.md] (route behaviour and tests)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), two sessions (2026-12-07 moves/workspaces/Fastify routes; 2026-12-14 Docker, compose, docs, verification).

### Debug Log References

- `npm test -w backend`: 81 passed, 7 skipped (Neo4j integration gated). With `NEO4J_TEST_URI` on a temporary `neo4j:5`: 88/88 on 2 of 3 runs; 1 run failed "historical subgraph resolves the earlier occupant" from cross-file data sharing between the two integration files (passes alone; pre-existing, logged in deferred-work.md).
- `npm test -w frontend`: no test files, exit 0. `tsc --noEmit -p backend|frontend|shared`: clean.
- `npm run build -w frontend` (with `externalDir` and the rewrites): success, lint + types included.
- `docker build -f backend/Dockerfile .`: built; container served `/api/health` 200, 404 envelope, 400 envelope. `backend/Dockerfile.worker`: built; worker booted and reached for Redis (imports resolve). Both images removed, `docker builder prune -f` freed 2.3 GB.
- Boot check: `tsx src/server.ts` against a temporary `redis:7-alpine`: health 200, `x-ratelimit-remaining` 198→196, key `fastify-rate-limit-api:127.0.0.1` in Redis; SIGTERM closed the port and exited. Temporary containers and images removed.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- Workspaces `shared`, `backend`, `frontend` with `tsconfig.base.json`; all moves done with `git mv` (history kept). The frontend `@/lib/*` bridge alias is marked TEMP until 6.4.
- `rag/types` moved to `shared/src/types/rag.ts`: shared static data (`data/governance/*`) and the assistant component imported it, so leaving it in backend would have made `shared` depend on `backend`. `seed-constitution.ts` uses `@/data/...` instead of a relative path that crossed the new boundary.
- Fastify `buildApp()` with the Zod type provider (v4, zod 3), central error/404 envelopes, `trustProxy`, and `@fastify/rate-limit` on Redis using the same route classes as `middleware.ts` (`lib/security/route-class.ts`). Validation 400s return the raw Zod issues in `details`, matching the old Next `safeParse` output (test added).
- **Deviation from 2.4 / Dev Notes:** the rate limiter uses its own small ioredis client (`connectTimeout` 500 ms, one retry, no offline queue, `skipOnError`) instead of the shared BullMQ `redisConnection`. The BullMQ connection retries forever with `maxRetriesPerRequest: null`, so a Redis outage would hang every API request. Trade-off: the limiter fails open while Redis is down (logged in deferred-work.md).
- `/api/graph/temporal` and `/api/graph/expand` on Fastify with Story 1.3 behaviour; the Next versions are deleted; Next rewrites both to `BACKEND_URL` and has `experimental.externalDir`. Route tests ported to `app.inject`, plus health, 404 and `details` shape tests.
- `backend/Dockerfile` and `backend/Dockerfile.worker` use `node:20-alpine` (the worker's base), build from the repo root, run tsx from `/app/backend` so the tsconfig aliases resolve, and run as `node`. `.dockerignore` now ignores nested `node_modules`/`.next`.
- `docker-compose.yml`: `app` → `backend` (4000), worker from `backend/Dockerfile.worker`, `neo4j:5` added (7474/7687).
- Docs: repo `CLAUDE.md`, `project-context.md`, `README.md` updated; `infra/LEGACY.md` and a header in the root `Dockerfile` mark them legacy.

### File List

**New / modified / deleted**

- .dockerignore (modified)
- CLAUDE.md (modified)
- Dockerfile (modified)
- README.md (modified)
- _bmad-output/implementation-artifacts/deferred-work.md (modified)
- _bmad-output/project-context.md (modified)
- docker-compose.yml (modified)
- package-lock.json (modified)
- package.json (modified)
- src/app/api/graph/expand/route.ts (deleted)
- src/app/api/graph/temporal/route.ts (deleted)
- tsconfig.json (deleted)
- backend/Dockerfile (new)
- backend/package.json (new)
- backend/src/app.ts (new)
- backend/src/lib/security/route-class.ts (new)
- backend/src/routes/graph.ts (new)
- backend/src/routes/health.ts (new)
- backend/src/server.ts (new)
- backend/tsconfig.json (new)
- frontend/package.json (new)
- frontend/tsconfig.json (new)
- infra/LEGACY.md (new)
- shared/package.json (new)
- shared/tsconfig.json (new)
- tsconfig.base.json (new)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)
- _bmad-output/implementation-artifacts/6-1-workspaces-and-backend-skeleton.md (modified)

**Review fixes (2026-12-14)**

- backend/src/env.ts (new), backend/src/lib/security/__tests__/route-class.test.ts (new), backend/src/routes/__tests__/app.test.ts (new)
- backend/.env.example (moved from .env.example, edited), frontend/.env.example (new)
- backend/src/app.ts, backend/src/server.ts, backend/src/worker/index.ts, backend/src/lib/media/storage.ts, backend/scripts/ingest-es.ts, backend/scripts/seed-neo4j.ts, backend/package.json, package-lock.json
- backend/Dockerfile, backend/Dockerfile.worker, .dockerignore, docker-compose.yml, frontend/next.config.mjs, .github/workflows/ci.yml
- CLAUDE.md, README.md, CONTRIBUTING.md, docs/deployment.md, _bmad-output/project-context.md, _bmad-output/implementation-artifacts/deferred-work.md

**Moved and edited**

- backend/Dockerfile.worker (from Dockerfile.worker)
- backend/prisma/seed-constitution.ts (from prisma/seed-constitution.ts)
- backend/src/lib/rag/generator.ts (from src/lib/rag/generator.ts)
- backend/src/lib/rag/knowledge.ts (from src/lib/rag/knowledge.ts)
- backend/src/routes/__tests__/graph.test.ts (from src/app/api/graph/__tests__/routes.test.ts)
- backend/vitest.config.ts (from vitest.config.ts)
- frontend/next.config.mjs (from next.config.mjs)
- frontend/src/components/assistant/GovernanceAssistant.tsx (from src/components/assistant/GovernanceAssistant.tsx)
- shared/src/data/governance/institutions.ts (from src/data/governance/institutions.ts)
- shared/src/data/governance/processes.ts (from src/data/governance/processes.ts)

**Moved unchanged (`git mv`, 264 files)**

- `src/app`, `src/components`, `src/store`, `src/middleware.ts`, `src/lib/utils.ts`, `src/types/next-auth.d.ts`, `public/`, `tailwind.config.ts`, `postcss.config.mjs`, `next-env.d.ts`, `.eslintrc.json` → `frontend/`
- `src/lib/*` (rest), `src/worker`, `prisma/`, `scripts/` → `backend/`
- `src/data/`, `src/types/index.ts`, `src/types/power-explorer.ts`, `src/lib/rag/types.ts` → `shared/src/data/`, `shared/src/types/` (`rag.ts`)

## Change Log

- 2026-12-14: Story 6.1 implemented (workspace split, Fastify skeleton, graph routes on Fastify, Docker, docs). Status → review.
- 2026-12-14: Code review (Blind Hunter, Edge Case Hunter, Acceptance Auditor): 1 decision, 21 patches applied, 7 deferred, 8 dismissed. 20 new tests (route classes, client IP, rate limiting on the memory store, error envelopes, query parsing): 101 passed, 7 skipped. Status → done.
