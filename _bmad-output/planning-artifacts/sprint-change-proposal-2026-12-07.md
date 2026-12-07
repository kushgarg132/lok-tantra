# Sprint Change Proposal — Separate Backend and Frontend

Date: 2026-12-07
Author: Kush (decisions), drafted with Claude
Mode: batch
Status: approved by Kush 2026-12-07; edits applied

## 1. Issue Summary

LokTantra is one Next.js 14 app. Pages, 39 API routes, auth (NextAuth), the BullMQ worker, Prisma and Neo4j access all live in `src/`. Ten server-component pages query Prisma directly. Kush wants the backend and frontend kept separate (2026-12-07), in the same repository.

Decisions taken (2026-12-07):

| Question | Decision |
|---|---|
| Shape | One repo, two apps: `backend/` and `frontend/`, plus `shared/` types |
| Backend stack | Node + Fastify, TypeScript. Existing services, Prisma, BullMQ worker, neo4j-driver and tests move over as they are |
| Auth | The backend owns auth: email/password and Google sign-in, with its own JWT in an httpOnly cookie. NextAuth is removed |
| Timing | Now, after Story 1.3 and before Story 1.4 |

Trigger: a direct product/architecture request, raised during Story 1.3.

Evidence of coupling today:

- `src/app/**/page.tsx` imports `@/lib/db` or `@/lib/data/*` in 10 pages.
- `src/middleware.ts` mixes frontend concerns (CSP, security headers, `/admin` page gating) with backend concerns (API rate limits, API role checks).
- `next build` evaluates server modules that open Redis at import (the `ECONNREFUSED 6379` lines during build).

## 2. Impact Analysis

### Epic impact

- **New Epic 6, "Backend/Frontend Split" (4 stories).** It runs immediately after Story 1.3.
- **Epic 1 (1.4–1.7), Epic 2, Epic 3, Epic 4.** No AC changes. Their files move: components and pages go under `frontend/src/`, and API routes become Fastify routes under `backend/src/routes/`. A path note is added to the Epic list instead of editing every story.
- **Epic 5.**
  - Story 5.5 (deploy) changes. The VM runs `backend` and `worker`. The frontend runs on Vercel only, and no Next.js `app` container is needed on the VM.
  - The updater code (5.1–5.4, 5.6–5.11) lives in `backend/`.
- **Done stories 1.1–1.3.** No rework. Their code moves into `backend/` unchanged:
  - `src/lib/data`, `src/lib/neo4j`, `src/lib/services` and `src/worker` go to `backend/src/...`.
  - The graph routes are re-mounted in Fastify.
  - `GraphNodeData` and related types go to `shared/`.

### Artifact conflicts

- **PRD.** No functional change. The split is non-functional.
- **Architecture.**
  - New Decision 9 (split, stack, auth).
  - §2.4 constraints and §6 project structure are rewritten for the three workspaces.
  - §5.3 API shapes are unchanged: same paths and envelopes, now served by Fastify.
- **UX.** No change. Same-origin `/api` through the Vercel rewrite keeps client fetches unchanged.
- **`project-context.md` and the repo `CLAUDE.md`.** Stack, structure, commands and API-route rules (Zod, try/catch and pagination now apply to Fastify handlers) are updated in Story 6.1.
- **Updater spec.** `docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md` §8 changes Compose services `app` → `backend`.

### Technical impact

- npm workspaces: `frontend/` (Next.js 14), `backend/` (Fastify 5, Prisma, BullMQ, neo4j-driver, worker) and `shared/` (types and Zod schemas used by both).
- **Routes:** all 39 Next API routes are ported to Fastify, with the same paths under `/api` and the same response envelopes.
  - Bull Board moves to `@bull-board/fastify`.
  - The rate limiter moves to the backend on Redis (`@fastify/rate-limit` with its Redis store). This closes the in-memory limiter gap in `CLAUDE.md`.
- **Auth** is new backend code. The `User` table (with `password` and `role`) is kept. Prisma models used only by the NextAuth adapter (`Account`, `Session`, `VerificationToken`) stay in place for now; drop them later.
- **Frontend:**
  - Server components fetch from the backend over HTTP: server-side through `API_BASE_URL`, client-side through relative `/api` (a Vercel rewrite in production, a Next dev rewrite locally).
  - No Prisma, Redis or Neo4j in `frontend/`.
