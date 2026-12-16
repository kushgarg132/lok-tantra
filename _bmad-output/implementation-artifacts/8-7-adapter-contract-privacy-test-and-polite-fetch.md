# Story 8.7: Adapter Contract, Privacy Test and Polite Fetch

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Part II (Story 8.7), architecture.md Part II (D17, D34 fetch, P4, P12), CV-PRD CV-NFR-9 / CV-NFR-13 (restated in epics.md requirements list), CLAUDE.md, docs/etl-pipelines.md, and a read of backend/src/lib/updater/* (types, run, fetch, guard, adapters, tests) and backend/src/worker/source-sync.ts on 2026-12-16. Depends on 8.4 (checkedScope, ProposalAlias, Source register). Stories 8.8 (manual import, run guards), 8.11+ (new adapters) build on this contract. -->

## Story

As Kush,
I want every Source to pass through one safe, polite, privacy-checked path,
so that no personal data leaks in and no site is hammered.

## Acceptance Criteria

1. Adapter contract per P4 in `lib/updater/`: `id`, `cadence`, a `.strict()` Zod `schema`, `fetch`, `parse`, optional `aliases`, optional `freeTextFields`. `wikidata-offices` is migrated onto it; its existing tests (`adapters/__tests__/wikidata-offices.test.ts`, `__tests__/run.test.ts`, `provenance.test.ts`, `updater.integration.test.ts`, `review.test.ts`) stay green with no assertion changed. The runner enforces the schema: a proposal with an unknown field fails the run (D17).
2. `adapters/__tests__/privacy-allowlist.test.ts` runs every registered adapter's `parse()` on its `__fixtures__/<id>/` docs and fails on structured keys or values that look like a phone number, email, postal address, Aadhaar or PAN. Fields named in `freeTextFields` are not scanned; they must pass through `redactPII()`, proven with a PII fixture that comes out masked. A test with a deliberately leaking fake adapter proves the gate can fail.
3. `lib/updater/fetch.ts` adds polite fetch for every adapter request: at most 1 request per second per host, `robots.txt` fetched once per host and cached, an identifying `User-Agent` (project name and URL only). Tests use a fake host (no live network).

## Tasks / Subtasks

- [x] Task 1: Contract types (AC: 1)
  - [x] 1.1 In `types.ts` `SourceAdapter` (lines 42-62): rename `schedule` to `cadence` (same cron string; see Open Question 1); add `schema: z.ZodType<Proposal>` (required), `aliases?(doc: RawDoc): ...` per Open Question 2, `freeTextFields?: readonly string[]`. Keep `scraperSource`, `expectsItems`, `countItems`, `recordCounts`, `checkedScope` as they are.
  - [x] 1.2 New `lib/updater/contract.ts`: `proposalSchema(afterByType)` helper building a strict `z.discriminatedUnion`-like schema over `entityType` (envelope keys `entityType, op, matchKey, entityId, person, after, sourceUrl` all `.strict()`), `PersonHint` strict, `after` a strict object per `entityType` + `op`. Export `assertProposals(adapter, proposals)` that throws `AdapterSchemaError` (name the adapter, doc key, first issue path; never echo the offending value, it may be PII).
  - [x] 1.3 Update `adapters/index.ts` (line 5) to keep `ADAPTERS`; add a load-time check next to the duplicate-id check (line 7): `cadence` is a valid 5-field cron, `id` is kebab-case (P4), `freeTextFields` entries are non-empty strings.
- [x] Task 2: Enforce in the runner (AC: 1)
  - [x] 2.1 `run.ts` parse loop (lines 119-127): after `adapter.parse(d)` call `assertProposals`, then redact (Task 4.2). A schema failure throws inside the existing try, so the run is closed `failed` and its PENDING proposals `FAILED` (lines 195-199). Nothing is stored; snapshots are not saved (same as zero-items).
  - [x] 2.2 Decide retry behaviour (Open Question 4): default is to let BullMQ retry (3 attempts then `dlq` + critical alert, `docs/etl-pipelines.md` section 4); no new alert rule.
  - [x] 2.3 `source-sync.ts` line 100: `pattern: a.cadence`.
- [x] Task 3: Migrate `wikidata-offices` (AC: 1)
  - [x] 3.1 `wikidata-offices.ts` lines 116-120: `schedule` becomes `cadence: "15 */6 * * *"`; add `schema` with strict `after` shapes for the three proposal kinds it emits today: person create `{ name, dateOfBirth?, photoUrl? }`; tenure create `{ personQid, positionId, startDate, endDate, startDateApproximate, statementId }`; tenure update `{ startDate, startDateApproximate }`; tenure close `{ endDate }` (lines 154-176). `person` hint strict `{ system, value, name, dateOfBirth? }`.
  - [x] 3.2 No `freeTextFields` (all values are QIDs, dates, names, a Commons photo URL). No `aliases` (it emits none today).
  - [x] 3.3 Do not change `parse` logic or any existing assertion. If a test builds an adapter literal (`test-adapter.ts` lines 4-14, `{ ...wikidataOffices, fetch }` in the Wikidata test), update only the helper so it satisfies the new required `schema` (use a permissive-but-strict envelope schema that allows any `after` object for the generic test adapter).
