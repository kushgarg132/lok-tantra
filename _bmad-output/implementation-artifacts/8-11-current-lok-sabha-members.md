---
baseline_commit: 4ed19ed8cddee74cf08fbdf60fb02996974933af
---

# Story 8.11: Current Lok Sabha Members

Status: done

<!-- Created by the bmad-create-story workflow 2026-12-17 from epics.md Part II (Story 8.11 and its users 8.12, 8.14, 8.15), CV-FR-5, CV-FR-12, architecture.md D11, D18, D20, D34, the updater code, the live sansad.in API and a read-only look at the stored people. -->

## Story

As Neha,
I want every sitting Lok Sabha member on record,
so that I can see my MP.

## Acceptance Criteria

1. Adapter `sansad-ls` reads `https://sansad.in/api_ls/member` and proposes Persons, aliases (Hindi name fields where present), Tenures (seat, party, Lok Sabha number) and `ExternalId`s; matching runs ExternalId → normalised name + Constituency → review candidates.
2. Persons already in the database from `seed-political` match by ExternalId or name + Constituency; a test query asserts zero duplicate Persons for the 18th Lok Sabha after the run.
3. Phone, address and email are absent from the adapter schema (fixture test).
4. 18th Lok Sabha Coverage (8.9) ≥ 99%; vacant seats have `Vacancy` rows with a Source.
5. Runs daily; unchanged members only bump `lastCheckedAt`. The first import may be bulk-approved (8.10).

## Tasks / Subtasks

- [x] Task 1: Source check: roster, Hindi names, vacancies and term dates on sansad.in (AC: 1, 4)
- [x] Task 2: Migration: `Tenure.partyName`, `Tenure.termNo`, Source register row (AC: 1, 4)
- [x] Task 3: Matching: possible duplicates under another spelling; tenures of any source system (AC: 1, 2)
- [x] Task 4: `vacancy` rules and applier (AC: 4)
- [x] Task 5: Adapter `sansad-ls` with tests (AC: 1, 3, 5)
- [x] Task 6: Rehearsal on a copy of the live data: duplicates, Coverage, second run (AC: 2, 4, 5)
- [x] Task 7: Docs, deploy, first import into the Review Queue

### Review Findings

Code review 2026-12-17 (fresh-context reviewer, 19 mutants, fake Prisma, 7 live requests). No wrong data in the waiting import, and none of the fixes changes it.

- [x] [Review][Patch, high] An imported Tenure could not be undone: `load()` did not return `mechanism` [backend/src/lib/updater/apply/tenure.ts]
- [x] [Review][Patch] A move to another seat or a return to the House was ignored and the old term confirmed. A move now waits for review; a return gets a second term, `<member>:18:2` [backend/src/lib/updater/adapters/sansad-ls.ts]
- [x] [Review][Patch] The docs were wrong about the 19th Lok Sabha: changing `CURRENT_LS` closes nothing [docs/etl-pipelines.md]
- [x] [Review][Patch] A different birth date hid a possible duplicate in the same seat [backend/src/lib/updater/match.ts]
- [x] [Review][Patch] A Vacancy could take an earlier holder's end date, or close while the winner still waited for review. It now closes the run after the Tenure is stored [backend/src/lib/updater/adapters/sansad-ls.ts]
- [x] [Review][Patch] The JSON parser's message could quote a phone number into logs and alerts [backend/src/lib/updater/adapters/sansad-ls.ts]
- [x] [Review][Patch] Tests for undo of an import and for the cases above
- [x] [Review][Defer] A waiting new person whose row changes at the Source is created by the next run, because the guard counts only closes and updates. Same "wait for review" marker as 8.10's deferred item
- [x] [Review][Defer] Undoing a wrong person match keeps the ExternalId, so the next changed roster applies the fields again (older design; Story 10.6)
- [x] [Review][Defer] A rejected or undone term is asked for again every day, one request per member
- [x] [Review][Defer] Closing the 18th Lok Sabha's Tenures when the 19th begins (Epic 10)

## Dev Notes

### The Source (checked 2026-12-17)

