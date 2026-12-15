---
baseline_commit: bf239ce
---

# Story 2.3: Office Powers & Constitutional Grounding

Status: ready-for-dev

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
2. **Non-constitutional powers get an honest label.** The epic's "Convention, not codified" is wrong for powers that come from a statute or executive rules (NITI Aayog: Cabinet resolution of 1 January 2015; Cabinet Secretary: Transaction of Business Rules; District Collector: state land revenue codes and the BNSS). So `basis` has three values; `convention` shows "Convention, not codified", `statute` shows "Statutory, not in the Constitution". Both always carry `source` (PRD neutrality review: non-article powers need a citable source, never house interpretation). **Owner to confirm** (Questions 1).
3. **Content rules (AC 6, Voice and Tone).** Every statement: present tense, describes what the Office does or may do, names the Article(s) it comes from. No value words ("guardian", "supreme", "pivot", "first citizen", "most powerful"), no counts used as rank, no description of current or past holders, conventions phrased descriptively ("By convention, the President appoints the leader of the majority…"), never normatively. Equivalent-rank Offices (e.g. President/Governor, PM/CM, Lok Sabha/Rajya Sabha, SC/High Courts) get parallel statements for parallel powers. Rewrite the current seed `powers` to meet this (several fail it: "Guardian of the public purse", "Controls nuclear arsenal", "Head of district administration — the pivot of governance" description is not shown, but `powers` entries like "Supreme law of the land" are).
4. **Citation payload per statement.** A chip calls `openCitation({ articles: s.articles, text: office.constitutionalBasisText, label: t("profile.powerCitation", { office: office.title, power: s.text }), from: "office", opener })`. Pass the Office's basis text so `articleReference` still finds sub-clauses written there; no per-statement clause field (YAGNI).
5. **Articles missing from LokTantra's constitution table** (74 rows today) are allowed: the panel already says "A plain-language explainer for Article N is not in LokTantra's records yet." Don't add Article text in this story (verbatim legal text is Story 5.11's feed). The seed check (Task 1.3) prints the cited articles that are missing so the gap is visible.

## Tasks / Subtasks

- [ ] **Task 1: Data model and seed content** (AC: 2–6)
  - [ ] 1.1 `schema.prisma`: `powerStatements Json @default("[]")` on `Institution` and `Position`. `npm run db:generate -w backend`.
  - [ ] 1.2 New `backend/prisma/data/office-powers.ts`: `export const OFFICE_POWERS: Record<string /* Institution slug */, PowerStatement[]>` for all 23 Institution slugs in `seed.ts` `instData` (list in Dev Notes). Author statements to Decision 3; verify each Article number against the Constitution of India (indiacode.nic.in / legislative.gov.in text), not memory. `seed.ts` upsert (both `update` and `create`): `powerStatements: OFFICE_POWERS[i.slug]`, `powers: OFFICE_POWERS[i.slug].map((s) => s.text)`; drop the inline `powers` arrays from `instData` for these 23.
  - [ ] 1.3 `backend/prisma/data/__tests__/office-powers.test.ts` (pure, no DB): every `instData` slug has ≥ 1 statement; every statement passes the same Zod schema the read side uses; `basis === "constitution"` ⇔ `articles.length > 0`; non-constitution ⇒ `source` non-empty; article numbers match `/^\d{1,3}[A-Z]{0,2}$/`; no banned value words (`guardian|supreme|pivot|first citizen|most powerful|powerful`, case-insensitive). Export the list of cited article numbers so a one-off script/console line can diff it against `ConstitutionArticle` (print it in the Completion Notes).
