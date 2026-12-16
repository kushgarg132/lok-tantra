# Story 3.2: Client-Side Tenure Resolver

Status: done

## Story

As a Power Explorer client,
I want a client-side function that resolves all Offices to their occupants at any given date using preloaded Tenure data,
so that the scrubber can re-render at 60fps without server round-trips.

Implements: AR-6 (Architecture Decision 2, hybrid temporal resolution).

## Acceptance Criteria

1. `resolveTenuresAtDate(tenures: Tenure[], date: Date): Map<positionId, ResolvedTenure | null>` is a pure function in `src/lib/power-explorer/tenure-resolver.ts`.
2. It implements the same 5 temporal resolution rules as `getActiveTenure` (Story 1.1).
3. The Tenure table is preloaded into `usePowerExplorerStore.tenureCache` on Power Explorer mount: about 300–400 rows (~50 KB).
4. A shared test fixture (`src/lib/power-explorer/__fixtures__/tenure-test-data.ts`) has at least 15 scenarios. They cover all 5 resolution rules, overlapping tenures, approximate dates and edge boundaries.
5. Parity test: the client `resolveTenuresAtDate` and the server temporal resolution run against the shared fixture and produce identical results.
6. The resolver is benchmarked at ≤2 ms for 400 tenures (one `performance.now()` measurement in a test).
7. It returns `null` for positions with no matching tenure (vacant), and a `'not-established'` sentinel for positions whose earliest tenure is after the query date.

## Tasks / Subtasks

- [x] **Task 1: One rule implementation for both apps** (AC 2, 5)
  - [x] 1.1 Move the pure rules in `backend/src/lib/data/tenure-rules.ts` to `shared/src/data/tenure-rules.ts`:
    - `isActiveOn`, `resolvePersonActiveTenure`, `resolveActiveTenure`, `windowState`, `resolveOfficeState`
    - the types `OfficeState` and `ExistenceWindow`
    - They have no imports. The backend file becomes `export * from "@/data/tenure-rules"`, so every backend import keeps working.
  - [x] 1.2 Parity is then by construction: client and server call the same function. The test (Task 4) still proves it end to end through the server's `buildTemporalGraph`.
- [x] **Task 2: Wire contract, so the client can render a resolved date** (AC 3)
  - [x] 2.1 `TenureSummary` (`shared/src/types/power-explorer.ts`) gains `personName`, `photoUrl`, `partyAbbreviation` and `mechanism`. `buildTemporalGraph` already loads them from Neo4j and only has to pass them on.
  - [x] 2.2 `GraphNodeData` gains `establishedOn` and `abolishedOn` (YYYY-MM-DD or null): the existence window that `resolveOfficeState` needs. It is set for Offices and Institutions; Persons get null.
  - [x] 2.3 Update the fixtures that build these types (backend `temporal-graph.test.ts`, `graph.test.ts`; frontend `powerExplorerStore.test.ts`, `graph-model.test.ts`, and any `emptyNode`).
  - [x] 2.4 `tenureCache` is already filled from `/api/graph/temporal` on mount (`loadGraph`). Confirm that the Cypher (`SUBGRAPH_TENURES_CYPHER`) returns every tenure of the loaded Offices, not only the active ones. Record the prod row count and payload size.
- [x] **Task 3: Resolver `frontend/src/lib/power-explorer/tenure-resolver.ts`** (AC 1, 6, 7)
  - [x] 3.1 `resolveTenuresAtDate(tenures, date): Map<positionId, TenureSummary | null | "not-established">` covers the 5 rules only (no window), as AC 1/7 ask.
  - [x] 3.2 `resolveNodeStatesAtDate(nodes, tenures, date): Map<nodeId, { state, tenure }>` is for Story 3.3. It applies the window (Institutions: occupied while they exist; Offices: `resolveOfficeState`), so it gives the same `state` the server gives.
  - [x] 3.3 Speed: group by position and parse the dates once per `tenures` array (a WeakMap cache), so a scrub tick does no parsing. Dates are UTC midnight, like the server's `new Date("YYYY-MM-DD")`.
- [x] **Task 4: Fixture and tests** (AC 4, 5, 6)
  - [x] 4.1 `frontend/src/lib/power-explorer/__fixtures__/tenure-test-data.ts` has at least 15 cases: the 13 of `backend/src/lib/data/__tests__/fixtures/temporal-parity.json`, plus approximate-date and boundary cases.
  - [x] 4.2 The frontend test `src/lib/power-explorer/__tests__/tenure-resolver.test.ts` runs every case. It also checks the AC 7 sentinels, and runs the benchmark: 400 tenures over 80 positions, one `performance.now()` measurement of a resolution after a warm-up, `≤ 2 ms`.
  - [x] 4.3 The backend parity test `temporal-parity.test.ts` runs the same fixture through `buildTemporalGraph` (the server path behind `/api/graph/temporal`) and through the client resolver. The two must produce identical `state` and `personId` for every case. The backend test imports the frontend fixture and resolver by relative path (test-only; the resolver imports only `@/types` and `@/data`, which both workspaces map to `shared/`).
- [x] **Task 5: Checks and deploy**: backend and frontend tests, both typechecks, `check:boundaries`. Then deploy backend and worker (the wire change); Vercel builds on push.

## Dev Notes

