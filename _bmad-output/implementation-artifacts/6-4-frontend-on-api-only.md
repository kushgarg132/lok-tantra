---
baseline_commit: 6d6a9b8
---

# Story 6.4: Frontend on the API Only

Status: done

<!-- Created by bmad-create-story 2026-12-14 from epics.md Epic 6 (Story 6.4) and architecture Decision 9. -->

## Story

As a developer,
I want the frontend to get all data through the backend API,
so that it builds and deploys with no database access.

**Implements:** AR-16 (Architecture Decision 9).

## Acceptance Criteria

1. A typed API client in `frontend/src/lib/api/`: server-side it uses `API_BASE_URL`; client-side it uses relative `/api`. Response types come from `shared/`.
2. The 10 pages that queried Prisma now call the backend. Missing read endpoints are added to the backend (with Zod, pagination and selective fields).
3. `frontend/` has no dependency on `@prisma/client`, `ioredis`, `bullmq`, `neo4j-driver` or `@elastic/elasticsearch`. A CI-free check script (`npm run check:boundaries`) fails if one is imported.
4. `next build` in `frontend/` succeeds with no database or Redis env vars set and no connection attempts in its logs.
5. `next.config` rewrites `/api/:path*` to `BACKEND_URL` in development. `vercel.json` (or `vercel.ts`) rewrites `/api/:path*` to the VM in production.
6. Public civic pages keep or add `revalidate` caching, so a page view is not one backend call per request.

## Decisions (Kush, 2026-12-14)

- **Page data:** one view endpoint per page, `GET /api/views/<page>`, returning exactly that page's props with only the fields it renders, typed in `shared/src/types/views/<page>.ts`. These are bounded seeded datasets, so they are not paginated (the pagination rule covers lists that can grow without bound).
- **List trims (deferred from the 6.2 review):** trim the existing list endpoints now. Lists select summary fields only, and `limit` max is 100 everywhere (judiciary 200 → 100, timeline 500 → 100). Full text stays on detail endpoints.

## Tasks / Subtasks

