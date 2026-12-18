---
baseline_commit: 8008cb3c90db90fe7f3e739c9fb0b4c0a5590b8a
---

# Story 9.1: Office Catalogue

Status: review

## Story

As Aman, I want every public Office to exist before its holder is known, so that gaps are visible rather than hidden.

**Implements:** CV-FR-2; D10. **Unblocks:** 9.2–9.12, 13.1 (the Office denominator for Coverage).

## Acceptance Criteria

1. `backend/prisma/data/office-catalogue.json` lists every Union and State Office in CV-FR-2, per State/UT where that applies. Each Office has a Layer, a Tier and its Constitutional Citation where one exists. Out of scope: seats (8.3 Parliament; 10.2 Assembly; 10.12 Council) and District Offices (Epic 11).
2. A seed step creates the Positions from the file, idempotently. A test asserts the per-Layer and per-Tier counts in the file.
3. `Portfolio` (tenureId, ministry name, from, to, provenance columns) is added by a migration.
4. The 8.9 admin report includes the new Positions.

## Decisions (made while writing the story; Kush can override them at review)

- **D-1 Multi-holder Offices are one Position each, not slots.** These are the Union ministers by rank, the State ministers, Judges of the Supreme Court, Judges of each High Court, Election Commissioners and Secretaries to the Government of India. They have no `seatNo`, and many Tenures can be open at once. Reasons: there is no stable sanctioned strength for ministers, and 8.13 found that numbered slots carry no meaning. 8.9 Coverage then counts such an Office as covered when it has any sourced holder. That is a known ceiling: mark it with a `ponytail:` comment in `coverage.ts`. If Kush wants strength-based coverage for the judiciary, it comes later with 9.8/9.9.
- **D-2 Ranks, not ministries, are Positions.** Union: `Union Cabinet Minister`, `Minister of State (Independent Charge)`, `Minister of State`. State: one `Minister, Government of {State}` per State/UT with a Council of Ministers. Ministries go on `Portfolio` rows under the Tenure (9.4, 9.5). Union Secretaries work the same way: one `Secretary to the Government of India` Position, with the department as a Portfolio.
- **D-3 Tier follows the CV-PRD Glossary (§3), not story texts that differ from it.**
  - Tier A: President, VP, PM, the three Union minister ranks, CJI, SC judges, CAG, CEC and ECs, UPSC Chair, Finance Commission Chair, Speaker and Deputy Speaker of the Lok Sabha, Deputy Chairman of the Rajya Sabha, Leaders of Opposition (both Houses), Governor/LG/Administrator, CM, State Speaker, HC Chief Justice.
  - Tier B: NHRC, CVC, CIC, RBI Governor (statutory, not constitutional; their cadence in 9.7 is weekly, like Tier B), Cabinet Secretary, Union Secretaries, State ministers, State Deputy Speaker, HC judges, Chief Secretary, DGP, State Election Commissioner.
  - Two conflicts are resolved this way. 9.10 AC 2 calls the Speaker Tier B, but the Glossary makes State Speakers Tier A. The live Cabinet Secretary row is Tier A today, and the seed moves it to B.
