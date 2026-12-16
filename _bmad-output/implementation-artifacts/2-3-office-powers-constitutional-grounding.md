---
baseline_commit: bf239ce
---

# Story 2.3: Office Powers & Constitutional Grounding

Status: done

<!-- Created by bmad-create-story 2026-12-15 from epics.md Epic 2 (Story 2.3), FR-4, NFR-6, architecture.md FR-4 rows, EXPERIENCE.md Voice and Tone, prd review-neutrality.md (low: "convention, not codified" sourcing), the Story 1.6/2.1/2.2 code, reviews and deferred work, and the live DB (23 Institutions, 0 Positions, 74 ConstitutionArticles). -->

## Story

As a user,
I want to see what an Office can do and which constitutional articles grant those powers,
so that I understand the structural authority of the position, not just who holds it.

## Acceptance Criteria

1. The Powers section renders in the profile sheet for Office and Institution profiles, and for a Person once per Office they hold on the date (`currentOffices`, Story 2.1 review), each under that Office's title.
2. The section lists the Office's power statements: plain-language, one short factual sentence each, in stored order.
3. Every statement grounded in the Constitution shows its Article chip(s) (`Art. 75`, 44 px target). Tapping a chip opens the `citation-panel` stacked on the sheet (Story 1.6 AC 9) with that statement's articles; the panel's label names the Office and the statement.
4. A statement with no constitutional article is never shown bare. It shows an explicit label and its source: "Convention, not codified · Source: <source>" or "Statutory, not in the Constitution · Source: <source>" (Decision 2). An Office with no statements shows "No powers recorded." (existing key).
5. Statements are stored as structured data (`powerStatements` on `Institution` and `Position`, Decision 1), not in the component. The frontend renders whatever the route returns.
6. Same template for every Office: the same fields in the same order, no per-Office or per-party branching, no emphasis (size, colour, badge) on any statement. Statement copy follows the content rules in Decision 3.
7. Section header reads "Powers & Responsibilities". Under it, a body-font subheader cites the primary basis: "Article 75" (the Office's first constitutional article, via `articleReference`), else the label of its statements' basis ("Convention, not codified" / "Statutory, not in the Constitution").
8. `appointedBy` / `removableBy` rows stay as they are (Story 2.1).

## Engineering decisions (made in this story)

1. **Storage: a JSON column, not a new model.** Add `powerStatements Json @default("[]")` to `Institution` and `Position` in `backend/prisma/schema.prisma` (schema is applied with `prisma db push`, no migrations). Shape, one array per Office, stored order = display order:
   ```ts
   // shared/src/types/power-explorer.ts
   export interface PowerStatement {
     text: string;                 // one factual sentence, no trailing period needed
     articles: string[];           // bare Article numbers as in ConstitutionArticle.number ("75", "243G", "21A"); [] when not constitutional
     basis: "constitution" | "statute" | "convention";
     source: string | null;        // required when basis !== "constitution", e.g. "Government of India (Transaction of Business) Rules, 1961"
   }
   ```
   `OfficeProfile.powers: string[]` becomes `powers: PowerStatement[]`. The read side (`profiles.ts`) parses the column with a Zod schema and drops (and logs) invalid entries, so a bad row never breaks the sheet. Keep the existing `powers String[]` columns: the search indexer (`institutions.indexer.ts`), `lib/data/institutions.ts` search and `seed-neo4j.ts` read them. The seed writes both from one source (`powers = statements.map(s => s.text)`), so they never drift. A linked model is not needed: nothing queries statements on their own, and the Story 5.4 feed writes Positions whole.
2. **Non-constitutional powers get an honest label.** The epic's "Convention, not codified" is wrong for powers that come from a statute or executive rules (NITI Aayog: Cabinet resolution of 1 January 2015; Cabinet Secretary: Transaction of Business Rules; District Collector: state land revenue codes and the BNSS). So `basis` has three values; `convention` shows "Convention, not codified", `statute` shows "Statutory, not in the Constitution". Both always carry `source` (PRD neutrality review: non-article powers need a citable source, never house interpretation). Confirmed by Kush (2026-12-15).
3. **Content rules (AC 6, Voice and Tone).** Every statement: present tense, describes what the Office does or may do, names the Article(s) it comes from. No value words ("guardian", "supreme", "pivot", "first citizen", "most powerful"), no counts used as rank, no description of current or past holders, conventions phrased descriptively ("By convention, the President appoints the leader of the majority…"), never normatively. Equivalent-rank Offices (e.g. President/Governor, PM/CM, Lok Sabha/Rajya Sabha, SC/High Courts) get parallel statements for parallel powers. Rewrite the current seed `powers` to meet this (several fail it: "Guardian of the public purse", "Controls nuclear arsenal", "Head of district administration — the pivot of governance" description is not shown, but `powers` entries like "Supreme law of the land" are).
4. **Citation payload per statement.** A chip calls `openCitation({ articles: s.articles, text: office.constitutionalBasisText, label: t("profile.powerCitation", { office: office.title, power: s.text }), from: "office", opener })`. Pass the Office's basis text so `articleReference` still finds sub-clauses written there; no per-statement clause field (YAGNI).
5. **Articles missing from LokTantra's constitution table** (74 rows today) are added in this story (Kush, 2026-12-15): every Article a statement cites gets an entry in `shared/src/data/constitution/articles-data.ts` (`ARTICLES_DATA`, seeded by `prisma/seed-constitution.ts`) in the same style as the existing entries: `title` (the Article's marginal heading), `text` (a faithful condensed rendering of the Article, like the existing entries, not invented wording), `explanation` (plain language, Voice and Tone), `category`, `partNum` (a part that exists in `partsData`), `relatedArticles`. Story 5.11 later replaces `text` with the verbatim source.