- [ ] **Task 2: Backend read side** (AC: 1, 5)
  - [ ] 2.1 `shared/src/types/power-explorer.ts`: `PowerStatement`; `OfficeProfile.powers: PowerStatement[]` (update the doc comment on `constitutionalBasisText`).
  - [ ] 2.2 `backend/src/lib/data/profiles.ts`: select `powerStatements` (not `powers`) on both branches; `powers: parseStatements(row.powerStatements)` with a Zod `z.array(statementSchema)` parsed per item (`safeParse` each, keep the valid ones, `console.error("[profiles] invalid power statement", id)` once per Office when any are dropped). Put `statementSchema` in `backend/src/lib/data/power-statements.ts` and import it in the seed test too (single definition).
  - [ ] 2.3 Tests in `profiles.test.ts`: statements mapped for a Position and an Institution; an invalid entry dropped, valid ones kept; non-array JSON → `[]`. Route test unchanged in shape (`graph-profile.test.ts` fixtures: `powers` becomes statements).
- [ ] **Task 3: Sheet body** (AC: 1–4, 6–8)
  - [ ] 3.1 `profile-model.ts` (pure, tested): `basisLabel(basis)` → `t()` label or null for constitution; `primaryBasis(office)` → `articleReference(office.constitutionalArticles[0], office.constitutionalBasisText)` when there is one, else the `basisLabel` of the first non-constitution statement, else null.
  - [ ] 3.2 `ProfileSheet.tsx` `powers` body: replace the string list and the "Constitutional basis:" chip row with: per Office, (Person only) the Office title, the subheader `primaryBasis` in body font, then `<ul>` of statements; each `<li>`: text, then either Article chip buttons (same 44 px `Chip` button pattern as today, `aria-label` = `profile.citationOf` with `referenceList(s.articles, basisText)`) or the label + "Source: …" line in `muted`. Keep `appointedBy`/`removableBy`. Keys by index. All strings via `t()`.
  - [ ] 3.3 `frontend/messages/en.json`: `profile.section.powers` → "Powers & Responsibilities"; new `profile.basis.convention` "Convention, not codified", `profile.basis.statute` "Statutory, not in the Constitution", `profile.powerSource` "Source: {source}", `profile.powerCitation` "{office}: {power}". Remove `profile.basis` only if nothing else uses it (grep).
- [ ] **Task 4: Verify and deploy data** (AC: all)
  - [ ] 4.1 `npm run typecheck -w backend && (cd backend && npx vitest run)`; `npm run typecheck -w frontend && npm test -w frontend && npm run build -w frontend && npm run check:boundaries -w frontend`.
  - [ ] 4.2 Browser (390×844 and 1280×800) against a local Next dev server with `BACKEND_URL` = a local backend on the updated DB, or with `**/api/graph/office/**` intercepted in Playwright with real seed statements: PM Institution profile shows the header, subheader "Article 75", statements with chips; a chip stacks the citation and Escape returns to the sheet; Cabinet Secretary shows a statute label + source, no chip; NITI Aayog likewise.
  - [ ] 4.3 Prod data (after the code is deployed): in `/home/ubuntu/deploys/lok-tantra`, `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (adds the column, no data loss; check the plan output says only additions), then rerun `prisma/seed.ts` the same way (all upserts). Check `GET /api/graph/office/<pm institution id>` returns statements.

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

### Questions for Kush (defaults taken above)

1. Decision 2: three bases with a "Statutory, not in the Constitution" label for Cabinet Secretary, District Collector and NITI Aayog, instead of calling them "Convention, not codified" as the epic says.
2. Decision 5: Articles cited by statements but missing from LokTantra's 74-Article table show the "not in records yet" explainer until the Constitution feed (5.11); not added here.
3. Statement content is written by the dev agent against the Constitution text. Review the 23 Offices' statements (one file, `backend/prisma/data/office-powers.ts`) before the prod seed in Task 4.3?

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.3, FR-4, NFR-6]
- [Source: _bmad-output/planning-artifacts/architecture.md#FR-4 rows]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Voice and Tone]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-06-08/review-neutrality.md (low: convention sourcing)]
- [Source: _bmad-output/implementation-artifacts/2-1-profile-sheet-component.md, 2-2-career-path.md (Review Findings), deferred-work.md]

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

### File List

## Change Log

- 2026-12-15: Story created (bmad-create-story). Status → ready-for-dev.