- **Deploy (Story 5.5):**
  - Compose runs `postgres`, `redis`, `neo4j`, `backend` and `worker`.
  - The Nginx site serves the backend.
  - Vercel rewrites `/api/*` to the VM, so cookies stay same-origin.
- **Legacy `infra/k8s`, `infra/terraform` and the root `Dockerfile`.** They target the single-app image. They are left untouched and marked as legacy in 6.1; this VM deploy does not use them.

## 3. Recommended Approach

**Direct Adjustment: add Epic 6 and run it now.**

- Rationale:
  - Stories 1.4 onward are mostly frontend work (Cytoscape renderer, profile sheet, Time Travel). Splitting first means they are built once in `frontend/` against the API.
  - Fastify keeps every line of existing TypeScript logic and its 78 tests.
- Effort: about 4 stories. 6.2 (porting 37 routes) is the largest and can be done route-group by route-group.
- Risk: medium.
  - Route parity is a risk; a parity test per route group covers it.
  - Auth is a risk because it is new security code. It is covered by tests for token expiry, role checks, bcrypt, Google ID-token verification and cookie flags.
- Timeline: Epic 1 UI work starts after Epic 6. Nothing already done is reverted.
- Rejected alternatives:
  - Splitting at deploy time (5.5): every story until then would add code to move.
  - Spring Boot: it means a full rewrite.
  - Keeping NextAuth: Kush chose backend-owned auth.

## 4. Detailed Change Proposals

### 4.1 Architecture (`architecture.md`)

**Add after Decision 8:**

> #### Decision 9: Separate Backend and Frontend Apps ✅
>
> **Decision:** One repository with npm workspaces: `backend/` (Node + Fastify, TypeScript), `frontend/` (Next.js 14, pages and components only), and `shared/` (TypeScript types and Zod schemas used by both).
>
> **How it works:**
> - The backend owns all data access (Prisma, Neo4j, Redis, Elasticsearch), all `/api/*` routes, the BullMQ worker, scripts and auth.
> - The frontend never imports Prisma or other database clients.
>   - Server components call the backend at `API_BASE_URL`.
>   - Client components call relative `/api/*`. Vercel rewrites `/api/*` to the backend in production; `next.config` does the same to `localhost` in development. Requests are therefore same-origin and the session cookie flows without CORS.
> - **Auth:** the backend issues a signed JWT (HS256, `AUTH_JWT_SECRET`) in an httpOnly, Secure, SameSite=Lax cookie `lt_session` (30 days).
>   - Sign-in is email/password (bcrypt, existing `User.password`) or Google sign-in. With Google, the frontend obtains a Google ID token, and the backend verifies it with `google-auth-library` and links by email.
>   - The backend enforces roles (`ADMIN`, `MODERATOR`) on every protected route.
>   - The frontend middleware verifies the same cookie only to gate `/admin` pages (UX); the backend check is the security boundary.
> - **Rate limiting** runs in the backend on Redis (`@fastify/rate-limit`), with the same route classes and limits as today's middleware.
> - **Frontend middleware** keeps the security headers and CSP.
>
> **Rationale:** Kush's call, 2026-12-07.
> - The split separates deploy targets (Vercel vs. VM).
> - It keeps database clients out of the frontend bundle and build.
> - It lets the backend scale and restart independently.
> - Fastify keeps the existing TypeScript code and tests.
>
> **Affects:** project structure (§6), every API route (ported), auth, middleware, Story 5.5 deploy.

**Replace §6.1 intro paragraph** ("The existing project structure (`src/app/`, …) remains unchanged. Power Explorer adds:"):

> Since Decision 9, the repo has three workspaces: `backend/src/` (`routes/`, `lib/`, `services/`, `worker/`, `auth/`), `frontend/src/` (`app/`, `components/`, `store/`, `lib/api/`), and `shared/src/` (types, Zod schemas). In the tree below, `src/app/api/<x>/route.ts` means `backend/src/routes/<x>.ts`. `src/components/` and `src/app/<page>` mean `frontend/src/...`. `src/lib/` means `backend/src/lib/`.

### 4.2 Epics (`epics.md`)

**Epic list, add:**

