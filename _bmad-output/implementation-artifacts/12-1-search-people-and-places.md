# Story 12.1: Search People and Places

Status: review

## Story

As Aman,
I want to find any Person or place by any common spelling,
so that I reach the right page.

Implements: CV-FR-3 (search), CV-NFR-5; D15, D26; M14.

## Acceptance Criteria

1. GIN trigram index on `JurisdictionAlias.name` (the `PersonAlias` index exists from 10.6).
2. People: the existing `/api/search` gains a `people` result type. Places: `GET /api/places/lookup?q=` (D26). `q` 2–100 chars, `limit` ≤ 100.
3. Tests: ranking order on a fixture, Hindi and English spellings, a transliteration variant, empty and too-short queries (400).

## State on 2026-12-20 (repo, no DB access)

- `pg_trgm` is not enabled: no migration creates an extension (`grep -r "CREATE EXTENSION" backend/prisma/migrations` is empty), and Story 10.6 (the `PersonAlias` trigram index) is in backlog. `PersonAlias.name` and `JurisdictionAlias.name` have plain btree indexes only.
- `/api/search` is the Elasticsearch search (`lib/search/retriever.ts`); Elasticsearch does not run on the VM (D15).
- `JurisdictionAlias` exists (Story 8.3) but no feed fills it yet; `PersonAlias` is filled by the updater (Hindi names from Wikidata and sansad).
- Person pages are `/p/<personSlug(id, name)>`, place pages `/place/<P7 code>`, both behind `COVERAGE_PUBLIC` (Story 8.14).

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 Postgres only, no extension.** The story brief forbids extensions not already enabled, so AC 1's GIN trigram index is not built (see Completion Notes). Matching runs in SQL with built-in functions only (`normalize`, `regexp_replace`, `translate`, `strpos`, `starts_with`), over every name row: a sequential scan of ~10^4 short strings per query.
- **D-2 One fold, twice.** Names, aliases, codes and the query are folded the same way in JS (`foldName`) and SQL: NFD, Latin combining accents and the Devanagari nukta dropped, lowercase, dots and apostrophes joined ("J.P." = "jp"), other punctuation (incl. `%`, `_`, `\`) as spaces. No `LIKE` anywhere, so a query cannot inject a wildcard.
- **D-3 Ranks.** 0 exact, 1 prefix, 2 every query word starts a word (any order), 3 substring, 4 every word's consonant skeleton starts a skeleton word (transliteration: Narender/Narendra, Chowdhury/Chaudhary, Laxmi/Lakshmi, Mukherjee/Mukherji). A query skeleton under 3 letters skips rank 4. Ties: (places) bigger kind first, then the shorter name, the name, the id. Best rank per Person or place across its name and aliases; the matched alias is returned when it is not the name.
- **D-4 Endpoints.** `GET /api/search?type=people&q=&limit=&offset=` (no Elasticsearch on that path; without `type` the ES search is unchanged and stays lenient) and `GET /api/places/lookup?q=&limit=&offset=`. `q` trimmed, 2–100 chars; `limit` 1–100 (default 10 for people, the existing `/api/search` default, 20 for places); `offset` ≥ 0. Both are rate-limited in the `search` class (60/min) and guarded by `requireCoveragePublic`. `pin=` is Story 12.10.
- **D-5 Suppression.** Readers in `lib/data/name-search.ts`: hidden Persons and Jurisdictions are left out in SQL (so `total` is right) and again by `withSuppression` on the rows; aliases hide with their entity; a hidden parent place is null. Closed Jurisdictions (`validTo` passed) are not search hits.
- **D-6 Frontend.** `components/search/PeoplePlaceSearch.tsx` on `/me` (already a coverage page): debounced (250 ms), never sends under 2 characters, both lists with links, the EXPERIENCE copy "No matches for '{query}'.", a live status line, retry on failure.

## Tasks / Subtasks

- [x] T1 `lib/data/name-search.ts`: `foldName`, `skeleton`, `searchPeople`, `lookupPlaces` (D-1, D-2, D-3, D-5); classified in `suppression.contract.test.ts` with a fake `$queryRaw`, the two routes added to its route sweep (AC 2).
- [x] T2 Routes: `type=people` on `/api/search`, new `routes/places.ts`, registered in `app.ts`, `search` rate class (D-4) (AC 2).
- [x] T3 Tests (AC 3): JS fold and skeleton (`name-search.test.ts`); route validation, pagination and the flag (`people-places.test.ts`); ranking, Hindi and English, a transliteration variant, closed places and hidden people against a real Postgres (`name-search.integration.test.ts`, `SEARCH_TEST_DATABASE_URL`).
- [x] T4 Frontend search on `/me` with a test (D-6).
- [x] T5 Search speed (AC 1, 2027-01-01): stored fold and skeleton columns instead of GIN trigram indexes (note below).

## Dev Notes

- Wire types: `shared/src/types/people-search.ts`.
- The integration test refuses a database whose name does not end in `_test` (same guard as the updater's).
- No migration in this story.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 12.1 and the Epic 12 intro.
- Architecture: D15 (search in Postgres), D26 (endpoints).
- UX: `ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md` (search copy: no suggestions, "No matches for '[query]'.").
- Story 8.14 (`COVERAGE_PUBLIC`), 8.15 (`/me`, `/place`), 8.5 (suppression contract).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- SQL checked on a throwaway `postgres:16-alpine` container (the prod image) with all migrations applied, removed afterwards: the JS and SQL folds and skeletons agree on 10 sample names (accents, initials, apostrophes, codes, nukta, wildcards); the integration test passes there (5 tests).
- Backend: 1626 passed, 32 skipped (integration suites without their env); frontend: 297 passed; typecheck clean (backend and frontend); `check:boundaries` ok.

### Completion Notes List

- **AC 1 not met (D-1):** no `pg_trgm`, so no GIN trigram index. Ranking in SQL works without it at today's size (a sequential scan of Person + PersonAlias + Jurisdiction + JurisdictionAlias). To finish AC 1 the owner enables the extension (`CREATE EXTENSION pg_trgm` needs a role allowed to create it on `shared-postgres`), then a migration adds `gin (name gin_trgm_ops)` on both alias tables; the queries would then also need a `%`/`similarity` filter to use the index (the fold expressions as written cannot use it). Code comment marks it as a `shortcut:`.
- **AC 1, 2027-01-01 (deviation):** `Person` had grown to 50,686 rows and a people search took 0.4-1.0 s, nearly all of it folding names. Migration `20270101230000_name_search_columns` stores the fold and the skeleton (generated columns); on a copy of production the same searches take about 87 ms. GIN trigram indexes were not built: a scan of the stored columns takes 20 ms and keeps the ranking and two-letter queries unchanged.
- **AC 2 met** (D-4). `/api/search?type=people` answers 404 to non-ADMINs while `COVERAGE_PUBLIC` is off, like the coverage views; the ES search is untouched without `type` (an unknown `type` is 400).
- **AC 3 met:** ranking order on a fixture, Hindi (Devanagari alias) and English spellings, transliteration variants, accents and initials run against Postgres when `SEARCH_TEST_DATABASE_URL` is set (skipped in `npm test` otherwise); empty, blank, 1-char and 101-char queries, `limit` 0 and 101 and a negative offset are 400 in the route test.
- The skeleton is a heuristic for Latin names, not Hindi-to-Latin transliteration: "नरेन्द्र" finds Narendra Modi only through a stored Hindi alias.
- `JurisdictionAlias` is empty until a feed fills it, so places match on name and code today.
- Frontend lives on `/me` only (coverage-gated); the Ctrl K dialog stays Ask (Stories 12.2–12.6).

### File List

- backend/src/lib/data/name-search.ts (new)
- backend/src/lib/data/__tests__/name-search.test.ts (new)
- backend/src/lib/data/__tests__/name-search.integration.test.ts (new)
- backend/src/lib/data/__tests__/suppression.contract.test.ts
- backend/src/routes/places.ts (new)
- backend/src/routes/search.ts
- backend/src/routes/__tests__/people-places.test.ts (new)
- backend/src/app.ts
- backend/src/lib/security/route-class.ts, backend/src/lib/security/__tests__/route-class.test.ts
- shared/src/types/people-search.ts (new)
- frontend/src/components/search/PeoplePlaceSearch.tsx (new)
- frontend/src/components/search/__tests__/people-place-search.test.tsx (new)
- frontend/src/app/me/page.tsx
- frontend/messages/en.json
- CLAUDE.md
- _bmad-output/implementation-artifacts/sprint-status.yaml