- `GET /api_ls/member?loksabha=18&page=1&size=1000&locale=en|hi`: 545 rows (539 sitting, 4 died, 2 resigned). robots.txt is a 404 (no rules). It has no term dates.
- `GET /api_ls/member/vacantConstituency?loksabha=18`: the vacant seats (4, the same as computed from the roster).
- `GET /api_ls/member/positionHeld?mpCode=<mpsno>`: dated events, e.g. "June 2024: Elected to 18th Lok Sabha", "23-Nov-2024: Elected in bye-election", "03 Nov 2026: Resigned from Srinagar Constituency". One request per member.
- The roster also returns phones, home addresses, emails and family details. `fetch()` copies a fixed list of fields, so these never reach a proposal, the database or a log.

### Decisions

- **Dates** come only from the Source. "June 2024" is stored as 2024-06-01 with `startDateApproximate`. No readable date means review, not a guess.
- **Events are asked only when needed** (term not stored, or just ended): about 10 minutes at 1 request/s on the first run, a few requests after that.
- **Party** is stored on the Tenure as the Source writes it (`partyName`), not linked to `PoliticalParty`: the Source has 42 parties, the table 10, and a new row there needs a colour and a type nobody has sourced. A party change updates the Tenure; the old value stays in `EntityEvent`.
- **Possible duplicates** (all adapters): same State and Constituency, or a similar name with the same birth date or State, now waits for a human. The exact-name check missed "Nitin Gadkari" / "Nitin Jairam Gadkari". People who already have another id in the same system are left out: they are known to be someone else.
- **Spelling differences** in State and Constituency names are a fixed list. An unknown Constituency stops the run instead of dropping its member.
- **The first import is held** by the existing guard (updates of seeded people against 0 stored terms), so it goes through the spot-check of 8.10 and can be undone as a batch.
- **No photos**: the Source states no licence (8.14 AC 4 shows only licensed ones).

### References

- [Source: epics.md#Story 8.11, #Story 8.12, #Story 8.14]
- [Source: architecture.md D11, D17, D18, D20, D34]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- Rehearsed on a copy of the live database (without user accounts) with the real roster. The run was held with 1,094 changes: 514 new people, 18 existing people matched, 531 terms and 4 vacancies in 4 groups, plus 27 items for single review. Bulk approval took about 10 s.
- After resolving the 13 possible duplicates the next day's run added their terms: Coverage 538 of 539 filled seats (99.8%), 4 vacancies, 545 member ids on 545 people, no seat with two open terms. The run after that proposed nothing and only moved `lastCheckedAt`.
- **The duplicate check in AC 2** was a query in the rehearsal (ids against people, seats with two open terms), plus the unit tests; it is not a scheduled check.
- **Left for a human**: Mansukh Mandaviya (Porbandar) has no election entry at the Source, so his term waits with `no_start`.
- **Older duplicates in the stored data, not made by this story**: "Virendra Kumar Khatik" (Wikidata) is Virendra Kumar (Tikamgarh), and "Rajiv Ranjan Singh" (Sheohar) and "Lalan Singh" (Munger) are one person. Two seeded people have a wrong seat: Farooq Abdullah (Srinagar) and Rajiv Ranjan Singh (Sheohar). Merging is Story 10.6.
- AC 4 is met in production only after the first import is approved in the Review Queue.
- Only open vacancies are stored. Past gaps (Nanded 2024, Nagaon 2026) show as the gap between two terms.

### File List

New: `backend/prisma/migrations/20261217154157_tenure_party_and_sansad_source/migration.sql`, `backend/src/lib/updater/adapters/sansad-ls.ts`, `backend/src/lib/updater/{apply,rules}/vacancy.ts`, `backend/src/lib/updater/__tests__/vacancy.test.ts`, `backend/src/lib/updater/adapters/__tests__/sansad-ls.test.ts`

Modified: `backend/prisma/schema.prisma`, `backend/src/lib/updater/{match,review,run}.ts`, `backend/src/lib/updater/apply/{index,tenure}.ts`, `backend/src/lib/updater/rules/{index,tenure}.ts`, `backend/src/lib/updater/adapters/index.ts`, `backend/src/lib/observability/scraper-run.ts`, `backend/src/routes/admin.ts`, `backend/src/worker/index.ts`, `shared/src/types/observability.ts`, `frontend/src/components/admin/{ScraperHealthGrid,UpdateReview}.tsx`, `docs/etl-pipelines.md`, tests

### Change Log

- 2026-12-17: Story created.
- 2026-12-17: Implemented; status review.
- 2026-12-17: Code review: patches applied, 4 items deferred; status done.
