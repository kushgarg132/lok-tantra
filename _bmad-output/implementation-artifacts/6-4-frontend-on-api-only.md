---
baseline_commit: 6d6a9b8
---

# Story 6.4: Frontend on the API Only

Status: in-progress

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

- [ ] Task 1: Foundation (AC 1, 6)
  - [ ] 1.1 `frontend/src/lib/api/server.ts` (`apiGet`/`apiGetOr`: `API_BASE_URL`, Next data cache via `unstable_cache` with the page's revalidate) and `client.ts` (`apiFetch`, relative `/api`).
  - [ ] 1.2 `backend/src/routes/views/` with one plugin per page, registered under `/api`.
- [ ] Task 2: View endpoints and pages, in parallel groups (AC 2, 6)
  - [ ] A: constitution, judiciary (+ trims: constitution amendments/cases lists, judiciary cap)
  - [ ] B: elections, parties, representatives
  - [ ] C: bureaucracy, citizen-action, learn, timeline (+ trims: citizen-action, simulator, timeline)
  - [ ] D: power-structure; move the wire types used by components (observability, search) to `shared/`; nav constants to the frontend
- [ ] Task 3: Boundaries (AC 3, 4)
  - [ ] 3.1 Remove the `@/lib/*` bridge to `../backend/src/lib` from `frontend/tsconfig.json`.
  - [ ] 3.2 Remove `@prisma/client`, `prisma`, `ioredis` from the frontend; drop `prisma generate` from its build.
  - [ ] 3.3 `npm run check:boundaries` (frontend): fails on any import of the server packages or of backend code.
- [ ] Task 4: Rewrites (AC 5): `next.config` rewrite in development only; `frontend/vercel.ts` rewrite to `BACKEND_URL` in production.
- [ ] Task 5: Verify: backend tests, tsc, check:boundaries, `next build` with no DB/Redis env (no connection attempts), pages through `next dev` against the backend.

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

### Debug Log References

### Completion Notes List

### File List

## Change Log
