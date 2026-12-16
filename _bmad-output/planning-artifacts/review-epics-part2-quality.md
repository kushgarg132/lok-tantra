# Epic Quality Review: epics.md Part II (Epics 8-13, 48 stories)

Reviewed against step-05 standards, architecture Part II (D10-D39, P1-P12, V1-V8) and `backend/prisma/schema.prisma` as of 2026-12-16. Read-only review.

Repo facts checked: `backend/src/lib/data/` already has 15 readers (profiles, accountability, representatives, elections, judiciary...); `routes/search.ts`, `routes/representatives.ts`, `components/funding/AffidavitPanel.tsx` and `updater/apply|rules/person.ts` exist; `.github/workflows/ci.yml:90` runs `prisma db push`; the schema has `DataSource`/`DataProvenance`, `PinCode`, `StateAssemblyElection`, `ElectionResult`, `Court`, `District`, and `ChangeProposal` without a `kind` column.

Counts: Critical 5, Major 17, Minor 13.

---

## Critical Violations

**C1 — Stories 8.6, 8.7, 9.2, 9.4, 10.9, 11.x: Coverage ACs cannot be verified until Epic 13.**
Problem: "Coverage >= 99% / 98%" is an AC in 8.6, 8.7, 9.2 and 10.9. The Coverage computation (holders / (Offices - open Vacancies), per Layer, Tier and State) is built only in 13.1 (`CoverageSnapshot`, `lib/data/coverage.ts`). 13.1 also needs the Office catalogue (9.1) as denominator, yet the Epic 13 intro says 13.1 can start "once Epic 8 is done". Forward dependency, and no Office denominator for Epic 8 (Lok Sabha and Rajya Sabha seat Positions are not created by any Epic 8 story either, see M1).
Fix: Move the Coverage query (`lib/data/coverage.ts` plus an ADMIN/CLI report) into an early story (8.3 or a new 8.3b). 13.1 then only adds the snapshot job, the endpoint and the page. State that 13.1 depends on 9.1.

**C2 — Story 10.2 (and 8.1): destructive migrations with no consumer inventory and no backup before Epic 13.**
Problem: 10.2 drops `ElectionCandidate`, `Person.assets` and `Person.criminalCases`, and discards data "where Source unknown". Live code reads these fields: `routes/representatives.ts`, `lib/data/profiles.ts`, `lib/data/accountability.ts`, `lib/data/elections.ts`, `services/discovery.service.ts`, `updater/apply/person.ts`, `updater/rules/person.ts`, `frontend/.../AffidavitPanel.tsx`, `RepresentativeDiscovery.tsx`, `accountability-model.ts`, `shared/data/funding`, plus their tests. The same applies to 8.1's `Person.contact` drop (`representatives.ts`, `discovery.service.ts`, fake-prisma test helpers). No AC lists these consumers or requires them to compile and pass. The off-VM backup (13.8) comes after every destructive migration.
Fix: Add to 8.1 and 10.2 an AC "all references removed or migrated: list of files; `npm run build`, `lint` and tests green". Add an AC for a verified `pg_dump` taken before each destructive migration (backup script into 8.1, not 13.8). Define the "dropped, recorded in migration notes" path as a CSV export kept in `~/backups`.

**C3 — Story 8.8 / 10.7 / 12.1: `PersonAlias` is never created.**
Problem: 10.7 AC1 puts GIN indexes "on `PersonAlias`", 12.1 repeats them, and 8.8 requires "name and spellings (incl. Hindi)" (CV-FR-9). No story creates the `PersonAlias` table, and none populates it. Adapters 8.6 and 10.4-10.6 never write aliases.
Fix: Create `PersonAlias` (personId, name, lang, script, sourceId) by migration in 8.2 or 8.3. Have the adapter contract (8.5) emit aliases. Make 10.7 and 12.1 index-only. Remove the duplicated `pg_trgm` AC from 12.1, or from 10.7.

