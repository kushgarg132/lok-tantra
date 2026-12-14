# LokTantra — Indian Democracy Platform

## Project Overview
LokTantra is an interactive civic intelligence platform for understanding Indian democracy, governance, constitutional systems, political power structures, elections, judiciary, bureaucracy, and citizen participation.

## Tech Stack
- **Workspaces**: npm workspaces `backend/` (Fastify 5 API + worker), `frontend/` (Next.js), `shared/` (types + static content)
- **Frontend**: Next.js 14 (App Router, TypeScript)
- **API**: Fastify 5 + `fastify-type-provider-zod` 4 (zod 3), `@fastify/rate-limit` on Redis (`backend/src/app.ts`)
- **Styling**: Tailwind CSS with custom design system (saffron/navy/chakra theme) + Framer Motion
- **State**: Zustand
- **Visualization**: D3.js, Cytoscape.js, MapLibre GL (constituency maps — planned), Recharts (planned)
- **Database**: PostgreSQL + Prisma ORM (schema in `backend/prisma/schema.prisma`)
- **Graph DB**: Neo4j (driver in `backend/src/lib/neo4j/`, service in `backend/src/lib/services/graph.service.ts`)
- **Search**: Fuse.js (client-side knowledge retrieval), Elasticsearch 9 (full-text + hybrid BM25+KNN)
- **Embeddings**: Voyage AI (`voyage-3`, 1024-dim) via `backend/src/lib/search/rag-pipeline.ts`
- **AI**: Anthropic Claude API (`backend/src/lib/rag/generator.ts`, route at `backend/src/routes/assistant.ts`)
- **Queue / ETL**: BullMQ + Redis (`backend/src/worker/`, `backend/src/lib/etl/`)
- **Auth**: NextAuth.js v4 — Google OAuth + bcrypt email/password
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
  src/worker/       # BullMQ worker entrypoint + cron scheduler
  prisma/           # Prisma schema and seeds
  scripts/          # ES ingest, Neo4j seed
  Dockerfile, Dockerfile.worker   # build from the repo root: docker build -f backend/Dockerfile .
shared/             # cross-app types (src/types) and static civic content (src/data); no runtime deps
frontend/
  src/
    app/              # Next.js App Router pages
    api/auth/         # NextAuth + register: the only Next API routes left (Story 6.3 moves them)
    admin/            # Admin dashboard (moderation, observability)
    power-structure/  # Governance hierarchy explorer
    constitution/     # Interactive constitution browser
    representatives/  # Find-your-representative
    elections/        # Election analytics dashboard
    simulator/        # Governance process simulator
    citizen-action/   # RTI, PIL, grievance guides
    learn/            # Learning paths (beginner to UPSC)
    judiciary/        # Court system and landmark cases
    parties/          # Political party profiles
    bureaucracy/      # Administrative hierarchy
    timeline/         # Political history timeline
    auth/             # NextAuth sign-in page
  components/       # React components by feature
    admin/          # Observability dashboard, moderation queue, log stream, audit log
    assistant/      # GovernanceAssistant chatbot UI
    elections/      # Election dashboard, LokSabhaMap, CoalitionPanel
    graph/          # PoliticalRelationshipMap (Cytoscape.js)
    home/           # Landing page components
    layout/         # Header, Footer, MobileSidebar
    live/           # LiveDashboard, NotificationToast
    media/          # MediaImage, PartyLogo, EntityAvatar
    power-structure/  # Power hierarchy explorer
    constitution/     # Constitution explorer
    representatives/  # Representative discovery
    search/           # GovernanceSearch
    simulator/        # Governance simulator
    providers/        # ThemeProvider
  lib/utils.ts      # UI helper (clsx/tailwind-merge), the only frontend lib file
backend/src/lib/
    auth/           # NextAuth options, permissions, role multipliers
    audit/          # Audit event service
    data/           # Typed Prisma query functions (data access layer)
    etl/            # BullMQ ingestors (adr, eci, prs, india-code) + normalization engine
    moderation/     # Auto-check AI response neutrality
    neo4j/          # Neo4j driver singleton
    observability/  # Scraper health, data freshness, alert engine, metrics, recovery
    rag/            # Knowledge retrieval (Fuse.js) + Claude generation
    search/         # Elasticsearch client, RAG pipeline (Voyage AI embeddings)
    security/       # Redis rate limiter, request sanitizer
    services/       # GraphService (Neo4j), DiscoveryService, ModerationService
frontend/src/store/  # Zustand stores (useStore, useFilterStore, useLiveStore, learnStore)
infra/              # LEGACY (not used by the VM deploy), as is the root Dockerfile
  k8s/              # Kubernetes manifests (app, worker, ingress, HPA, PDB, monitoring, backup)
  terraform/        # Infrastructure as code (GCP/AWS)
  scripts/          # Operational scripts (backup, restore, rollback, health-check)