- [x] Task 4: `redactPII` and free-text handling (AC: 2)
  - [x] 4.1 New `lib/updater/redact.ts`: `redactPII(text: string): string` masks, with `[redacted]`: emails, Indian phone numbers (`+91`/`0` prefixes, 10 digits starting 6-9, with spaces or dashes), PAN (`[A-Z]{5}\d{4}[A-Z]`), Aadhaar (12 digits, optionally grouped 4-4-4), and address-looking runs (6-digit PIN code with the words before it up to the previous comma/newline; also lines with `Road|Street|Marg|Nagar|Colony|Flat|House No`). Pure, no I/O. Unit tests in `__tests__/redact.test.ts` with a PII fixture string that has one of each; clean text (a name, a case number like `W.P.(C) 1234/2020`, a date) comes out unchanged.
  - [x] 4.2 `contract.ts`: `redactFreeText(adapter, proposals)` applies `redactPII` to every string at `after[<field>]` for each name in `freeTextFields` (top-level keys of `after`; dotted paths are out of scope until an adapter needs them). Called by the runner after schema validation, before staging, so stored text is always redacted.
  - [x] 4.3 A `freeTextFields` entry that is not a key of the adapter's `after` schema fails the load-time check (Task 1.3), so a typo cannot silently skip redaction.
- [x] Task 5: Privacy allow-list test (AC: 2)
  - [x] 5.1 `adapters/__tests__/privacy-allowlist.test.ts`. Explicit registry `FIXTURES: Record<adapterId, { docs: RawDoc[]; seed?: ... }>` inside the test, and a first test asserting `Object.keys(FIXTURES)` equals `ADAPTERS.map(a => a.id)` (a new adapter fails CI until it has fixtures, P12). `wikidata-offices` needs mapped Positions/ExternalIds for `parse()` to emit anything: seed `fakePrisma` the way `wikidata-offices.test.ts` lines 33-47 do (copy the few rows needed; do not move them out of the existing test).
  - [x] 5.2 For each adapter and doc: `const ps = await adapter.parse(doc)`; assert `ps.length > 0` (an empty parse proves nothing); walk every proposal (envelope, `person`, `after`, nested) and fail on (a) key names matching `/phone|mobile|email|e-?mail|address|aadhaar|aadhar|\bpan\b|contact|passport|voter/i`, (b) string values matching the patterns of 4.1 (reuse the regexes exported from `redact.ts` so test and redactor cannot drift), skipping `freeTextFields` keys. URLs (`sourceUrl`, `photoUrl`) are scanned for email and PAN/Aadhaar only after stripping the query string; see Open Question 5 for false positives on Wikidata statement ids and Commons file names.
  - [x] 5.3 Free-text proof: a synthetic adapter with `freeTextFields: ["note"]` and a PII fixture returns proposals whose `after.note` contains phone, email, PAN, Aadhaar and an address. Through the runner path (`assertProposals` then `redactFreeText`) the output contains none of them and still contains the non-PII words. Same fixture with the field not listed makes the allow-list scan fail (assert via the scan function, not by failing the suite).
  - [x] 5.4 Gate proof: a leaking fake adapter (`after.phone`, and `after.note` with an Aadhaar) makes `scanProposals()` return findings; the clean Wikidata fixtures return none. Export the scan as a function from a helper next to the test so it can also back Story 8.8 manual import checks.
  - [x] 5.5 Add a schema-enforcement test in `__tests__/run.test.ts`'s style (new file `__tests__/contract.test.ts`): unknown key in `after` fails the run (status `failed`, no `ChangeProposal` rows), valid proposals pass, error message does not contain the leaked value.
