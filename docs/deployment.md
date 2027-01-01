# Deployment Guide

LokTantra runs locally via Docker Compose for development, and on Kubernetes in production for high availability. Infrastructure is defined as code using Terraform (`infra/terraform/`) and Kubernetes manifests (`infra/k8s/`).

---

## 1. Local Development

### Prerequisites
- Docker and Docker Compose
- Node.js ≥ 18
- `openssl` (for generating `AUTH_JWT_SECRET`)

### Quick Start

```bash
# 1. Clone and install
git clone https://github.com/loktantra/democracy.git
cd democracy
npm install

# 2. Configure environment
cp backend/.env.example backend/.env && cp frontend/.env.example frontend/.env.local
# Minimum required: DATABASE_URL, AUTH_JWT_SECRET (same value in both files)
# Generate AUTH_JWT_SECRET: openssl rand -base64 48

# 3. Start infrastructure services
docker-compose up -d

# 4. Initialize and seed database
npm run db:migrate -w backend
npm run db:seed -w backend
npm run db:seed:jurisdictions -w backend && npm run db:seed:offices -w backend && npm run db:seed:assembly-seats -w backend && npm run db:seed:council-seats -w backend   # seats (8.3, 10.2, 10.12), Office catalogue (9.1)

# 5. Start Next.js dev server
npm run dev
# → http://localhost:3000

# 6. (Optional) Start ETL worker
npm run worker
```

### Local Services (Docker Compose)

| Service | Port | Purpose |
|---------|------|---------|
| PostgreSQL | 5432 | Primary database |
| Neo4j | 7474 (HTTP), 7687 (Bolt) | Graph database |
| Redis | 6379 | Rate limiting, BullMQ, log streaming |
| Elasticsearch | 9200 | Full-text and semantic search |
| Bull Board | 3001 | BullMQ admin UI (via `/api/admin/queues`) |

---

## 2. Environment Variables

All environment variables are documented in `backend/.env.example` and `frontend/.env.example`. The minimum set required to run the platform:

### Required
| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string: `postgresql://user:pass@host:5432/loktantra` |
| `AUTH_JWT_SECRET` | Signs the `lt_session` cookie (HS256, 32+ bytes), in `backend/.env` and, the same value, in `frontend/.env.local`. Generate: `openssl rand -base64 48` |
| `GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional: Google sign-in (backend verifies ID tokens; the frontend shows the button). Same OAuth web client id in both |
| `OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL` | OmniRoute gateway for Ask, the assistant and updater summaries; any unset = AI off |

### Optional (AI / Search)
| Variable | Description |
|----------|-------------|
| `VOYAGE_API_KEY` | Voyage AI embeddings key for semantic search (fall back to BM25-only if absent) |
| `ELASTICSEARCH_URL` | Elasticsearch node URL (fall back to Fuse.js if absent) |
| `ELASTICSEARCH_API_KEY` | For Elastic Cloud or protected clusters |
| `SEARCH_INDEX_SECRET` | Protects the `POST /api/search/index` endpoint in production |

### Optional (Graph)
| Variable | Description |
|----------|-------------|
| `NEO4J_URI` | Neo4j Bolt URI (default: `bolt://localhost:7687`) |
| `NEO4J_USER` | Neo4j username |
| `NEO4J_PASSWORD` | Neo4j password — **change the default in production** |

### Optional (Infrastructure)
| Variable | Description |
|----------|-------------|
| `REDIS_URL` | Redis connection URL (default: `redis://localhost:6379`) |
| `LOG_LEVEL` | Log verbosity: `debug`, `info`, `warn`, `error` (default: `info`) |
| `NEXT_PUBLIC_MAPLIBRE_STYLE` | MapLibre GL style URL for constituency maps |

### Optional (Storage)
| Variable | Description |
|----------|-------------|
| `STORAGE_PROVIDER` | `local` (default), `r2` (Cloudflare R2), or `s3` (AWS S3) |
| `STORAGE_BUCKET` | Bucket name (default: `loktantra-media`) |
| `STORAGE_ENDPOINT` | R2 or S3 endpoint URL |
| `STORAGE_ACCESS_KEY` | Storage access key ID |
| `STORAGE_SECRET_KEY` | Storage secret key |
| `STORAGE_CDN_DOMAIN` | CDN domain for public media URLs |