## Tasks / Subtasks

- [x] **Task 1: Data model and seed content** (AC: 2–6)
  - [x] 1.1 `schema.prisma`: `powerStatements Json @default("[]")` on `Institution` and `Position`. `npm run db:generate -w backend`.
  - [x] 1.2 New `backend/prisma/data/office-powers.ts`: `export const OFFICE_POWERS: Record<string /* Institution slug */, PowerStatement[]>` for all 23 Institution slugs in `seed.ts` `instData` (list in Dev Notes). Author statements to Decision 3; verify each Article number against the Constitution of India (indiacode.nic.in / legislative.gov.in text), not memory. `seed.ts` upsert (both `update` and `create`): `powerStatements: OFFICE_POWERS[i.slug]`, `powers: OFFICE_POWERS[i.slug].map((s) => s.text)`; drop the inline `powers` arrays from `instData` for these 23.
  - [x] 1.4 `ARTICLES_DATA`: add every cited Article not yet present (Decision 5). Test: every cited number exists in `ARTICLES_DATA`, and every entry's `partNum` is in `partsData` (export it or assert against a copied list).
  - [x] 1.3 `backend/prisma/data/__tests__/office-powers.test.ts` (pure, no DB): every `instData` slug has ≥ 1 statement; every statement passes the same Zod schema the read side uses; `basis === "constitution"` ⇔ `articles.length > 0`; non-constitution ⇒ `source` non-empty; article numbers match `/^\d{1,3}[A-Z]{0,2}$/`; no banned value words (`guardian|supreme|pivot|first citizen|most powerful|powerful`, case-insensitive). Export the list of cited article numbers so a one-off script/console line can diff it against `ConstitutionArticle` (print it in the Completion Notes).
- [x] **Task 2: Backend read side** (AC: 1, 5)
  - [x] 2.1 `shared/src/types/power-explorer.ts`: `PowerStatement`; `OfficeProfile.powers: PowerStatement[]` (update the doc comment on `constitutionalBasisText`).
  - [x] 2.2 `backend/src/lib/data/profiles.ts`: select `powerStatements` (not `powers`) on both branches; `powers: parseStatements(row.powerStatements)` with a Zod `z.array(statementSchema)` parsed per item (`safeParse` each, keep the valid ones, `console.error("[profiles] invalid power statement", id)` once per Office when any are dropped). Put `statementSchema` in `backend/src/lib/data/power-statements.ts` and import it in the seed test too (single definition).
  - [x] 2.3 Tests in `profiles.test.ts`: statements mapped for a Position and an Institution; an invalid entry dropped, valid ones kept; non-array JSON → `[]`. Route test unchanged in shape (`graph-profile.test.ts` fixtures: `powers` becomes statements).