```

## Key Design Principles
- **Politically neutral** — no party advocacy, constitutional grounding only
- **Source-verifiable** — every fact cites a constitutional article or official source
- **Mobile-first** — responsive design, works on all devices
- **Dark mode** — full dark mode support via `class` strategy
- **Beginner-friendly** — reduce jargon, explain visually first

## API Route Requirements (mandatory after audit 2026-06-05)
New API routes go in the Fastify backend (`backend/src/routes/`). Every handler MUST have:
1. **Error envelope** — `setErrorHandler` in `backend/src/app.ts` turns any throw into `{ error: "Internal server error" }` with HTTP 500 (logged, never exposing raw Prisma/driver errors). Don't swallow errors with ad-hoc try-catch that leaks messages.
2. **Zod schema** — declare `schema: { querystring, body, params }` with Zod through `FastifyPluginAsyncZod`; invalid input becomes 400 `{ error: "Invalid query parameters", details }`.
3. **Pagination** — `limit` (max 100) and `offset` params on any list endpoint that could grow unboundedly
4. **Selective `select`** — list queries must avoid fetching large text columns (e.g., article full text) unless specifically requested
5. **Tests** — through `buildApp({ rateLimit: false })` and `app.inject` (see `backend/src/routes/__tests__/graph.test.ts`); `rateLimit: "memory"` runs the real limiter on a local store (see `app.test.ts`).
6. **Client IP** — `req.ip` trusts only loopback/private proxy hops (`TRUSTED_PROXIES` in `app.ts`); never read `X-Forwarded-For` yourself.

The remaining Next API routes (`frontend/src/app/api/`) keep the old contract (try-catch + `safeParse` + `NextResponse.json`) until Story 6.2 ports them.

## Graph Query Safety
- All variable-length Cypher paths must have a maximum hop count — never use unbounded `[*]`
- `GraphService.getShortestPath()` defaults to 6 hops, hard ceiling 10
- In-memory query cache is LRU-capped at 500 entries with 30-minute TTL

## Commands
Run from the repo root.
- `npm run dev -w frontend` — Next.js dev server (port 3000)
- `npm run dev -w backend` — Fastify API in watch mode (port 4000); `npm run start -w backend` without watch
- `npm test -w backend` — backend tests (Neo4j integration tests need `NEO4J_TEST_URI`); `npm test -w frontend`
- `npm run typecheck -w backend` / `-w frontend` — `tsc --noEmit`
- `npm run build -w frontend` — production build (runs `prisma generate` first, transitional)
- `npm run worker -w backend` — BullMQ ETL worker
- `npm run db:generate -w backend`, `db:push`, `db:seed`, `db:studio` — Prisma

- Env files are per workspace (each app runs from its own folder): `backend/.env` (API, worker, scripts, Prisma CLI; loaded by `backend/src/env.ts`, imported first) and `frontend/.env.local` (Next). Templates: `backend/.env.example`, `frontend/.env.example`.

## Transitional (Epic 6)
- Frontend `tsconfig.json` maps `@/lib/*` to `./src/lib/*` then `../backend/src/lib/*`, so pages, components and the Next API routes that still import backend code keep compiling. Story 6.4 removes it and adds `check:boundaries`. Both apps map `@/types/*` and `@/data/*` to `shared/src/`.
- Every `/api/*` route is served by the backend except `/api/auth/*` (NextAuth, register), which stays in Next until Story 6.3. `next.config.mjs` rewrites `/api/<anything but auth>` to `BACKEND_URL`.
- Auth bridge until 6.3: the backend reads the NextAuth JWT cookie (`backend/src/lib/auth/session.ts`, needs the same `NEXTAUTH_SECRET` in `backend/.env`) and enforces roles with `requireRole(...)` (`lib/auth/guard.ts`): 401 without a session, 403 for a lower role. 6.3 swaps only the token format.
- `frontend/src/middleware.ts` now does the security headers/CSP, the `/admin` page gate, and in-memory rate limits for pages and `/api/auth/*` only. The backend owns every other API rate limit (`backend/src/lib/security/route-class.ts`).
- The frontend still depends on `@prisma/client`, `next-auth` and other server packages until 6.4.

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
- Server components query DB via `src/lib/data/` (backend, through the bridge alias until 6.4) typed query functions; pages pass serialized props to client components
- API routes use the service layer (`src/lib/services/`) for graph and cross-entity logic
- Neo4j `GraphService` caches query results in-memory (LRU, 500-entry cap, 30-min TTL)
- ETL ingestors in `src/lib/etl/ingestors/` write to PostgreSQL; future: sync to Neo4j via Redis events
- `shared/src/data/` contains legacy static data (retained as reference, superseded by DB)
- Admin routes `/api/admin/*` (Bull Board at `/api/admin/queues` included) need ADMIN; `/api/moderation/queue` needs MODERATOR or ADMIN; `POST /api/media/ingest` and `DELETE /api/media/entity/*` need ADMIN. Enforced in the backend by `requireRole` (Story 6.2)
- Route files must not import `@/lib/etl/queue` (or modules that import it) at the top: it opens Redis at import. Import it inside the handler; it registers its own shutdown closer

## Known Gaps (see AUDIT.md for full checklist and roadmap)
- Next middleware rate limiter is in-memory (the Fastify backend's is on Redis); it goes away with the last Next API route in Story 6.2
- ETL ingestors lack `prisma.$transaction()` wrapping — partial-ingest risk on job failure
- BullMQ has no dead-letter queue handler or alerting on exhausted retries
- `recharts`, `maplibre-gl`, `d3` have zero active imports — remove when features confirmed dropped
- Public civic pages (`/constitution`, `/elections`, etc.) have no `revalidate` — every request hits DB
- AI assistant response is not streamed — full buffer before returning (~3–8s latency for long answers)
