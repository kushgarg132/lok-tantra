# Story 6.1: Workspaces and Backend Skeleton

Status: in-progress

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

- [ ] Task 1: Workspace layout (AC 1, 2)
  - [ ] 1.1 Create `backend/`, `frontend/` and `shared/`, each with its own `package.json` and `tsconfig.json`, extending a root `tsconfig.base.json`. Root `package.json`: `"private": true`, `"workspaces": ["shared", "backend", "frontend"]`. Root scripts delegate, for example `npm run dev -w frontend` and `npm test -w backend`.
  - [ ] 1.2 Moves (`git mv`):

    | From | To |
    |---|---|
    | `src/app`, `src/components`, `src/store`, `src/middleware.ts`, `src/types/next-auth.d.ts`, `public/`, `next.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs`, `next-env.d.ts` | `frontend/` (same relative paths under `frontend/src/` for `src/*`) |
    | `src/lib/utils.ts` (clsx/tailwind-merge UI helper) | `frontend/src/lib/utils.ts` |
    | every other `src/lib/*`, `src/worker`, `prisma/`, `scripts/`, `vitest.config.ts`, `Dockerfile.worker` | `backend/` (`src/*` → `backend/src/*`) |
    | `src/types/index.ts`, `src/types/power-explorer.ts`, `src/data/` | `shared/src/types/`, `shared/src/data/` |

  - [ ] 1.3 Path aliases, with no mass import rewrites:
    - In both apps, `@/types/*` → `shared/src/types/*` and `@/data/*` → `shared/src/data/*`.
    - In the backend, `@/*` → `backend/src/*`.
    - In the frontend, `@/*` → `frontend/src/*`. The temporary bridge `@/lib/*` → `["./src/lib/*", "../backend/src/lib/*"]` lets the pages, components and Next API routes that still import backend code keep compiling until Stories 6.2–6.4 remove those imports. Mark it with `// TEMP until 6.4` in `tsconfig.json` (as a sibling `"//"` key, because JSON has no comments).
    - Next needs `experimental: { externalDir: true }` to compile TS outside `frontend/`.
    - vitest needs matching `resolve.alias` entries.
  - [ ] 1.4 Dependencies:
    - The backend gets the server deps: `@prisma/client`, `prisma`, `bullmq`, `ioredis`, `neo4j-driver`, `@elastic/elasticsearch`, `cheerio`, `pdf-parse`, `sharp`, the AWS SDK, `bcryptjs`, `zod`, `hono` and `@bull-board/*` (still used by the Next bull-board route until 6.2), `dotenv`, `tsx` and `vitest`, plus the new Fastify packages.
    - The frontend gets the UI deps. **Transitional:** the frontend also keeps `@prisma/client`, `next-auth` and `@next-auth/prisma-adapter`, plus any server deps its remaining Next API routes need. Story 6.4 removes them and adds `check:boundaries`.
    - `shared` has no runtime deps.
  - [ ] 1.5 `prisma` config: set `"prisma": { "schema": "prisma/schema.prisma", "seed": "tsx prisma/seed.ts" }` in `backend/package.json`. The frontend `build` script runs `prisma generate --schema ../backend/prisma/schema.prisma && next build` (transitional, until 6.4).
- [ ] Task 2: Fastify skeleton (AC 3, 5)
  - [ ] 2.1 `backend/src/app.ts` exports `buildApp(opts?)`, which returns a Fastify instance without listening:
    - `setValidatorCompiler` / `setSerializerCompiler` from `fastify-type-provider-zod@4` (the zod 3 line; v5+ needs zod 4);
    - `setErrorHandler`: a validation error returns 400 `{ error: "Invalid query parameters", details }`; anything else logs and returns 500 `{ error: "Internal server error" }`;
    - `setNotFoundHandler` returns 404 `{ error: "Not found" }`;
    - routes are registered under the prefix `/api`.
  - [ ] 2.2 `backend/src/server.ts`: `buildApp()`, then `listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 4000) })`. On SIGINT and SIGTERM it closes the app, Prisma, Redis and the Neo4j driver. `npm run dev` runs `tsx watch src/server.ts`, and `npm start` runs `tsx src/server.ts`. No separate build step: the worker already runs on tsx.
  - [ ] 2.3 `GET /api/health` returns `{ status: "ok" }` with no database calls (liveness only).
  - [ ] 2.4 Rate limiter: register `@fastify/rate-limit` with `redis: redisConnection` (`backend/src/lib/etl/queue.ts`). Move `classifyRoute` from `middleware.ts` into `backend/src/lib/security/route-class.ts`; the frontend keeps its own copy until 6.2. Set `max: (req) => classifyRoute(req.url).limit`, `timeWindow: 60_000`, and `keyGenerator: (req) => `${classifyRoute(req.url).cls}:${req.ip}``. Set `trustProxy: true` in `buildApp`, because Nginx and Vercel sit in front. Tests pass `{ rateLimit: false }` to skip it.