- [x] **Task 3: Sheet body** (AC: 1–4, 6–8)
  - [x] 3.1 `profile-model.ts` (pure, tested): `basisLabel(basis)` → `t()` label or null for constitution; `primaryBasis(office)` → `articleReference(office.constitutionalArticles[0], office.constitutionalBasisText)` when there is one, else the `basisLabel` of the first non-constitution statement, else null.
  - [x] 3.2 `ProfileSheet.tsx` `powers` body: replace the string list and the "Constitutional basis:" chip row with: per Office, (Person only) the Office title, the subheader `primaryBasis` in body font, then `<ul>` of statements; each `<li>`: text, then either Article chip buttons (same 44 px `Chip` button pattern as today, `aria-label` = `profile.citationOf` with `referenceList(s.articles, basisText)`) or the label + "Source: …" line in `muted`. Keep `appointedBy`/`removableBy`. Keys by index. All strings via `t()`.
  - [x] 3.3 `frontend/messages/en.json`: `profile.section.powers` → "Powers & Responsibilities"; new `profile.basis.convention` "Convention, not codified", `profile.basis.statute` "Statutory, not in the Constitution", `profile.powerSource` "Source: {source}", `profile.powerCitation` "{office}: {power}". Remove `profile.basis` only if nothing else uses it (grep).
