---
project_name: 'lok-tantra'
user_name: 'Kush'
date: '2026-06-08'
sections_completed:
  ['technology_stack', 'language_rules', 'framework_rules', 'testing_rules', 'quality_rules', 'workflow_rules', 'anti_patterns']
status: 'complete'
rule_count: 44
optimized_for_llm: true
---

# Project Context for AI Agents

_This file contains critical rules and patterns that AI agents must follow when implementing code in this project. Focus on unobvious details that agents might otherwise miss._

---

## Technology Stack & Versions

- **Layout (Epic 6, Story 6.1)**: npm workspaces `backend/` (Fastify 5 API + BullMQ worker + Prisma + ETL), `frontend/` (Next.js), `shared/` (types + static content, no runtime deps)
- **API**: Fastify 5.x + `fastify-type-provider-zod` 4.x (the zod 3 line; v5+ needs zod 4, don't upgrade) + `@fastify/rate-limit` on Redis; `buildApp()` in `backend/src/app.ts`, `server.ts` listens on `PORT` (4000) and runs on tsx (no build step)
- **Framework**: Next.js 14.2 (App Router, TypeScript, `output: "standalone"`) + React 18.3 + TypeScript 5.4 (strict mode)
- **Database**: PostgreSQL via Prisma 5.15 (`@prisma/client`) — primary data store
- **Graph DB**: Neo4j 5.20 driver — relationship layer via `GraphService` (`backend/src/lib/services/graph.service.ts`)
- **Search**: Elasticsearch 9.4 (hybrid BM25+KNN) + Voyage AI embeddings (`voyage-3`, 1024-dim, `backend/src/lib/search/rag-pipeline.ts`)
- **Queue**: Redis (ioredis 5.4) + BullMQ 5.7 — ETL jobs, worker entrypoint `backend/src/worker/index.ts`
- **Validation**: Zod 3.23 — mandatory `safeParse` on every API route (query + body)
- **State**: Zustand 4.5 (client) · **Auth**: backend `lt_session` HS256 JWT via `jose` (bcrypt + Google ID tokens via `google-auth-library`), Story 6.3
- **Styling**: Tailwind 3.4 (custom `saffron`/`navy`/`chakra` palette, `darkMode: "class"`) + Framer Motion 11.2
- **Viz libs**: Cytoscape 3.30, D3 7.9, MapLibre GL 4.5, Recharts 2.12
- **Tooling**: vitest 1.6, tsx 4.15 (scripts/worker), cheerio 1.0 (ETL scraping)

**Version/compatibility gotchas:**
- `recharts` is installed with **zero active imports** in `src/` (per `AUDIT.md`); `d3` is used by the atlas and graph pages; `maplibre-gl` and `react-map-gl` were removed in Story 13.8 (no official India outline, D32): no geographic maps
- **vitest is configured per workspace** (`backend/vitest.config.ts`, `npm test -w backend` = `vitest run`; `npm test -w frontend` = `vitest run --passWithNoTests`); tests live in `__tests__/` next to the code (e.g. `backend/src/lib/data/__tests__/tenure.test.ts`, route tests in `backend/src/routes/__tests__/`). Neo4j integration tests are skipped unless `NEO4J_TEST_URI` is set
- Path aliases — always use them for cross-feature imports, never deep relative paths:

  | Alias | backend | frontend |
  |---|---|---|
  | `@/types/*` | `shared/src/types/*` | `shared/src/types/*` |
  | `@/data/*` | `shared/src/data/*` | `shared/src/data/*` |
  | `@/lib/*` | `backend/src/lib/*` (via `@/*`) | `frontend/src/lib/*` only (Story 6.4; `npm run check:boundaries -w frontend` enforces it) |
  | `@/*` | `backend/src/*` | `frontend/src/*` |

  vitest mirrors these in `resolve.alias`; Next compiles the outside folders through `experimental.externalDir`
- **Transitional (Epic 6):** 6.2 ports the remaining Next API routes to Fastify (until then `frontend/src/middleware.ts` keeps their rate limits and role checks, and `backend/src/lib/security/route-class.ts` is a copy of its route table: change both together); 6.3 moves auth to the backend; 6.4 put pages on the API only: civic pages read `GET /api/views/<page>` through `frontend/src/lib/api/server.ts` (cached with the page's revalidate), the bridge alias and the frontend's server deps are gone, and `check:boundaries` guards it. Every `/api/*` route is on Fastify (Next rewrites to `BACKEND_URL` in development, `frontend/vercel.json` to the VM in production)
- No project-level `.eslintrc`/`.prettierrc` — relies on `eslint-config-next` defaults via `next lint`

## Critical Implementation Rules

### Language-Specific Rules (TypeScript)

- `strict: true` — no implicit `any`, full null-safety expected; `moduleResolution: "bundler"`, `module: "esnext"`, `jsx: "preserve"`
- Always import via `@/*` alias (e.g. `@/lib/db`, `@/components/...`) — never deep relative paths like `../../../lib/...`
- Named exports only for components and lib functions (e.g. `export function PartyTracker`, `export async function getAllParties`) — no default exports in components/lib
- Singleton shared clients — `import { prisma } from "@/lib/db"`; never instantiate a new `PrismaClient` per file
- Fastify routes (`backend/src/routes/*.ts`, `FastifyPluginAsyncZod`, registered under `/api` in `buildApp`): declare Zod `schema.querystring`/`body`/`params`; validation errors become 400 `{ error: "Invalid query parameters", details }` and any throw becomes 500 `{ error: "Internal server error" }` in the central `setErrorHandler`, unknown routes 404 `{ error: "Not found" }`. Test with `buildApp({ rateLimit: false })` + `app.inject` (`rateLimit: "memory"` exercises the real limiter). Fastify 4xx errors keep their status; `req.ip` trusts only loopback/private proxies (`TRUSTED_PROXIES`); repeated query keys keep the last value (custom `querystringParser`, same as the old `Object.fromEntries`). Auth: guard routes with `onRequest: requireRole("ADMIN")` (`lib/auth/guard.ts`; 401/403 envelopes, sets `req.user`) and read optional sessions with `getSessionUser(req)` (`lib/auth/session.ts`, the `lt_session` JWT from `lib/auth/token.ts`; Story 6.3). Frontend reads the user with `useAuth()` (`components/auth/AuthProvider.tsx`), never the cookie. In tests, use `testApp()` and `sessionCookie(role)` from `routes/__tests__/helpers.ts` and `vi.mock` every lib module a route touches. Never import `@/lib/etl/queue` (or modules that import it) at the top of a route file: it opens Redis at import. Import it lazily in the handler; shutdown closes it through `lib/lifecycle/closers.ts`. Routes that must keep their own "Invalid JSON" message use `lenientJson(app)` from `lib/http/lenient-json.ts`. Env: `backend/.env` loaded by `backend/src/env.ts` (import it first in entrypoints), `frontend/.env.local` for Next
- Remaining Next API route error handling (until 6.2): `try { ... } catch (error) { console.error("[API:<name>]", error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }` — never leak raw Prisma/driver errors to the client
- Server-component data fetches wrap Prisma calls with `.catch(() => [])` / `.catch(() => 0)` so one failed query doesn't blank the page (see `bureaucracy/page.tsx`)
- Source data: only through the updater (`backend/src/lib/updater/`, Epic 5). Adapters fetch and parse (no DB writes, no AI); only `apply/` writes, inside one `$transaction`, never with network calls inside it. Register an adapter in `lib/updater/adapters/index.ts`; the `source-sync` worker schedules it (`docs/etl-pipelines.md`). Rules that need DB facts get them from a per-type prepare hook (`PREPARE` in `rules/index.ts`, passed as `RuleContext.extra`), so rules stay pure. An adapter that proposes only changes sets `countItems` for the zero-items check. Held proposals whose checks can clear on their own (`overlap`, `person_pending`) are superseded and re-checked when re-parsed. An applier lists input-only `after` keys in `inputKeys` (undo ignores them)

### Framework-Specific Rules (Next.js / React)

- Pages (`src/app/**/page.tsx`) are **async server components** — fetch via `prisma`/`Promise.all` or `src/lib/data/*` typed query functions, then pass serialized props to a `"use client"` dashboard component (e.g. `BureaucracyPage` → `<BureaucracyDashboard levels={...} services={...} />`)
- Client components start with `"use client"`, declare a typed `Props` interface, and own their interactivity state (`useState`/`useMemo` for charts, filters, tabs) — see `PartyTracker.tsx`
- Every page exports `metadata: Metadata` with `title`/`description` for SEO
- API routes: `export const dynamic = "force-dynamic"` + Zod `QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))`; list endpoints use `prisma.$transaction([findMany({ select, take: limit, skip: offset }), count()])` returning `{ data, total, limit, offset }`
- `select` is always explicit and minimal — never fetch large text columns (e.g. article full text) on list views, only on detail views
- `src/middleware.ts` applies security headers (CSP, X-Frame-Options, etc.) and route-class rate limits (auth/ai/search/admin/write/api/global, each with its own limit+window) to every request — don't duplicate auth/rate-limit checks ad-hoc in route handlers
- CSP `connect-src` is an explicit allow-list (`api.anthropic.com`, `api.voyageai.com`) — calling a new external API requires updating the CSP in `middleware.ts` or the request is silently blocked
- Admin (`/admin`, `/api/admin/*`) and moderation (`/api/moderation/queue`) routes are gated by role checks in middleware
- Zustand stores live in `src/store/`, one store per concern (`useStore`, `useFilterStore`, `useLiveStore`, `learnStore`) — not a single global store

### Testing Rules

- **vitest harness exists** (Story 1.1): `npm test` runs `vitest run`; put tests in a `__tests__/` folder beside the module
- Prefer testing pure functions (e.g. `resolveActiveTenure`) and keep DB wrappers thin over them
- Mocking vs. real-service integration testing (Prisma + Neo4j + Elasticsearch + Redis) is an open project decision — don't assume either approach

### Code Quality & Style Rules

- No project-level `.eslintrc`/`.prettierrc` — relies on `eslint-config-next` defaults via `npm run lint`
- No enforced formatter; match surrounding style — the codebase favors dense, aligned object literals and compact ternaries over verbose multi-line formatting (see `classifyRoute` in `middleware.ts`, `select` blocks in `parties/route.ts`)
- Feature-based organization mirrors routes: `src/components/<feature>/` ↔ `src/app/<feature>/page.tsx` (e.g. `components/elections/` ↔ `app/elections/`)
- Domain data-access lives in `src/lib/data/<domain>.ts` as named async exports (`getAllParties`, `getPartyByAbbreviation`); cross-entity/graph logic goes through `src/lib/services/` (`GraphService`, `DiscoveryService`) — never directly in routes/components
- Naming: components are PascalCase matching filename (`PartyTracker.tsx` → `export function PartyTracker`); data/lib functions are camelCase verbs (`getAllParties`, `resolvePoliticianId`); updater adapters are kebab-case ids (`wikidata-offices`) in `lib/updater/adapters/<id>.ts`
- Section-banner comments (`// ── Title ─...─`) delimit logical blocks in larger files (`middleware.ts`, `worker/index.ts`) — match this style there, but don't add explanatory comments for self-evident code elsewhere

### Development Workflow Rules

- All work happens directly on `main` (no feature-branch history, single contributor so far) — commits land as broad, multi-area changes
- Commit messages follow **conventional-commit style** (`feat: ...`) — match this prefix convention; e.g. "feat: implement core backend API routes and administrative dashboard for data management and graph visualization"
- No PR workflow evident yet (only `origin/main` exists)
- Deploys as `output: "standalone"` (self-contained Node server, matches `infra/k8s/` manifests)
- `next.config.mjs` defines explicit per-route-class Cache-Control tiers (immutable hashed assets, ISR-friendly short caches for civic pages, `private, no-store` for auth/AI/admin/representatives-discover) — new routes must be added to the matching cache tier, not left to defaults

### Critical Don't-Miss Rules

**Anti-patterns to avoid:**
- Skipping try-catch, Zod validation, or pagination on a new API route — mandatory per `CLAUDE.md` (audited 2026-06-05); list endpoints need `limit` (max 100) + `offset`
- Fetching large text columns (e.g. article full text) on list endpoints — `select` only what's needed; full text belongs on detail routes
- Unbounded variable-length Cypher paths (`[*]` with no hop cap) — forbidden; `GraphService.getShortestPath()` defaults to 6 hops, hard ceiling 10
- Instantiating new Prisma/Neo4j/Redis clients per request — always use the singletons (`@/lib/db`, `getNeo4jDriver()`)
- Writing source data outside the updater applier, or multi-row writes without `prisma.$transaction()`

**Security rules:**
- Never expose raw Prisma/driver error messages to clients — always generic `{ error: "Internal server error" }` + 500
- New external API calls need a `connect-src` entry in the CSP (`src/middleware.ts`) or the browser silently blocks them
- Admin (`ADMIN`) and moderation (`MODERATOR`/`ADMIN`) routes are gated centrally in middleware — don't add ad-hoc role checks in handlers that could drift out of sync

**Performance gotchas (known gaps — don't build new features that assume these are solved):**
- In-memory rate limiter and in-memory Neo4j query cache won't survive horizontal scaling — must migrate to Redis eventually
- Public civic pages (`/constitution`, `/elections`, etc.) have no `revalidate` — every request hits the DB directly; new pages in this family inherit that cost unless ISR is added
- `/api/assistant` buffers the full Claude response before returning (~3-8s latency) — not streamed; don't assume streaming is available there
- Neo4j query cache (LRU, 500 entries/30-min TTL) has no automatic invalidation on graph writes — don't bypass with `skipCache` without good reason, and be aware stale reads are possible after writes

---

## Usage Guidelines

**For AI Agents:**
- Read this file before implementing any code in LokTantra
- Follow ALL rules exactly as documented — they reflect audited, established conventions, not suggestions
- When in doubt, prefer the more restrictive option (e.g. tighter `select`, lower rate limits, stricter validation)
- Update this file when new patterns emerge or a "known gap" gets fixed

**For Humans:**
- Keep this file lean and focused on agent needs — don't duplicate what's already in `CLAUDE.md` or `AUDIT.md`, link to them instead
- Update when the technology stack changes (especially if `recharts`/`maplibre-gl`/`d3`/`react-map-gl` get wired up or removed, or a test harness gets scaffolded)
- Review against `AUDIT.md`'s "Known Gaps" each time one is closed — several rules here exist specifically because a gap is still open

Last Updated: 2026-12-14 (Story 6.1 workspace split)