- [ ] Task 3: Graph routes on Fastify (AC 4)
  - [ ] 3.1 `backend/src/routes/graph.ts` holds the `/graph/temporal` and `/graph/expand` handlers. Reuse the Zod schemas from the Next routes, with the same envelopes and the same 404. Keep `isRealIsoDate` and `todayInIndia` from `services/temporal-graph.ts`.
  - [ ] 3.2 Delete `frontend/src/app/api/graph/temporal` and `frontend/src/app/api/graph/expand`.
  - [ ] 3.3 Development wiring: frontend `next.config` `rewrites()` sends `/api/graph/temporal` and `/api/graph/expand` to `${process.env.BACKEND_URL ?? "http://localhost:4000"}`. Story 6.4 generalises this to `/api/:path*`.
  - [ ] 3.4 Port `src/app/api/graph/__tests__/routes.test.ts` to `backend/src/routes/__tests__/graph.test.ts` using `buildApp({ rateLimit: false })` and `app.inject`, keeping every case. Add a health test and a 404 test for an unknown route.
- [ ] Task 4: Docker (AC 8)
  - [ ] 4.1 `backend/Dockerfile`:
    - Base `node:20-slim` (match `Dockerfile.worker`'s base if different), plus `openssl` for Prisma.
    - Build context = the repo root, so workspaces resolve: `docker build -f backend/Dockerfile .`.
    - Steps: `npm ci -w backend -w shared --include-workspace-root`, then `prisma generate`, then `CMD ["npx","tsx","backend/src/server.ts"]`.
    - `EXPOSE 4000`.
  - [ ] 4.2 Move `Dockerfile.worker` to `backend/Dockerfile.worker` and fix its paths for the root context.
  - [ ] 4.3 Root `docker-compose.yml` (dev): the `app` service becomes `backend` (port 4000) and `worker` builds from `backend/Dockerfile.worker`. Next runs on the host with `npm run dev -w frontend`. Add `neo4j:5` (bolt 7687), because Story 1.2/1.3 need it locally.
  - [ ] 4.4 Disk is tight (about 2 GB free). Build each image once to verify it, then `docker rmi` it and `docker builder prune -f`.
- [ ] Task 5: Docs (AC 7)
  - [ ] 5.1 Repo `CLAUDE.md`: Project Structure (three workspaces), Commands (`npm run dev -w frontend`, `npm run dev -w backend`, `npm test -w backend`, `npm run worker -w backend`, `npm run db:* -w backend`), and API Route Requirements, which now apply to Fastify handlers (Zod via the type provider, the error envelope from `setErrorHandler`, pagination). Add a short "Transitional (Epic 6)" note listing the frontend bridge alias and the remaining Next API routes.
  - [ ] 5.2 `_bmad-output/project-context.md`: stack (Fastify 5), structure, test locations, the alias table, and the transitional notes.
  - [ ] 5.3 `README.md`: setup and run commands. Add a `LEGACY.md` note (or a header line) in `infra/` and the root `Dockerfile`, saying the VM deploy (Story 5.5) does not use them.
- [ ] Task 6: Verify (AC 6, 9)
  - [ ] 6.1 Run `npm test -w backend` (all existing tests plus the new route tests) and `npm test -w frontend` (`vitest run --passWithNoTests`).
  - [ ] 6.2 `npx tsc --noEmit -p backend`, `-p frontend`, `-p shared`.
  - [ ] 6.3 `npm run build -w frontend` must succeed.
  - [ ] 6.4 Boot check: run `npm run start -w backend` against the Redis container, then `curl /api/health`, then stop it.
  - [ ] 6.5 Integration tests against a temporary `neo4j:5` container, then `docker rm -fv` it and `docker rmi neo4j:5` (disk).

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

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created

### File List