- [x] Task 1: Foundation (AC 1, 6)
  - [x] 1.1 `frontend/src/lib/api/server.ts` (`apiGet`/`apiGetOr`: `API_BASE_URL`, Next data cache via `unstable_cache` with the page's revalidate) and `client.ts` (`apiFetch`, relative `/api`).
  - [x] 1.2 `backend/src/routes/views/` with one plugin per page, registered under `/api`.
- [x] Task 2: View endpoints and pages, in parallel groups (AC 2, 6)
  - [x] A: constitution, judiciary (+ trims: constitution amendments/cases lists, judiciary cap)
  - [x] B: elections, parties, representatives
  - [x] C: bureaucracy, citizen-action, learn, timeline (+ trims: citizen-action, simulator, timeline)
  - [x] D: power-structure; move the wire types used by components (observability, search) to `shared/`; nav constants to the frontend
- [x] Task 3: Boundaries (AC 3, 4)
  - [x] 3.1 Remove the `@/lib/*` bridge to `../backend/src/lib` from `frontend/tsconfig.json`.
  - [x] 3.2 Remove `@prisma/client`, `prisma`, `ioredis` from the frontend; drop `prisma generate` from its build.
  - [x] 3.3 `npm run check:boundaries` (frontend): fails on any import of the server packages or of backend code.
- [x] Task 4: Rewrites (AC 5): `next.config` rewrite in development, and for a self-hosted `next start` built with `BACKEND_URL` or `API_BASE_URL` (not on Vercel); `frontend/vercel.json` rewrite to the VM in production. A Vercel build with neither URL set fails (review decision 2026-12-15).
- [x] Task 5: Verify: backend tests, tsc, check:boundaries, `next build` with no DB/Redis env (no connection attempts), pages through `next dev` against the backend.

### Review Findings

- [x] [Review][Patch] Production backend URL unset fails silently (decided 2026-12-15: fail the build on Vercel only, `VERCEL=1` with neither `API_BASE_URL` nor `BACKEND_URL`; local `next build` with no env keeps working) [frontend/next.config.mjs, frontend/src/lib/api/server.ts:12]
- [x] [Review][Patch] `next.config` rewrite (decided 2026-12-15: keep the self-host rewrite, target `BACKEND_URL` else `API_BASE_URL`, and amend Task 4) [frontend/next.config.mjs:43]
- [x] [Review][Patch] View endpoints declare no Zod schema (AC 2, CLAUDE.md "Zod on ALL API routes"): add an empty strict `querystring` schema [backend/src/routes/views/*.ts]
- [x] [Review][Patch] One non-numeric `obs:scraper:last_success:<src>` value now throws RangeError in `toISOString()` and empties the whole scraper-health panel (before the change it serialised as `null`) [backend/src/lib/observability/scraper-run.ts:141]
- [x] [Review][Patch] `unstable_cache` key has no deployment part: Vercel's data cache outlives deploys, so a view shape change can serve old JSON for up to `revalidate` seconds [frontend/src/lib/api/server.ts:34]
- [x] [Review][Patch] `check:boundaries` misses template-literal `import()`, mid-line `import "x"`, `require.resolve`, and does not scan `shared/src` (compiled into the frontend) [frontend/scripts/check-boundaries.mjs:13]
- [x] [Review][Patch] Comment and Task 4 say `vercel.ts`; the file shipped is `vercel.json` [frontend/src/lib/api/client.ts]
- [x] [Review][Defer] Rewrite target `https://loktantra.161.118.167.148.nip.io` has no Nginx site or container yet (`/api/health` gives no connection) [frontend/vercel.json:4] — deferred, the VM deploy is Story 5.5
- [x] [Review][Defer] `apiFetch` (typed client) has no callers; ~11 client components still call `fetch("/api/...")` directly [frontend/src/lib/api/client.ts] — deferred, pre-existing calls already use relative `/api`
- [x] [Review][Defer] `apiGetOr` turns a backend outage or 500 into a 200 page with empty data and no error UI [frontend/src/lib/api/server.ts:37] — deferred, pre-existing behaviour (old `.catch(() => [])`) kept by the spec

## Dev Notes

### Rendering and caching
- Pages render on demand (`export const dynamic = "force-dynamic"`), so `next build` never calls the backend (AC 4). The data is cached by `apiGet` in the Next data cache for the page's old `revalidate` (`unstable_cache`), so a page view is not a backend call (AC 6). Failures are not cached.
- A page whose view call fails renders its empty state (as the old `.catch(() => [])` did), via `apiGetOr`.

### View endpoint rules
- One file per page in `backend/src/routes/views/<page>.ts` (`FastifyPluginAsyncZod`), path `/views/<page>`, registered in `views/index.ts` under `/api`.
- Return exactly the page's props: do the serialization the page did (it moves to the backend), select only rendered fields, never full-text columns the page does not show.
- Response type in `shared/src/types/views/<page>.ts`, used by both the route (`satisfies`) and the page. Dates go over the wire as ISO strings.
- Tests in `backend/src/routes/__tests__/views-<page>.test.ts` with `testApp()` and a mocked `@/lib/db`: shape, selected fields, empty DB.

### Boundaries
- Frontend code may import only `@/…` frontend files, `@/types/*` and `@/data/*` (shared), and its own packages.
- Allowed shared code moves: wire types used by components (observability DTOs, search types) go to `shared/src/types/`; the backend re-exports them.

## Dev Agent Record

### Agent Model Used

claude-opus-5-5 (orchestrator) with four parallel implementer subagents in worktrees (groups A–D).

### Debug Log References

- `npm run check:boundaries -w frontend`: ok (it reported 24 problems before the work).
- tsc: backend, frontend and shared all clean.
- Tests: backend 484 passed, 7 skipped; frontend 14 passed.
- `next build` with `DATABASE_URL`, `REDIS_URL`, `BACKEND_URL` and `API_BASE_URL` unset and `NODE_ENV=production`: exit 0. All ten pages are `ƒ` (dynamic), and the build log has no Prisma, Redis, ECONNREFUSED or `[api]` lines.
- End to end, with temporary Postgres and Redis on 55499/56399, the seeded DB, the backend on :4777 and `next dev` on :3999:
  - All ten `/api/views/*` returned 200 and all ten pages returned 200, with no `[api]` fallbacks.
  - Seeded rows appear in the HTML (timeline, parties, judiciary).
  - Three more `/timeline` views made 0 new backend calls (data cache).
  - `/admin` without a session gets 307 to sign-in.

### Completion Notes List

- Ten view endpoints, `GET /api/views/<page>`, with types in `shared/src/types/views/`. The serialization the pages did moved to the backend, and only the rendered fields are selected.
- Pages are `force-dynamic` and use `apiGetOr` with their old revalidate. bureaucracy and citizen-action had none before and now get 86400.
- Wire types moved to `shared/`:
  - `types/observability.ts`: ScraperHealth and FreshnessEntry with ISO dates, AlertRuleInfo, AlertEvaluation, AlertEvent.
  - `types/search.ts`: the backend's `lib/search/types.ts` re-exports it.
  - Nav constants moved to `frontend/src/lib/constants.ts`.
- List trims (the 6.2 decision):
  - `?type=amendments` no longer returns `fullText`.
  - Case lists use a shared `CASE_LIST_SELECT` without `summary` or `impact`.
  - citizen-action lists drop `template` and `steps`.
  - simulator lists return only step `{order,title}`.
  - timeline lists drop `relatedData`.
  - judiciary and timeline `limit` max is now 100 (timeline default 200 → 100).
- Amendment ordinals fixed ("42nd", not "42th").
- Removed the bridge alias, `@prisma/client`, `prisma` and `ioredis` from the frontend, and dropped `prisma generate` from its build.
- `check:boundaries` scans `src/` and `next.config.mjs` imports, `package.json` deps and the tsconfig. It is added to CI.
- Rewrites:
  - `next.config` rewrites `/api` only in development, or when `BACKEND_URL` is set.
  - `frontend/vercel.json` rewrites `/api/:path*` to `https://loktantra.161.118.167.148.nip.io`.
  - Pages and the middleware use `API_BASE_URL`, which falls back to `BACKEND_URL`.

### File List

- `.github/workflows/ci.yml`
- `CLAUDE.md`
- `README.md`
- `_bmad-output/implementation-artifacts/6-4-frontend-on-api-only.md`
- `_bmad-output/implementation-artifacts/deferred-work.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
- `_bmad-output/project-context.md`
- `backend/src/app.ts`
- `backend/src/lib/observability/alert-engine.ts`
- `backend/src/lib/observability/freshness.ts`
- `backend/src/lib/observability/scraper-run.ts`
- `backend/src/lib/search/types.ts`
- `backend/src/routes/__tests__/citizen-action.test.ts`
- `backend/src/routes/__tests__/constitution.test.ts`
- `backend/src/routes/__tests__/judiciary.test.ts`
- `backend/src/routes/__tests__/simulator.test.ts`
- `backend/src/routes/__tests__/timeline.test.ts`
- `backend/src/routes/__tests__/views-bureaucracy.test.ts`
- `backend/src/routes/__tests__/views-citizen-action.test.ts`
- `backend/src/routes/__tests__/views-constitution.test.ts`
- `backend/src/routes/__tests__/views-elections.test.ts`
- `backend/src/routes/__tests__/views-judiciary.test.ts`
- `backend/src/routes/__tests__/views-learn.test.ts`
- `backend/src/routes/__tests__/views-parties.test.ts`
- `backend/src/routes/__tests__/views-power-structure.test.ts`
- `backend/src/routes/__tests__/views-representatives.test.ts`
- `backend/src/routes/__tests__/views-timeline.test.ts`
- `backend/src/routes/citizen-action.ts`
- `backend/src/routes/constitution.ts`
- `backend/src/routes/judiciary.ts`
- `backend/src/routes/simulator.ts`
- `backend/src/routes/timeline.ts`
- `backend/src/routes/views/bureaucracy.ts`
- `backend/src/routes/views/citizen-action.ts`
- `backend/src/routes/views/constitution.ts`
- `backend/src/routes/views/elections.ts`
- `backend/src/routes/views/index.ts`
- `backend/src/routes/views/judiciary.ts`
- `backend/src/routes/views/learn.ts`
- `backend/src/routes/views/parties.ts`
- `backend/src/routes/views/power-structure.ts`
- `backend/src/routes/views/representatives.ts`
- `backend/src/routes/views/timeline.ts`
- `docs/api-reference.md`
- `frontend/.env.example`
- `frontend/next.config.mjs`
- `frontend/package.json`
- `frontend/scripts/check-boundaries.mjs`
- `frontend/src/app/bureaucracy/page.tsx`
- `frontend/src/app/citizen-action/page.tsx`
- `frontend/src/app/constitution/page.tsx`
- `frontend/src/app/elections/page.tsx`
- `frontend/src/app/judiciary/page.tsx`
- `frontend/src/app/learn/page.tsx`
- `frontend/src/app/parties/page.tsx`
- `frontend/src/app/power-structure/page.tsx`
- `frontend/src/app/representatives/page.tsx`
- `frontend/src/app/timeline/page.tsx`
- `frontend/src/components/admin/AlertList.tsx`
- `frontend/src/components/admin/FreshnessTable.tsx`
- `frontend/src/components/admin/ObservabilityDashboard.tsx`
- `frontend/src/components/admin/ScraperHealthGrid.tsx`
- `frontend/src/components/bureaucracy/BureaucracyDashboard.tsx`
- `frontend/src/components/constitution/ConstitutionExplorer.tsx`
- `frontend/src/components/elections/ElectionDashboard.tsx`
- `frontend/src/components/judiciary/JudiciaryDashboard.tsx`
- `frontend/src/components/learn/LearnDashboard.tsx`
- `frontend/src/components/search/GovernanceSearch.tsx`
- `frontend/src/lib/api/client.ts`
- `frontend/src/lib/api/server.ts`
- `frontend/src/lib/constants.ts`
- `frontend/src/middleware.ts`
- `frontend/tsconfig.json`
- `frontend/vercel.json`
- `package-lock.json`
- `shared/src/types/observability.ts`
- `shared/src/types/search.ts`
- `shared/src/types/views/bureaucracy.ts`
- `shared/src/types/views/citizen-action.ts`
- `shared/src/types/views/constitution.ts`
- `shared/src/types/views/elections.ts`
- `shared/src/types/views/judiciary.ts`
- `shared/src/types/views/learn.ts`
- `shared/src/types/views/parties.ts`
- `shared/src/types/views/power-structure.ts`
- `shared/src/types/views/representatives.ts`
- `shared/src/types/views/timeline.ts`

## Change Log

- 2026-12-14: Story created and implemented (view endpoints, API client, boundaries, rewrites, list trims). Status → review.
- 2026-12-15: Code review (3 layers): 2 decisions resolved, 7 patches applied (view Zod schemas, Vercel build guard, self-host rewrite target, cache key per deploy, scraper-health Invalid Date guard, wider check:boundaries, vercel.json comment), 3 deferred, 8 dismissed. Status done.
