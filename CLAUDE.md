# LokTantra — Indian Democracy Platform

## Project Overview
LokTantra is an interactive civic intelligence platform for understanding Indian democracy, governance, constitutional systems, political power structures, elections, judiciary, bureaucracy, and citizen participation.

## Tech Stack
- **Workspaces**: npm workspaces `backend/` (Fastify 5 API + worker), `frontend/` (Next.js), `shared/` (types + static content)
- **Frontend**: Next.js 14 (App Router, TypeScript)
- **API**: Fastify 5 + `fastify-type-provider-zod` 4 (zod 3), `@fastify/rate-limit` on Redis (`backend/src/app.ts`)
- **Styling**: Tailwind CSS on Astryx tokens, one theme file `frontend/theme/loktantra.ts` (Refract light, Dusk dark; `npm run theme:build -w frontend` after an edit). Astryx components load only on use, behind `dynamic()` (`astryx-lazy.test.ts`). `saffron`/`navy`/`chakra`/`slate` classes are old pages waiting for redesign phases 3 to 5: do not use them in new code
- **State**: Zustand
- **Visualization**: plain React and SVG, no chart library; no geographic maps (Story 13.8, D32: no official outline in the repo; `maplibre-gl` and `react-map-gl` removed)
- **Database**: PostgreSQL + Prisma ORM (schema in `backend/prisma/schema.prisma`)
- **Graph DB**: Neo4j (driver in `backend/src/lib/neo4j/`, service in `backend/src/lib/services/graph.service.ts`)
- **Search**: Fuse.js (client-side knowledge retrieval), Elasticsearch 9 (full-text + hybrid BM25+KNN)
- **Embeddings**: Voyage AI (`voyage-3`, 1024-dim) via `backend/src/lib/search/rag-pipeline.ts`
- **AI**: OmniRoute gateway, OpenAI-compatible (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL`). Answers to visitors go through `askLlm()` (`backend/src/lib/ai/ask-llm.ts`), always after `takeAskLlmCall()`; the updater has its own `lib/updater/ai.ts`
- **Queue / ETL**: BullMQ + Redis (`backend/src/worker/`); data updater in `backend/src/lib/updater/` (Epic 5), queues in `backend/src/lib/etl/queue.ts`
- **Auth**: backend-owned (Story 6.3) — `lt_session` httpOnly cookie with an HS256 JWT (`jose`, `AUTH_JWT_SECRET`); bcrypt email/password and Google Identity Services ID tokens (`google-auth-library`); routes in `backend/src/routes/auth.ts`
- **Storage**: Local / Cloudflare R2 / AWS S3 (controlled by `STORAGE_PROVIDER` env)
- **Validation**: Zod — required on ALL API routes (query params + request bodies)

## Project Structure
Three npm workspaces (`backend`, `frontend`, `shared`).

```
backend/            # Fastify API, Prisma, BullMQ worker, ETL, Neo4j (everything with a DB, queue, network or secret)
  src/app.ts        # buildApp(): Zod type provider, error envelope, 404 envelope, Redis rate limit
  src/server.ts     # listen on PORT (4000) + graceful shutdown (SIGINT/SIGTERM)
  src/routes/       # Fastify route plugins, one per URL segment (constitution.ts, admin.ts, ...), registered in app.ts under /api; tests in routes/__tests__
  src/lib/          # see backend/src/lib/ below
  src/worker/       # BullMQ worker entrypoint, source-sync (updater runs + schedules), neo4j-sync
  prisma/           # Prisma schema and seeds
  scripts/          # ES ingest, Neo4j seed
  Dockerfile, Dockerfile.worker   # build from the repo root: docker build -f backend/Dockerfile .
shared/             # cross-app types (src/types) and static civic content (src/data); no runtime deps
frontend/
  src/
    app/              # Next.js App Router pages
    admin/            # Admin dashboard (moderation, observability)
    power/            # Power board: twelve offices, links, dates (/power-explorer, /graph, /atlas, /timeline, /democracy-live and /power-structure redirect here)
    constitution/     # Constitution reader (?article=75, ?show=cases) and constitution/acts: Acts of Parliament and the stored bills (/acts redirects here)
    representatives/  # Find-your-representative
    elections/        # Election analytics dashboard
    guides/           # 16 guides (/citizen-action, /learn and /simulator redirect here); text, sources and questions in shared/src/data/guides.ts, each step names its source
    power/courts, power/administration   # /judiciary and /bureaucracy redirect here; facts in shared/src/data/{courts,administration}.ts
    auth/             # Sign-in page (calls the backend /api/auth/* routes)
  components/       # React components by feature
    admin/          # Observability dashboard, moderation queue, log stream, audit log
    assistant/      # GovernanceAssistant chatbot UI
    elections/      # Elections page: SeatChart (dots, one accent, no party colours), SeatFinder, ResultTable; figures from lib/data/house-parties.ts, shared/src/data/{ls-history,electoral-bonds}.ts
    home/           # Landing page components
    layout/         # Header, Footer, MobileSidebar
    power/            # Power board; logic in lib/power/power-model.ts (pure), office links with quotes in shared/src/data/office-links.ts. Hierarchy (/power/hierarchy): lib/power/hierarchy-model.ts, line labels with quotes in shared/src/data/hierarchy-links.ts
    constitution/     # Constitution reader; logic in lib/constitution/reader-model.ts (pure), reads /api/views/constitution/parts and /article/:number; notes on struck-down words in shared/src/data/constitution/source.ts
    area/             # Your area: finder and cards of /representatives and /me; GET /api/views/area (lib/data/my-area.ts), names no MLA
    search/           # GovernanceSearch
    simulator/        # Governance simulator
    providers/        # ThemeProvider
  lib/              # utils.ts (clsx/tailwind-merge), api/ (server.ts apiGet/apiGetOr, client.ts apiFetch), auth/callback.ts, constants.ts (navigation)
backend/src/lib/
    auth/           # Session JWT (token.ts), cookie reader (session.ts), requireRole guard, Google ID-token check, permissions
    audit/          # Audit event service
    data/           # Typed Prisma query functions (data access layer)
    etl/            # BullMQ queue definitions (queue.ts)
    updater/        # Data updater: SourceAdapter, fetch/hash, match, rules, guard, apply/undo, run; adapters/ registry (docs/etl-pipelines.md)
    moderation/     # Auto-check AI response neutrality
    neo4j/          # Neo4j driver singleton
    observability/  # Scraper health, data freshness, alert engine, metrics, recovery
    rag/            # Knowledge retrieval (Fuse.js) + LLM generation
    search/         # Elasticsearch client, RAG pipeline (Voyage AI embeddings)
    security/       # Redis rate limiter, request sanitizer
    services/       # GraphService (Neo4j), DiscoveryService, ModerationService
frontend/src/store/  # Zustand stores (useStore, learnStore)
infra/              # LEGACY (not used by the VM deploy), as is the root Dockerfile
  k8s/              # Kubernetes manifests (app, worker, ingress, HPA, PDB, monitoring, backup)
  terraform/        # Infrastructure as code (GCP/AWS)
  scripts/          # Operational scripts (backup, restore, rollback, health-check)
```

## Key Design Principles
- **Politically neutral** — no party advocacy, constitutional grounding only
- **Source-verifiable** — every fact cites a constitutional article or official source
- **Mobile-first** — responsive design, works on all devices
- **Dark mode** — `data-theme` on `<html>`, follows the device until the visitor picks (`lt-theme`); the `dark` class is still set for old pages
- **Beginner-friendly** — reduce jargon, explain visually first

## API Route Requirements (mandatory after audit 2026-06-05)
New API routes go in the Fastify backend (`backend/src/routes/`). Every handler MUST have:
1. **Error envelope** — `setErrorHandler` in `backend/src/app.ts` turns any throw into `{ error: "Internal server error" }` with HTTP 500 (logged, never exposing raw Prisma/driver errors). Don't swallow errors with ad-hoc try-catch that leaks messages.
2. **Zod schema** — declare `schema: { querystring, body, params }` with Zod through `FastifyPluginAsyncZod`; invalid input becomes 400 `{ error: "Invalid query parameters", details }`.
3. **Pagination** — `limit` (max 100) and `offset` params on any list endpoint that could grow unboundedly
4. **Selective `select`** — list queries must avoid fetching large text columns (e.g., article full text) unless specifically requested
5. **Tests** — through `buildApp({ rateLimit: false })` and `app.inject` (see `backend/src/routes/__tests__/graph.test.ts`); `rateLimit: "memory"` runs the real limiter on a local store (see `app.test.ts`).
6. **Client IP** — `req.ip` trusts only loopback/private proxy hops (`TRUSTED_PROXIES` in `app.ts`); never read `X-Forwarded-For` yourself.

Next serves no API routes (`frontend/src/app/api/` is gone since Story 6.3).

## Graph Query Safety
- All variable-length Cypher paths must have a maximum hop count — never use unbounded `[*]`
- In-memory query cache is LRU-capped at 500 entries with 30-minute TTL

## Commands
Run from the repo root.
- `npm run dev -w frontend` — Next.js dev server (port 3000)
- `npm run dev -w backend` — Fastify API in watch mode (port 4000); `npm run start -w backend` without watch
- `npm test -w backend` — backend tests (Neo4j integration tests need `NEO4J_TEST_URI`); `npm test -w frontend`
- `npm run typecheck -w backend` / `-w frontend` — `tsc --noEmit`
- `npm run build -w frontend` — production build (needs no DB or Redis env; pages render on demand)
- `npm run check:boundaries -w frontend` — fails if the frontend imports a server package (`@prisma/client`, `ioredis`, `bullmq`, `neo4j-driver`, `@elastic/elasticsearch`) or backend code
- `npm run worker -w backend` — BullMQ ETL worker
- `npm run db:generate -w backend`, `db:migrate`, `db:migrate:deploy`, `db:seed`, `db:seed:offices` (Office catalogue, Story 9.1; `db:seed:all` runs every seed in order), `db:studio` — Prisma. Schema changes are migrations (Story 8.1): `npm run db:migrate -w backend -- --create-only --name <name>` against a local DB, review the SQL, commit it; `db:push` is for throwaway prototypes only
- `backend/scripts/read-constitution.ts` — turns the official Constitution PDF into `backend/prisma/data/constitution.json` (506 Articles, as on 10 September 2026); `prisma/seed-constitution.ts` writes titles and texts from it and leaves our explanations and links as stored
- `backend/scripts/backup-db.sh [label]` — verified `pg_dump` of the VM's `loktantra` DB into `~/backups/loktantra/`; required before a migration that drops or rewrites data
- `backend/scripts/backup-offsite.sh [--dry-run]` — nightly encrypted pg_dump + Neo4j dump to OCI Object Storage, 14 days kept (Story 13.9); `restore-offsite.sh <stamp> <scratch_db>` for the quarterly drill (never into `loktantra`); setup in `docs/deployment.md`

- Env files are per workspace (each app runs from its own folder): `backend/.env` (API, worker, scripts, Prisma CLI; loaded by `backend/src/env.ts`, imported first) and `frontend/.env.local` (Next). Templates: `backend/.env.example`, `frontend/.env.example`.

## Frontend on the API only (Story 6.4)
- The frontend has no database, Redis or backend-code access: `@/lib/*` is `frontend/src/lib/*` only; both apps map `@/types/*` and `@/data/*` to `shared/src/`. Wire types (JSON shapes, Dates as ISO strings) live in `shared/src/types/`.
- Civic pages read `GET /api/views/<page>` (`backend/src/routes/views/<page>.ts`, type `shared/src/types/views/<page>.ts`): exactly the page's props, selected fields only, not paginated (bounded seeded data). The page is `dynamic = "force-dynamic"` and calls `apiGetOr(path, empty, { revalidate })` from `frontend/src/lib/api/server.ts`, which caches in the Next data cache (`unstable_cache`), so `next build` never calls the backend and a view is not a backend call per request. Browser code uses relative `/api` (`lib/api/client.ts`).
- Server-side base URL: `API_BASE_URL`, else `BACKEND_URL`, else `http://localhost:4000` (pages and the `/admin` middleware gate). `/api/*` from the browser: `next.config.mjs` rewrites to `BACKEND_URL` in development (or, off Vercel, when `BACKEND_URL` or `API_BASE_URL` is set at build time, for a self-hosted `next start`); a Vercel build with neither set fails, so set `API_BASE_URL` in the Vercel project; in production `frontend/vercel.json` rewrites to `https://loktantra.161.118.167.148.nip.io` (Story 5.5).

## Coverage pages behind a flag (Story 8.14)
- `COVERAGE_PUBLIC` (`shared/src/flags.ts`; same value in `backend/.env` and the Vercel project; anything but `"true"` is off). While off, `/p`, `/o`, `/place`, `/me`, `/groups` and their views answer 404 to everyone but an ADMIN and send `noindex`. Story 13.10 turns it on.
- A hide or unhide clears cached pages at once: `lib/frontend-revalidate.ts` POSTs to `app/internal/revalidate` (`REVALIDATE_URL`, `REVALIDATE_SECRET`; `docs/deployment.md`). Every cached read goes through `apiGet`, which carries the tag it drops.
- A new coverage view uses `onRequest: requireCoveragePublic` (`lib/auth/guard.ts`); its page reads through `coverageGet` (`frontend/src/lib/api/coverage.ts`) and calls `notFound()` on null. A new top-level page path goes into `COVERAGE_PAGES`.
- Fact blocks use `components/coverage/` (`ProvenanceLine`, `BetaBadge`, `StaleFlag`). Build person links from the view's `slug` (`personSlug` in `lib/data/person.ts`).
- Places (Story 8.15): `/place/[code]` (P7 codes) reads `GET /api/views/jurisdiction/:code` (`getJurisdictionView`: children, Lok Sabha and Rajya Sabha seats as held, vacant or unknown, and a State's `leadership`, Story 9.12: its catalogue Offices, with a shared High Court from `lib/data/high-courts.ts`); `?on=YYYY-MM-DD` shows a past date (`shared/src/dates.ts`; a future or impossible date is a 400, and the page then shows today with a notice); `/me` is the State → PC or AC picker. The nav's Me hub and `/representatives` switch to `/me` with the flag (`hubs(coveragePublic)`, passed from the root layout). Static pages bake the nav at build, so changing `COVERAGE_PUBLIC` in Vercel needs a redeploy (as any Vercel env change does).
- Search (Story 12.1): `GET /api/search?type=people&q=` and `GET /api/places/lookup?q=` (q 2–100, limit ≤ 100, `search` rate class, `requireCoveragePublic`) rank names and aliases in Postgres (`lib/data/name-search.ts`: one fold in JS and SQL, no `pg_trgm`, no Elasticsearch); UI `components/search/PeoplePlaceSearch.tsx` on `/me`. Ranking tests run with `SEARCH_TEST_DATABASE_URL` (a `*_test` DB).
- Ask intents (Story 12.2): `POST /api/ask` tries `lib/answer/route-intent.ts` first (patterns, then the LLM names the intent), then RAG. One file per intent in `lib/answer/intents/` (`patterns, slots, query, template`), reading Facts only through `lib/data/*`; only callers who pass `canSeeCoverage` get them. Structured cards are rebuilt on every ask (`replaceCard`), never served from the store. An intent also has `refs` (Story 12.7): the entity ids whose `EntityEvent` makes a shared `/a/<slug>` card stale (`isStale`), so it is rebuilt on its next request. Story 12.6: `declineOf` (`classify.ts`, patterns) runs first and declines opinion, prediction and "Is X corrupt?" questions; `isRelevant` (`relevance.ts`) drops retrieved chunks that are not about the question; an unanswered question writes a `Gap` (`lib/data/gap.ts`, text dropped after 90 days by the daily coverage-snapshot job, `/admin/gaps`). Story 12.3: intents `my_reps`, `place` and `person` (tried in the order of `ASK_INTENTS`); Persons are matched only through `intents/people.ts` (every asked word in the name, a partial name is confirmed first) and shown in the `record` block. `isFactCard` decides which stored cards stay behind `COVERAGE_PUBLIC`: add a new Fact block there. Story 12.8: `lib/data/group.ts` (`getGroup`) is the one reader behind `GET /api/groups/:kind/:id`, `/groups/[kind]/[id]` and the `table` block (kinds `council`, `offices`, `mps`, `party`); it never reads `criminalCases`, and no column, sort key or export field may name cases (P6 tests in `groups.test.ts` and `group-template.test.tsx`).
- Candidacies (Story 10.11): `lib/data/candidates.ts` reads them for `/place/AC-…` (latest election on the date) and the Person page; `affidavitView` in `lib/data/affidavit.ts` adds each affidavit, and `components/coverage/AffidavitCases.tsx` lists declared cases with the fixed line `copy.affidavitCase` (P6). `result` is shown as stored unless it is `won` or `lost`. No affidavit on record is never worded as no cases.
- Activity (Story 8.16): the Person page's Activity section reads `ActivityRecord` (adapter `activity`, PRS MP Track, 18th Lok Sabha only). A figure not reported shows its note, never 0; a House without a feed shows `copy.notPublished`.

## Auth (Story 6.3)
- The backend issues `lt_session` (HS256 JWT: `sub`, `role`, `email`; 30 days; httpOnly, SameSite=Lax, Path=/, Secure in production) from `POST /api/auth/login`, `/register` (201) and `/google`; `/logout` clears it; `GET /api/auth/me` returns `{ user }` or `{ user: null }`. `AUTH_JWT_SECRET` (32+ bytes) must be the same in `backend/.env` and `frontend/.env.local`.
- Backend: protect routes with `onRequest: requireRole("ADMIN")` (`lib/auth/guard.ts`; 401 no/invalid session or deleted user, 403 lower role, sets `req.user`); read an optional session with `getSessionUser(req)`. Tests: `sessionCookie(role)` from `routes/__tests__/helpers.ts` (the helpers make the guard take the token role as the DB role; `setRoleLookup` overrides it).
- Frontend: `useAuth()` from `components/auth/AuthProvider.tsx` (`user`, `status`, `refresh`, `signOut`); `middleware.ts` gates `/admin` pages: it verifies `lt_session` with `jose`, then asks the backend's `/api/auth/me` for the current role (the admin data itself comes from `requireRole`-guarded backend routes). Google sign-in is the GIS button (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`) posting the ID token to `/api/auth/google`.
- `requireRole` and the `/admin` page gate check the current role in the DB (the token role is not trusted), so a demotion or deletion applies at once. Logout only clears the cookie (no server-side revocation yet).
- Auth POSTs require `content-type: application/json` (415 otherwise): this is the CSRF defence for the cookie, keep it.
- Google sign-in links an existing email account and removes its password (the address is proven by Google).
- Rate limits: the backend `auth` class (15/min) covers login, register and google only; the frontend middleware limits pages only.

## Data Sources
- Election Commission of India (eci.gov.in)
- PRS Legislative Research (prsindia.org)
- India Code (indiacode.nic.in)
- Parliament of India (sansad.in)
- Supreme Court of India (sci.gov.in)
- ADR / MyNeta (myneta.info)
- Census of India

## Architecture Notes
- All data stored in PostgreSQL via Prisma ORM
- Server components fetch their page view from the backend (`/api/views/<page>`); pages pass the props to client components. The backend queries the DB with Prisma (`backend/src/lib/data/` holds typed query functions)
- API routes use the service layer (`src/lib/services/`) for graph and cross-entity logic
- Neo4j `GraphService` caches query results in-memory (LRU, 500-entry cap, 30-min TTL)
- Fact tables (Person, Tenure, Position, Institution, parties, elections, courts, cases, timeline, bureaucracy, Jurisdiction) are read only through `lib/data/*` readers, which apply `withSuppression()` (`lib/data/suppression.ts`, Story 8.5, P3); routes never query them with Prisma. `lib/data/__tests__/suppression.contract.test.ts` fails on an unclassified `lib/data` export or a `prisma.<factModel>` in `routes/`
- Hiding a Fact goes through `/api/admin/suppressions` (writer `lib/data/suppression-admin.ts`, screen `/admin/suppressions`, Story 8.6); Fact pages revalidate every 360 s (`FACT_REVALIDATE` in `frontend/src/lib/api/server.ts`) and the CDN holds at most 120 s (`FACT_CACHE` in `next.config.mjs`, also on the read-only Fact APIs; coverage pages are `private, no-store` while `COVERAGE_PUBLIC` is off); an expired data entry is served once more, so the worst case is 360 + 2 × 120 = 600 s and a hidden Fact clears within 10 minutes. Shared Ask answers are not covered until Story 12.7; frontend tests guard both
- Legal pages (Story 13.7): `/terms`, `/privacy`, `/takedown` are static (`components/legal/`, strings `legal.*` in `messages/en.json`), linked from `SiteFooter` in `components/shell/AppShell.tsx`; the grievance contact is `NEXT_PUBLIC_GRIEVANCE_EMAIL` only, never hard-coded
- Source data arrives only through the updater (`lib/updater/`): adapters propose, rules and the run guard decide, one applier writes in a `$transaction` with provenance. Adapters reach the network only through `httpGet` (polite fetch: 1 req/s per host, robots.txt) and emit only proposals that pass their strict `schema` (Story 8.7). Adapters run on the `source-sync` queue (`docs/etl-pipelines.md`)
- Manual import (Story 8.8): `/admin/imports` → `POST /api/admin/imports` checks the file (`lib/updater/import.ts`) and queues an `import` job on `source-sync`; never run an adapter inside the API process. Two guards on top of the close/update ratios: a document under 80% of its previous item count holds the run (`shrinkHold`), and `expansion` adapters pause while the Review Queue has `REVIEW_QUEUE_PAUSE_AT` open items
- `shared/src/data/` contains legacy static data (retained as reference, superseded by DB)
- Admin routes `/api/admin/*` (Bull Board at `/api/admin/queues` included) need ADMIN; `/api/moderation/queue` needs MODERATOR or ADMIN; `POST /api/media/ingest` and `DELETE /api/media/entity/*` need ADMIN. Enforced in the backend by `requireRole` (Story 6.2)
- Route files must not import `@/lib/etl/queue` (or modules that import it) at the top: it opens Redis at import. Import it inside the handler; it registers its own shutdown closer

## Known Gaps (see AUDIT.md for full checklist and roadmap)
- Next middleware rate limiter is in-memory (the Fastify backend's is on Redis); it covers pages only
- `/api/graph/*`, Neo4j and its sync have no page user since the Power board (redesign phase 3); retiring them is the owner's decision
- AI assistant response is not streamed — full buffer before returning (~3–8s latency for long answers)