> ### Epic 6: Backend/Frontend Split
> LokTantra runs as two apps in one repo: a Fastify backend that owns data, API, worker and auth, and a Next.js frontend that only renders and calls the API.
> **ARs covered:** AR-16 (new)
> **Sequencing:** Runs immediately after Story 1.3 and before Story 1.4.
>
> **Path note for all later stories:** files named `src/app/api/...` are Fastify routes in `backend/src/routes/`. `src/components/`, `src/app/<page>` and `src/store/` live in `frontend/src/`. `src/lib/data`, `src/lib/services`, `src/lib/neo4j`, `src/worker` and `src/lib/updater` live in `backend/src/`. Shared types live in `shared/`.

**Requirements inventory, add:**

> AR-16: Separate backend (Fastify, TypeScript) and frontend (Next.js) apps in one repo with a shared types package. The backend owns data access, API, worker and auth (Architecture Decision 9).

**New stories:**

> #### Story 6.1 — Workspaces and Backend Skeleton
>
> **As a** developer,
> **I want** the repo split into `backend/`, `frontend/` and `shared/` workspaces with a running Fastify backend,
> **so that** all later work lands in the right app.
>
> **Implements:** AR-16
>
> ##### Acceptance Criteria
> 1. Root `package.json` declares npm workspaces `backend`, `frontend` and `shared`. `npm install` at the root installs all three.
> 2. Code moves:
>    - Pages, components, stores and the UI libs go to `frontend/`.
>    - `prisma/`, `src/lib/{db,data,neo4j,services,etl,observability,search,rag,security,media,audit,moderation}`, `src/worker` and `scripts/` go to `backend/`.
>    - `src/types/power-explorer.ts` and other cross-app types go to `shared/`.
>    - Git history is kept (`git mv`).
> 3. The backend is a Fastify 5 app:
>    - Zod validation via a type provider.
>    - The error envelope `{ error }` with a 500 that hides internals.
>    - `GET /api/health`.
>    - Graceful shutdown on SIGINT and SIGTERM.
> 4. `GET /api/graph/temporal` and `GET /api/graph/expand` are served by Fastify with Story 1.3's behaviour, and their route tests pass via `app.inject`.
> 5. The Redis-backed rate limiter has the same route classes and limits as `src/middleware.ts`. The frontend middleware keeps the CSP and security headers only.
> 6. `npm test` passes in `backend/` (all existing unit tests) and in `frontend/`. Integration tests are still gated by `NEO4J_TEST_URI`.
> 7. Docs are updated for the new layout and commands: `CLAUDE.md`, `project-context.md`, `README.md`. `infra/k8s`, `infra/terraform` and the root `Dockerfile` are marked legacy.
> 8. `backend/Dockerfile` (API) and `backend/Dockerfile.worker` build.
>
> #### Story 6.2 — Port All API Routes to the Backend
>
> **As a** frontend developer,
> **I want** every existing `/api/*` endpoint served by the backend with the same contract,
> **so that** the frontend can drop its API routes.
>
> **Implements:** AR-16
>
> ##### Acceptance Criteria
> 1. Every route under `src/app/api/` except `auth/*` (Story 6.3) has a Fastify route with the same path, method, Zod params, pagination and response envelope.
> 2. Bull Board is served via `@bull-board/fastify` at the same path, behind the ADMIN guard.
> 3. Each route group has a parity test (`app.inject`) covering the happy path, a 400 for invalid params, and a 404 where applicable. Groups: constitution, elections, parties, institutions, representatives, search, judiciary, timeline, learn, simulator, citizen-action, sources, media, graph, assistant, moderation, admin.
> 4. `frontend/src/app/api/` is deleted: no Next route handlers remain (auth goes with Story 6.3).
> 5. The CLAUDE.md API rules (try/catch, Zod `safeParse`, pagination with max 100, selective `select`) hold for every ported route.
>
> #### Story 6.3 — Backend-Owned Auth
>
> **As a** user,
> **I want** to sign in with email/password or Google against the backend,
> **so that** auth works without NextAuth and the backend controls access.
>
> **Implements:** AR-16
>
> ##### Acceptance Criteria
> 1. Backend endpoints:
>    - `POST /api/auth/register` (Zod, bcrypt, existing rules);
>    - `POST /api/auth/login`;
>    - `POST /api/auth/google` (body: a Google ID token, verified with `google-auth-library` against `GOOGLE_CLIENT_ID`, user linked or created by verified email);
>    - `POST /api/auth/logout`;
>    - `GET /api/auth/me`.
> 2. On success the backend sets the `lt_session` cookie: a JWT (HS256, `AUTH_JWT_SECRET`, 30-day expiry) with `sub`, `role` and `email`. The cookie is httpOnly, Secure in production, SameSite=Lax and Path=/. Logout clears it.
> 3. A `requireRole("ADMIN")` / `requireRole("MODERATOR","ADMIN")` guard protects `/api/admin/*` and `/api/moderation/queue`. With no or an invalid token it returns 401; with the wrong role it returns 403.
> 4. The frontend sign-in page calls these endpoints; Google uses Google Identity Services and sends the ID token. Frontend middleware verifies `lt_session` with `jose` to gate `/admin` pages (redirect to sign-in).
> 5. NextAuth and `@next-auth/prisma-adapter` are removed from `frontend/`. Existing users and password hashes keep working.
> 6. Tests cover: a valid login, a wrong password, register with an existing email, expired and tampered JWTs, role 401 and 403, Google token audience mismatch, and cookie flags. Login and register reuse the `auth` rate-limit class (15/min).
>
> #### Story 6.4 — Frontend on the API Only
>
> **As a** developer,
> **I want** the frontend to get all data through the backend API,
> **so that** it builds and deploys with no database access.
>
> **Implements:** AR-16
>
> ##### Acceptance Criteria
> 1. A typed API client in `frontend/src/lib/api/`: server-side it uses `API_BASE_URL`; client-side it uses relative `/api`. Response types come from `shared/`.
> 2. The 10 pages that queried Prisma now call the backend. Missing read endpoints are added to the backend (with Zod, pagination and selective fields).
> 3. `frontend/` has no dependency on `@prisma/client`, `ioredis`, `bullmq`, `neo4j-driver` or `@elastic/elasticsearch`. A CI-free check script (`npm run check:boundaries`) fails if one is imported.
> 4. `next build` in `frontend/` succeeds with no database or Redis env vars set and no connection attempts in its logs.
> 5. `next.config` rewrites `/api/:path*` to `BACKEND_URL` in development. `vercel.json` (or `vercel.ts`) rewrites `/api/:path*` to the VM in production.
> 6. Public civic pages keep or add `revalidate` caching, so a page view is not one backend call per request.

