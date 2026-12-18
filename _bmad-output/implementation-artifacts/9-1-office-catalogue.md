# Story 9.1: Office Catalogue

Status: ready-for-dev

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

- [ ] **T1 Schema migration (AC 2, 3).** Run `npm run db:migrate -w backend -- --create-only --name office_catalogue` against a local DB and review the SQL. Additive only, so no backup is required (CLAUDE.md), but taking one is harmless.
  - [ ] `Position.catalogueKey String? @unique`. It is the idempotency key, because `@@unique([institutionId, jurisdictionId, seatNo])` does not constrain Offices (NULL seatNo). Seats keep it null.
  - [ ] `Portfolio { id, tenureId → Tenure (onDelete: Cascade), ministry String, startDate DateTime, endDate DateTime?, startDateApproximate Boolean @default(false), sourceId → Source? (SetNull), sourceUpdatedAt?, lastCheckedAt?, createdAt }`, with `@@unique([tenureId, ministry, startDate])`, `@@index([tenureId])` and `@@index([sourceId])`. Add back-relations `Tenure.portfolios` and `Source.portfolios`. Dates follow P9: ISO day + approximate flag, like Tenure. A reshuffle closes a row (`endDate`) and never overwrites it (9.4 AC 2 relies on that).
- [ ] **T2 Catalogue file + loader (AC 1).** Add `prisma/data/office-catalogue.json` and `prisma/data/office-catalogue.ts`, which is Zod-strict and parsed at import, like `prisma/data/eci/index.ts`.
  - [ ] Shape: `{ sources: [{ publisher, title, url, retrievedOn, licenceNote }], institutions: [...new Institutions, see T3], offices: [{ key, title, institution, jurisdiction, layer, tier, constitutionalBasis: string|null, multiHolder: boolean, sourceRef: number }] }`.
  - [ ] Key format: `union.<slug>`, `parliament.<slug>`, `state.<IN-xx>.<slug>`, `hc.<court-slug>.<chief-justice|judges>`.
  - [ ] Every row is enumerated explicitly, so the file is the reviewable list. A one-off generator script is fine, but commit only the JSON.
  - [ ] The 9 live Offices take exactly their current titles and institutions (see "Live state"), so the seed adopts them instead of duplicating them.
  - [ ] Constitutional Citation uses the existing style (`Art. 52-62`, `Art. 324`). Statutory Offices get `null` here. Their statute belongs in the Institution's power statements (`statute(...)`), not in `constitutionalBasis`.
- [ ] **T3 New Institutions.** The catalogue needs Institutions that do not exist yet. Proposed slugs are below; keep them minimal.
  - [ ] Union: `finance-commission`, `nhrc`, `cvc`, `cic`, `rbi`, `central-secretariat`.
  - [ ] State: `ut-administrator` (LG/Administrator, Art. 239), `state-council-of-ministers`, `state-legislative-assembly`, `state-government` (Chief Secretary), `state-police` (DGP), `state-election-commission` (Art. 243K).
  - [ ] Reuse `council-of-ministers`, `eci`, `supreme-court`, `high-courts`, `lok-sabha`, `rajya-sabha`, `governor` and `chief-minister`.
  - [ ] Keep the Story 2.3 invariant: every Institution has power statements. Give each new slug 1–3 factual statements in `prisma/data/office-powers.ts` (2.3 rules: no value words, no trailing period, parallel Offices parallel). Extend `office-powers.test.ts` so it covers seed.ts slugs ∪ catalogue slugs. Any new Article cited must be in `ARTICLES_DATA` (that test already enforces it).
- [ ] **T4 Seed `prisma/seed-offices.ts` + script `db:seed:offices`. Add it to `db:seed:all` after jurisdictions (AC 2).**
  - [ ] One `$transaction` (timeout like `seed-jurisdictions.ts`).
  - [ ] Upsert the new Institutions by slug, writing powers the same way seed.ts does (`OFFICE_POWERS`, line ~337).
  - [ ] For each Office, find it by `catalogueKey`. Otherwise adopt the existing row with (institution, title, seatNo null) and stamp the key. Otherwise create it.
  - [ ] Set `title, layer, tier, jurisdictionId, constitutionalBasis` (the basis only when the live value is null; never overwrite a hand-set one).
  - [ ] Never touch `powers`, `powerStatements`, `historyFrom` or `appointedBy`/`removableBy` on an existing row.
  - [ ] Check the counts inside the transaction against the file and throw on a mismatch, as 8.3 does.
  - [ ] Never delete. A row that drops out of the file is reported, not removed.
  - [ ] `seed-external-ids.ts` keeps creating its 9 Offices on a fresh DB. Make sure the order (external-ids before or after offices) does not create duplicates either way: both match on (institution, title, seatNo null).
- [ ] **T5 Tests (AC 2, 4).**
  - [ ] `prisma/data/__tests__/office-catalogue.test.ts`:
    - Literal expected counts per Layer and per Layer+Tier. Write the literals by hand from D-3/D-4/D-5, not computed from the file.
    - Unique keys and unique (institution, jurisdiction, title).
    - Every `jurisdiction` is `IN` or a `states-uts.json` code, and Union/Parliament rows are `IN`.
    - Every institution slug is in seed.ts or in `institutions`.
    - Head-of-UT rows equal 36, CM rows equal 31, HC rows equal 25 × 2.
    - No row is a seat or a District Office.
  - [ ] `prisma/data/__tests__/seed-offices.integration.test.ts` (skipIf no `DATABASE_URL_TEST`, same pattern as `seed-jurisdictions.integration.test.ts`): a second run leaves the ids unchanged, the 9 pre-existing Offices are adopted rather than duplicated, and the Cabinet Secretary is Tier B.
  - [ ] `lib/data/__tests__/coverage.test.ts`: a multi-holder Office with two open sourced Tenures counts once, as covered, and a catalogue Office with no Tenure counts in `positions`, not in `covered`.
- [ ] **T6 Keep the visible app unchanged.**
  - [ ] Do **not** run `seed:neo4j` after this seed. D16 puts only Tier A in Neo4j, and ~300 empty Offices would appear in the Power Explorer.
  - [ ] Check that the Power Explorer graph (`/api/graph/*`) and graph search (4.1) return the same results before and after the seed on the rehearsal DB.
  - [ ] Check that `/place/IN-xx` still lists seats only (`jurisdiction.ts` filters `seatNo: { not: null }`).
  - [ ] If any of these changes, add `seatNo: null` + tier/layer filters where the reader is. Do not hide catalogue rows.
- [ ] **T7 Rehearsal, deploy, docs (AC 4).**
  - [ ] Rehearse on a copy of live `loktantra`: migrate, run the seed twice, run `getCoverage()`/the `/admin` report, and record the per-Layer/Tier numbers in Completion Notes.
  - [ ] Deploy (direct): `migrate deploy`, then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx tsx prisma/seed-offices.ts`.
  - [ ] Update `docs/etl-pipelines.md` or `docs/deployment.md` (where the seed order lives), CLAUDE.md "Commands", and the host `/home/ubuntu/CLAUDE.md` LokTantra row if the deploy steps change.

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

### File List
