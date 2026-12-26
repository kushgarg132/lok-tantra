# Deferred Work

## Deferred from: code review of 1-1-tenure-data-model-and-test-harness (2026-06-09)

- **Seed tenures hardcoded to single date and mechanism** — All seed tenure records use startDate 2024-06-10 and mechanism "appointed" regardless of actual position type (elected officials like PM shown as "appointed"). Derive dates from person/position metadata and mechanism from branch.
- **API routes return 200 with null instead of 404** — `/api/institutions?slug=...` and `/api/representatives?id=...` return `{ data: null }` with HTTP 200 for non-existent resources. Should return 404.
- **Promise.all without error isolation** — `getInstitutionTree()`, `getInstitutionBySlug()`, and the institutions API route use `Promise.all` for tenure resolution. A single `getActiveTenure` failure causes the entire request to 500. Use `Promise.allSettled` or per-position try-catch.
- **Institution positions/children silently truncated** — `take: 10` on positions and `take: 20` on children in the institutions API route silently drops data without signaling incompleteness. Consider pagination or removing limits.
- **DB-backed getActiveTenure not directly tested** — Only the pure `resolveActiveTenure` function is tested. The DB wrapper `getActiveTenure` is untested — if the Prisma query drifts from the pure function's logic, tests would still pass.
- **Duplicate tenure resolution logic in API route vs data layer** — The institutions API route (`route.ts`) reimplements the currentHolder mapping that already exists in `institutions.ts` data layer, with slightly different party field selection. Should call data layer and reshape at the API boundary.
- **Migration parity integration test** — AC #8 migration parity test deferred because old `currentHolderId` path was removed, leaving no comparison target. Add an integration test when a test-DB strategy is established to verify `getActiveTenure` DB queries match `resolveActiveTenure` pure function results.

## Deferred from: code review of 1-2-neo4j-sync-worker.md (2026-12-07)

- Person delete cascades Tenure rows (`onDelete: Cascade`) without publishing neo4j-sync delete events; orphan HOLDS_POSITION edges. Add when a person delete path exists.
- Direct `prisma.tenure.*` writes bypass the sync service (today only `prisma/seed.ts`, by design); no lint rule enforces the service.
- `scripts/seed-neo4j.ts` constraint loop catches every error, not only "already exists".
- `@/lib/etl/queue` creates the Redis connection at import; once Next.js routes import `tenure.service`, the web process opens Redis connections.

## Deferred from: code review of 1-3-temporal-graph-api.md (2026-12-07)

- Graph party is the Person's current BELONGS_TO, not party at the selected date. Needs temporal party membership (Epic 5 source).
- `/api/graph/expand` returns no `tenures`, so the client Time Travel resolver can't resolve expanded Offices at other dates. Handle in Epic 3 (client store).
- Person `photoUrl` and Institution `establishedOn`/`abolishedOn` changes in Postgres have no Neo4j sync event; only Tenure syncs. Today the seed covers them.

## Deferred from: dev of 6-1-workspaces-and-backend-skeleton.md (2026-12-14)

- The two Neo4j integration files (`worker/__tests__/neo4j-sync.integration.test.ts`, `lib/services/__tests__/temporal-graph.integration.test.ts`) share one database and vitest runs them in parallel. Cleanup is prefix-scoped, but the temporal queries read by office type, so the sync test's nodes can leak into "historical subgraph resolves the earlier occupant" (failed 1 run in 3; passes alone). Fix: run integration files with `fileParallelism: false`, or scope the temporal fixtures so other data can't match.
- Rate limiter Redis client fails open (`skipOnError`, no offline queue): requests that arrive before it connects, or during a Redis outage, are not counted. Intended trade-off (an outage must not hang the API); revisit if abuse shows up.

## Deferred from: code review of 6-1-workspaces-and-backend-skeleton.md (2026-12-14)