- **D-4 Which UTs get which Office.** Use the structure that applies today, checked against an official source per row (gazette, MHA, the UT's own site), and put the URL in the file's `sources`.
  - Head: 28 Governors. LGs for Delhi, J&K, Ladakh, Puducherry, A&N. Administrators for Chandigarh (held by the Governor of Punjab, still its own Office), Lakshadweep, and DNH & DD.
  - CM, ministers, Speaker and Deputy Speaker: only the 31 with an Assembly (28 States + Delhi, J&K, Puducherry).
  - Chief Secretary, DGP and SEC: only where the Office exists under that name or an equivalent the source names. Record a missing Office as absent in the story's Completion Notes. Never invent it to fill a count.
- **D-5 High Courts: 25.** Each HC's Chief Justice and Judges Positions take the Jurisdiction of the State of its principal seat. The title names the court (for example `Chief Justice of the Bombay High Court`). A court covering several States/UTs is not duplicated.
- **D-6 Not catalogued now (YAGNI, not in CV-FR-2):** Attorney General, Legislative Council Chairmen, Deputy Ministers, State Advocates-General. Add one when a story needs it.

## Tasks / Subtasks

- [x] **T1 Schema migration (AC 2, 3).** Run `npm run db:migrate -w backend -- --create-only --name office_catalogue` against a local DB and review the SQL. Additive only, so no backup is required (CLAUDE.md), but taking one is harmless.
  - [x] `Position.catalogueKey String? @unique`. It is the idempotency key, because `@@unique([institutionId, jurisdictionId, seatNo])` does not constrain Offices (NULL seatNo). Seats keep it null.
  - [x] `Portfolio { id, tenureId → Tenure (onDelete: Cascade), ministry String, startDate DateTime, endDate DateTime?, startDateApproximate Boolean @default(false), sourceId → Source? (SetNull), sourceUpdatedAt?, lastCheckedAt?, createdAt }`, with `@@unique([tenureId, ministry, startDate])`, `@@index([tenureId])` and `@@index([sourceId])`. Add back-relations `Tenure.portfolios` and `Source.portfolios`. Dates follow P9: ISO day + approximate flag, like Tenure. A reshuffle closes a row (`endDate`) and never overwrites it (9.4 AC 2 relies on that).
- [x] **T2 Catalogue file + loader (AC 1).** Add `prisma/data/office-catalogue.json` and `prisma/data/office-catalogue.ts`, which is Zod-strict and parsed at import, like `prisma/data/eci/index.ts`.
  - [x] Shape: `{ sources: [{ publisher, title, url, retrievedOn, licenceNote }], institutions: [...new Institutions, see T3], offices: [{ key, title, institution, jurisdiction, layer, tier, constitutionalBasis: string|null, multiHolder: boolean, sourceRef: number }] }`.
  - [x] Key format: `union.<slug>`, `parliament.<slug>`, `state.<IN-xx>.<slug>`, `hc.<court-slug>.<chief-justice|judges>`.
  - [x] Every row is enumerated explicitly, so the file is the reviewable list. A one-off generator script is fine, but commit only the JSON.
  - [x] The 9 live Offices take exactly their current titles and institutions (see "Live state"), so the seed adopts them instead of duplicating them.
  - [x] Constitutional Citation uses the existing style (`Art. 52-62`, `Art. 324`). Statutory Offices get `null` here. Their statute belongs in the Institution's power statements (`statute(...)`), not in `constitutionalBasis`.
- [x] **T3 New Institutions.** The catalogue needs Institutions that do not exist yet. Proposed slugs are below; keep them minimal.
  - [x] Union: `finance-commission`, `nhrc`, `cvc`, `cic`, `rbi`, `central-secretariat`.
  - [x] State: `ut-administrator` (LG/Administrator, Art. 239), `state-council-of-ministers`, `state-legislative-assembly`, `state-government` (Chief Secretary), `state-police` (DGP), `state-election-commission` (Art. 243K).
  - [x] Reuse `council-of-ministers`, `eci`, `supreme-court`, `high-courts`, `lok-sabha`, `rajya-sabha`, `governor` and `chief-minister`.
  - [x] Keep the Story 2.3 invariant: every Institution has power statements. Give each new slug 1–3 factual statements in `prisma/data/office-powers.ts` (2.3 rules: no value words, no trailing period, parallel Offices parallel). Extend `office-powers.test.ts` so it covers seed.ts slugs ∪ catalogue slugs. Any new Article cited must be in `ARTICLES_DATA` (that test already enforces it).
- [x] **T4 Seed `prisma/seed-offices.ts` + script `db:seed:offices`. Add it to `db:seed:all` after jurisdictions (AC 2).**
  - [x] One `$transaction` (timeout like `seed-jurisdictions.ts`).
  - [x] Upsert the new Institutions by slug, writing powers the same way seed.ts does (`OFFICE_POWERS`, line ~337).
  - [x] For each Office, find it by `catalogueKey`. Otherwise adopt the existing row with (institution, title, seatNo null) and stamp the key. Otherwise create it.
  - [x] Set `title, layer, tier, jurisdictionId, constitutionalBasis` (the basis only when the live value is null; never overwrite a hand-set one).
  - [x] Never touch `powers`, `powerStatements`, `historyFrom` or `appointedBy`/`removableBy` on an existing row.
  - [x] Check the counts inside the transaction against the file and throw on a mismatch, as 8.3 does.
  - [x] Never delete. A row that drops out of the file is reported, not removed.
  - [x] `seed-external-ids.ts` keeps creating its 9 Offices on a fresh DB. Make sure the order (external-ids before or after offices) does not create duplicates either way: both match on (institution, title, seatNo null).
- [x] **T5 Tests (AC 2, 4).**
  - [x] `prisma/data/__tests__/office-catalogue.test.ts`:
    - Literal expected counts per Layer and per Layer+Tier. Write the literals by hand from D-3/D-4/D-5, not computed from the file.
    - Unique keys and unique (institution, jurisdiction, title).
    - Every `jurisdiction` is `IN` or a `states-uts.json` code, and Union/Parliament rows are `IN`.
    - Every institution slug is in seed.ts or in `institutions`.
    - Head-of-UT rows equal 36, CM rows equal 31, HC rows equal 25 × 2.
    - No row is a seat or a District Office.
  - [x] `prisma/data/__tests__/seed-offices.integration.test.ts` (skipIf no `DATABASE_URL_TEST`, same pattern as `seed-jurisdictions.integration.test.ts`): a second run leaves the ids unchanged, the 9 pre-existing Offices are adopted rather than duplicated, and the Cabinet Secretary is Tier B.
  - [x] `lib/data/__tests__/coverage.test.ts`: a multi-holder Office with two open sourced Tenures counts once, as covered, and a catalogue Office with no Tenure counts in `positions`, not in `covered`.
- [x] **T6 Keep the visible app unchanged.**
  - [x] Do **not** run `seed:neo4j` after this seed. D16 puts only Tier A in Neo4j, and ~300 empty Offices would appear in the Power Explorer.
  - [x] Check that the Power Explorer graph (`/api/graph/*`) and graph search (4.1) return the same results before and after the seed on the rehearsal DB.
  - [x] Check that `/place/IN-xx` still lists seats only (`jurisdiction.ts` filters `seatNo: { not: null }`).
  - [x] If any of these changes, add `seatNo: null` + tier/layer filters where the reader is. Do not hide catalogue rows.
- [x] **T7 Rehearsal, deploy, docs (AC 4).**
  - [x] Rehearse on a copy of live `loktantra`: migrate, run the seed twice, run `getCoverage()`/the `/admin` report, and record the per-Layer/Tier numbers in Completion Notes.
  - [x] Deploy (direct): `migrate deploy`, then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-offices.ts`.
  - [x] Update `docs/etl-pipelines.md` or `docs/deployment.md` (where the seed order lives), CLAUDE.md "Commands", and the host `/home/ubuntu/CLAUDE.md` LokTantra row if the deploy steps change.

### Review Findings (2026-12-18)

Three layers ran: Blind Hunter, Edge Case Hunter and Acceptance Auditor. 11 patches, 6 defers (in `deferred-work.md`), and about 20 dismissed.

- [x] [Review][Patch] The count check counted every keyed row, so dropping or renaming a catalogue key failed the seed for good and the "dropped" report could never print. It now counts only the file's keys. [backend/prisma/seed-offices.ts]
- [x] [Review][Patch] A renamed key created a duplicate Office. Adoption now also matches a row whose key is no longer in the file. [backend/prisma/seed-offices.ts]
- [x] [Review][Patch] Adoption ignored the Jurisdiction and picked an arbitrary row when several matched. It now requires the same Jurisdiction (or none) and throws when more than one row matches. [backend/prisma/seed-offices.ts]
- [x] [Review][Patch] A future title drift between `OFFICE_QIDS` and the catalogue would make seed-external-ids create duplicates. A test now ties the two lists together. [backend/prisma/data/__tests__/office-catalogue.test.ts]
- [x] [Review][Patch] The integration test did not prove that a hand-set basis survives, because its value equalled the catalogue's. It now sets a distinct value, renames a key and drops a row, then checks all three. [backend/prisma/data/__tests__/seed-offices.integration.test.ts]
- [x] [Review][Patch] A catalogue Institution's parent must be a seed.ts Institution, so a parent listed later in the file cannot break the seed. [backend/prisma/data/__tests__/office-catalogue.test.ts]
- [x] [Review][Patch] The State Institutions shared with Delhi, J&K and Puducherry stated State-only powers (advise the Governor, State List police). These are now scoped "In a State". The SEC's `appointedBy` now names the Administrator for UTs. [backend/prisma/data/office-powers.ts, office-catalogue.json]
- [x] [Review][Patch] The Vacancy doc comment had been left above `Portfolio`. It is moved back. [backend/prisma/schema.prisma]
- [x] [Review][Patch] T7 had not documented the VM one-off seed order (seed-constitution, then seed-offices) or the warning not to re-run seed-neo4j. Both are now in the deployment doc and in a guard comment in `seed-neo4j.ts`. The quickstart is back to `db:seed`, then jurisdictions and offices. [docs/deployment.md, backend/scripts/seed-neo4j.ts]
- [x] [Review][Patch] epics.md was out of step with D-3/D-4/D-5. Updated: 9.3 has 31 CMs, 9.10 makes the Speaker Tier A, and 9.12 notes the HC court-to-States mapping. [_bmad-output/planning-artifacts/epics.md]
- [x] [Review][Patch] Story 8.3's integration test asserted that every Office is national Tier A, which is no longer true after 9.1. It is now scoped to non-catalogue Offices. [backend/prisma/data/__tests__/seed-jurisdictions.integration.test.ts]
- [x] [Review][Defer] Low-confidence UT Offices are to be confirmed when 9.10 loads holders. Also deferred: multi-holder Tenure handling in later adapters; Portfolio reader, check and suppression; powers on catalogue Positions (9.11); the 10-Position API cap; offices not catalogued (D-6 extended). See `deferred-work.md`.
- Dismissed, with reasons:
  - Positions carry no row provenance. By design: D11 puts provenance on fact rows, and the catalogue keeps its sources in the file.
  - The seed overwrites layer/tier/title. By design: the file is the source of truth, and only the basis is protected.
  - UTs are `kind STATE`. Verified by the seed run.
  - Multi-holder coverage is optimistic. This is D-1, marked with `ponytail:`.
  - The ISO codes follow the ISO 2023 change.
  - The new Article categories are valid `ArticleCategory` values, and the `…` abridgement is the file's existing convention.
  - A reviewer suggested re-running seed-neo4j after seed-offices. That contradicts D16 (Tier A only in Neo4j).
  - Leaders of Opposition are Tier A per 9.2's 48 h set, and a Vacancy covers a vacant LoP.

## Dev Notes

### Live state (prod, 2026-12-18)

Non-seat Positions, all with `jurisdiction = IN`:

| title | institution | layer/tier | basis | Tenures |
|---|---|---|---|---|
| President of India | president | UNION/A | Art. 52-62 | 18 |
| Vice President of India | vice-president | UNION/A | Art. 63-71 | 16 |
| Prime Minister of India | pm | UNION/A | Art. 74-75 | 18 |
| Chief Justice of India | supreme-court | UNION/A | — | 50 |
| Chief Election Commissioner of India | eci | UNION/A | — | 24 |
| Comptroller and Auditor General of India | cag | UNION/A | — | 0 |
| Cabinet Secretary of India | cabinet-secretary | UNION/**A → B** | — | 8 |
| Speaker of the Lok Sabha | lok-sabha | PARLIAMENT/A | — | 14 |
| Deputy Chairman of the Rajya Sabha | rajya-sabha | PARLIAMENT/A | — | 5 |

There are 23 Institutions; the state- and district-level ones are `governor`, `chief-minister`, `high-courts`, `district-collector` and `district-courts`. `wikidata-offices` (5.4) finds these 9 Offices through `ExternalId` (system `wikidata`), so adopting them in place keeps the feed working. Never re-create them.

### Code that reads Positions (check each after seeding)

- `lib/data/coverage.ts` (8.9) reads **all** Positions and groups them by Layer, Tier and State (it walks `jurisdiction` → STATE). New rows appear without code changes, which is why AC 4 is a test plus a rehearsal number. State Offices need their State Jurisdiction (not `IN`) for the per-State rows.
- `lib/data/jurisdiction.ts` reads seats only (`seatNo not null`, Houses).
- `lib/data/profiles.ts:29` uses `findFirst` by title. Check that the titles it looks up stay unique.
- `scripts/seed-neo4j.ts:222` loads every `seatNo: null` Position. That is why T6 says not to run it. When Epic 9 later needs Tier A Offices in the graph, filter on `tier: "A"` there (D16).
- `updater/adapters/sansad-ls.ts`, `rajya-sabha.ts` read seats by institution.

### Architecture guardrails

- D10: every Position has exactly one Institution, Jurisdiction, Layer and Tier (the columns are already NOT NULL for layer/tier; set `jurisdictionId` on every catalogue row).
- D11/P1: Portfolio carries `sourceId/sourceUpdatedAt/lastCheckedAt`, the same as Tenure. No reader exists yet, so the suppression contract test needs no change. The first `lib/data` reader of Portfolio (9.4/9.11) must use `withSuppression` and be classified there.
- D13: schema changes go in as migrations only. Never `db push` / `migrate dev` against the VM.
- Writes to fact rows go through the updater, but this is a seed of catalogue structure (Offices, not holders), the same as 8.3. **Create no Tenures or Vacancies here.**
- P7 codes: `IN`, `IN-xx` from `prisma/data/eci/states-uts.json`. Note `IN-CG`, `IN-OD`, `IN-TS` and `IN-UK` (ISO 2023).

### Previous story intelligence

- 8.3: seat seed pattern (upsert in one transaction, counts asserted inside it, rollback on mismatch); source file + Zod loader + literal-count test.
- 8.13: slots carry no meaning, so list members by State (supports D-1).
- 8.9: Coverage = covered ÷ (positions − vacant). A sourced holder needs both `sourceId` and `lastCheckedAt`. Every new Office is uncovered until 9.2+ fill it, which is the point of this story ("gaps visible").
- Recent commits are `feat(x.y): …`, `fix(x.y): review patches …` and `docs(x.y): … [skip ci]`; keep that style.

### Testing

- `npm test -w backend`, `npm run typecheck -w backend`, and `npm run typecheck -w frontend` (shared types are unchanged, but the DoD asks for both workspaces).
- Integration tests run only with `DATABASE_URL_TEST` (a DB whose name ends in `_test`).

### References

- CV-FR-2, Glossary Layer/Tier: `_bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md` §3, §4.1
- D10, D11, D16, P7, P9, V2, V6: `_bmad-output/planning-artifacts/architecture.md` (Part II)
- Story text and later dependents (9.2–9.12, 13.1): `_bmad-output/planning-artifacts/epics.md` (Epic 9)
- Quality review note "attach a committed list file; Portfolio uses tenureId": `review-epics-part2-quality.md:131`

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- Story context created 2026-12-18. The analysis of the PRD, architecture, epics, live DB and the 8.x stories is complete.
- **Catalogue:** 338 Offices: Union A 13, Union B 6, Parliament A 5, State A 123, State B 191. 12 new Institutions, each with power statements. Articles 239 and 280 were added to `POWER_ARTICLES` for them.
- **D-4 as checked:** SEC exists in all 36 (one common commissioner serves Ladakh, A&N, DNH & DD and Lakshadweep, but each UT has its own Office). Chandigarh's Adviser was renamed Chief Secretary in January 2025 (MHA). DNH & DD and Lakshadweep have an Adviser to the Administrator and no Chief Secretary or DGP, so these 2 × 2 Offices are absent, not invented. Delhi's police head is the Commissioner of Police. The Punjab and Haryana High Court sits under Chandigarh (its principal seat).
- **Citations:** UT CMs and ministers cite Art. 239AA (Delhi) and 239A (Puducherry); J&K's cite none (Reorganisation Act 2019). UT Speakers and UT SECs cite none (statute).
- **Seed:** idempotent. On a copy of live `loktantra`, the first run created 329 and adopted the 9 live Offices with their ids, Tenures and Wikidata ids; the second run kept all 338. The Cabinet Secretary moved from Tier A to B. The CJI, CAG, Speaker and Deputy Chairman received their citations (they were null before).
- **AC 4 rehearsal** (`getCoverage()` on the live copy, 2026-12-18): Union A 13 Offices, 3 covered (23.1%); Union B 6, 0 covered; Parliament A 793, 1 covered (the 8.11/8.13 imports are still waiting in the Review Queue); State A 123, 0 covered; State B 191, 0 covered. Per State, Maharashtra shows 4 Tier A and 6 Tier B State Offices. The admin report picks the new Offices up with no code change, and a test now covers multi-holder Offices.
- **T6:** the graph, graph search and Ask read Neo4j/ES, not Postgres Positions, and `jurisdiction.ts` reads seats only, so no public page changes. `/api/institutions/:slug` lists up to 10 Offices per Institution, so `governor` now lists catalogue Offices without holders. That is API-only and true. Do not run `seed:neo4j` (D16).
- **Tests:** written along with the code, not strictly red-first. Backend has 1244 passing (+ `office-catalogue` 7, `seed-offices.integration` 5 against the live copy, and coverage +1); frontend 273; both typecheck.
- **Deploy order:** `migrate deploy`, then `prisma/seed-constitution.ts` (upserts Articles 239 and 280), then `prisma/seed-offices.ts`.

### File List

New: `backend/prisma/data/office-catalogue.json`, `backend/prisma/data/office-catalogue.ts`, `backend/prisma/seed-offices.ts`, `backend/prisma/migrations/20261218090000_office_catalogue/migration.sql`, `backend/prisma/data/__tests__/office-catalogue.test.ts`, `backend/prisma/data/__tests__/seed-offices.integration.test.ts`

Modified: `backend/prisma/schema.prisma`, `backend/prisma/data/office-powers.ts`, `backend/prisma/data/__tests__/office-powers.test.ts`, `shared/src/data/constitution/articles-powers-data.ts`, `backend/src/lib/data/coverage.ts`, `backend/src/lib/data/__tests__/coverage.test.ts`, `backend/package.json`, `CLAUDE.md`, `docs/deployment.md`, `docs/database-schema.md`

## Change Log

- 2026-12-18: Story created and implemented; status review.
- 2026-12-18: Code review: 11 patches applied, 6 deferred; status done after deploy.
