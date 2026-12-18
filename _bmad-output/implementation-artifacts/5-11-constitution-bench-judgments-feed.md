# Story 5.11: Constitution Bench Judgments Feed

Status: review

## Story

As a user,
I want new Constitution Bench judgments to appear after review,
so that the judiciary pages reflect the latest constitutional rulings.

**Implements:** FR-10, NFR-7 (Architecture Decision 8; AI API from Story 5.7, `docs/etl-pipelines.md` §4c).

## Acceptance Criteria

1. Adapter `sci-judgments` reads the Supreme Court judgments listing daily.
2. Only judgments with bench size ≥ 5 become `LandmarkCase` proposals; always `NEEDS_REVIEW`.
3. Bench size and date come from listing metadata; only when missing, `readJudgmentFields` (Story 5.7) reads them from the PDF text, and the proposal is marked `aiGenerated`.
4. AI summary (reviewed); PDF URL required.
5. Vitest with saved listing: 5-judge bench included, 2-judge bench excluded, missing metadata uses fallback.
6. The existing judiciary page shows each record's source link and last-updated date, read from `DataProvenance`.

## Decisions

- **D-1 The listing is not reachable from the VM.** Probed 2026-12-18 with two requests: `https://www.sci.gov.in/robots.txt` and `/judgements-judgement-date/` both answer 403 "Access Denied" (Akamai edge) to this host. The judgments-by-date search is also a WordPress form with an image CAPTCHA whose results arrive by AJAX, so no unattended client can read it even where the edge allows it. Fixtures are therefore **hand-written** from the known layout of that results table (columns: Serial Number, Diary Number, Case Number, Petitioner / Respondent, Petitioner/Respondent Advocate, Bench, Judgment By, Judgment). Consequence for a live run: `httpGet` treats the 403 robots.txt as "disallow all", so the scheduled daily run fails with `RobotsDisallowedError` on the VM until the owner picks a route (D-2).
- **D-2 Manual import is the working path.** The adapter takes `html` imports (`/admin/imports`): an admin saves the results page of the judgments-by-date search from a browser and uploads it. `importBody` reduces the file to the columns parse reads before it is stored (D-5). The daily schedule stays (AC 1); whether to keep it while it fails is an owner decision.
- **D-3 PDF text with the installed `pdf-parse`.** `pdf-parse` (^1.1.1) is already a backend dependency (unused so far), so no library is added. A scheduled fetch downloads the PDF of each listed judgment with bench ≥ 5 or an unknown bench (at most `MAX_PDFS` = 10 per run, binary `httpGet`), and keeps the text of its first pages (12,000 characters, the summary limit). An import cannot fetch (no network in `importBody`), so an imported row's AI text is its listing line; the reviewer writes or corrects the summary.
- **D-4 Identity.** One judgment = one PDF. `matchKey` = `sci:<PDF file name without .pdf>`. Approving a create saves `ExternalId { entityType: "case", system: "sci", value: <same> }`; `parse()` reads those ids and skips known judgments (a read, as `wikidata-offices` does; it never writes).
- **D-5 Privacy.** The doc keeps only diary number, case number, parties, bench, date, neutral citation and PDF URL. Advocates and "Judgment By" are dropped before the snapshot. Parties of a Constitution Bench matter are public litigants; no free-text field.
- **D-6 Schema.** `LandmarkCase` gains `benchSize Int?` and `pdfUrl String?` (additive migration `20261218194000_sci_judgments`, which also registers the Source row `sci-judgments`, `permissionStatus 'open'`: judgments are public documents, Copyright Act 1957 s.52(1)(q)(iv)). `summary` and `significance` stay required: the applier stores `""` for a summary still null, and a factual significance line ("Decided by a N-judge Constitution Bench.").
- **D-7 Apply-time bench rule.** The applier refuses a judgment whose `benchSize` is null, absent or below 5, so the ≥ 5 rule holds when AI filled the field. It also refuses without a year (from `dateDecided`, else the neutral citation's year) or without the Supreme Court `Court` row.
- **D-8 Provenance on the page.** The judiciary view adds `source: { url, updatedAt } | null` per case, read from the latest `DataProvenance` row of entity type `case` (`rawData.sourceUrl`, `fetchedAt`), as AC 6 asks, though the model is marked deprecated for new readers (Story 8.4). Seeded cases have none and show nothing.
- **D-9 Not `latestWins`**; AI requests per 5.7: a summary always, a `judgment` request only when bench or date is missing.

## Tasks / Subtasks

- [x] T1 Schema + migration: `LandmarkCase.benchSize`, `pdfUrl`; Source row (D-6)
- [x] T2 `fetch.ts`: binary `httpGet` option (D-3)
- [x] T3 Adapter `sci-judgments`: reduce, fetch (+ PDF text), parse, import, schema; registered (AC 1–4, D-1–D-5, D-9)
- [x] T4 Rules `case` + applier `case` (AC 2, D-7)
- [x] T5 Judiciary view and page show source link + last-updated (AC 6, D-8)
- [x] T6 Tests: fixtures (5-judge in, 2-judge out, missing metadata fallback), applier refusals, view, privacy allow-list (AC 5)
- [x] T7 `docs/etl-pipelines.md` adapter section

## Dev Notes

- Pipeline and contract: `backend/src/lib/updater/run.ts`, `types.ts`, `contract.ts` (`proposalSchema(entityType, op, after, person, true)` allows `ai`), `ai.ts` (runner fills; adapters never call `aiComplete` / `readJudgmentFields`).
- `LandmarkCase` (`backend/prisma/schema.prisma` ~816): `name`, `citation?`, `year Int`, `dateDecided?`, `courtId` (Restrict), `summary String`, `significance String`, `impact?`. The Supreme Court row is seeded by `prisma/seed-constitution.ts` as "Supreme Court of India".
- `DataProvenance` (~212): written by `apply/apply.ts` for every applied proposal (`rawData: { sourceUrl, proposalId }`, `fetchedAt` = run start).
- Judiciary view: `backend/src/routes/views/judiciary.ts` → `getLandmarkCasesForView()` (`lib/data/constitution.ts`, shared with the constitution view, so it is not changed); type `shared/src/types/views/judiciary.ts`; page `frontend/src/app/judiciary/page.tsx` → `components/judiciary/JudiciaryDashboard.tsx`.
- Registries (shared with parallel 5.8/5.9): `adapters/index.ts`, `apply/index.ts`, `rules/index.ts`, privacy allow-list `FIXTURES`: appended lines only.
- Source register: `Source` (table `DataSource`) row per adapter id, inserted by migration with `ON CONFLICT DO NOTHING` (as `20261218170000_myneta_source`).

### References

- `_bmad-output/planning-artifacts/epics.md` Story 5.11
- `docs/etl-pipelines.md` §2, §4c, §5
- `_bmad-output/implementation-artifacts/5-7-ai-wrapper-plain-language-summaries.md`

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Debug Log References

### Completion Notes List

- All six ACs met in code and tests. AC 1's daily schedule is registered, but the live listing refuses this VM (D-1): imports are the working path until the owner decides (see Owner decisions).
- PDF text uses the already-installed `pdf-parse` 1.1.1 through `pdf-parse/lib/pdf-parse.js` (the package index runs debug code), with a local `pdf-parse.d.ts`. pdf.js reads the whole underlying `ArrayBuffer`, so `pdfText()` copies the bytes first: Node's small `Buffer`s share a pool and failed with "bad XRef entry" until copied.
- `httpGet(url, accept, binary)` gains a third argument for PDFs (bytes, body `""`), same politeness, robots and size cap.
- Each fetch reads `ExternalId` (system `sci`) to skip known judgments before downloading their PDFs; `parse()` reads it again, so an import is filtered the same way (a read, as `wikidata-offices` does).
- `fake-prisma.ts` gains `landmarkCase` and `court` models (one appended line, kept apart from the `names` list that parallel stories may edit).
- Not done: the Review Queue's entity-type filter (`UpdateReview.tsx` `ENTITY_TYPES`) does not list `case` (nor `activity`); rows show under "all".
- Tests: backend 1,376 passed, 27 skipped (95 files); new `sci-judgments.test.ts` (11), judiciary view (+1), `fetch.test.ts` binary (+1); import lists updated. Backend and frontend typecheck pass; frontend tests, boundaries and `next build --webpack`: see the final report.

### Owner decisions

1. **The scheduled run fails on the VM** (403 + CAPTCHA). Keep it daily (AC 1, a failed run per day in scraper health and the logs), or set `importOnly: true` until a route exists. The Source row is `open`, so the stale-data alert will also flag it.
2. **Permission status `open`** rests on judgments being public documents (s.52(1)(q)(iv)); confirm, or set it to `unknown`.
3. **Before the first import**, save one real results page and compare it with `__fixtures__/sci-judgments/listing.html` (column names, the bench cell, the PDF link and date in the "Judgment" cell).

### File List

- `backend/prisma/schema.prisma` (LandmarkCase `benchSize`, `pdfUrl`; DataProvenance comment)
- `backend/prisma/migrations/20261218194000_sci_judgments/migration.sql` (new)
- `backend/src/lib/updater/adapters/sci-judgments.ts` (new)
- `backend/src/lib/updater/adapters/__fixtures__/sci-judgments/{listing.html,judgment.pdf,README.md}` (new)
- `backend/src/lib/updater/adapters/__tests__/sci-judgments.test.ts` (new)
- `backend/src/lib/updater/apply/case.ts`, `rules/case.ts`, `pdf-parse.d.ts` (new)
- `backend/src/lib/updater/adapters/index.ts`, `apply/index.ts`, `rules/index.ts` (registered)
- `backend/src/lib/updater/fetch.ts` (binary option)
- `backend/src/lib/updater/__tests__/fake-prisma.ts`, `fetch.test.ts`, `import.test.ts`
- `backend/src/lib/updater/adapters/__tests__/privacy-allowlist.test.ts`
- `backend/src/routes/views/judiciary.ts`, `backend/src/routes/__tests__/views-judiciary.test.ts`, `backend/src/routes/__tests__/admin-imports.test.ts`
- `shared/src/types/views/judiciary.ts`
- `frontend/src/components/judiciary/LandmarkJudgmentsPanel.tsx`
- `docs/etl-pipelines.md` (`sci-judgments` section), `docs/database-schema.md`
