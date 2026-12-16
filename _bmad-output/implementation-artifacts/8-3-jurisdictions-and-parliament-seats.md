# Story 8.3: Jurisdictions and Parliament Seats

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As Neha,
I want every State and Lok Sabha Constituency, and every seat in Parliament, to exist with official codes,
so that I can find mine and gaps are visible.

Implements CV-FR-1 (States, PCs), CV-FR-2 (seats); D10, P7, V2, V6, D13; M1.

## Acceptance Criteria

(From epics.md Story 8.3; the sub-points after each are the testable detail the analysis added.)

1. `Jurisdiction` (kind, code, parentId, validFrom, validTo) and `JurisdictionAlias` (name, lang, script) tables exist; codes follow P7 (`IN`, `IN-RJ`, `PC-IN-RJ-<no>`).
   - `Jurisdiction.code` is `@unique`; `kind` is a Prisma enum `JurisdictionKind { INDIA STATE DISTRICT AC PC LOCAL }` (`LOCAL` reserved, never written in this story; `DISTRICT` and `AC` are declared now so Epic 11 needs no enum migration).
   - Self-reference `parentId` (relation `JurisdictionTree`), `@@index([parentId])`, `@@index([kind])`.
   - `JurisdictionAlias(id, jurisdictionId → Jurisdiction onDelete Restrict, name, lang, script, @@unique([jurisdictionId, name, lang]), @@index([name]))`. Seeded aliases: the English official name for every State/UT and PC (`lang "en"`, `script "Latn"`). Hindi names are out of scope unless the ECI file carries them (see Questions).