**C4 — Stories 8.4 / 8.8 / 8.9 / 9.8 / 9.9: Suppression and freshness are not enforced where facts are first shown.**
Problem: 8.4 says `withSuppression()` is "applied by every `lib/data` reader that returns Facts". The 15 existing readers are never retrofitted, and the existing routes (`representatives`, `elections`, `judiciary`, `search`) are not listed. The AC "absent from every view endpoint and from `/api/ask` results" is untestable in 8.4 because the view endpoints arrive in 8.8, 8.9, 9.8 and 9.9, and structured Ask arrives in 12.2. The `freshness()` states "flagged" and "hidden" (CV-NFR-12, Tier A 14 d, Tier B 30 d) are applied nowhere before 11.4, and `StaleFlag`/`BetaBadge` are first built in 11.4. Epic 8 and 9 pages ship unflagged.
Fix: 8.4 gets an AC listing the existing readers and routes to wrap, plus a CI test that enumerates all `lib/data/*` exports. Each later page/endpoint story (8.8, 8.9, 9.8, 9.9, 12.2, 12.6, 12.7) gets an explicit "suppression test extended" AC. Move `StaleFlag` and `BetaBadge` to 8.8. Have `lib/data/provenance.ts` (8.2) apply `freshness()` for Layer/Tier from 8.3.

**C5 — Story 10.5: creates Persons from historical results before identity matching exists.**
Problem: 10.5 loads all Lok Sabha results and all Assembly results since 2004 (hundreds of thousands of candidates) by manual import. It creates Persons and Tenures before 10.7 (cross-source matching, MergeLog, undo). The Epic 8 basic match is name plus Constituency only. Result: mass duplicate Persons and wrong merges that 10.7 must clean up. The story is also far too large (see Major M9).
Fix: Order 10.7 before 10.5/10.6 (or split matching: 10.7a basic plus MergeLog first). Split 10.5 into LS history, then per-State assembly batches, each with duplicate-rate and sample-check ACs.

---

## Major Issues

**M1 — 8.6 / 8.3 / 9.1 / 10.1 / 10.9 / 11.2: Position (Office) creation is unowned.**
Problem: 8.3 only backfills existing Positions. 8.6 and 8.7 need 543 + 245 seat Positions. 9.1 creates only "Union and State Offices". Nobody creates 4,000+ Assembly seat Positions (10.1 seeds Jurisdictions only, yet 10.5 sets `historyFrom` on "each Assembly seat's Position") or the District DM/SP/PDJ Positions (11.2). The seed (`seed-political`) coverage is not stated.
Fix: Add an AC to each of 8.3 (PC and RS seats), 10.1 (AC seats), 10.9 (MLC seats) and 11.1 (3 Offices per District) creating Positions with jurisdictionId, layer and tier. Add counts as ACs (543, 245, ~4,123, ~780x3).

**M2 — 8.2: `Source` register vs existing `DataSource`/`DataProvenance`.**
Problem: The schema already has `DataSource` and `DataProvenance` (per entity). 8.2 creates a new `Source` with no statement of replace, rename or coexist, and no mapping of existing provenance rows. The `wikidata-offices` backfill uses a "Wikidata Source" without saying which table.
Fix: AC: rename/extend `DataSource` into `Source` (or deprecate `DataProvenance`), with a migration of existing rows and a list of consumers (`accountability.ts`, updater apply).

**M3 — 8.5: harness hits existing updater and fixtures without a regression gate; privacy test has false positives.**
Problem: migrating `wikidata-offices` "with no behaviour change" has no testable AC beyond the sentence. The privacy test matches phone/Aadhaar/PAN patterns on `parse()` output, but verbatim affidavit text and Hindi/numeric IDs will trigger false positives. The upload endpoint has no AC for file size, type, auth (ADMIN is stated) or malformed file handling.
Fix: AC: existing `wikidata-offices` tests unchanged and green. Add an allow-list mechanism for free-text fields (documented per adapter) and test patterns on structured keys. Add upload limits (size, MIME), 400/413 error cases, and an audit log entry.

**M4 — 8.6: scope mismatch with CV-FR-5 and brownfield matching.**
Problem: The goal says "current and past", CV-FR-5 says back to the 1st Lok Sabha, but the only ACs cover the 18th Lok Sabha at >= 99%. Already-seeded Persons (seed-political) must match to feed rows; no AC covers duplicates with seed data, or what happens to unmatched seeded Persons. First import creates ~8k Persons into the Review Queue, against the CV-NFR-14 limit of 50 open items (see M8).
Fix: Split into 8.6a (18th LS plus seed match) and 8.6b (1st-17th, historyFrom). Add an AC: seeded Persons match by ExternalId or name/Constituency, with zero duplicates asserted by a query.