- The server resolves in JS, not in Cypher. `SUBGRAPH_TENURES_CYPHER` loads tenures and `buildTemporalGraph` calls `resolveOfficeState`. So "a Neo4j Cypher temporal query (server)" in AC 5 means the server's temporal path. The Neo4j load itself is covered by `temporal-graph.integration.test.ts` (it needs `NEO4J_TEST_URI`).
- Window semantics (existing):
  - `windowState`: after `abolishedOn` is discontinued; before `establishedOn` is not-established.
  - An Office with a window that is before its first tenure is `vacant`, not `not-established`.
  - `resolveNodeStatesAtDate` must keep this.
- Do not change rule behaviour. The 13 existing parity cases are the contract.
- The frontend may import only `@/lib` (its own), `@/types` and `@/data`. `check:boundaries` fails on backend imports.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.2]
- [Source: _bmad-output/planning-artifacts/architecture.md#Decision 2 (consistency contract)]
- [Source: _bmad-output/planning-artifacts/decision-3-1-scrub-performance.md (resolver ≤ ~1 ms per tick)]
- [Source: backend/src/lib/data/tenure-rules.ts, backend/src/lib/services/temporal-graph.ts, graph.service.ts]

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter and Acceptance Auditor, run inline because the diff is small).

- [x] [Review][Patch] `expandNode` dropped the `tenures` of `/api/graph/expand`. Offices that an expansion added had nothing in `tenureCache`, so the client resolver would draw them vacant at every date (AC 3). Fix: `mergeTenures` (dedupe on position, person and start; it returns the same array when nothing is new, so the parsed groups stay cached) is now called in `expandNode`. Covered by new tests in the store and resolver suites. [frontend/src/store/powerExplorerStore.ts, frontend/src/lib/power-explorer/tenure-resolver.ts]
- [x] [Review][Patch] The ≤ 2 ms benchmark failed once in a full parallel run: a cold JIT, with typical runs at 0.24 ms. Fix: warm up over 80 dates before the single measured call. [frontend/src/lib/power-explorer/__tests__/tenure-resolver.test.ts]
- [x] [Review][Defer] `/api/graph/temporal` is served without gzip (66 KB). This is Nginx site config, not story code. [deferred-work.md]
- [x] [Review][Defer] Story 3.3 must build query dates with `atDay(YYYY-MM-DD)` (UTC midnight), never `new Date(y, m, d)` (local time), or a boundary day shifts in timezones west of UTC. [deferred-work.md]
- Dismissed:
  - Equal start dates on one position: both sides resolve them in array order through the same function, so parity holds.
  - A collapse leaves the collapsed Offices' tenures in the cache: harmless, because they resolve only for nodes on the canvas.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- The pure rules moved to `shared/src/data/tenure-rules.ts`. `backend/src/lib/data/tenure-rules.ts` re-exports them, so no backend import changed. Client and server run the same function.
- `resolveTenuresAtDate` returns the AC 7 `"not-established"` sentinel (exported as `NOT_ESTABLISHED`); the shared rule's internal value `"not-yet-established"` is mapped to it. It takes an optional `positionIds` argument, so positions with no tenures come back as `null`.
- `resolveNodeStatesAtDate` adds the existence window and Institution handling. It is what Story 3.3 calls on each scrub tick.
- Wire contract: `TenureSummary` now carries `personName`, `photoUrl`, `partyAbbreviation` and `mechanism`; `GraphNodeData` now carries `establishedOn` and `abolishedOn`. The client can now draw a resolved card without a server call.
- One fixture, in TypeScript, at `frontend/src/lib/power-explorer/__fixtures__/tenure-test-data.ts`, with 18 cases. The 13 cases of the old `temporal-parity.json` moved into it (the JSON is deleted). The 5 new ones cover approximate starts, a far-future open end, and the day before a handover.
- Parity: `backend/src/lib/data/__tests__/temporal-parity.test.ts` runs each case through `buildTemporalGraph` (the `/api/graph/temporal` path) and through the client resolver, and checks that they agree.
- Benchmark: 400 tenures over 80 positions, one `performance.now()` measurement after a warm-up. It passes ≤ 2 ms. Parsing and grouping happen once per cached array (a WeakMap).
- Prod payload after the deploy (2026-12-16): 20 nodes and 134 tenures. The tenures array is 48 KB of compact JSON, within the ~50 KB of AC 3. The whole `/api/graph/temporal` response is 66 KB and is served without gzip, so `gzip on` for `application/json` in the Nginx site would cut it about 5×. The row count will grow with Epics 8–13. `SUBGRAPH_TENURES_CYPHER` returns every tenure of the loaded Offices (its only filter is `startDate IS NOT NULL`).
- Checks: backend 709 passed (8 skipped), frontend 152 passed, both typechecks clean, `check:boundaries` ok.

### File List

- shared/src/data/tenure-rules.ts (moved from backend/src/lib/data/tenure-rules.ts)
- backend/src/lib/data/tenure-rules.ts (now a re-export)
- shared/src/types/power-explorer.ts
- backend/src/lib/services/temporal-graph.ts
- backend/src/lib/data/__tests__/temporal-parity.test.ts
- backend/src/lib/data/__tests__/fixtures/temporal-parity.json (deleted)
- frontend/src/lib/power-explorer/tenure-resolver.ts (new)
- frontend/src/lib/power-explorer/__fixtures__/tenure-test-data.ts (new)
- frontend/src/lib/power-explorer/__tests__/tenure-resolver.test.ts (new)
- frontend/src/components/power-explorer/__tests__/{connections,graph-model,profile-model}.test.ts, frontend/src/store/__tests__/powerExplorerStore.test.ts (fixture fields)

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented. Status → review.
- 2026-12-16: Code review: 2 patches applied, 2 deferred. Status → done.