---

## 3. VM deploy (Oracle VM, `docker-compose.vm.yml`)

Production runs on the Oracle VM from the deploy clone `/home/ubuntu/deploys/lok-tantra`: `backend` (API on host `127.0.0.1:8087`), `worker`, `redis`, `neo4j`; Postgres is the host's `shared-postgres` (database `loktantra`). Section 3b (Kubernetes) is legacy.

Schema changes are Prisma migrations in `backend/prisma/migrations/` (baseline `0_init`, 2026-12-16). Create one with `npm run db:migrate -w backend -- --create-only --name <name>` against a local database, review the SQL, commit it. Never run `prisma db push`, `migrate dev` or `migrate reset` against the VM database.

Deploy, in this order:

```bash
cd /home/ubuntu/deploys/lok-tantra
git pull --ff-only
# Required when the new commits add a migration that drops or rewrites data:
backend/scripts/backup-db.sh pre-<story>        # verified pg_dump into ~/backups/loktantra/
export GIT_SHA=$(git rev-parse HEAD)
docker compose -f docker-compose.vm.yml build backend worker
docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma migrate deploy
docker compose -f docker-compose.vm.yml up -d backend worker
curl -s https://loktantra.161.118.167.148.nip.io/api/health   # shows the new SHA
```

### Order for a release that changes a page and its API or data

Vercel builds as soon as `main` moves, so the backend and its data go first. Otherwise the new page asks an API that is not there yet.

1. In the deploy clone, pull the branch from the working copy: `git pull --ff-only <worktree path> <branch>`.
2. Build and deploy `backend` and `worker` as above, with `migrate deploy`.
3. `backend/scripts/backup-db.sh pre-<name>`, then run the changed seeds (for the Constitution pages: `prisma/seed-constitution.ts`, after `backup-db.sh pre-constitution`).
4. Check the new API routes with `curl`.
5. Only now push to `main`, and check the pages once Vercel is done.

### What the CDN keeps

The public hub pages (`/constitution`, `/elections`, `/judiciary`, `/coverage`, `/representatives`, `/bureaucracy`, `/learn`) are dynamic, so Next answers `private, no-store` and that beats a `Cache-Control` set in `next.config.mjs`. A `Vercel-CDN-Cache-Control` header set there does reach the CDN: checked on production on 2026-12-29, the second request answers `x-vercel-cache: HIT`. Browsers still see `private, no-store`. `/me`, `/p`, `/o`, `/place`, `/groups`, `/admin` and `/report` never get this header (`cache-headers.test.ts`). Do not add a page that differs by visitor.

- After a data fix, a page can show the old value for up to 10 minutes (data cache, then CDN).
- If the backend is down, a hub page renders its empty state and the CDN can keep that for up to 2 minutes.
- Vercel previews of a branch do not build today: `API_BASE_URL` is set for Production only.

Seeds are one-off, not part of every deploy. All upsert and are safe to re-run (`seed.ts` only adds Articles and amendments; their official text and notes come from `seed-constitution.ts`, which `db:seed:all` runs last). When a story changes seed data, run it after `migrate deploy`, for example (Story 9.1):

```bash
docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-constitution.ts   # Articles cited by power statements
docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-offices.ts        # Office catalogue + its Institutions
docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-local-bodies.ts  # towns and the Office of their head
```

Story 9.2 maps two more Offices to Wikidata, queues a feed run, and loads hand entries. `scripts/source-job.ts` runs the same checks, job and audit row as `/admin/imports`; use it when no admin is signed in:

```bash
C="docker compose -f docker-compose.vm.yml run --rm --no-deps"
$C backend npx tsx prisma/seed-external-ids.ts                       # LoO Lok Sabha / Rajya Sabha QIDs
$C backend npx tsx scripts/source-job.ts run wikidata-offices        # now, not at the next :15 every 6 h
$C -v $PWD/entry.json:/tmp/entry.json:ro backend npx tsx scripts/source-job.ts import hand-entry /tmp/entry.json <document url>
```