- [x] Task 6: Polite fetch (AC: 3)
  - [x] 6.1 `fetch.ts` `httpGet` (lines 29-37) stays the single entry point (all adapters already use it; `grep httpGet` shows only `wikidata-offices.ts`). Add a per-host gate: `Map<host, lastStartMs>` plus a promise chain per host so concurrent callers queue; `await sleep(max(0, last + MIN_GAP_MS - now))` with `MIN_GAP_MS = 1000`. Injectable clock and sleep for tests (`httpGet(url, accept, deps?)` or a module-level `_setClock` used only by tests; keep prod call sites unchanged).
  - [x] 6.2 Remove the hand-made `setTimeout(1000)` in `wikidata-offices.ts` line 126 once the gate is in; its test must still pass (it never waits in tests today because it feeds docs through `fetch` overrides; check that first, then delete the line).
  - [x] 6.3 robots.txt: first request to a host fetches `<origin>/robots.txt` through the same gate (counts toward the 1/s), caches the parsed rules per host for 24 h in memory (the worker is one process, `docs/etl-pipelines.md` section 1). A path disallowed for our `User-Agent` token (`LokTantraUpdater`) or `*` throws `RobotsDisallowedError` before the real request. Parse only `User-agent`, `Disallow`, `Allow`, `Crawl-delay` (longest-match, `*` wildcard and `$`); no new dependency. `Crawl-delay` larger than 1 s raises that host's gap (cap 30 s). Failure semantics per Open Question 3.
  - [x] 6.4 `User-Agent`: keep `LokTantraUpdater/1.0 (+https://loktantra.161.118.167.148.nip.io)` (project name and project URL only; no personal name, email or phone). Move it to an exported const `USER_AGENT` so the test can assert it is sent on both the robots and the data request. Optional env override `UPDATER_USER_AGENT` is not added (YAGNI).
  - [x] 6.5 Conditional GET and retries/backoff: not in the epic's AC. Default (Open Question 6): no conditional GET (the SHA-256 body hash in `changedDocs` already skips unchanged docs; the saving would only be bandwidth), no in-fetch retries (BullMQ retries the whole run 3x with exponential backoff from 5 s). Honour `Retry-After` on 429/503 only by putting it in the thrown error message (`httpStatus`, `retryAfterSec`), no sleep.
  - [x] 6.6 Tests `__tests__/fetch.test.ts` with `vi.stubGlobal("fetch", ...)` as a fake host and a fake clock: (a) 3 requests to one host start at t=0, 1000, 2000 ms; (b) two hosts do not delay each other; (c) robots fetched once for N requests; (d) disallowed path throws and makes no data request; (e) robots 404 allows; (f) UA header present on both requests; (g) `Crawl-delay: 5` widens the gap; (h) concurrent callers queue in order. Existing `httpGet` behaviour (non-2xx throws with `httpStatus`, 20 MB cap) keeps a test each if none exists.
- [x] Task 7: Docs and DoD
  - [x] 7.1 `docs/etl-pipelines.md` section 2 ("None yet" is stale: `wikidata-offices` exists) and section 5 "Adding an adapter": new contract (`cadence`, `schema`, `aliases`, `freeTextFields`), the allow-list test registry step, polite fetch rules and the `RobotsDisallowedError` failure row in section 4.
  - [x] 7.2 `CLAUDE.md` (repo) Architecture Notes: one line that adapters only reach the network through `httpGet` (polite fetch) and only emit proposals that pass their strict `schema`.
  - [x] 7.3 `npm run lint`, typecheck and `npm test` green in `backend`; `check:boundaries` if it covers `lib/updater`. No Prisma schema change, no migration, no new dependency.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 0 decision-needed, 14 patch, 4 defer, 12 dismissed.

