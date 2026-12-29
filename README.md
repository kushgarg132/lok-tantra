# LokTantra (लोकतंत्र)

> The operating system for understanding Indian democracy.

LokTantra is an interactive, open-source civic intelligence platform that makes Indian governance accessible, understandable, and strictly neutral. It combines comprehensive constitutional and electoral datasets, an AI-driven knowledge assistant, and a governance knowledge graph to help citizens explore the world's largest democracy.

## Features

- **Power Hierarchy Explorer** — Interactive traversal of the Indian governance structure, from the President to the Panchayat level, backed by Neo4j graph traversal.
- **Constitutional Browser** — Article-by-article explorer with amendment history, landmark case law, and AI explanations.
- **Election Intelligence** — Historical election data, party seat trends, state-wise results, and turnout analytics.
- **Governance Knowledge Graph** — Neo4j-backed map of who appoints whom, checks and balances, and constitutional authority chains.
- **Neutral AI Assistant** — RAG-powered chatbot grounded in constitutional text and official sources; neutrality-checked before every response.
- **Find Your Representative** — Discover your MP/MLA by name, constituency, state, or party.
- **Learning Paths** — Structured civic literacy tracks from beginner to UPSC-level depth.
- **Live Governance Feed** — Real-time civic event stream (parliament sessions, election results, judicial updates).
- **Citizen Action Guides** — Step-by-step RTI, PIL, and grievance escalation workflows.
- **Admin Observability** — Scraper health dashboard, Redis log streaming, BullMQ queue monitor, and alert system.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 14 (App Router, Server Components) |
| Language | TypeScript |
| Database | PostgreSQL + Prisma ORM |
| Graph | Neo4j (governance relationship traversal) |
| Search | Elasticsearch 9 + Fuse.js (client-side fallback) |
| Embeddings | Voyage AI (`voyage-3`, 1024-dim) |
| AI Generation | OmniRoute gateway (Ask, RAG assistant) |
| Queue / ETL | BullMQ + Redis |
| Auth | Backend-issued JWT cookie `lt_session` (bcrypt email/password + Google Identity Services) |
| Storage | Local filesystem / Cloudflare R2 / AWS S3 |
| Styling | Tailwind CSS + Framer Motion |
| Visualization | Cytoscape.js, D3.js, MapLibre GL |
| State | Zustand |
| Validation | Zod |
| Caching | Redis (rate limiting, observability logs, queue) |

## Getting Started

### Prerequisites

- Node.js ≥ 18.x
- Docker and Docker Compose (for local infrastructure)
- `OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL` (AI answers; without them Ask uses templates)
- `AUTH_JWT_SECRET` — generate with `openssl rand -base64 48`; the same value in `backend/.env` and `frontend/.env.local`

### Installation

```bash
# 1. Clone
git clone https://github.com/loktantra/democracy.git
cd democracy

# 2. Install dependencies (all three workspaces)
npm install

# 3. Configure environment: one file per app, because each runs from its own folder
cp backend/.env.example backend/.env           # API, worker, scripts, Prisma CLI
cp frontend/.env.example frontend/.env.local   # Next.js
# Set DATABASE_URL, NEO4J_PASSWORD (backend) and AUTH_JWT_SECRET (both) at minimum.

# 4. Start infrastructure (PostgreSQL, Redis, Neo4j; Elasticsearch with --profile search)
docker compose up -d postgres redis neo4j

# 5. Apply the Prisma migrations and seed data
npm run db:migrate -w backend
npm run db:seed -w backend

# 6. Start the API (port 4000) and the web app (port 3000) in two terminals
npm run dev -w backend
npm run dev -w frontend
```

Visit `http://localhost:3000`. The frontend proxies the API routes that have moved to Fastify (`/api/graph/*`) to `BACKEND_URL` (default `http://localhost:4000`).

### Running the ETL Worker

The ETL worker processes scraping jobs from BullMQ. Run it in a separate terminal:

```bash
npm run worker -w backend
```

### Available Commands