- Backend `lib/auth/options.ts` imports `next-auth`, which only the frontend declares; type-check works through hoisting, and it is not on the server/worker import graph. Story 6.3 deletes the file.
- `backend/vitest.config.ts`, `backend/Dockerfile.worker` and `backend/src/routes/__tests__/graph.test.ts` lost `git log --follow` history (moved and edited too much in one commit). Already pushed.
- Frontend has no vitest config: a future frontend test importing `@/...` won't resolve. Add one with the first frontend test.
- Worker HEALTHCHECK only pings Redis, not the BullMQ processor.
- `next.config` cache rule `/api/graph/:path*` gives proxied error responses (400/429/500) `public, s-maxage=300`.
- `BACKEND_URL` unset in production silently falls back to `http://localhost:4000`, and rewrites are fixed at build time. Story 6.4 generalises the rewrite; fail the build there when it is unset outside dev.
- Local media storage inside the worker container: `/app/backend` is not writable by `node`, and files written there would not be served. Story 5.5 decides media storage on the VM.

## Deferred from: code review of 6-2-port-api-routes.md (2026-12-14)

- Client IP through the Next rewrite: Next 14 proxies external rewrites without `xfwd`, so a client-sent `X-Forwarded-For` reaches the backend unchanged and the backend (trusting Next's loopback/private peer) uses it. Behind Next alone a client can choose its rate-limit bucket, the per-IP AI limit and the flag-dedup IP; with no XFF all users share Next's IP. Fix with the production chain (Vercel → Nginx `real_ip` → backend) in Story 5.5 (6.4 added the Vercel rewrite only).
- Destructive admin actions (queue drain/requeue, scraper run, media soft-delete/ingest) write no audit event. Pre-existing.
- `/api/representatives?party=<unknown>` ignores the filter and returns the unfiltered list. Pre-existing.
- Bull Board lists 3 queues (`api-fetch`, `scrape-html`, `pdf-ocr`), not `image-ingest`. Pre-existing.
- `/api/health/ready` opens a Redis connection and queries Postgres on every anonymous call and exposes `version`. Pre-existing (old `/api/health`); revisit with the VM deploy (5.5).
- Decision (Kush, 2026-12-14), for Story 6.4: list endpoints still return heavy fields and two exceed the max-100 rule. Heavy fields: `GET /constitution?type=amendments` (`fullText`), citizen-action (all columns), simulator (steps with options/outcomes), timeline (all columns) and judiciary/constitution cases (full case bodies). Limits: judiciary 200, timeline 500. Trim fields with `select` and cap limits at 100 when 6.4 wires the pages to these endpoints and their real field needs are known. **Done in 6.4** (list selects trimmed, limits capped at 100).

## Deferred from: code review of 6-3-backend-owned-auth.md (2026-12-14)

- `/api/auth/register` reveals whether an email exists: 201 + `lt_session` for a new one, 200 with no cookie for a taken one, and the taken path skips the cost-12 bcrypt hash. The status difference existed before 6.3. A real fix needs email verification (send a link, same answer either way).
- A copied `lt_session` stays valid after logout until it expires (30 days): there is no server-side revocation. Kush chose a DB role re-check in `requireRole` (demotion and deletion apply at once); a `User.sessionVersion` column would also revoke on logout.
- No per-account lockout: the `auth` class limits login attempts per IP only (15/min), so a distributed guess of one account is not slowed.

## Deferred from: dev of 6-4-frontend-on-api-only.md (2026-12-14)

- `GET /api/timeline?category=` accepts `constitution | elections | …`, but the seeded categories are `political`, `constitutional`, `judicial`, `electoral`, `economic`, so filtering by a real category gets a 400. Pre-existing.
- Case `summary`/`impact` are now only in `/api/views/constitution` and `/api/views/judiciary`: the case lists dropped them (6.2 decision) and there is no case detail endpoint. Add `GET /api/judiciary?id=` if a client needs one case's body.
- A view is all-or-nothing: one failed query answers 500 and the page renders its whole empty state (the old pages fell back per query).
- `ObservabilityDashboard` still holds alert history and diagnostics as `any[]`. Pre-existing.

## Deferred from: code review of 6-4-frontend-on-api-only.md (2026-12-15)

- `frontend/vercel.json` rewrites `/api/*` to `https://loktantra.161.118.167.148.nip.io`, which has no Nginx site or container yet: browser `/api` calls fail in production until Story 5.5 deploys the backend.
- `frontend/src/lib/api/client.ts` `apiFetch` has no callers; about 11 client components (RepresentativeDiscovery, GovernanceSearch, admin, AuthProvider, GovernanceAssistant, SemanticSearch, FlagContent) still call `fetch("/api/...")` untyped. Behaviour is right (relative `/api`).
- `apiGetOr` turns a backend outage or 500 into a 200 page with empty data and no error UI or non-200 status for monitoring. Same as the old `.catch(() => [])`, but now any Vercel-to-VM network failure triggers it.

## Deferred from: code review of 1-4-power-explorer-graph-renderer.md (2026-12-15)

- `usePowerExplorerStore.activeDate` is set when the module loads; a tab left open past midnight IST keeps fetching yesterday's graph. Fix when Time Travel (Epic 3) makes the date user-driven.
- `loadGraph` resets focus to the root and the graph relayouts on every load (Retry, date change). Apply the Focused-anchor rule across reloads in Story 3.4.
- `PersonNode` is a 240×120 ellipse, not a circle, and has no Office label line. Latent: the API emits no person nodes (Story 1.3 node model).
- DESIGN.md wants the 7th+ party's full name in its overflow chip; `GraphNodeData` has only `partyAbbreviation`. Needs a party-name field (Epic 5).
- Holder photos drawn with crossorigin "null" taint the Cytoscape canvas, so a future `cy.png()`/share-image export would throw a SecurityError.

## Deferred from: code review of 1-5-node-expansion-graph-traversal.md (2026-12-15)

- New neighbours of an expanded node can land outside the viewport (rings 2+ or a small phone screen); the camera stays on the expanded node. Needs a mobile check and a decision on zoom vs readable size.
- ~~graph-traverse (camera move) only runs from a canvas tap.~~ Resolved in Story 1.7: the camera follows `focusedNodeId`, whatever set it.
- No component tests for the tap rule, traverse/reduced motion, canvas placement or CollapseButtons: the frontend has no DOM test setup (vitest node environment). Covered only by the Story 1.5 browser check.

## Deferred from: code review of 1-6-citation-panel.md (2026-12-15)

- The citation sheet has no exit animation: it unmounts on close (no AnimatePresence). Revisit when Story 2.1 builds the profile sheet on the same component.
- No component tests for Sheet (Escape on the top sheet only, focus return, swipe-to-close), CitationPanel loading/error states, CitationTargets placement or the `/constitution?article=` deep link: the frontend has no DOM test setup (vitest node environment). Covered only by the Story 1.6 browser check.

## Deferred from: code review of 1-7-accessibility-companion-list (2026-12-15)

- Keyboard focus drops to `<body>` when the Focused node changes from outside the companion list while a list button has focus (`AccessibilityCompanionList.tsx`). Only reachable once Search (FR-8) drives focus; handle in Story 4.2.
- No tests for `AccessibilityCompanionList` (announcement state, heading focus, sr-only reveal) or the camera-follow effect in `PowerExplorerGraph.tsx`: frontend vitest runs in node without jsdom. Cover with Playwright when the Power hub is rebuilt.

## Deferred from: code review of 2-1-profile-sheet-component (2026-12-15)

- Institution profile route ignores the date: no `windowState` check, so a date outside the Institution's existence still returns today's powers. Fix with Epic 3 (first date setter).
- If a date-change `loadGraph` fails, the profile sheet has already refetched for the new date and disagrees with the canvas. Epic 3.
- Accountability JSON (`assets`, `criminalCases`) rendered raw (`[]`, braces, DB keys). Story 2.4 accountability-block.
- Sheet z-index `50 + depth` sits over `NotificationToast` (z-50) at md+ when a citation stacks on a profile. Define a shell layer scale.
- Focused-node tap keeps retrying a failing expansion (1.5 re-expand exception) instead of opening the profile; the companion-list button still opens it.

## Deferred from: code review of 2-2-career-path (2026-12-15)

- Career steps all say "Source: Official records" (AC 8 fallback); Tenure has no per-row source. Story 5.4 feed provenance.
- `≈` approximate glyph has no `time-marker-approximate` colour token. Epic 3 (UX-DR7 full).
- No component tests for the career list, peek remount and Return to today (no jsdom in frontend vitest); manual Playwright only.

## Deferred from: code review of 2-3-office-powers-constitutional-grounding (2026-12-16)

- Nothing writes `Position.powerStatements` (`schema.prisma:323`): the seed fills Institutions only. The Story 5.4 feed must write `powerStatements` and `powers` together, or every Office profile shows "No powers recorded."
- Institution search `powers: { hasSome: [query] }` (`lib/data/institutions.ts:69`) matches whole entries only. The entries are now sentences, so power search never matches. Fix with the Epic 4 search.
- Institution descriptions still use value words ("first citizen", "guardian of the Constitution", "pivot of governance", `seed.ts:313` ff.). They are not on the profile sheet; rewrite them when descriptions are shown anywhere.

## Deferred from: code review of 2-4-accountability-data (2026-12-16)

- ~~`parseAssets`/`parseCases` log `console.error` on every read of a legacy-shaped row (`accountability.ts`). Prod has none; ends when Story 5.2 removes the ADR ingestor, which still writes the old shape.~~ Resolved by Story 5.2: the ADR ingestor is gone.
- `sourceUrl` (MyNeta candidate page) is validated and returned but never shown as a link to the affidavit. Add when the block gets per-figure citations.
- `ymd()` in `profiles.ts` formats in UTC: a "Last updated" date written 00:00–05:30 IST shows the previous day.
- `affidavitYear` future check uses the server's UTC year: an affidavit dated 1 January IST fails validation for a few hours.
- `/representatives` (`RepresentativeDiscovery.tsx`) still colours the criminal-cases StatBox red/green by value and the assets box green: outside the Power Explorer, left as is by Story 2.4 Task 2.2. Neutral colours when that page is redesigned.

## Deferred from: code review of 5-1-updater-core-pipeline-data-model (2026-12-16)

- One transaction per run with a full retry per failed proposal (O(n²)) can hit the 60 s timeout on large runs (`backend/src/lib/updater/apply/apply.ts`): fine at current sizes; batch when an adapter proposes thousands.
- Every run with a hint loads the whole Person table (`backend/src/lib/updater/run.ts`): shortcut noted in Decision 4; pg_trgm when Persons pass ~50k.
- ~~Two runs of the same adapter can overlap (`backend/src/lib/updater/run.ts`): Story 5.2 owns scheduling: one job per adapter, concurrency 1.~~ Resolved by Story 5.2 for one worker process: `source-sync` concurrency 1. Several workers would need a Redis lock per adapter (shortcut comment in `run.ts`).
- An ExternalId pointing at a Person deleted outside the updater makes that record FAIL on every run (no FK) (`backend/prisma/schema.prisma`): rare; 5.3 review can re-pick the match.
- Over ~16k hints in one run exceeds the Postgres bind-parameter limit in the ExternalId query (`backend/src/lib/updater/run.ts`): no source is near that size.

## Deferred from: code review of 5-2-updater-worker-scheduler-legacy-ingestor-removal (2026-12-16)

- A run held by the guard raises no alert (`backend/src/worker/source-sync.ts`): Story 5.3 owns review-queue alerts.
- Failure between `saveSnapshots` and the final `updateRun.update` leaves the run `running` and the retry sees unchanged docs (`backend/src/lib/updater/run.ts`): pre-existing order from 5.1.

## Deferred from: code review of 5-4-office-holders-feed-with-historical-backfill (2026-12-16)

- A corrected or removed end on an already closed tenure is not synced; only open → closed is proposed (`backend/src/lib/updater/adapters/wikidata-offices.ts`).
- A mapped statement deleted or deprecated on Wikidata leaves its tenure as is (an open one blocks successors via `overlap`): needs a review-only proposal type, with Story 5.3.
- A statement moved to another office keeps its tenure on the old position (statement mapping is global).
- Tenures created outside the feed are not matched to statements (no `wikidata-stmt` mapping), so the feed would add a duplicate: none exist today (prod had 0 tenures before 5.4).
- `overlap` checks only open creates; a closed historical create overlapping another closed tenure applies unflagged. The coverage report shows these.
- Undo is not sticky: the next changed run re-proposes an undone create or close. Story 5.3 (review/undo UI) owns tombstones.
- Start corrections auto-apply and would overwrite a human edit of a tenure's start: no human edits exist yet; revisit with 5.3.
- `possible_duplicate` (same normalized name) applies to every adapter's person creates, not only Wikidata's: wanted behaviour, noted for the next person adapter (5.6).
- A held `person_pending` tenure is re-checked only when its office's doc changes (hash skip); approving the person in 5.3 should re-run the adapter or clear the snapshot.
- Year- or month-only end dates round to the period's last day, so the coverage report can show short overlaps (Balayogi, Speaker, ends "2002").

## Deferred from: code review of 5-3-review-queue-alerts (2026-12-16)

- Two admins editing the same review item at once can overwrite each other's edits; there is no optimistic version check (`backend/src/lib/updater/review.ts` `approve`). There is a single admin today.
- `updater.held` and `updater.review-stale` are created with find-then-create and no unique key, so they can duplicate if worker concurrency grows past 1 (`worker/source-sync.ts`, `review.ts` `raiseReviewAlerts`). This is the same one-worker shortcut as `run.ts`.
- `listProposals` and `listHeldRuns` have no automated test: fakePrisma has no `NOT` or relation filters. Run them against the real-Postgres test DB once it exists (open since 5.1).
- The admin-updates routes do not type their responses with `shared/src/types/updater.ts`: Prisma `Date` vs ISO wire strings. This needs response schemas.

## Deferred from: code review of 3-2-client-side-tenure-resolver (2026-12-16)

- `/api/graph/temporal` is about 66 KB with no gzip (48 KB of it is tenures). Add `gzip on; gzip_types application/json;` to the LokTantra Nginx site (see /home/ubuntu/docs/host/nginx-tls.md). The tenure count grows with Epics 8–13.
- Story 3.3: build scrub query dates with `atDay("YYYY-MM-DD")` from `tenure-resolver.ts` (UTC midnight, the same as the server). `new Date(y, m, d)` is local time and shifts boundary days.

## Deferred from: code review of 3-3-time-travel-scrubber-party-tag-palette (2026-12-16)

- Preload holder photos around the scrubbed date (decision-3-1 follow-up); full cards at the 150 ms pause load images lazily today.
- Person nodes and their edges are not resolved at the scrub date (`resolveGraphAt` skips `person`); matters once person nodes are drawn in the graph.
- Scrub anchors come only from the loaded graph's tenures, so `max` and keyboard step size change after a commit or expand.
- Canvas height uses `calc(100dvh-…)` with fixed chrome estimates; under ~480 px tall or without `dvh` the scrubber can sit under the Ask bar.
- After a failed scrub commit, Retry reloads the previously loaded date, not the scrubbed one.

## Found during dev of 3-4-time-rewind-motion-focused-anchor-rule (2026-12-16)

- No graph node has `establishedOn`/`abolishedOn` in the live data (0 of 20 at depth 2), so Offices and Institutions created after 1947 (e.g. NITI Aayog, 2015) never show the not-established ghost when scrubbed back. Needs the office catalogue dates (Epic 9, Story 9.1) or a seed fix.

## Deferred from: code review of 3-4, 8-1, 8-2, 8-3 (2026-12-16)

- 3.4: a failed rewind snaps the canvas back to the loaded date (Story 3.5 scope). Done in 3.5 (2026-12-18): the canvas keeps the client graph, unverified, with Retry.
- 3.4: a release reveal followed by a server-changed occupant can take ~600 ms on one node.
- 8.1: `npm run db:migrate` (migrate dev) has no guard against a VM `DATABASE_URL`.
- 8.1: the pre-migration backup is a documented deploy step, not enforced by a wrapper.
- 8.2: old contact values still exist in git history and the pre-8.2 dumps in `~/backups/loktantra/` (retention: Kush).
- 8.3: PC and State lists come from Wikipedia (CC BY-SA, pinned revisions); re-verify against ECI and keep the source label honest.
- 8.3: `Jurisdiction.validFrom` never set (copy `StateUT.formedOn` per Decision 7).
- 8.3: migration guard lets a NULL `Institution.level` through (already applied; live has none).
- 8.3: Constituency linking matches by number without a name check; two rows on one PC abort the seed (table empty today).
- 8.3: Jurisdiction English aliases do not follow a rename.
- 8.3: `neo4j/tenure-sync.ts` MATCHes a Position node that seed-neo4j skips for seats; fix before seat Tenures (8.11).
- 8.3: `routes/elections.ts:49,59` return `StateUT.jurisdictionId` (no `select`).

## Deferred from: code review of 8-4-sources-provenance-aliases-and-freshness (2026-12-16)

- PersonAlias unique key uses the raw name; proposals dedupe by `normalizeName`, so near-duplicates can accumulate across runs (fix with D15 normalized columns).
- Undo of a Person field leaves that field's `fieldProvenance` entry unchanged.
- `freshness()` has no Local Body row (PRD §6.3): `LOCAL_BODY` follows the Union/State rule, never hidden.
- 8.4 backfill falls back to `startDate` when no applied run exists (not hit on prod).
- P11 hard-code guard covers only the new provenance files.
- `fieldProvenance` merge is read-then-write; safe only with one updater worker.


## From Story 8.5 review (2026-12-16)

- Field-level hides stay in already-indexed ES text/snippets until a reindex (ES off on the VM); 8.6 should reindex or drop affected docs on hide.
- A hidden field still matches `q`/filters on list routes (value probing); low.
- Suppressions load more than once per request in nested readers; add a per-request memo if the table grows.
- `Suppression.entityType`/`field` are free text; 8.6's admin API must validate against FACT_ENTITIES and model fields.
- An Institution PART_OF a hidden Institution stays in the Power Explorer graph (only Offices follow their owner).
- Next views revalidate every 1-24 h vs CV-FR-20's 10 minutes; 8.6 on-demand revalidation.
- Resolved in 8.6: ES docs are dropped on hide (`lib/search/drop.ts`); the admin API validates entity and field (`parseFactRef`); Fact views revalidate every 600 s (`FACT_REVALIDATE`, decision B instead of on-demand revalidation). Still open: value probing through a hidden field, per-request memo, transitive Institution hide.

## Deferred from: code review of 8-7-adapter-contract-privacy-test-and-polite-fetch (2026-12-16)

- `httpGet` rate limit and robots cache are module state, so per process: a second worker replica doubles the rate per host. Fine with one worker; move to Redis if the worker scales.
- The per-host gate spaces request starts, not requests in flight: a slow request does not hold back the next. Adapters fetch sequentially today.
- Resolved in 8.8: `retryAfterSec` is now the wait before the next `source-sync` attempt when it is longer than the backoff, at most 24 h (`retryDelay`, `worker/source-sync.ts`).
- Robots rules are matched against the percent-encoded path; a non-ASCII or space rule never matches. No such rule on current sources.

## Deferred from: code review of 8-6-admin-hide (2026-12-16)

- Stored Ask answer cards (`/a/[slug]`, revalidate 3600 s; `GET /answers/:slug` returns the stored card without a suppression step) can quote a Fact hidden after the card was saved. Story 12.7 (fresh answer cards).
- A Fact copied into another entity's search document (party name, institution name, current role inside a `person-` doc) stays searchable until a reindex, and nothing schedules a reindex after a hide. ES is off on the VM; D15 moves search to Postgres.
- A failed search drop after a field hide is only logged; field-hidden docs pass the retriever's whole-row hit filter. ES off on the VM.
- Requests refused by Zod (400) or the JSON content-type hook (415) on `/api/admin/suppressions` are not audited, as on `/api/admin/updates`.

## Deferred from: code review of 8-8-manual-import-and-run-guards (2026-12-17)

- An import marks the Tenures it confirms as checked at the import time (`Tenure.lastCheckedAt`, `Source.lastFetchedAt`), even when the file was saved long before, so freshness can read newer than it is. Needs a "file saved on" field on the import form; matters once imports feed public freshness labels.

## Deferred from: code review of 8-14-person-page (2026-12-17)

- The Person view treats a Tenure as current when `endDate` is null. A future `startDate` shows "– present" and sets the page's rank; a future `endDate` (scheduled retirement) shows as ended and is never flagged stale. No such rows today; compare against `now` when feeds store announced terms.
- `/p/[slug]` takes the id as `slug.split("-")[0]`, so an id containing `-` cannot be reached. All Person ids are cuids today; revisit if hand-seeded ids appear.

## Deferred from: code review of 8-15-find-your-mp (2026-12-17)

- `PlacePicker` loads the whole State view (all seats, holders, provenance) to list its PCs. Fine at 80 seats; add a children-only response if it shows up in load or on slow phones.
- `PlacePicker`'s stale-response guard and retry have no interaction test: the frontend tests render with react-dom/server only (no jsdom).

## Deferred from: code review of 4-1-graph-search-api (2026-12-18)

- Graph search party matches use the holder's current `BELONGS_TO`, not party at the date (no temporal membership yet; Epic 5).
- Graph search scans every Person for a 2-character query, uncached, on a public route (`shortcut:` in `graph.service.ts`; full-text index and Cypher paging at Epic 9 scale).
- `suppressSubgraph` ignores a field suppression on `Person.partyId` (graph and search both show the party).

## Deferred from: code review of 4-2-search-overlay-ui (2026-12-18)

- No loading cue while a search result that was not in the graph is being fetched after the overlay closes.

## Deferred from: code review of 9-1-office-catalogue (2026-12-18)

- Low-confidence UT Offices (DNH & DD and Lakshadweep without a Chief Secretary or DGP; separate SEC Offices for Ladakh, A&N, DNH & DD and Lakshadweep; DGP and Chief Secretary for Chandigarh and Ladakh) rest on news and UT pages, not gazettes. Confirm each when 9.10 loads holders.
- No updater writes multi-holder Positions yet. 9.4/9.5/9.8/9.9 must not treat a new Tenure as closing the other open Tenures of the same Position.
- `Portfolio` has no reader or writer, no `endDate >= startDate` check, and is not in the suppression register. The first reader (9.4/9.11) classifies it and uses `withSuppression`.
- Catalogue Positions have no `powerStatements`, `appointedBy` or `removableBy`. The Office page (9.11) reads them from the Institution.
- `getInstitutionBySlug` lists at most 10 Positions and gives no total (36 under `state-election-commission`). This is API-only and was already the case.
- Not catalogued (D-6): Attorney General, Advocates-General, NCSC/NCST chairs (Art. 338/338A), State PSC chairs, Legislative Council chairs, Lokayuktas.

## Deferred from: code review of 9-2-top-constitutional-offices (2026-12-18)

- Undo of a close leaves `sourceId`/`sourceUrl` of the undone write: `load()` returns neither, so undo cannot restore them (pre-existing for `sourceId`, now also the document link).
- A closed historical term proposed twice (hand entry + a later Wikidata statement, or a re-upload under a new key) passes the rules and FAILS at apply on `@@unique([personId, positionId, startDate])`; the feed re-proposes it every run. An open one goes to review as `overlap` and approving it makes a second holder. Needs a rule that finds the stored term.
- Re-uploading an entry whose proposal was rejected or undone is accepted and then dropped as turned down (`duplicates: n`, nothing applied); the upload check counts proposals before that filter. Same for a person create turned down earlier: its tenure waits as `person_pending` with no later run to recheck it.
- An approval days later can close a Tenure Wikidata closed meanwhile: the close applier does not refuse an already-set `endDate`.
- No check between Tenures and Vacancies: `addVacancy` with an open holder, or `addTenure` over an open vacancy, apply and contradict each other.
- A QID in a hand entry is not checked against its `name`: a wrong QID attaches the term to whoever holds it.
- Rows written before 9.2 have no `sourceUrl` until their next write; no backfill.
- `seed-jurisdictions` and `seed-offices` integration tests share one DB and can race on a fresh one (vitest runs files in parallel); a rerun passes.

## Deferred from: code review of 9-3-cms-and-governors (2026-12-18)

- Approving a held `later_holder` (or `overlap`) tenure re-checks nothing at apply: a reviewer who approves without adding an end date writes a second open holder.
- A Wikidata open statement that is never closed is superseded and re-held on every changed run (RECHECK), as `overlap` already was; the review history grows.
- `seed-external-ids` maps persons by exact name: after an import adds a namesake it warns and skips (two rows); no State or office check in code.
- A closed hand-entry term that starts after a stored open term applies without closing it (not a regression).
- `prepareTenureRules` loads all stored terms of the run's Positions next to the open-term query; one query would do.
- Wikidata lags months on Governors/LGs (15 of 36 stale on 2026-12-18): changes need hand entries until a Rashtrapati Bhavan feed exists.

## Deferred from: code review of 13-4-error-report-intake (2026-12-18)

- An accepted error report leaves every admin view; 13.6 needs a list of accepted reports still to be entered by hand.
- Review Queue card for `kind: error_report`: hide Edit, label Approve "Accept", hide an empty source link, add `Person` (PascalCase) to the entity filter (13.5/13.6).
- Reports store `entityType` PascalCase (`Person`), feed proposals lowercase: 13.6's per-party counts must read both.

## Deferred from: code review of 13-7-legal-pages-and-notices (2026-12-18)

- Launch prerequisite (13.10): on-demand revalidation. A suppression write must clear cached pages (secret-guarded revalidate route on the frontend, called by `suppression-admin.ts`); TTLs alone leave a page nobody opens with one stale render on its next visit.
- Launch prerequisite (13.10): the takedown text says shared answers are updated separately; Story 12.7 (done 2026-12-26) refreshes them on a hide, so the text can change.
- Coverage pages' Cache-Control is chosen at build; a middleware `private, no-store` while `COVERAGE_PUBLIC` is off would make it follow the runtime flag.

## Deferred from: code review of 9-4-union-council-of-ministers (2026-12-19)

- Ends dated by the run date (a list edited without a new "As on") are stored as exact: Tenure and Portfolio have `startDateApproximate` but no `endDateApproximate`. Needs a schema change across the updater (tenure, vacancy, portfolio appliers and the provenance line).

## Deferred from: code review of 9-5-state-roster-engine-and-pilot-states (2026-12-19)

- state-rosters (and union-ministers) date changes by the wall clock (`new Date()`), not the run's `now`; a replay or an import with another `now` dates them wrongly.
- A Tenure or Portfolio close held in review is not withdrawn when the row is listed again; approving it later closes a current row (same in union-ministers).
- State roster configs have no per-State CM pattern, portfolio split rule or line-index mode (the D-2 draft); Tripura (portfolios without separators) and Nagaland (title in the portfolio cell) need them in 9.6.
- A department whose own name has a comma outside parentheses is split in two ("Food, Civil Supplies and Consumer Affairs"); stable across runs, needs a per-State split rule.

## Deferred from: code review of 9-6-state-rosters-for-remaining-states (2026-12-19)

- The state-rosters `CONTACT` filter drops a real portfolio containing a year range ("Vision 2020-2047 Cell").
- Honorifics: "Dr. (Smt.) X" keeps "(Smt.)" (only `(Dr|Prof)` is stripped in parentheses); "Kumari" is stripped even as a given name.

## Story 9.7 (2026-12-20)

- `hand-entry` names a person only by Wikidata QID or stored `personId`: a Union Secretary or hand-entered body head (EC, UPSC, Finance Commission, NHRC, CVC, RBI) with neither cannot be entered. Add a name-only person (new person through review) to the hand-entry format.
- Wikidata is stale for RBI Governor and Election Commissioners (2026-12-20); revisit mapping them if it is corrected.

## Deferred from: code review of 9-7-constitutional-bodies-and-union-secretaries (2026-12-20)

- union-bodies: the stored fingerprint misses an alias added or a rename by the reviewer, so a waiting Tenure is not re-parsed until another change (same as state-rosters).
- union-bodies: a rejected undated (CIC) Tenure comes back with a new date when the page is re-parsed.
- union-bodies: a waiting Tenure create stays in the queue when the reviewer picks the existing holder for the person; reject it by hand.
- union-bodies: one failing page fails all three bodies (by design); the error does not say which body.
- union-bodies: a wikidata-offices person proposal for a holder union-bodies created relies on the possible_duplicate name check; untested.