- [x] [Review][Patch] Robots group match: an empty or substring `User-agent` value (`"".includes`) wins over `*`; groups for the same agent are not merged (RFC 9309) [backend/src/lib/updater/fetch.ts:88]
- [x] [Review][Patch] Redirects skip the robots check and the per-host gate (`fetch` follows by default); follow by hand with a hop limit through robots + gate [backend/src/lib/updater/fetch.ts:67]
- [x] [Review][Patch] `checkAdapter` does not enforce strictness: non-strict objects, `z.any()`, unknown schema kinds pass; `freeTextFields` typo check skipped when `afterKeys` is null; a non-string free-text field is neither redacted nor scanned [backend/src/lib/updater/contract.ts:62]
- [x] [Review][Patch] Free-text scope mismatch: the scan skips a listed key at any depth, redaction only covers top-level `after` strings [backend/src/lib/updater/adapters/__tests__/privacy-allowlist.ts:8]
- [x] [Review][Patch] Union schema errors report `(root)`: zod 3 gives one `invalid_union` issue at path []; report the deepest path from `unionErrors` [backend/src/lib/updater/contract.ts:32]
- [x] [Review][Patch] `AdapterSchemaError` is retried 3 times though deterministic; make it `UnrecoverableError` (dlq alert still raised), update the docs row [backend/src/worker/source-sync.ts:64]
- [x] [Review][Patch] Aadhaar `4-4-4` with dashes and phone forms `987 654 3210` / `98-7654-3210` are missed (Task 4.1); guard the dashed Aadhaar against GUID segments with `[\w-]` lookarounds [backend/src/lib/updater/redact.ts:4]
- [x] [Review][Patch] Address in the structured scan flags any `Nagar|Road|...` value (a constituency such as "Bidhan Nagar") and any 6-digit number; scan structured values for a PIN only, keep the keyword branch for free-text redaction [backend/src/lib/updater/redact.ts:6]
- [x] [Review][Patch] Cadence check accepts any 5 tokens (`a b c d e`); validate with `cron-parser` (already a bullmq dependency) [backend/src/lib/updater/contract.ts:58]
- [x] [Review][Patch] robots.txt 512 KB cap applies after the whole body is read; check content-length and stop reading at the cap [backend/src/lib/updater/fetch.ts:117]
- [x] [Review][Patch] Robots cache keyed by host, not origin (http and https share an entry) [backend/src/lib/updater/fetch.ts:112]
- [x] [Review][Patch] A robots failure or 404 on refresh keeps a stale Crawl-delay gap; reset the gap on every load [backend/src/lib/updater/fetch.ts:116]
- [x] [Review][Patch] `Retry-After` as an HTTP-date is dropped (`Number(...) || undefined`) [backend/src/lib/updater/fetch.ts:147]
- [x] [Review][Patch] Tests: the "no direct fetch" guard misses `globalThis.fetch(`, `http`/`https`/`undici`/`axios` imports and subfolders; the runner-path proof covers a phone only (Task 5.3: full PII string through `runAdapter`); the "value not echoed" test runs the adapter twice [backend/src/lib/updater/__tests__/contract.test.ts:49]
- [x] [Review][Defer] Rate limit and robots cache are per process [backend/src/lib/updater/fetch.ts:458] — deferred: one worker replica today
- [x] [Review][Defer] Gate spaces request starts, not requests in flight [backend/src/lib/updater/fetch.ts:465] — deferred: adapters fetch sequentially today
- [x] [Review][Defer] `retryAfterSec` is attached but nothing widens the gap or delays the retry [backend/src/lib/updater/fetch.ts:147] — deferred: run guards in 8.8
- [x] [Review][Defer] Robots rules are matched against the percent-encoded path, so a non-ASCII rule never matches [backend/src/lib/updater/fetch.ts:144] — deferred: no such rule on current sources

## Dev Notes

### What exists today (2026-12-16)