**Story 5.5, replace AC1, AC3 and AC5:**

> 1. Deployed per `/home/ubuntu/docs/host/adding-a-backend.md` and `nginx-tls.md`. The Compose services are `postgres`, `redis` (no host port), `neo4j` (no host port, persistent volume), `backend` (Fastify API, host port chosen after `docker ps -a`) and `worker` (including the `neo4j-sync` consumer). There is no Next.js container on the VM.
> 3. The frontend (`frontend/`) is on Vercel with `/api/*` rewritten to the VM. `API_BASE_URL` points at the VM for server-side fetches. `AUTH_JWT_SECRET` and `GOOGLE_CLIENT_ID` are set where each app needs them.
> 5. `GET /api/health` returns 200 both directly and through the Vercel URL. One `wikidata-offices` run completes in production and its `ScraperRun` shows `success`.

### 4.3 Updater spec (`docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md` §8)

The Compose services line `postgres` …, `redis` …, `worker`, `app` (Next.js, host port 3001 or next free) changes to: `postgres`, `redis` (no host port), `neo4j` (no host port), `worker`, `backend` (Fastify, host port chosen at deploy).

### 4.4 Sprint status

Insert `epic-6` with `6-1-workspaces-and-backend-skeleton`, `6-2-port-api-routes`, `6-3-backend-owned-auth` and `6-4-frontend-on-api-only`, all `backlog`.

The execution order becomes:

> 1.1 → 1.2 → 1.3 → **6.1 → 6.2 → 6.3 → 6.4** → 3.1 → 1.4–1.7 → 2.1–2.4 → 5.1–5.5 → 3.2–3.5 → 4.1–4.3 → 5.6–5.11

## 5. Implementation Handoff

- **Scope: Moderate.** Backlog reorganisation (a new epic with 4 stories) plus an architecture decision. There is no PRD change.
- **Handoff:**
  - Kush approves this proposal.
  - The Developer agent applies the artifact edits above, then runs `bmad-create-story` → `bmad-dev-story` → `bmad-code-review` per story, starting with 6.1.
- **Success criteria:**
  - `frontend/` builds with no database env and no database imports.
  - Every `/api/*` path answers from Fastify with an unchanged contract.
  - Sign-in works for existing email/password users and for Google.
  - The admin and moderation APIs reject non-admins at the backend.
  - All existing tests pass in their new workspace.