**M5 — President / VP / PM / Speaker and Chair offices have no story.**
Problem: CV-FR-4 requires President, VP, PM and CJI changes within 48 h. 9.2 covers CMs and Governors, 9.3 ministers, 9.5 bodies. President, VP (RS Chairman), PM, LS Speaker and Deputy Speaker, RS Deputy Chairman and Leaders of Opposition are not in any AC (9.5 only checks the RS Deputy Chairman and CJI by a dated regression fixture). 9.5's CJI is built in 9.6: forward reference inside the epic.
Fix: Add to 9.2 or a new story "Top constitutional offices" with the 48 h SLA operationalised (wikidata cadence, hand-entry fallback). Move the CJI/Deputy-Chairman check out of 9.5 into the stories that create those holders.

**M6 — 9.4 / 9.6 / 11.2: too large for one dev-agent session.**
Problem: 9.4 = 36 State configs and fixtures. 9.6 = SC plus ~25 High Court sites plus DOB handling plus derived retirement. 11.2 = District NIC sites per State (780 Districts x 3 Offices). 9.5 = ~12 bodies with no adapter named.
Fix: Make the adapter/engine and 2-3 pilot States/courts the story, then one story (or checklist subtasks with their own ACs) per batch of States/courts. Name an adapter or import path for 9.5.

**M7 — 9.4 / 11.2: guard enforcement of "< 50 open items" is not defined anywhere.**
Problem: 9.4 AC3 and 11.2 AC3 say "the guard enforces it", but guard changes appear only in 10.3. `guard.ts` is changed by 9.4, 10.3 (election mode, 80% hold) and 11.2 with no owner of the base design. The 80% row-count hold (10.3) lands after all Epic 8 and 9 feeds have been running without it.
Fix: Move the row-count hold and queue-size gate into 8.5 (harness). 9.4 and 11.2 reference it.

**M8 — 10.6: first-import review flood and bulk-approve dependency.**
Problem: 10.6 AC3 sends all first-import case and asset fields to the Review Queue (~500k candidates). CV-NFR-14 allows ~30 min/day and < 50 open items; spot-checked bulk approve exists only in 13.5. Forward dependency, and an unreviewable queue.
Fix: Define the review budget: sample-based review per election (stated N), bulk approve for the rest, and move bulk approve (13.5 part) before 10.6, or block 10.6 on it. Add an AC on queue size handling.

**M9 — 10.6: privacy and legal risk in verbatim case text.**
Problem: "Verbatim" case text and filings can contain victim names, addresses, relatives' names, PAN. The AC says "family members are not named", but the adapter schema, redaction and test are not specified, and the allow-list test (D17) is incompatible with verbatim text (see M3). ECI affidavits are largely scanned PDFs; feasibility (OCR) is unaddressed.
Fix: Add ACs: redaction rules for PAN/phone/address in text stored, a fixture with PII that must be stripped, and a stated parse path (structured MyNeta/ECI data vs PDF). Add a spike or fallback to manual import.

**M10 — 10.1: Election migration vs the existing election models.**
Problem: The schema also has `ElectionResult`, `ElectionSummary`, `PartyElectionResult`, `StateElectionResult`, `StateAssemblyElection`. 10.1/10.2 change `Election` and drop `ElectionCandidate` with no word on those tables or on `routes/elections.ts`, `lib/data/elections.ts` and the elections frontend. The backfill `jurisdictionId` for existing rows is unspecified (probably India/state). Only 2 ACs; no AC for count of ACs (~4,123), PoK/seat edge cases, or migration safety.
Fix: Add ACs: backfill rule, list of existing election consumers (kept working or migrated), AC count assertion, a rollback note.

**M11 — 10.4: nothing sets `Election.status`; weak edge cases.**
Problem: The adapter runs every 15 min "while an Election is counting", but no story sets `scheduled/counting/declared` (admin action, seed or adapter). No ACs for NOTA, withdrawn or rejected candidates, ties, re-polls, a winner replacing a sitting MLA (closing the previous Tenure), or Source outage mid-count.
Fix: Add an ADMIN action (or import) to set Election status, and ACs for the edge cases above and for closing predecessors' Tenures.

**M12 — 11.1 / 11.4 / 8.3: existing `District` and `PinCode` tables not linked; District-Constituency relation missing.**
Problem: 8.3 links `StateUT` and `Constituency` to `Jurisdiction`, but not `District` (D10 says it should), and 11.1 creates `LGD-` Jurisdictions without linking existing `District` rows, `PinCode.districtId` or `Constituency.pinCodes`. 11.4 shows "the District's MLAs and MP", which needs a District to Constituency mapping that no story defines (ACs sit under State, not District).
Fix: 11.1 AC: backfill/link `District`, `PinCode`. Add a story/AC defining District-to-AC/PC mapping (source, many-to-many) or drop MLA/MP from the District page.