| Piece | Today | Story adds |
|---|---|---|
| `SourceAdapter` (`types.ts:42-62`) | `id`, `scraperSource`, `schedule`, `expectsItems`, `fetch`, `parse`, `countItems?`, `recordCounts`, `checkedScope?` (8.4) | `cadence` (rename), `schema`, `aliases?`, `freeTextFields?` |
| Alias emission (8.4) | `ProposalAlias { name, lang, script }` type at `types.ts:36`; carried as `after.aliases` on person proposals; applier `apply/person.ts` writes `PersonAlias` | a declared `aliases` hook on the contract so a manual import (8.8) and the privacy scan reach them; `schema` must allow `after.aliases` on person proposals |
| Schema enforcement | none; `validate()` in `rules/` checks business rules, `after_invalid` only checks `after` is an object (`run.ts` `isValid`, line 28) | strict Zod per adapter, enforced in `run.ts` (D17) |
| Privacy | no test, no redaction (`grep -ri redact backend/src shared/src` finds nothing). `Person.contact` was dropped by 8.2 | `redact.ts`, `privacy-allowlist.test.ts` |
| `httpGet` (`fetch.ts:29-37`) | fixed UA const, 30 s timeout, 20 MB cap, throws `httpStatus` on non-2xx | per-host 1 req/s, robots cache, exported UA |
| Rate limit | only a hand-written `setTimeout(1000)` in `wikidata-offices.ts:126` | central gate; that line goes |
| Retries | BullMQ job options: 3 attempts, exponential from 5 s (`docs/etl-pipelines.md` section 3); zero-items is `UnrecoverableError` (`source-sync.ts:79`) | nothing new |
| Conditional GET | none; unchanged docs skipped by SHA-256 of body (`changedDocs`, `fetch.ts:9-17`) | nothing new (Open Question 6) |
| Fixtures | `adapters/__fixtures__/wikidata-offices/{Q192711,Q313383,Q3344881,Q3522413}.json` | per-adapter convention `__fixtures__/<id>/` already holds |

### Contract shape (P4 vs the code)

P4 says one file per adapter exporting `{ id, cadence, schema, fetch, parse }`, kebab-case id, fixtures in `__fixtures__/<id>/`, "adapters never write Prisma", and manual import calls the same `parse()` (Story 8.8). The code keeps a typed `SourceAdapter` object (not a module of loose exports); keep that, it is what `ADAPTERS` and the runner already consume. Keep `scraperSource` (observability enum, `source-sync.ts:61`) and the other optional hooks: they are not in P4 but are load-bearing.

`schema` validates a `Proposal` (the thing `parse()` returns), not the raw source JSON: the raw body is untrusted and shaped by the source, the Proposal is what reaches our database, which is where D17's "nothing outside the allow-list reaches the database" is enforced. Zod is `^3.23` (backend `package.json`); `.strict()` on every object including nested `person` and `after`. Do not use `.passthrough()` or `.catchall()` anywhere in an adapter schema (a unit test asserts an extra key is rejected).

Rejected shapes: schema in its own file per adapter (one adapter, one file, P4); a class hierarchy; per-adapter fetch implementations bypassing `httpGet` (add a test that no file under `lib/updater/adapters/` calls global `fetch(`, a one-line grep-style test).

### Existing exception to P4

`wikidata-offices.parse()` and `checkedScope()` read Prisma (`mappings()`, lines 97-112) to decide create vs update vs close. That predates P4 ("adapters never write Prisma": it only reads, never writes). Leave it; this story does not refactor it (the epic requires the existing tests unchanged). New adapters (8.11+) should get the DB context through the runner; that is a later decision (Open Question 7).

### Runner order

`run.ts`: `fetch` (docs, polite) -> `changedDocs` -> per changed doc `parse` -> **`assertProposals` -> `redactFreeText`** -> dedupe against open proposals (line 128 onward) -> match -> rules -> stage -> guard -> apply. Validate before dedupe so an invalid proposal never reaches `proposalKey` or `stableJson`. Redact before dedupe too, so the stored `after` and the dedupe key agree.

### Privacy scan details

- Key denylist is on structure, value patterns on content; both run on every proposal field except `freeTextFields`.
- Patterns (exported from `redact.ts`): email `[\w.+-]+@[\w-]+\.[\w.-]+`; phone `(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}` bounded by non-digits; PAN `\b[A-Z]{5}\d{4}[A-Z]\b`; Aadhaar `\b\d{4}\s?\d{4}\s?\d{4}\b`; address `\b\d{6}\b` PIN near address words, and the street-word list from 4.1.
- False-positive traps in real fixtures: Wikidata statement ids (`Q16845347-5677c3cd-...` contain hex runs, no 12-digit run), Commons file names with digits, ISO dates (`2022-07-25`), QIDs. The 12-digit and 10-digit patterns need non-digit boundaries so `2022072500000` style numbers inside URLs do not trip; run the scan on the four existing fixtures first and tune before writing the negative tests.
- The test must be able to fail: Task 5.4 is the proof.

### Polite fetch details