Story 9.3 uses the same three steps: `seed-external-ids` (67 CM, Governor, LG and Administrator QIDs, and 24 seeded people), then a feed run, then the hand entries for the holders Wikidata lacks. Re-run `seed-offices` first on a fresh DB, or `seed-external-ids` stops at the first missing State Office.

The feed skips a doc whose content hash is unchanged, so a held tenure on that doc is not re-checked after only the `PERSON_QIDS` mapping changed. To force that one doc to be re-parsed on the next run, delete its `SourceSnapshot` row (`source = 'wikidata-offices'`, `key = <office QID>`). The row is only a cache.

A run makes about 80 SPARQL calls. The Wikidata Query Service may answer 429 or time out after heavy use. The job retries 3 times (it honours Retry-After), and the run every 6 h catches up on its own.

Do not re-run `scripts/seed-neo4j.ts` after `seed-offices` until it filters to Tier A Offices (D16). Without the filter it would put ~330 Offices that have no holder into the graph.

The `imports` volume (`/data/imports`, `IMPORT_DIR`) is shared by `backend` and `worker`: the API leaves manual import files there and the worker deletes each after its run, and at start sweeps files older than 7 days whose job never ran. It holds nothing worth a backup. Nginx must allow the 20 MB upload: `client_max_body_size 21m` for `/api/admin/imports` in `/etc/nginx/sites-available/loktantra.conf`.

Run `migrate deploy` and `up -d` back to back: between them the old backend runs against the new schema. The migration is a separate step, not part of the container start, so a failed migration never leaves a half-started backend. Check the state any time with `... run --rm --no-deps backend npx prisma migrate status`.

### Colours, fonts and corners (the theme)

`frontend/theme/loktantra.ts` is the one place for them: Refract (light) and Dusk (dark), on Astryx. To change a colour, edit that file, not the pages, then:

```bash
npm run theme:build -w frontend   # writes theme/loktantra.css and .js; commit them with the .ts
npm test -w frontend              # fails if the files are out of step or text drops under 4.5:1 on glass
```

Glass, scene and per-theme font values that the theme file cannot hold are the `--glass`, `--clear`, `--scene-veil` and `--lt-*` lines in `src/app/globals.css`.

`npm run lhci -w frontend` checks five pages. Build with `API_BASE_URL` and `BACKEND_URL` on a backend that has real data first: with an empty database the Power graph fails to load, its script is never fetched, and the check passes without testing anything.

### Off-VM backup and restore drill (Story 13.9, D38)