**M13 — 11.4 AC3 / 11.4 time travel: references Answer Cards before structured Ask (Epic 12) and omits District Time Travel.**
Problem: "Any Answer Card citing a District Fact carries the beta label" cannot be built or tested until 12.2. CV-FR-8 covers Time Travel for District Jurisdictions; no story adds `?on=` to District pages.
Fix: Move the AC to 12.2 (holder block `beta` flag). Add `?on=` for Districts to 11.4 or note it as out of scope with a reason.

**M14 — 12.8: Epic 12 depends on Epic 11 and conflicts with the existing `PinCode`.**
Problem: The PIN helper returns "candidate Districts and Constituencies", which needs Epic 11 data, but Epic 12 is declared to depend on 8-10 only. The existing `PinCode` table (code unique, one district, one constituency) is not mentioned; `PinCodeConstituency` is a second model with no migration plan, no consumer review, no handling of the existing rows. The "source choice" is an open decision inside a dev story; AC lacks "PIN source named in UI" (CV-FR-3) and invalid or unknown PIN cases. D26 puts name search on `/api/places/lookup?q=`, while 12.1 builds `/api/search/people-places`, an endpoint inconsistency.
Fix: Declare Epic 12 depends on Epic 11 (or degrade with "not available"), replace or extend `PinCode` with a migration, make the source decision a pre-story spike, add 400 and empty cases and the source label, and reconcile endpoints.

**M15 — 12.2 / 12.4 / 12.5: existing Ask flow and stored cards.**
Problem: The existing `routes/ask.ts`, RAG flow, `shared` answer-card types and stored `answer_cards` (including `offline:` keys) change with no compatibility ACs: old cards without `entityRefs` or the new `sources[]` dates (what happens on read? treated stale? crash?), no migration for `AnswerCard` (a column or inside the JSON?), and the frontend Answer Card component has no AC for rendering `holder`, `table` or `choices`. 12.2 also bundles routing, 4 intents, templates, `sources[]` and fallbacks, which is large. No ACs for LLM JSON failure or an unmatched intent (falls to RAG?).
Fix: Split 12.2 (router plus one intent end-to-end including frontend rendering) from further intents. Add ACs: old cards still render; the Part I Ask tests stay green; invalid LLM JSON falls back to a Gap; define `entityRefs` storage.

**M16 — 12.3: checker and cap are under-specified.**
Problem: "any name, number or date not present in result rows": no normalisation rules (date formats, transliteration, number words, pluralisation), so it is either unusable or untestable beyond one case. The cap value, reset time zone and Redis-unavailable behaviour are not stated; unclear whether the cap covers the RAG path.
Fix: Specify the normalisation, a table-driven test set (accept/reject cases), the cap in config with a default, the IST day boundary, and fail-open/closed on Redis error; state RAG coverage.

**M17 — 13.4: error reports do not fit the existing `ChangeProposal`.**
Problem: `ChangeProposal` has no `kind` column, and `runId` is required (needs an `UpdateRun`). `sourceUrl` and `entityType` are required fields, but a Fact has no stable cross-table reference scheme (entityType, entityId, field). The ReportError sheet "on every Fact" retrofits every page built in Epics 8-12 without a list. Rate-limit class `report` is new Redis config, with no test for the 21st open report or honeypot hit.
Fix: AC: migration adding `kind` and handling for a synthetic run; define the Fact reference format `Entity.field#id` (P5); list pages that must carry the sheet; testable ACs for the cap (21st rejected 429/409) and honeypot.

**M18 — Epic 8 live before launch gates (8.8 / 8.9 vs 13.5 / 13.6).**
Problem: Named Persons go live on the already-public deployment in Epic 8, but hide/Suppression admin (13.5), legal pages and takedown (13.6) and reports (13.4) arrive in Epic 13. CV-FR-20 requires legal pages "live before launch", so this is a sequencing risk if each epic is deployed as it lands.
Fix: State that new Person/place pages are `noindex` and feature-flagged until Epic 13 ships, or move the ADMIN hide and the legal pages ahead of 8.8.

**M19 — 13.5: three capabilities in one story, with an untestable spot-check.**
Problem: hide, hand entry and bulk approve each need endpoint, applier path, undo and UI. "After a spot-check" has no definition (sample size, who, pass rule). Party-grouped report counts overlap with 13.4.
Fix: Split 13.5 into hide plus hand entry and bulk approve (earlier, see M8). Define the spot-check (e.g. 10 random rows must all pass) as testable ACs.