- Gate granularity is the URL host (`new URL(url).host`), so `query.wikidata.org` and `www.wikidata.org` are separate hosts. Wikimedia's own etiquette is about the same limits; do not rely on that.
- The gate waits before the request starts, not after it ends (a slow response should not add a second delay on top).
- `robots.txt` request itself passes the gate and the UA header, with the 30 s timeout and a 512 KB cap.
- No proxies, no rotating UAs (CV-NFR-13, D34).
- Manual import (8.8) does not call `httpGet`, so it is not rate-limited; the gate lives in `httpGet`, not in `runAdapter`.

### Testing standards

Vitest, no live network, fixtures from `__fixtures__/`, `fakePrisma` for DB (`__tests__/fake-prisma.ts`). Use fake timers or an injected clock for the gate; never real sleeps over 50 ms. One runnable check per behaviour; do not add a framework.

### Repo rules (CLAUDE.md)

Schema changes are migrations (none here). Do not change `shared/` types. Direct deploy of the worker after merge: `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && ... up -d backend worker`; the worker registers schedules from `cadence` at start, so a typo in the rename would unschedule `wikidata-offices` silently: verify `AlertEvent updater.schedule` is empty and the job scheduler `adapter:wikidata-offices` exists after deploy.

### Project Structure Notes

- New: `lib/updater/contract.ts`, `lib/updater/redact.ts`, `lib/updater/__tests__/{contract,redact,fetch}.test.ts`, `lib/updater/adapters/__tests__/privacy-allowlist.test.ts` (path matches architecture.md line ~1067).
- Architecture lists `fetch.ts` as "per-host rate limit, robots.txt cache, User-Agent" (line ~1056): this story is that line.
- `rules/policy.ts` (D20) and `import.ts` (8.8) are not touched.
- `docs/etl-pipelines.md` section 2 still says "None yet"; fixed here as part of 7.1.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.7, line ~1223]
- [Source: _bmad-output/planning-artifacts/architecture.md D17 (line 936), D34 fetch sentence (line 962), P4 (line 1001), P12 (line 1009), tree (lines 1055-1068, 1119)]
- [Source: epics.md requirements CV-NFR-9 (line 1043), CV-NFR-13 (line 1047)]
- [Source: _bmad-output/planning-artifacts/review-epics-part2-quality.md line 70 (redaction, M3); implementation-readiness-report-2026-12-16-rev2.md line 27]
- [Source: backend/src/lib/updater/types.ts, run.ts, fetch.ts, adapters/index.ts, adapters/wikidata-offices.ts, __tests__/test-adapter.ts]
- [Source: backend/src/worker/source-sync.ts lines 61, 79, 100; docs/etl-pipelines.md sections 1-5]
- [Source: _bmad-output/implementation-artifacts/8-4-sources-provenance-aliases-and-freshness.md (checkedScope, ProposalAlias)]

## Open Questions

1. **`schedule` vs `cadence`.** P4 and the epic say `cadence`; the code says `schedule` (`types.ts:46`, `source-sync.ts:100`, `wikidata-offices.ts:119`, `test-adapter.ts`). Default: rename to `cadence` everywhere (4 files, mechanical). Alternative: keep `schedule` and note P4 naming drift.
2. **Shape of `aliases`.** Epic: "optional `aliases`". Today aliases ride inside `after.aliases` on person proposals. Default: `aliases` is a declaration only, `aliases?: true`-style metadata is not needed; instead the schema must allow `after.aliases: ProposalAlias[]` and the privacy test scans alias names like any other value. If a separate hook is wanted (`aliases(doc): Map<personKey, ProposalAlias[]>`), say so; default avoids a second code path.
3. **robots.txt failure semantics.** Default: 404/410 = allow all; 2xx parsed; 5xx, timeout or network error = treat as disallow for this run (fail closed, run fails, BullMQ retries) and do not cache the failure for more than 5 minutes; 401/403 = disallow. Check `https://query.wikidata.org/robots.txt` and `https://sansad.in/robots.txt` live in the dev session and record the result in the PR; if the Wikidata SPARQL endpoint disallows our path for generic agents, the story must stop and ask (do not bypass).
4. **Schema failure retry.** Default: ordinary failure (3 BullMQ attempts, then `dlq` + critical alert). Alternative: `UnrecoverableError` like zero-items, since a retry parses the same bytes. Retrying costs three fetches of a source that may be 429-ing us; if the dev prefers unrecoverable, add an `updater.schema` alert rule modelled on `updater.zero-items` (`source-sync.ts:62-75`).
5. **Allow-list false positives on URLs.** Default: scan `sourceUrl` and `photoUrl` for email only; scan all other strings for every pattern. Adjust after running on real fixtures.
6. **Conditional GET and in-fetch retry/backoff.** The epic's AC list omits them; the lead's brief lists them. Default: skip both (hash check and BullMQ already cover them); record `Retry-After` in the error only. Say if `ETag`/`If-Modified-Since` support is wanted now (needs a column on `SourceSnapshot`, i.e. a migration and a backup per the 8.1 rule).
7. **Adapters reading Prisma (P4).** Default: leave `wikidata-offices` as is and state the exception in `docs/etl-pipelines.md`; new adapters follow P4 strictly in their own stories.
8. **Relatives' names.** CV-NFR-9 bans them; `redactPII` cannot detect names. Default: out of scope here (schemas never carry such fields; Story 10.x case-text ACs add their own fixture, epics.md line ~1490).

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5.5 (dev agent)