`backend/scripts/backup-offsite.sh` runs nightly from the deploy clone. It takes the `backup-db.sh` pg_dump of `loktantra` and a Neo4j `neo4j-admin database dump`. For the Neo4j dump it stops the `neo4j` service only (about a minute; graph calls fail, everything else serves) and starts it again, also on failure. It encrypts both files with `gpg --symmetric --cipher-algo AES256` and deletes the plaintext. Then it uploads them to OCI Object Storage at `<remote>:<bucket>/loktantra/<UTC stamp>/` with `rclone` and deletes remote files older than 14 days (only after that night's upload succeeded). It never runs `docker compose up`.

Env (all required, none printed): `OFFSITE_RCLONE_REMOTE` (rclone remote name), `OFFSITE_BUCKET`, `OFFSITE_PASSPHRASE_FILE` (path of the gpg passphrase file). Optional: `OFFSITE_KEEP_DAYS` (14), `NEO4J_DATABASE` (`neo4j`), `OFFSITE_WORK_DIR` (`~/backups/loktantra`, temp files only). `--dry-run` checks env and tools and prints the plan without touching Docker or the cloud.

One-time setup (owner, on the VM):

1. OCI console: create a private bucket (Standard tier, free 20 GB), for example `loktantra-backups`. Create a Customer Secret Key for a user that may write only to that bucket (policy `Allow group <g> to manage objects in compartment <c> where target.bucket.name='loktantra-backups'`). Note the namespace and region.
2. rclone remote using the S3-compatible endpoint (`chmod 600 ~/.config/rclone/rclone.conf`):
   ```bash
   rclone config create oci-backup s3 provider Other \
     access_key_id <key id> secret_access_key <secret> \
     endpoint https://<namespace>.compat.objectstorage.<region>.oraclecloud.com \
     region <region> acl private no_check_bucket true
   rclone lsd oci-backup:loktantra-backups   # must answer without error
   ```
3. Passphrase, kept OFF the VM as well (password manager): without it the backups cannot be read.
   ```bash
   mkdir -p ~/.config/loktantra && chmod 700 ~/.config/loktantra
   openssl rand -base64 48 > ~/.config/loktantra/offsite.pass && chmod 600 ~/.config/loktantra/offsite.pass
   cat > ~/.config/loktantra/offsite.env <<'EOF'
   OFFSITE_RCLONE_REMOTE=oci-backup
   OFFSITE_BUCKET=loktantra-backups
   OFFSITE_PASSPHRASE_FILE=/home/ubuntu/.config/loktantra/offsite.pass
   EOF
   chmod 600 ~/.config/loktantra/offsite.env
   ```
4. First run by hand, then the nightly line. The host's `~/scripts/host-nightly.sh` is outside this repo; keep the off-site run separate so its failure shows on its own. Add with `crontab -e` (01:30 UTC, before the 04:15+ feed runs):
   ```cron
   30 1 * * * set -a; . /home/ubuntu/.config/loktantra/offsite.env; set +a; /home/ubuntu/deploys/lok-tantra/backend/scripts/backup-offsite.sh >> /home/ubuntu/backups/loktantra/offsite.log 2>&1
   ```
   Test it first: `set -a; . ~/.config/loktantra/offsite.env; set +a; backend/scripts/backup-offsite.sh --dry-run && backend/scripts/backup-offsite.sh`.

**Restore drill (quarterly: January, April, July, October; and once after setup).** `backend/scripts/restore-offsite.sh` downloads one night, decrypts both files, and `pg_restore`s the Postgres dump into a NEW scratch database on `shared-postgres`. It refuses `loktantra`, `postgres`, a template, or a name that exists. It checks that the Neo4j dump decrypts to a non-empty file but does not load it.

```bash
cd /home/ubuntu/deploys/lok-tantra
set -a; . ~/.config/loktantra/offsite.env; set +a
backend/scripts/restore-offsite.sh --list                              # pick the newest stamp
backend/scripts/restore-offsite.sh <stamp> loktantra_drill_$(date -u +%Y%m%d)
# Compare the printed counts with the live DB:
docker exec shared-postgres psql -X -U <LOKTANTRA_USER> -d loktantra -c 'SELECT count(*) FROM "Person"'
docker exec shared-postgres dropdb -U <POSTGRES_ROOT_USER> loktantra_drill_<date>
```

Record each drill below (date, stamp restored, counts restored vs live, time taken, problems):

| Date | Stamp | Person / Tenure / migrations (restored vs live) | Notes |
|---|---|---|---|
| _not yet: waiting for OCI credentials_ | | | |

A real disaster restore follows the same steps into a new database, then points `DATABASE_URL` at it, or renames it to `loktantra` once the old one is dropped. Load the Neo4j dump with `neo4j-admin database load --from-path=<dir> neo4j --overwrite-destination` while `neo4j` is stopped, or re-run `scripts/seed-neo4j.ts` (Neo4j is a projection of Postgres, D16).

### Legal notices and takedown (Story 13.7)

`/terms`, `/privacy` and `/takedown` are static frontend pages linked from every page footer. The grievance contact is `NEXT_PUBLIC_GRIEVANCE_EMAIL` in the Vercel project (empty = the pages say the contact is being set up); the pages bake it at build, so redeploy after changing it. The text is a draft until the owner's written legal sign-off (Story 13.10 gate).

When a legal notice or court order arrives:

1. Acknowledge it within 72 hours (the Takedown page promises this).
2. Hide the disputed field at once in `/admin/suppressions`: the Fact reference, a reason, and the notice's reference (sender, date, number) in **Notice reference** (`noticeRef`, Story 8.6). The API drops it at once; cached pages clear within 10 minutes (data cache `FACT_REVALIDATE` 360 s, served once stale, + CDN `s-maxage=60, stale-while-revalidate=60` twice: 600 s, `next.config.mjs`). A shared Ask answer (`/a/<slug>`) about it is rebuilt on its next request, or answers 404 when nothing sourced is left (Story 12.7), within the same 10 minutes; link previews already stored by chat apps stay. With on-demand revalidation set up (below) a hide or unhide clears the data cache at once; without it, or if the call fails (`frontend-revalidate` error in the backend log), a page nobody opens keeps its old data entry until its next visit, which then gets one stale render.
3. Review it against the Source. Then Unhide (restore), correct it through a hand entry with a Source, or keep it hidden, and reply to the sender.

---

### On-demand revalidation (Story 13.10)

After a hide or unhide the backend POSTs to the frontend route `/internal/revalidate`, which drops every cached API read. It does not wait for the answer (3 s timeout).

| Where | Variable | Value |
|---|---|---|
| Vercel project (Production) | `REVALIDATE_SECRET` | `openssl rand -base64 32`; redeploy after setting it |
| `backend/.env` in the deploy clone | `REVALIDATE_SECRET` | the same value |
| `backend/.env` in the deploy clone | `REVALIDATE_URL` | `https://lok-tantra-iota.vercel.app/internal/revalidate` |

Then `docker compose -f docker-compose.vm.yml up -d backend`. Check (the secret stays out of the URL): `curl -s -X POST -H "x-revalidate-secret: $REVALIDATE_SECRET" https://lok-tantra-iota.vercel.app/internal/revalidate` answers `{"revalidated":true}`, and 401 without the header.

### Going public (Story 13.10)

Only after every gate in `_bmad-output/implementation-artifacts/13-10-launch-gate-go-public.md` is met.

1. `backend/.env` in the deploy clone: `COVERAGE_PUBLIC="true"`, then `docker compose -f docker-compose.vm.yml up -d backend worker`.
2. Vercel project: `COVERAGE_PUBLIC=true`, then redeploy (static pages bake the navigation, and `next.config.mjs` picks the cache rule, at build).
3. Check: `/me` answers 200 signed out with no `x-robots-tag`; `/representatives` redirects to `/me`; the navigation's Me link goes to `/me`.

To go back: set both to `false`, restart the backend and worker, redeploy Vercel.

---

## 3b. Production Topology (legacy Kubernetes)

### 3.1 Kubernetes Workloads (`infra/k8s/`)

The production deployment runs on Kubernetes (EKS or GKE). All manifests are managed with Kustomize.

| Workload | Manifest | Purpose |
|----------|----------|---------|
| Next.js App | `infra/k8s/app/deployment.yaml` | Web server, autoscaled by HPA |
| ETL Worker | `infra/k8s/worker/deployment.yaml` | BullMQ job consumer |
| KEDA ScaledObject | `infra/k8s/worker/keda-scaledobject.yaml` | Scale worker pods based on queue depth |
| HPA | `infra/k8s/app/hpa.yaml` | Autoscale app pods on CPU/memory |
| PDB | `infra/k8s/app/pdb.yaml` | Prevent all pods being disrupted at once |
| Ingress | `infra/k8s/ingress/ingress.yaml` | NGINX ingress with TLS termination |
| TLS Certificate | `infra/k8s/ingress/certificate.yaml` | cert-manager certificate (Let's Encrypt) |
| ConfigMap | `infra/k8s/01-configmap.yaml` | Non-secret environment config |
| Secrets template | `infra/k8s/02-secrets-template.yaml` | Secret structure (values from vault/CI) |
| Network Policy | `infra/k8s/03-network-policy.yaml` | Restricts inter-pod traffic |
| ServiceMonitor | `infra/k8s/monitoring/servicemonitor.yaml` | Prometheus scrape config |
| Backup CronJob | `infra/k8s/backup/cronjob.yaml` | Scheduled PostgreSQL backups |
| Namespace | `infra/k8s/00-namespace.yaml` | `loktantra` namespace |

### Deployment command
```bash
kubectl apply -k infra/k8s/
```

### 3.2 Managed Data Services (Recommended for Production)

| Service | Recommended Provider |
|---------|---------------------|
| PostgreSQL | AWS RDS (ap-south-1) or Supabase |
| Neo4j | Neo4j AuraDB Professional |
| Elasticsearch | Elastic Cloud (GCP ap-south-1) |
| Redis | Upstash Redis (serverless) or AWS ElastiCache |
| Media Storage | Cloudflare R2 (zero egress) or AWS S3 (ap-south-1) |
| Container Registry | AWS ECR or Google Artifact Registry |

### 3.3 Infrastructure as Code (`infra/terraform/`)

Terraform modules provision:
- VPC, subnets, and security groups
- EKS cluster (or GKE equivalent)
- RDS PostgreSQL instance
- ElastiCache Redis cluster
- S3 bucket for media storage
- IAM roles and service accounts

```bash
cd infra/terraform
terraform init
terraform plan -var-file=production.tfvars
terraform apply -var-file=production.tfvars
```

---

## 4. CI/CD Pipeline (`.github/workflows/`)

### CI — `ci.yml`
Runs on every pull request to `main`:

1. Install dependencies (`npm ci`)
2. TypeScript type check (`npx tsc --noEmit`)
3. ESLint (`npm run lint`)
4. Next.js build (`npm run build`)
5. Prisma: `prisma migrate deploy` on an empty Postgres 16, then `prisma migrate diff --exit-code` fails the job if `schema.prisma` and the migrations differ

All checks must pass before merge.

### CD — `cd.yml`
Runs on merge to `main`:

1. Build Docker image for Next.js app and ETL worker
2. Push images to container registry with commit SHA tag
3. Update Kubernetes image tags in `infra/k8s/app/deployment.yaml` and `infra/k8s/worker/deployment.yaml`
4. Apply Kustomize manifests (`kubectl apply -k infra/k8s/`)
5. Wait for rollout to complete (`kubectl rollout status`)
6. Run health check (`infra/scripts/health-check.sh`)

---

## 5. Operational Scripts (`infra/scripts/`)

| Script | Purpose |
|--------|---------|
| `backup.sh` | Dump PostgreSQL to S3/R2 with timestamp |
| `restore.sh` | Restore PostgreSQL from a backup dump |
| `rollback.sh` | Roll back Kubernetes deployment to the previous image |
| `health-check.sh` | Verify all services (DB, Redis, Neo4j, Elasticsearch) are reachable |

---

## 6. Kubernetes Health Probes

The `/api/health` route is used by Kubernetes liveness and readiness probes:

```yaml
livenessProbe:
  httpGet:
    path: /api/health
    port: 3000
  initialDelaySeconds: 30
  periodSeconds: 10

readinessProbe:
  httpGet:
    path: /api/health
    port: 3000
  initialDelaySeconds: 10
  periodSeconds: 5
```

The health endpoint checks: PostgreSQL connectivity, Redis ping, optional Neo4j and Elasticsearch reachability. Returns `200 OK` with `{ status: "ok" }` when healthy.

---

## 7. Security in Production

| Concern | Configuration |
|---------|--------------|
| TLS | cert-manager + Let's Encrypt via Ingress |
| Secrets management | Kubernetes Secrets (values from CI/CD secrets or external vault) |
| CSP headers | `unsafe-eval` excluded in `NODE_ENV=production` |
| Rate limiting | Middleware (in-memory; **switch to Redis for multi-pod**) |
| Network isolation | Kubernetes NetworkPolicy restricts pod-to-pod traffic |
| Neo4j TLS | Use `neo4j+s://` scheme in production (`NEO4J_URI`) |
| Database | RDS with private subnet; no public endpoint |

---

## 8. Connection Pooling (Production Critical)

PostgreSQL's default `max_connections` (typically 100) will be exhausted under concurrent load with multiple app pods. **Deploy PgBouncer in transaction mode** before going to production with horizontal scaling:

```
DATABASE_URL=postgresql://user:pass@pgbouncer:5432/loktantra?connection_limit=10&pool_timeout=20
```

Or use Supabase (which includes PgBouncer) or the Prisma Data Proxy as alternatives.

---

## 9. Monitoring & Observability

| Signal | Tooling |
|--------|---------|
| Application logs | Redis log stream → Admin dashboard at `/admin/observability` |
| Metrics | Prometheus scraping via `ServiceMonitor` (queue depths, scraper run counts) |
| Alerting | Built-in alert engine (`src/lib/observability/alert-engine.ts`) + external PagerDuty/Slack |
| Tracing | OpenTelemetry (planned — see AUDIT.md) |
| Uptime | `/api/health` polled by load balancer; Kubernetes liveness probe |