**M20 — 8.1: the CI, Docker and deploy paths still use `db push`.**
Problem: `.github/workflows/ci.yml:90` runs `prisma db push`; AC4 offers "CI or local check" but does not require changing CI. The prod image may not ship the Prisma CLI (`migrate deploy` needs it, devDependency). Editing `/home/ubuntu/CLAUDE.md` (host file outside the repo) is inside a story AC.
Fix: ACs: CI uses `prisma migrate deploy` on an empty DB; the Dockerfile/compose runs migrate with CLI available; move the host CLAUDE.md edit to a manual task note. Also keep `db:push` script off the deploy path.

**M21 — 8.9 / 9.8 / 9.9 / 12.6: new routes replace existing pages without saying so.**
Problem: `/representatives` (and `RepresentativeDiscovery`, Part I Office and power-explorer pages, `elections` hub, `judiciary`) already exist. D29 makes `/place` "the My Representatives hub", yet no story states redirect, retirement or coexistence, nor links from the Part I navigation. Existing tests/ESLint rules (project API rules) apply, but the new routes' ACs omit "lint and axe gates" except 8.8.
Fix: Add an AC to 8.9: `/representatives` redirect or reuse; navigation updated; old tests migrated.

---

## Minor Concerns

- **8.1/8.2/8.4/8.5 (Epic framing):** four of ten Epic 8 stories are foundation work with Kush as persona; first user-visible value is 8.8. Acceptable for brownfield, but say so in the epic intro and keep 8.1-8.5 compact.
- **8.2:** `freshness()` takes Layer and Tier before Position gets them (8.3). Pass them as arguments in the AC, and fix ordering by moving 8.3 before 8.2 or noting the dependency. `Tenure` unique `(personId, positionId, startDate)` interplay with provenance bump not mentioned.
- **8.3 AC2:** "manual import path" is built in 8.5; the alternative "committed ECI file" is acceptable, so keep only that.
- **8.7 AC1:** a spike result "recorded in the story file" is not testable. Make it a pre-epic spike item with an explicit decision (reachable / seeded).
- **8.8:** route `/p/[id]-[slug]` is not valid as a single Next.js dynamic segment pattern (`[id]-[slug]`); use `/p/[slug]` parsing the id. V8 (photo licence/attribution) and Hindi spellings (CV-FR-9) are in no AC.
- **8.10:** `ActivityRecord` has no migration AC. Two sources (sansad.in and PRS) with licence terms are not in the `Source` register AC. Add the matching rule MP to PRS record.
- **9.1:** "every Office in CV-FR-2" is not enumerated; attach a committed list file so the count is testable. `Portfolio` "positionId or tenureId" is ambiguous (pick tenureId).
- **9.3 / 9.5:** adapter ids unnamed, no fixture-test AC. SLAs "within 7 days" are operational, not testable; replace by cadence <= 24 h plus a fixture of a reshuffle.
- **9.7:** "counted as a Gap" collides with the `Gap` table (12.4). Rename to "Coverage shortfall".
- **11.3 / 13.2:** `AuditSample` ownership is ambiguous ("created here if absent"). 11.3 owns it. Define error margin (e.g. Wilson 95% interval for n = 30) and the case with fewer than 30 holders.
- **12.1 / 12.4 / 12.7:** 12.1 lacks bounds (q length, limit max), ranking test and Hindi transliteration cases. 12.4 Gap rows store raw question text: set retention and no IP. 12.7 CSV needs formula-injection escaping (`= + - @`), UTF-8 BOM for Hindi and a >5,000 rows behaviour (truncate flag vs 413).
- **13.3:** alert delivery is only "on the admin page"; for one solo owner the deskpet check is the only push. State thresholds. The deskpet `CHECKS` edit is a host file outside the repo, not CI-verifiable.
- **13.6 / V3:** "cached pages clear within 10 minutes" should be verified by a header test (`s-maxage`, `stale-while-revalidate` <= 600 s total).
- **13.8:** Neo4j Community has no online export (needs stop and `neo4j-admin dump`); dumps contain User PII, so require encryption before upload and credentials handling for OCI.
- **Cross-cutting ACs:** the project's ESLint/CI, bundle and axe gates are cited only in 8.8. Add a standing Definition of Done line (lint, types, tests, `app.inject` per endpoint) to the Part II intro rather than per story.
