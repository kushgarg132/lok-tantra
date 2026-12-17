# Story 8.13: Rajya Sabha Members

Status: done

## Story

As Aman, I want my State's Rajya Sabha members listed, so that I know who represents my State in the upper house.

## Acceptance Criteria

1. Uses spike S1's decision: either adapter `rajya-sabha` (weekly) or a seeded 245-row roster loaded through manual import with its Source marked "seeded".
2. Members link to the 245 seat Positions from 8.3; nominated members sit under India.
3. Rajya Sabha Coverage (8.9) >= 99%.

## Spike S1 (2026-12-17)

`rajyasabha.nic.in` does not answer from the VM. `https://sansad.in/api_rs/member/sitting-members` does, without a key; `sansad.in` has no robots.txt (404).

- `mpFlag=1`: 244 sitting members. With one empty seat (Maharashtra, a death on 2026-11-22) that is all 245. Per State the numbers equal the seats of Story 8.3.
- Each row has the exact start and end of the term and a Hindi name. No birth date.
- The full list has 2,557 members since 1952 with the dates of their latest term; `term-years?mpCode=` lists all terms of one member with State and party.
- The rows also hold phones, home addresses and emails, which are dropped in `fetch()`.
- No licence is stated.
- One sitting member's term end is in the past (2026-07-16). The Source lists her as sitting, so she is stored as sitting.

**Decision:** adapter `rajya-sabha`, weekly.

## Tasks

- [x] Adapter: roster, seats, re-election, exits, vacancies; Source row (data-only migration)
- [x] Matching by name and State only waits for review, in all three Parliament adapters
- [x] Rehearsal on a copy of the live data, docs

## Dev Agent Record

- **Rehearsal** (copy of the live data, before and after 8.11's approval): 489 changes, run held, 3 or 8 people for single review. After their approval and the next run: 244 of 244 filled seats covered (100%), 1 Vacancy, no seat with two holders, nobody sitting in both Houses. Later runs proposed nothing.
- Two pairs of real namesakes sit in the two Houses (Sanjay Seth, Anurag Sharma); both wait for review.
- **Seats are slots.** Which numbered seat a member has carries no meaning; pages should list members by State.
- Only current terms are stored. Earlier terms are available from `term-years` (about 2,500 requests) and are not in this story.
- AC 3 is met in production only after the import is approved.

### Review Findings (2026-12-17)

- [x] High: the waiting import held "Jagat Prakash Nadda" (GJ) as a new person beside the stored "J.P. Nadda" (HP). Initials now count as a look-alike.
- [x] High: two imports waiting together could store one person twice. New people are compared again before the spot-check and at approval. This also covers changes already in the queue.
- [x] High: a Vacancy stayed open while the roster was unchanged.
- [x] Medium: a rejected or undone term came back on another seat, with a false Vacancy.
- [x] Medium: the two Parliament adapters could overwrite each other's State for one person.
- [x] Medium: seats were chosen without looking at dates. A term that begins before its seat was freed now waits for review (`overlap`, all adapters).
- [x] Medium: a short member list was accepted.
- [x] Low: names missing for people matched by hand; a third spell in one term; wrong fallback text in the Source register.
- [x] Medium: tests added for these cases.
- [ ] Deferred: an undated proposal stays in the queue after a later run brings the date (all adapters).
- **Second rehearsal** (copy of the live database with the real waiting queue): Nadda was flagged, 4 people for single review, then 244 of 244 filled seats covered and later runs empty. With the Rajya Sabha approved first, 5 similar names of the Lok Sabha import also wait for single review. The history import then flags 174 people instead of 94.

### File List

New: `backend/src/lib/updater/adapters/rajya-sabha.ts`, `backend/src/lib/updater/adapters/__tests__/rajya-sabha.test.ts`, `backend/prisma/migrations/20261217190000_rajya_sabha_source/migration.sql`

Modified: `backend/src/lib/updater/match.ts`, `backend/src/lib/updater/adapters/{index,sansad-ls,sansad-ls-history}.ts`, `docs/etl-pipelines.md`, `_bmad-output/planning-artifacts/epics.md`, tests

## Change Log

- 2026-12-17: Spike S1 done, story implemented; status review.
- 2026-12-17: Review findings fixed; status done.