2. Seeded from a committed ECI file with its Source: India, 36 States/UTs, 543 current Lok Sabha Constituencies with SC/ST reservation (count asserted by test).
   - Test asserts exactly: 1 `INDIA`, 36 `STATE` (28 States + 8 UTs), 543 `PC`, and PC reservation counts match the file (the file's own SC and ST totals are asserted as literals in the test, taken from the ECI source, not computed from the same file).
   - Every PC's `parentId` is its State/UT Jurisdiction; every State's `parentId` is India.
3. Existing `StateUT` and `Constituency` rows reference `Jurisdiction` (backfilled); `Position` gains `jurisdictionId`, `layer`, `tier`, `historyFrom`, existing Positions backfilled.
   - `StateUT.jurisdictionId` and `Constituency.jurisdictionId`: nullable `String? @unique`, FK to `Jurisdiction`, onDelete Restrict. After the seed, no `StateUT` row has a null `jurisdictionId` (test).
   - `Position.jurisdictionId String?`, `layer PositionLayer`, `tier PositionTier`, `historyFrom Int?` (year). Enums below.
4. Seat Positions created: 543 Lok Sabha seats and 245 Rajya Sabha seats (233 by State per the Fourth Schedule, 12 nominated under India), Tier A, counts asserted.
   - Test asserts 543 + 233 + 12 = 788 seat Positions, each Tier A, layer PARLIAMENT, with the 233 split per State equal to the Fourth Schedule file, and the 12 nominated seats on the India Jurisdiction.
5. `Vacancy` table (positionId, from, to, provenance columns). Jurisdictions have no delete path; closing sets `validTo`.
   - No code path deletes a `Jurisdiction` (no `delete`/`deleteMany` in `src/`, asserted by a grep-style test or a lint rule; FKs are `Restrict`). A helper `closeJurisdiction(code, validTo)` is the only mutation besides upsert-from-seed.

## Tasks / Subtasks

- [x] Task 1: Committed source files (AC: #2, #4)
  - [x] 1.1 Create `backend/prisma/data/eci/` (the directory `backend/prisma/data/` exists and holds only `office-powers.ts` and `__tests__/`; follow its pattern of typed `.ts` data modules, but use `.json` for bulk rows so they diff and re-import cleanly). Files: `states-uts.json`, `lok-sabha-pcs.json`, `rajya-sabha-seats.json`, each shaped `{ source: {...}, rows: [...] }` (shapes below).
  - [x] 1.2 Fill `lok-sabha-pcs.json` from the ECI Delimitation Order 2008 constituency list (current for the 2024 general election); fill `rajya-sabha-seats.json` from the Fourth Schedule to the Constitution. Record the real source URL and retrieval date in each file's `source` block. Do not type numbers from memory.
  - [x] 1.3 Loader module `backend/prisma/data/eci/index.ts` with Zod schemas (`.strict()`) that parse the three files at import; a malformed file fails the seed and the tests.
- [x] Task 2: Schema and migration (AC: #1, #3, #5)
  - [x] 2.1 Edit `backend/prisma/schema.prisma`: models `Jurisdiction`, `JurisdictionAlias`, `Vacancy`; enums; new columns (below). Do not remove `StateUT.code`, `Constituency.stateCode` or any existing column.
  - [x] 2.2 Generate with `npx prisma migrate dev --create-only --name jurisdiction_spine` (Story 8.1 workflow) so the migration directory sorts after `<ts>_drop_person_contact` (Story 8.2). If 8.2 is not merged yet, rebase onto it and regenerate the timestamp; never hand-pick a timestamp earlier than 8.2's. Review the SQL by hand.
  - [x] 2.3 Backfill in the same migration SQL, not in the seed (below): `Position.layer`/`tier` for existing rows, so `NOT NULL` can be applied. Run `backend/scripts/backup-db.sh` first (8.1) because the migration rewrites `Position`.
- [x] Task 3: Seed (AC: #2, #3, #4)
  - [x] 3.1 New `backend/prisma/seed-jurisdictions.ts` + script `"db:seed:jurisdictions": "tsx prisma/seed-jurisdictions.ts"`; add it to `db:seed:all` after `db:seed` (needs `Institution` slugs `lok-sabha`, `rajya-sabha` and `StateUT` rows from `prisma/seed.ts`).
  - [x] 3.2 Idempotent upserts keyed by `code` (Jurisdiction), `(institutionId, jurisdictionId, seatNo)` (seat Position). Re-running changes nothing (test).
  - [x] 3.3 Link `StateUT.jurisdictionId` and any existing `Constituency.jurisdictionId`.
- [x] Task 4: Reader safety, so 788 new Positions do not break existing pages (AC: #4)
  - [x] 4.1 `lib/data/institutions.ts`: `getInstitutionTree()` uses `include: { positions: true }` and `getInstitutionBySlug` loads `positions` ordered by title: both would now return 543 / 245 seat rows under Lok Sabha / Rajya Sabha. Filter seat Positions out (`where: { seatNo: null }`) in both; update `institutions` tests.
  - [x] 4.2 `scripts/seed-neo4j.ts` (all Positions are MERGEd as nodes) and the Neo4j sync: see Neo4j section; exclude seat Positions.
- [x] Task 5: Tests (AC: all) in `backend/prisma/data/__tests__/` (vitest `include` already globs `prisma/**/*.test.ts`)
  - [x] 5.1 File-level tests (pure, no DB): counts, uniqueness, reservation values, Fourth Schedule sum, code format.
  - [x] 5.2 DB-level seeding test, gated like the Neo4j integration tests with `describe.skipIf(!process.env.DATABASE_URL_TEST)`; after 8.1, CI runs `migrate deploy` on an empty DB, so wire the env var in `ci.yml` and run the seed in that step.
- [x] Task 6: Verify (AC: all)
  - [x] 6.1 `npm run lint`, `tsc`, `npm test -w backend` green; `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --exit-code` empty; run migration on a restored copy of a fresh backup first, never first on live.

## Dev Notes

### Analysis of current code (read before editing)

**Schema today (`backend/prisma/schema.prisma`):**
- `StateUT` (line ~452): `id, name @unique, code @unique, type ("state"|"ut"), capital, lsSeats, rsSeats, assemblySeats, reservedSC, reservedST, formedOn?, abolishedOn?, districts, constituencies`. 36 rows seeded by `prisma/seed.ts` (upsert on `code`). Their `code` is a legacy two-letter code that is NOT always ISO 3166-2:IN (e.g. `OD` Odisha vs ISO `OR`, `UK` Uttarakhand vs ISO `UT`, `CG` vs `CT`, `DD` vs `DH`, `TS` Telangana is ISO `TG` in current ISO but `TS` historically). `Person.stateCode` and `Constituency.stateCode` hold these legacy codes. Do not change `StateUT.code`; map it.
- `Constituency` (line ~484): `name, number?, type (string), stateCode FK→StateUT.code, reservedFor?, totalVoters?, delimitation?, validFrom?, validTo?`, relations `pinCodes`, `electionResults`, `elections`; `@@unique([name, stateCode, type])`. **No code in `backend/src`, `scripts` or `prisma/*.ts` creates `Constituency` rows** (grep for `constituency.create|upsert` is empty); readers are `ElectionResult`, `ElectionCandidate` (`lib/data/elections.ts`, `profiles.ts`, `representatives.indexer.ts`) and `PinCode`. Live rows may therefore be zero; the dev must check the count on the live DB through `psql` in their own session before writing the backfill and record the number in Completion Notes. The backfill must still be correct for N rows.
- `District` and `PinCode` are not touched by this story (LGD import is Epic 11; PIN mapping is S3/12.10). Do not add `District.jurisdictionId` here.
- `Position` (line ~313): `id, title, institutionId (required), constitutionalBasis?, appointedBy?, removableBy?, tenure?, powers[], powerStatements Json, tenures[]`, `@@index([institutionId])`. **No unique constraint** other than `id`, so seat Positions need their own key (decision below).
- `Tenure` unique `(personId, positionId, startDate)`; `lib/updater/rules/tenure.ts` line 32 states "every Position is one seat today; add a seat count to Position when a multi-holder office is seeded". This story keeps that rule true by making each seat its own Position (one holder at a time), so the overlap rule needs no change.
- `Institution`: `slug` unique. Seat Positions attach to Institution slug `lok-sabha` and `rajya-sabha` (both seeded in `prisma/seed.ts` ~line 317).
- Existing Positions are created only by `prisma/seed-external-ids.ts` (the 9 national offices from `OFFICE_QIDS` in `lib/updater/adapters/wikidata-offices.ts`) and, indirectly, nothing else; `prisma/seed.ts` line ~778 only looks one up by title. Wikidata-office Positions also include Speaker of the Lok Sabha under Institution `lok-sabha`, so a title-only lookup `findFirst({ institutionId, title })` in `seed-external-ids.ts` must keep working: seat Position titles must never equal an `OFFICE_QIDS` title (use "Member of Lok Sabha" / "Member of Rajya Sabha").

**Readers of the touched models (all must still compile and behave):**
- `StateUT`: `routes/views/representatives.ts:9`, `routes/elections.ts:49,59`, `lib/data/elections.ts:33,37`, `prisma/seed.ts:52`, `prisma/seed-political.ts:17`, `lib/graph-ontology.ts:70` (comment only). All read scalar columns; adding a nullable column is safe. `findMany` without `select` will now also return `jurisdictionId`; check `routes/elections.ts` and `views/representatives.ts` response schemas (Zod `.strict()` output would reject an extra key) and `select` explicitly if needed.
- `Constituency`: `ElectionResult`/`ElectionCandidate` includes in `lib/data/elections.ts`, `lib/data/profiles.ts:125`, `search/indexers/representatives.indexer.ts:49`, `lib/services/discovery.service.ts:40-49` (via `PinCode`), `lib/graph-ontology.ts:69` (comment: a `:Constituency` Neo4j node is declared in the ontology, but nothing syncs it).
- `Position`: `lib/data/institutions.ts` (`getInstitutionBySlug` take 10 ordered by title; `getInstitutionTree` `positions: true`; **regression risk**, Task 4), `lib/data/profiles.ts:27` (`getOfficeProfile`, selects explicit columns, safe), `lib/neo4j/tenure-sync.ts` (selects `title`, `constitutionalBasis`), `scripts/seed-neo4j.ts:221` (`findMany` all Positions), `lib/updater/*` (`apply`, `rules/tenure.ts` use `positionId` only), `prisma/seed-external-ids.ts`, `prisma/seed.ts:778`. Fake-Prisma test helpers `lib/updater/__tests__/fake-prisma.ts` mock `position`: add the new columns only if a test asserts them; they should not need change.

### Decisions this story makes (the epic leaves them open)

1. **Codes (P7).** `Jurisdiction.code`: India `IN`; State/UT `IN-<ISO 3166-2 subdivision>` (e.g. `IN-RJ`); PC `PC-IN-<ISO state code>-<ECI PC number>` where the ECI PC number is the number within the State (ECI numbers PCs 1..n per State/UT). The ISO code for each of the 36 States/UTs comes from `states-uts.json` (a column `isoCode`, plus `legacyCode` equal to today's `StateUT.code`, which is the join key to `StateUT`). Take ISO codes from the ISO 3166-2:IN list and cite it in the file's `source`; flag disagreements in Questions.
2. **Seat Positions need a stable key.** Add `Position.seatNo Int?` with `@@unique([institutionId, jurisdictionId, seatNo])` (Postgres treats NULLs as distinct, so existing rows with null `seatNo` are unaffected). `seatNo` is `1` for a Lok Sabha seat (one Position per PC, its `jurisdictionId` is the PC Jurisdiction), `1..n` for Rajya Sabha seats of a State (`jurisdictionId` = the State), `1..12` for the nominated seats (`jurisdictionId` = India). Rajya Sabha seat numbers are slots, not a stable identity of a member; document that in a schema comment. `seatNo` also marks "this Position is a seat" for the reader filters in Task 4. This is one column beyond the epic text, added because idempotent seeding and AC4's counts cannot be keyed otherwise; record it in the epic as a note if Kush objects.
3. **Titles.** LS: `Member of Lok Sabha, <PC name> (<State name>)`. RS by State: `Member of Rajya Sabha, <State name> (seat <n>)`. Nominated: `Member of Rajya Sabha, nominated (seat <n>)`. Constitutional basis: `Art. 81` (LS), `Art. 80` (RS elected and nominated, as in the Institution rows).
4. **Enums.**
   ```
   enum PositionLayer { UNION PARLIAMENT STATE DISTRICT LOCAL_BODY }   // PRD Glossary "Layer"
   enum PositionTier  { A B }                                          // PRD Glossary "Tier"
   ```
   Seat Positions: `PARLIAMENT`, `A`.
5. **Backfill of existing Positions (in the migration SQL).** Add the columns nullable, `UPDATE`, then set `NOT NULL`:
   - `layer`: from the Position's `Institution`: slugs `lok-sabha`, `rajya-sabha`, `parliament` → `PARLIAMENT`; else `Institution.level` `central` → `UNION`, `state` → `STATE`, `district` → `DISTRICT`, `local` → `LOCAL_BODY`.
   - `tier`: `A` for every existing row (all existing Positions are the national offices in `OFFICE_QIDS`: President, VP, PM, Speaker, CEC, CJI, etc., all PRD Tier A). The migration asserts it: `DO $$ ... RAISE EXCEPTION` if any existing row's institution level is `state`, `district` or `local` and has no explicit mapping, so a surprise live row stops the migration instead of getting a guessed tier.
   - `jurisdictionId`: India Jurisdiction for existing `UNION`/`PARLIAMENT` rows. Because the India row is created by the seed and not the migration, either insert the India row in the migration (preferred, one deterministic `INSERT ... ON CONFLICT (code) DO NOTHING` for `code='IN'`), or leave `jurisdictionId` null and have the seed fill it. Choose the first; the seed's upsert on `code` then finds it. `jurisdictionId` stays nullable in the schema (state-level Offices arrive in later epics); a test asserts no Tier A existing Position is left null.
   - `historyFrom`: leave null for all rows. Null means "history start not yet recorded". Seat Positions also get null until Story 8.12 sets it from the Lok Sabha history source; do not guess 1952 (see Questions).
6. **`Vacancy` model (V2).** `Vacancy { id, positionId → Position (Restrict), from DateTime, to DateTime?, sourceId String?, sourceUpdatedAt DateTime?, lastCheckedAt DateTime?, createdAt }`, `@@index([positionId, from, to])`. Naming: the Prisma field names `from`/`to` are legal but collide with SQL keywords; use `@map("from_date")`/`@map("to_date")` and field names `startsOn`/`endsOn`... then the story text "from, to" is satisfied by the column semantics; if the dev prefers literal `from`/`to`, quote them in the migration SQL (Prisma does this automatically). `sourceId` has no FK in this story: the `Source` register is built in 8.4, which adds the FK in its migration (note it in the schema comment, and add the FK there). "Provenance columns" here = `sourceId`, `sourceUpdatedAt`, `lastCheckedAt` (D11). No rows are written and no reader exists yet (Coverage reads it in 8.9).
7. **Validity dates.** `Jurisdiction.validFrom DateTime?`, `validTo DateTime?` (nullable: the epic lists them but the ECI file may not give a date for every row). India: `validFrom` the commencement of the Constitution (see Questions). States/UTs: `StateUT.formedOn` where already set, else null. PCs: the date the 2008 Delimitation Order came into force per the ECI source; record in the file.
8. **Existing Constituency rows backfill.** For each existing `Constituency` with `type = 'lok_sabha'` (check the real values in the live DB; `seed-political.ts` uses `"lok_sabha"` for election type): match to a PC row by `(stateCode via StateUT.legacyCode, number)` first, then by normalized name; set `jurisdictionId`. Rows that match neither are listed in the seed output and left null (no guessing, no creation of orphan Jurisdictions). Assembly-type rows are left null (AC Jurisdictions arrive in Epic 11; `kind AC` is declared but unused here). The seed prints counts matched / unmatched and the test asserts matched = existing LS rows when run on a DB that has them.

### Committed data files (what they must hold)

Location: `backend/prisma/data/eci/`. Each file begins with a `source` block, validated by Zod:
```
source: { publisher, title, url, retrievedOn (YYYY-MM-DD), licenceNote }
```
- `states-uts.json` rows (36): `{ name, kind: "state"|"ut", isoCode: "IN-RJ", legacyCode: "RJ", lgdCode: string|null }`. `legacyCode` and `name` must equal the 36 rows in `prisma/seed.ts` (a test asserts the match, so the two cannot drift). `lgdCode` null unless taken from the LGD source (D10 names LGD for states); see Questions.
- `lok-sabha-pcs.json` rows (543): `{ stateIso: "IN-RJ", number: 1, name: "Ganganagar", reservation: "GEN"|"SC"|"ST" }`. The 543 are those in force for the 2024 general election (ECI Delimitation Order 2008; Jammu & Kashmir 5 and Ladakh 1 after 2019). Key `(stateIso, number)` unique.
- `rajya-sabha-seats.json`: `{ states: [{ stateIso, seats }], nominated: 12 }`, from the Fourth Schedule (as amended; cite the amending Act for J&K, Telangana, Ladakh). **Do not invent or recall per-State numbers: transcribe from the Fourth Schedule at a cited URL (e.g. the India Code or Legislative Department text of the Constitution) and record the URL and retrieval date.** Sum must be 233; Union Territories without RS seats (Chandigarh, A&N, DNHDD, Lakshadweep, Ladakh) are absent.
- Cross-check test: `prisma/seed.ts` `statesData[].lsSeats` (sums to 543) and `rsSeats` (sums to 233 in the current file) must equal the file counts per State. If they disagree, the committed official file wins; correct `seed.ts` in this story (small edit to the numbers) and note it in Completion Notes.

### Seeding algorithm (`prisma/seed-jurisdictions.ts`)

1. Parse the three files (Zod). Load `Institution` ids for `lok-sabha`, `rajya-sabha`; throw with a "run the main seed first" message if missing (same pattern as `seed-external-ids.ts`).
2. In one `prisma.$transaction` (about 620 upserts; use `createMany({ skipDuplicates })` for aliases): upsert India; upsert 36 States with `parentId` = India; upsert 543 PCs with `parentId` = State; aliases (English).
3. Link `StateUT.jurisdictionId` by `legacyCode`; link existing `Constituency` rows (decision 8).
4. Upsert 788 seat Positions via the unique key (decision 2): `where: { institutionId_jurisdictionId_seatNo: {...} }`, `update: { title, layer, tier }`, `create: {... }`. Do not overwrite `powers`, `powerStatements`, `historyFrom` in `update` (later stories own them).
5. Print counts per kind and per seat group; exit non-zero if any asserted count differs.
6. Closing is never done by the seed: it only creates and updates. `closeJurisdiction(code, validTo)` lives in `backend/src/lib/data/jurisdiction.ts` (the file the architecture tree names for the Jurisdiction reader, II-6.1); keep it to the close helper and a `getJurisdictionByCode` plus child list, because Story 8.9/8.14 build on it.

### Neo4j sync impact

- `worker/neo4j-sync.ts` and `lib/neo4j/tenure-sync.ts` sync a Position node only through a Tenure (`MERGE (pos:Position {id})` when a `HOLDS_POSITION` edge is written; they read only `title` and `constitutionalBasis`). A seat Position with no Tenure creates nothing in Neo4j, so the new rows do not affect the incremental sync. New Position columns are not projected; no change to the sync Cypher.
- `scripts/seed-neo4j.ts` (line 221) reads **every** Position and MERGEs a node plus `PART_OF` edge. Without a filter, 788 empty seat nodes would flood the Power graph (D16 intends only Tier A *Offices and their holders* in the Power graph, but seat slots without holders add noise and slow the layout). Change it to `where: { seatNo: null }` and note in a comment that seat Positions reach Neo4j only through a Tenure. Result: when 8.11 attaches an MP Tenure to a seat Position, the sync creates that one node with the long seat title; decide in 8.11 whether the graph should instead collapse MPs into the Institution node (open question for 8.11, not here).
- No `Jurisdiction` node is created in Neo4j (D16: district and place data stay in Postgres).

### Testing standards

- Vitest in the Node environment; pure tests need no DB. Put them in `backend/prisma/data/__tests__/eci-files.test.ts` (matches the existing `office-powers.test.ts` location and the `prisma/**/*.test.ts` include).
- Asserted counts (the AC's "count asserted by test"): states 36 (28 + 8), PCs 543, seat Positions 788, RS by State sum 233, nominated 12. Assert reservation totals against literals from the ECI source (write the literal numbers in the test with a comment citing the source page), not computed from the same JSON.
- Format tests: every PC code matches `^PC-IN-[A-Z]{2}-\d{1,2}$`, state codes `^IN-[A-Z]{2}$`; no duplicates; every `stateIso` of a PC exists in `states-uts.json`; PC numbers per state are contiguous 1..n and n equals `lsSeats` in `seed.ts`.
- DB test (skipped without a DB): run the seed twice, assert counts unchanged and row ids unchanged; assert `StateUT.jurisdictionId` non-null for all 36; assert no `Jurisdiction` delete exists (`grep -rn "jurisdiction\.delete" backend/src` returns nothing, done as a test reading the files); assert migrated existing Positions have `layer` and `tier` set.
- Update tests of changed readers (`lib/data/institutions`, elections routes) per the project rule: Zod validation, `app.inject`, selective `select`.
- Definition of Done (epics Part II intro): lint, `tsc`, tests green in both workspaces; schema change shipped as a migration; P3 suppression test does not apply (no Fact reader added here: `jurisdiction.ts` returns structure, not Facts).

### Project Structure Notes

- New: `backend/prisma/data/eci/{states-uts.json,lok-sabha-pcs.json,rajya-sabha-seats.json,index.ts}`, `backend/prisma/seed-jurisdictions.ts`, `backend/src/lib/data/jurisdiction.ts`, `backend/prisma/migrations/<ts>_jurisdiction_spine/`, tests under `backend/prisma/data/__tests__/`.
- Changed: `backend/prisma/schema.prisma`, `backend/package.json` (script), `backend/prisma/seed.ts` only if the numbers disagree, `backend/src/lib/data/institutions.ts`, `backend/scripts/seed-neo4j.ts`, `.github/workflows/ci.yml` only to run the seed for the DB test.
- II-6.1 names the migration `<ts>_jurisdiction_spine` (D10); keep that name. Ordering: after `0_init` (8.1) and `<ts>_drop_person_contact` (8.2). This story does not read or depend on 8.2's code.
- Variance from D10 text: D10 says `District` also references `Jurisdiction` and `StateUT` carries LGD codes; AC3 of this story limits the references to `StateUT` and `Constituency`. `District.jurisdictionId` and LGD district rows are left for Epic 11 (S4) so this migration stays small.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.3 and "II Stories" intro (Definition of Done, path note, exposure rule)]
- [Source: _bmad-output/planning-artifacts/architecture.md#D10, #D13, #D16, #P7, #II-6.1, #V2, #V6]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md#CV-FR-1, #CV-FR-2, Glossary Layer/Tier/Coverage]
- [Source: backend/prisma/schema.prisma models StateUT, Constituency, Position, Tenure, District, PinCode]
- [Source: backend/prisma/seed.ts (statesData, institutions), backend/prisma/seed-external-ids.ts, backend/scripts/seed-neo4j.ts, backend/src/lib/data/institutions.ts, backend/src/lib/neo4j/tenure-sync.ts, backend/src/lib/updater/rules/tenure.ts]
- [Source: CLAUDE.md (project rules: Zod on all routes, backend owns DB, tests per route)]
- Stories 8.1 (migration workflow, `backup-db.sh`) and 8.2 (previous migration) in epics.md

## Questions

1. **Official sources and licence.** Which exact ECI document is the committed PC file taken from (Delimitation Order 2008 schedule, ECI "Constituencies" list, or the 2024 statistical report)? Confirm it may be redistributed in a public repo (`lok-tantra` is public) and record the licence note.
2. **ISO vs legacy state codes.** Confirm `IN-` codes use current ISO 3166-2:IN (e.g. Telangana `IN-TG`, Odisha `IN-OR`, Uttarakhand `IN-UT`), while `StateUT.code` keeps legacy values. P7 says ISO; ISO changed some codes over time, so pick one reference list and date it.
3. **Validity dates.** India `validFrom`: 1947-08-15 or 1950-01-26? PC `validFrom`: Delimitation Order 2008 date or the first election held under it (2009)? J&K and Ladakh PCs changed in 2019/2022 delimitation: does J&K get a different `validFrom`? Nothing is invented in code; the file must carry whatever the source states.
4. **`historyFrom` for seats.** Leave null until 8.12, or set Lok Sabha seats to 1952 and Rajya Sabha to 1952 now? A PC's own history starts at delimitation, not 1952; Kush to decide. The story defaults to null.
5. **LGD state codes.** D10 says LGD codes for states. Include `lgdCode` now (needs an LGD download, captcha-gated per CV-FR-1) or leave null until the Epic 11 LGD import?
6. **Hindi aliases.** Does the ECI file give Hindi names? Default here: English aliases only; Hindi comes with 8.4 `PersonAlias`/place-alias work or the LGD import.
7. **`seatNo` column.** The story adds `Position.seatNo` (not in the epic or D10) to key idempotent seat upserts and to mark seat Positions for reader filters. Acceptable, or prefer a `kind` column / separate `Seat` table?
8. **Existing Constituency rows.** Count and `type` values on the live DB are unknown to this story (nothing in the repo writes them); dev records them before the backfill. If there are assembly-type rows, confirm leaving them unlinked until Epic 11.
9. **Rajya Sabha seat counts.** The 233 total is from the epic; per-State values are to be transcribed from the Fourth Schedule (current as amended). The `rsSeats` in `prisma/seed.ts` sums to 233 but is unverified against the Schedule; discrepancies are fixed in the seed in this story.
10. **8.11 graph shape.** With one Position per seat, a MP Tenure creates one Neo4j Position node per seat. Confirm in 8.11 whether the Power graph should group seats under the Institution.

### Review Findings

Code review 2026-12-16. 1 decision (resolved), 8 patch, 7 defer, rest dismissed. Live check (read-only): all three migrations applied, 797 Positions all under central Institutions, `Constituency` empty.

- [x] [Review][Decision] PC and State lists cite Wikipedia, not an ECI file (AC 2) — Kush 2026-12-16: keep, label the source honestly, re-verify against ECI later (deferred)
- [x] [Review][Patch] `seed.ts` Tenure lookup by title could hit a seat Position: `seatNo: null` [backend/prisma/seed.ts]
- [x] [Review][Patch] `seed-external-ids.ts` office lookup `seatNo: null`, and throws when Jurisdiction IN is missing instead of creating an Office with no Jurisdiction [backend/prisma/seed-external-ids.ts]
- [x] [Review][Patch] Office profile served seat Positions as empty Offices: `getOfficeProfile` reads `seatNo: null` only [backend/src/lib/data/profiles.ts]
- [x] [Review][Patch] Seed count check ran after commit: now inside the transaction, a mismatch rolls back [backend/prisma/seed-jurisdictions.ts]
- [x] [Review][Patch] `closeJurisdiction` silently moved an existing close: rejects an already-closed Jurisdiction [backend/src/lib/data/jurisdiction.ts]
- [x] [Review][Patch] Tests: institution readers filter `seatNo: null`; `closeJurisdiction` (open, unknown, closed, before validFrom) [backend/src/lib/data/__tests__/jurisdiction-seats.test.ts]
- [x] [Review][Patch] Integration: per-State 233 split equals the Fourth Schedule file; Offices have UNION/PARLIAMENT layer and Tier A [seed-jurisdictions.integration.test.ts] — run green on a scratch Postgres 16 (7/7)
- [x] [Review][Patch] Note: the local Prisma client was stale (pre-8.2 `contact`); `prisma generate` fixed `db:seed` — no code change
- [x] [Review][Defer] Source is Wikipedia (CC BY-SA, pinned revisions): re-verify names and reservation against ECI — deferred per decision
- [x] [Review][Defer] `validFrom` never set (spec Decision 7: copy `StateUT.formedOn`) — deferred, no consumer yet
- [x] [Review][Defer] Migration guard `level NOT IN ('central')` passes a NULL level — deferred, migration already applied (live has none)
- [x] [Review][Defer] Constituency matching: number match not name-checked, duplicate PC link would abort the seed — deferred, table empty today
- [x] [Review][Defer] English aliases only added, never follow a rename — deferred
- [x] [Review][Defer] `tenure-sync` MATCHes Position nodes that seed-neo4j no longer creates for seats — deferred until seat Tenures exist (8.11)
- [x] [Review][Defer] `elections.ts:49,59` `findMany` without `select` now returns `jurisdictionId` — deferred, harmless extra key

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (dev-story, worktree story-8-3)

### Debug Log References

- Migration `20261216190000_jurisdiction_spine`: generated with `prisma migrate diff --script` (migrate dev is interactive), hand-edited so `layer`/`tier` are added nullable, backfilled, then `SET NOT NULL`. Tested on a throwaway Postgres seeded with the old schema's rows (36 StateUT, 9 Positions): all 9 got layer/tier A/India. `migrate diff --exit-code` = 0.
- Timestamp renamed by the lead to 20261216190000 (after drop_person_contact).

### Completion Notes List

- Data (never typed from memory): PCs from Wikipedia "List of constituencies of the Lok Sabha" rev 1391895939 (ECI Delimitation Order 2008), parsed by script; totals 543 = 412 GEN + 84 SC + 47 ST and per-State counts equal seed.ts lsSeats. Rajya Sabha from the Fourth Schedule, Constitution of India (Legislative Department PDF on cdnbbsr.s3waas.gov.in), sum 233 verified, equals seed.ts rsSeats for every State. ISO codes from Wikipedia ISO 3166-2:IN rev 1375974781. Retrieved 2026-12-16.
- Q1 source/licence: Wikipedia table of the ECI list (ECI site not fetchable); facts only, no text copied, noted in each file's `licenceNote`. Kush should re-verify against ECI before relying on names.
- Q2 ISO codes: current ISO 3166-2:IN codes, incl. the 2023-11-23 change (IN-CG, IN-OD, IN-TS, IN-UK); corrected by the lead after review.
- Q3 validity dates: all `validFrom`/`validTo` left null; sources give none and nothing was invented.
- Q4 historyFrom: null.
- Q5 lgdCode: null (LGD import is Epic 11).
- Q6 Hindi aliases: English only.
- Q7 seatNo: added as specified.
- Q8 existing Constituency rows: matching implemented (State+number, then name) and tested manually on 3 inserted rows (2 linked, 1 left null); live DB count not checked (no live DB access allowed); lead to read it from the seed output.
- Q9: seed.ts rsSeats and lsSeats already equal the official files, no change to seed.ts.
- Q10: left for 8.11.
- Extra: `seed-external-ids.ts` now sets layer/tier/jurisdiction on create (columns are required); backend tsconfig gets `resolveJsonModule`; CI seeds the DB and sets `DATABASE_URL_TEST` so the integration test runs.

### File List

- backend/prisma/schema.prisma, backend/prisma/migrations/20261216190000_jurisdiction_spine/migration.sql
- backend/prisma/data/eci/{index.ts,states-uts.json,lok-sabha-pcs.json,rajya-sabha-seats.json}
- backend/prisma/seed-jurisdictions.ts, backend/prisma/seed-external-ids.ts
- backend/prisma/data/__tests__/{eci-files.test.ts,seed-jurisdictions.integration.test.ts}
- backend/src/lib/data/jurisdiction.ts, backend/src/lib/data/institutions.ts, backend/scripts/seed-neo4j.ts
- backend/package.json, backend/tsconfig.json, .github/workflows/ci.yml