- [x] **Task 4: Verify and deploy data** (AC: all)
  - [x] 4.1 `npm run typecheck -w backend && (cd backend && npx vitest run)`; `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`.
  - [x] 4.2 Browser (390×844 and 1280×800) against a local Next dev server with `BACKEND_URL` = a local backend on the updated DB, or with `**/api/graph/office/**` intercepted in Playwright with real seed statements: PM Institution profile shows the header, subheader "Article 75", statements with chips; a chip stacks the citation and Escape returns to the sheet; Cabinet Secretary shows a statute label + source, no chip; NITI Aayog likewise.
  - [x] 4.3 Prod data (after the code is deployed): in `/home/ubuntu/deploys/lok-tantra`, `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (adds the column, no data loss; check the plan output says only additions), then rerun `prisma/seed-constitution.ts` and `prisma/seed.ts` the same way (all upserts). Seed straight away, no review gate (Kush, 2026-12-15). Check `GET /api/graph/office/<pm institution id>` returns statements.

### Review Findings

Code review 2026-12-16 (Blind Hunter, Edge Case Hunter, Acceptance Auditor). 3 decision-needed (resolved to patches by Kush 2026-12-16), 15 patch, 3 defer, 12 dismissed. All 18 patches applied 2026-12-16 (one turned out a false positive, noted on it) (the deploy-order findings were dismissed because prod was pushed and reseeded on 2026-12-15).

- [x] [Review][Patch] Subheader shows the whole basis range ("Articles 74 and 75", "Articles 52 to 62"), not only the first Article (Kush 2026-12-16; replaces the Task 3.1 first-Article rule) [frontend/src/components/power-explorer/profile-model.ts:98]
- [x] [Review][Patch] Each chip opens only its own Article, so label and target match (Kush 2026-12-16) [frontend/src/components/power-explorer/ProfileSheet.tsx:191]
- [x] [Review][Patch] Reword the PM convention to the floor-test principle, still citing S.R. Bommai (Kush 2026-12-16) [backend/prisma/data/office-powers.ts:46]
- [x] [Review][Patch] President's Ordinance power is wrong: Art. 123 allows it unless both Houses are in session, so when either House is not [backend/prisma/data/office-powers.ts:31]
- [x] [Review][Patch] Governor's Ordinance power (Art. 213) is imprecise for States with a Legislative Council [backend/prisma/data/office-powers.ts:146]
- [x] [Review][Patch] "Parliament may remove a judge": the President removes a judge after an address from each House (Art. 124(4), 217) [backend/prisma/data/office-powers.ts:102]
- [x] [Review][Patch] "Amended only by Parliament" leaves out the ratification by half the States that Art. 368(2) requires for some provisions [backend/prisma/data/office-powers.ts:22]
- [x] [Review][Patch] Collector as District Election Officer: RPA 1950 s.13AA lets the ECI designate an officer; it does not make the Collector that officer by law [backend/prisma/data/office-powers.ts:160]
- [x] [Review][Patch] Statements that are passive, or that are another Office's power, break Decision 3: council-of-ministers, district-courts (Governor and High Court powers), lok-sabha, panchayat-raj, municipalities, people [backend/prisma/data/office-powers.ts]
- [x] [Review][Patch] Parallel statements missing (Decision 3): CM has no majority convention, PM has no Art. 75(3) collective responsibility, High Courts have no appellate statement [backend/prisma/data/office-powers.ts]
- [x] [Review][Patch] "people" profile: source says "LokTantra records" and there is no subheader, although every statement cites an Article. `officeSource` should consider the statements, and `primaryBasis` should fall back to the basis text [backend/src/lib/data/profiles.ts:9, frontend/src/components/power-explorer/profile-model.ts:98]
- [x] [Review][Patch] Per-statement chips use the Office's basis text, so a sub-clause from the Office's basis would be stamped on every statement's Article [frontend/src/components/power-explorer/ProfileSheet.tsx:190]
- [x] [Review][Patch] `parseStatements` drops a non-array column without a log, and the log does not say what failed [backend/src/lib/data/power-statements.ts:15]
- [x] [Review][Patch] The same Article twice in one statement gives duplicate React keys; the schema should reject it [backend/src/lib/data/power-statements.ts:7]
- [x] [Review][Patch] The partNum test covers only the new Articles, not every `ARTICLES_DATA` entry (Task 1.4) [backend/prisma/data/__tests__/office-powers.test.ts]
- [x] [Review][Patch] The " · " separator is a literal outside `t()` (Task 3.2) [frontend/src/components/power-explorer/ProfileSheet.tsx:202]
- [x] [Review][Patch] Neo4j Institution `powers` keep the old labels [backend/scripts/seed-neo4j.ts:72] — dismissed on checking: `seed-neo4j.ts` selects `powers` but never writes it to a node (live President node has no `powers` key); rerun anyway
- [x] [Review][Patch] Completion Notes lack the cited-Article list (Task 1.3), the NITI Aayog check (Task 4.2) and the PM office route check (Task 4.3) [story file]
- [x] [Review][Defer] Nothing writes `Position.powerStatements` [backend/prisma/schema.prisma:323] — deferred: there are no Positions until Story 5.4, whose feed must write `powerStatements` and `powers`
- [x] [Review][Defer] Institution search `powers: { hasSome: [query] }` matches whole entries only, so it never matches the new sentences [backend/src/lib/data/institutions.ts:69] — deferred, pre-existing exact-match search (Epic 4 search)
- [x] [Review][Defer] Institution descriptions still use value words ("first citizen", "guardian of the Constitution", "pivot of governance") [backend/prisma/seed.ts:313] — deferred, pre-existing; descriptions are not on the sheet

## Dev Notes

### What already exists (reuse)

- `ProfileSheet.tsx` `bodies.powers` (2.1, ~line 160): office list from `person.currentOffices` or the office route; per-article chip buttons calling `openCitation` with `from: "office"` (stacks on the sheet). Replace the body, keep the chip button markup and `focusRing`/`Chip`.
- `citation-model.ts`: `articleReference(article, basisText)`, `referenceList(articles, basisText)` (accessible names). `CitationPanel` fetches `/api/constitution/articles?numbers=` (batches of 10) and shows the "not in LokTantra's records yet" explainer for unknown numbers.
- `profiles.ts`: `basis(b)` gives `constitutionalBasisText`/`constitutionalArticles` from the basis string via `articlesOf` (same as graph nodes). Don't change it; statements add per-power articles on top.
- `seed.ts` `instData` (~line 310): 23 Institutions, upserted by slug; `seed-political.ts` and `seed-constitution.ts` don't touch powers.

### The 23 Offices (prod, 2026-12-15) and their basis today

attorney-general (Art. 76), cabinet-secretary (none: statute), cag (Art. 148-151), chief-minister (Art. 163-164), constitution (Preamble, Art. 1-395), council-of-ministers (Art. 74-75), district-collector (none: statute), district-courts (Art. 233-237), eci (Art. 324), governor (Art. 153-162), high-courts (Art. 214-231), lok-sabha (Art. 81-82, 331), municipalities (Art. 243P-243ZG), niti-aayog (none: Cabinet resolution 2015), panchayat-raj (Art. 243-243O), parliament (Art. 79-122), people (Preamble), pm (Art. 74-75), president (Art. 52-62), rajya-sabha (Art. 80, 83), supreme-court (Art. 124-147), upsc (Art. 315-323), vice-president (Art. 63-71). "people" and "constitution" are graph roots, not Offices, but render the same section. "Preamble" is not an Article number, so their statements cite the Articles that carry each power (e.g. 326 adult suffrage for electing representatives, 368 for amendment), never "Preamble".

### Guardrails

- Neutrality (PRD §5, NFR-6, review-neutrality low finding): statements describe structure only; conventions descriptive and sourced. Equivalent offices, parallel statements.
- Gazette tokens and `t()` for every string; 44 px chip targets; no new dependencies.
- Prisma `select` stays explicit; `powerStatements` is small (≤ ~10 short items), fine on the detail route.
- Positions: none in prod until Story 5.4; the Position branch still reads `powerStatements` so the feed only has to fill the column.

### Previous story intelligence

- 2.1 review: key repeated rows by index; an Office profile's 404 now carries `reason` (2.2 review) — leave as is.
- 2.2 review: Voice & Tone binds labels too ("Reshuffled" → "Portfolio change"); `ApiError.body` exists now.
- Frontend vitest is node-only (no jsdom): test pure helpers; cover the sheet with the Playwright run (deferred-work notes).
- `next dev` writes `frontend/AGENTS.md`: delete it, don't commit it.

### Decisions by Kush (2026-12-15)

1. Three bases: constitution / statute / convention, with "Statutory, not in the Constitution" for Cabinet Secretary, District Collector and NITI Aayog.
2. Missing Articles are added to `ARTICLES_DATA` in this story.
3. Seed production as soon as the checks pass; review on the live site.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.3, FR-4, NFR-6]
- [Source: _bmad-output/planning-artifacts/architecture.md#FR-4 rows]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Voice and Tone]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-06-08/review-neutrality.md (low: convention sourcing)]
- [Source: _bmad-output/implementation-artifacts/2-1-profile-sheet-component.md, 2-2-career-path.md (Review Findings), deferred-work.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), single session.

### Debug Log References

### Completion Notes List

- Decisions by Kush (2026-12-15): three bases (constitution / statute / convention); missing Articles added here; prod seeded without a review gate.
- Data: `powerStatements Json @default("[]")` on Institution and Position; `powers` kept and written from the statement texts by `seed.ts` (`powersOf(slug)` throws on a slug without statements). Statements for all 23 Institutions in `backend/prisma/data/office-powers.ts`: 111 statements (97 constitutional, 12 statute, 2 convention), 79 cited Articles; statute: Cabinet Secretary (2), NITI Aayog (3), District Collector (4), district courts (2), ECI party registration (1); convention: PM majority (S.R. Bommai), ECI Model Code of Conduct.
- Articles: the 51 cited Articles missing from the 74-Article table are in `shared/src/data/constitution/articles-powers-data.ts` (appended to `ARTICLES_DATA`): marginal heading, condensed text of the Article as in force ("…" marks shortened clauses), plain explanation. Caught while writing: Art. 150 now reads "the President may, on the advice of the CAG, prescribe" (the CAG statement says "advises the President", not "prescribes").
- Read side: `parseStatements` (`lib/data/power-statements.ts`, one Zod schema shared with the seed test) drops invalid entries and logs once per Office. Deviation: an Office with no constitutional article now has provenance "LokTantra records" instead of "Constitution of India; LokTantra records" (found in the browser check: Cabinet Secretary claimed the Constitution).
- Sheet: section "Powers & Responsibilities"; subheader = first Article (`articleReference`, e.g. "Article 74" for the PM's "Art. 74-75") or the basis label; per-statement Article chips open the citation with that statement's articles and label "<Office>: <statement>"; non-constitutional statements show "<label> · Source: <source>". The old "Constitutional basis:" chip row is gone (per-statement chips replace it).
- Checks: backend 571 passed / 7 skipped (incl. 4 seed-data tests, 3 parser tests), frontend 121 passed, both typechecks, build, boundaries ok. Trial seed on a throwaway Postgres 16: `db push` + `seed-constitution.ts` + `seed.ts` ran clean, 125 Articles, statements stored. Browser 390×844 and 1280×800 (dev server, office/articles routes served from the trial DB's real profiles): PM section with 4 chips + convention line, Art. 78 chip stacks the citation (2 dialogs), Escape back to the profile; Cabinet Secretary shows the statute label and sources, no chips.
- `vitest.config.ts` now also runs `prisma/**/*.test.ts`.
- Prod (2026-12-15): DB dump `~/backups/loktantra/pre-2.3-20261215-1819.dump`; backend + worker rebuilt at 24a4ea7; `prisma db push` added `powerStatements` to Institution and Position; `seed-constitution.ts` + `seed.ts` rerun: 125 Articles, 23/23 Institutions with statements. Live `/api/graph/office/<cabinet-secretary>` returns statute statements with source "LokTantra records"; `/api/constitution/articles?numbers=243ZA,78,150` returns all three.

- Code review (2026-12-16): statements now 114 (98 constitutional, 13 statute, 3 convention). Corrected Art. 123/213 Ordinance wording, judge removal (address from each House to the President), Art. 368 State ratification, Collector as DEO ("usually designated" under RPA 1950 s.13AA); passive statements rewritten to say what the Office does; Art. 233 moved to the Governor and Art. 235 to the High Courts, district courts keep their statute powers; added PM Art. 75 collective responsibility, CM floor-test convention, High Court appellate (statute). PM convention reworded to the floor-test principle (Bommai). Subheader = whole basis via `basisReference` ("Articles 74 to 75", "Preamble, Articles 1 to 395", "Preamble" for People); each chip opens only its own Article; provenance credits the Constitution when any power cites an Article (People now does); parser rejects a repeated Article and logs a non-array column and the failing entries; partNum test covers every `ARTICLES_DATA` entry.
- Cited Articles (79): 1, 13, 32, 53, 61, 64, 65, 72, 74, 75, 76, 77, 78, 79, 80, 81, 83, 85, 88, 103, 109, 110, 111, 112, 113, 114, 123, 124, 129, 131, 132, 133, 134, 136, 141, 142, 143, 149, 150, 151, 154, 155, 161, 163, 164, 167, 170, 174, 192, 200, 213, 215, 217, 226, 227, 228, 233, 235, 243A, 243D, 243G, 243H, 243K, 243T, 243W, 243X, 243ZA, 245, 246, 249, 312, 320, 323, 324, 326, 352, 356, 360, 368.
- Review deploy (2026-12-16): dump `~/backups/loktantra/pre-2.3-review-20261216-0543.dump`; backend + worker rebuilt at 0451702; `seed.ts` and `seed-neo4j.ts` rerun. Live office route checked for PM (6 statements, floor-test convention), President (Art. 123 fixed), People (source "Constitution of India; LokTantra records"), Governor, High Courts, district courts, NITI Aayog (3 statute statements, source "LokTantra records"). Vercel build of 0451702 succeeded. Checks: backend 571 passed / 7 skipped, frontend 121, both typechecks, boundaries ok. Not re-checked in a browser.

### File List

- backend/prisma/schema.prisma
- backend/prisma/seed.ts
- backend/prisma/data/office-powers.ts (new)
- backend/prisma/data/__tests__/office-powers.test.ts (new)
- backend/src/lib/data/power-statements.ts (new)
- backend/src/lib/data/__tests__/power-statements.test.ts (new)
- backend/src/lib/data/profiles.ts
- backend/src/lib/data/__tests__/profiles.test.ts
- backend/src/routes/__tests__/graph-profile.test.ts
- backend/vitest.config.ts
- shared/src/types/power-explorer.ts
- shared/src/data/constitution/articles-data.ts
- shared/src/data/constitution/articles-powers-data.ts (new)
- frontend/src/components/power-explorer/profile-model.ts
- frontend/src/components/power-explorer/__tests__/profile-model.test.ts
- frontend/src/components/power-explorer/ProfileSheet.tsx
- frontend/messages/en.json

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-15: Implemented (dev-story). Status → review.
- 2026-12-16: Code review (bmad-code-review): 18 patches applied, 3 deferred, deployed and reseeded. Status → done.