| Command | Description |
|---------|-------------|
| `npm run dev -w frontend` | Next.js development server (HMR) on port 3000 |
| `npm run build -w frontend` | Frontend production build |
| `npm run dev -w backend` | Fastify API with watch mode on port 4000 |
| `npm run start -w backend` | Fastify API without watch mode |
| `npm test -w backend` | Backend tests (Neo4j integration tests run only when `NEO4J_TEST_URI` is set) |
| `npm test -w frontend` | Frontend tests |
| `npm run worker -w backend` | BullMQ ETL worker process |
| `npm run db:generate -w backend` | Generate Prisma client after schema changes |
| `npm run db:migrate -w backend` | Apply migrations to the local DB; `-- --create-only --name <name>` writes a new one from `schema.prisma` |
| `npm run db:migrate:deploy -w backend` | Apply pending migrations (deploy, CI) |
| `npm run db:push -w backend` | Prototype only, never against a shared DB: pushes the schema without a migration |
| `npm run db:seed -w backend` | Seed database with initial civic data |
| `npm run db:studio -w backend` | Open Prisma Studio |

Docker images build from the repo root: `docker build -f backend/Dockerfile .` (API) and `docker build -f backend/Dockerfile.worker .` (worker). The root `Dockerfile`, `infra/k8s` and `infra/terraform` are legacy and not used by the VM deploy.

## Project Structure

npm workspaces: `backend`, `frontend`, `shared`.

```
backend/                # Fastify 5 API, Prisma, BullMQ worker, ETL, Neo4j
  src/
    app.ts              # buildApp(): Zod type provider, error envelope, Redis rate limit
    server.ts           # listen + graceful shutdown
    routes/             # Fastify route plugins (health, graph)
    lib/                # data, etl, neo4j, observability, rag, search, security, services, auth, audit
    worker/             # BullMQ worker entrypoint and scheduler
  prisma/               # schema.prisma and seeds
  scripts/              # ES ingest, Neo4j seed
frontend/               # Next.js 14 App Router app
  src/
    app/                # pages and the Next API routes not yet moved (Story 6.2)
    components/         # React components by domain
    store/              # Zustand stores
    lib/utils.ts        # UI helpers
    middleware.ts       # CSP, security headers, rate limits for the remaining Next routes
shared/                 # types and static civic content used by both apps
  src/types/
  src/data/
infra/                  # LEGACY: k8s, terraform, scripts (not used by the VM deploy)
```

## Data Sources

| Domain | Source |
|--------|--------|
| Election results | Election Commission of India (eci.gov.in) |
| MP/MLA profiles | ADR (myneta.info), PRS Legislative Research |
| Legislation / Bills | PRS India (prsindia.org) |
| Acts and Rules | India Code (indiacode.nic.in) |
| Parliamentary sessions | Sansad.in |
| Supreme Court cases | Supreme Court of India (sci.gov.in) |
| Constitutional text | India Code + Constitution of India |

## Documentation

| Document | Description |
|----------|-------------|
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture and design patterns |
| [AUDIT.md](AUDIT.md) | Platform audit, optimization report, production readiness checklist |
| [docs/api-reference.md](docs/api-reference.md) | REST API endpoints, parameters, and response shapes |
| [docs/database-schema.md](docs/database-schema.md) | PostgreSQL schema, indexes, and cascade rules |
| [docs/graph-ontology.md](docs/graph-ontology.md) | Neo4j node labels, edge types, and Cypher patterns |
| [docs/etl-pipelines.md](docs/etl-pipelines.md) | ETL architecture, ingestors, and data quality gates |
| [docs/ai-rag-system.md](docs/ai-rag-system.md) | AI assistant, RAG pipeline, and neutrality guardrails |
| [docs/deployment.md](docs/deployment.md) | Docker Compose, Kubernetes, Terraform, CI/CD |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribution guidelines and coding standards |

## Principles

1. **Source Verifiability** — Every factual claim cites an official constitutional article or government source.
2. **Absolute Neutrality** — The platform presents facts, processes, and structures without political opinion or bias.
3. **Accessibility First** — Complex legal language simplified visually and textually; mobile-first design.
4. **Dark Mode** — Full dark mode support via Tailwind `class` strategy.

## License

Copyright © 2026 LokTantra Contributors. All rights reserved.