### Debug Log References

- `cd backend && npx prisma generate && npx tsc --noEmit`: clean except 2 pre-existing `@bull-board/api` TS2307 in `routes/admin-queues.ts` (package missing from the symlinked root node_modules).
- `npx vitest run`: 338 passed, 16 skipped; 35 files fail to load only because `@bull-board/api` is not installed here (same on the base commit; routes/auth tests that import admin-queues). `npx vitest run src/lib/updater src/worker`: all pass (includes the 4 new test files).
- `npm run lint` does not exist in backend; skipped. `shared/` unchanged, so no frontend tsc.
- Live robots.txt: `query.wikidata.org` returns `User-agent: *` / `Disallow: /sparql` / `Disallow: /bigdata`; `sansad.in/robots.txt` returns 404 (allow all).

### Completion Notes List

- Open Question defaults taken: (1) renamed `schedule` to `cadence` everywhere (types, source-sync, wikidata, test-adapter, source-sync test literals); (2) no separate `aliases` hook: `aliasSchema` lets `after.aliases` through on person creates and the scan reads it like any value; (3) robots 404/410 allow, 401/403 and 5xx/network fail closed (failure cached 5 min); (4) schema failure is an ordinary failure (BullMQ retries), no new alert rule; (5) URLs scanned for email only, other strings for every pattern; (6) no conditional GET, no in-fetch retries, `Retry-After` only in the error; (7) wikidata-offices still reads Prisma, exception noted in docs; (8) relatives' names out of scope.
- Open Question 3 resolved by the owner (2026-12-16): live `query.wikidata.org/robots.txt` disallows `/sparql`, and `wikidata.org` disallows `/w/`, `/api/` and `/wiki/Special:` (no robots-allowed route answers "who held office X"; dumps are 100+ GB). Decision: one explicit exception, `ROBOTS_API_EXCEPTIONS` in `fetch.ts` (host + exact path + reason), still rate limited and identified; test in `fetch.test.ts`; documented in `docs/etl-pipelines.md`.
- Aadhaar pattern uses spaces only as group separators (dashes made Wikidata statement ids look like Aadhaar).
- Robots fetches are shared between concurrent first callers (one in-flight promise per host).
- The runner calls `assertProposals` then `redactFreeText` right after `parse()`; a null/array `after` from a real adapter now fails the schema (test adapter uses `z.any()` so `after_invalid` tests are unchanged).
- `scanProposals` lives in `adapters/__tests__/privacy-allowlist.ts` for reuse by Story 8.8.

### File List

- new: `backend/src/lib/updater/contract.ts`, `redact.ts`, `__tests__/{contract,fetch,redact}.test.ts`, `adapters/__tests__/privacy-allowlist.test.ts`, `adapters/__tests__/privacy-allowlist.ts`
- changed: `types.ts`, `run.ts`, `fetch.ts`, `adapters/index.ts`, `adapters/wikidata-offices.ts`, `__tests__/test-adapter.ts`, `backend/src/worker/source-sync.ts`, `backend/src/worker/__tests__/source-sync.test.ts` (cadence literals), `docs/etl-pipelines.md`, `CLAUDE.md`
