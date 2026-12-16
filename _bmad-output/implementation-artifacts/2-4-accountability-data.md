---
baseline_commit: 3e58215
---

# Story 2.4: Accountability Data

Status: done

<!-- Created by bmad-create-story 2026-12-16 from epics.md Epic 2 (Story 2.4), FR-5, NFR-6, NFR-7, UX-DR8, architecture.md (FR-5 rows, §5.5 Neutrality Enforcement Patterns, §5.6 component layout), DESIGN.md (accountability-block, {typography.data}), EXPERIENCE.md (Voice and Tone, Component Patterns, State Patterns), prd review-neutrality.md (critical: comparative symmetry; high: share crop), Story 5.6 (the MyNeta feed that will write this data), the Story 2.1/2.2/2.3 code, reviews and deferred work, and the live DB (57 Persons, 0 with assets or criminal cases, 0 ElectionCandidate rows, 0 Tenures). -->

## Story

As a user,
I want to see a Person's declared assets, criminal case records, and election history,
so that I can evaluate their public accountability record using verified data.

## Acceptance Criteria

1. An `AccountabilityBlock` component (`frontend/src/components/power-explorer/AccountabilityBlock.tsx`) renders the profile sheet's Accountability Data section for Person profiles, replacing the plain 2.1 body (`ProfileSheet.tsx` `accountability` section).
2. It shows three groups, always in this order: Declared assets (₹ figure + affidavit year), Criminal cases (count + one short summary per declared case), Election history (year, constituency, result per election, latest first).
3. Data comes from the ADR/MyNeta fields on the Person (`Person.assets`, `Person.criminalCases`) and the Person's `ElectionCandidate` rows, in the stored structured shapes of Decision 1. The component's only prop is the data (`{ data: PersonProfile["accountability"] }`): no prop, flag or branch can change which fields render, their order, size or position for a given Person.
4. Every group has a footer with its source and last-updated date: "Source: ADR/MyNeta · Last updated <date>" for assets and cases, "Source: Election Commission of India · Last updated <date>" for elections (Decision 2).
5. A group with no data shows "Data not available from <source>." in the same slot (existing `profile.notAvailable` key): never omitted, never blank. A stored value that fails its schema counts as missing (and is logged), it is never shown raw. A declared count of 0 criminal cases is data, not missing: it renders "0" like any other count.
6. Figures (₹ amounts, counts, years, dates) render in the data register (`font-mono tabular-nums`); the source and date footer in the data register at reduced weight (`text-ink-muted`).
7. Same template for every Person regardless of party, salience or any other factor: same headings, same order, same footer, same "not available" copy. Neutral copy only (Voice and Tone): no "Verified", no value words, no colour coding of counts (no red for cases, no green for zero).
8. Vitest coverage: fully populated, partially missing and all-missing data. All three render the same structural template (same groups, same order, same headings, same footer position), checked on the pure view model and on the rendered markup.

## Engineering decisions (made in this story)

1. **Structured accountability shapes, validated on read (same pattern as Story 2.3 `powerStatements`).** `Person.assets` and `Person.criminalCases` stay `Json?` (no column change). This story fixes their shape, which the Story 5.6 MyNeta feed will write:
   ```ts
   // shared/src/types/power-explorer.ts
   interface DeclaredAssets {
     total: number;               // rupees, integer >= 0, as declared in the affidavit
     affidavitYear: number;       // 1950..current year
     sourceUrl: string | null;    // MyNeta candidate page
     fetchedAt: string;           // YYYY-MM-DD, when LokTantra read it (the "Last updated" date)
   }
   interface CriminalCases {
     count: number;               // integer >= 0, as declared
     cases: { summary: string }[]; // one short factual line per case as declared (charges/sections), cases.length <= count
     affidavitYear: number;
     sourceUrl: string | null;
     fetchedAt: string;           // YYYY-MM-DD
   }
   ```
   Zod schemas live in `backend/src/lib/data/accountability.ts` (`assetsSchema`, `casesSchema`, `parseAssets(raw, personId)`, `parseCases(raw, personId)`): `null` column → `null` silently; anything else that fails → `null` + `console.error("[profiles] invalid accountability data", personId, field, firstIssue)`. Summaries come only from the declared affidavit text (NFR-7: no AI, no LokTantra paraphrase). The legacy ADR ingestor's shape (`{ totalAssets, ... }`, `[{ count, source }]`) does not parse and so reads as missing; prod holds none of it (0 rows), and Story 5.2 removes that ingestor.
2. **Last-updated dates are per group and real.** Story 2.1 review decided `updatedAt` stays null until the ingest records a date (Kush, 2026-12-15). Now it does: assets and cases carry `fetchedAt`. Elections: add `updatedAt DateTime @default(now()) @updatedAt` to `ElectionCandidate` (additive `prisma db push`, 0 rows in prod), and the group date is the latest `updatedAt` of the Person's rows. The Person-level `accountability.updatedAt` field is removed from the wire type. **Owner to confirm** (Questions 1).
3. **Wire shape.** `PersonProfile.accountability` becomes `{ assets: DeclaredAssets | null; criminalCases: CriminalCases | null; elections: ProfileElection[]; electionsUpdatedAt: string | null; source: string; electionsSource: string }` (`null` / `[]` = not available, never omitted: architecture §5.5). It differs in naming from architecture §5.5's sketch (`declaredAssets`, `electionHistory`, `lastUpdated`); 2.1 already shipped these names and the rule that matters (same fields for every Person, null means not available) holds.
4. **Figures.** Assets: the exact declared figure in Indian grouping, `new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })` → "₹1,23,45,678", then "· Affidavit 2024". No crore/lakh rounding, no comparison, no rank. Cases: the count, then the summaries as a list (an empty list when the affidavit gives none). Elections: "2024 · Varanasi · Won" rows. Dates: ISO `YYYY-MM-DD` like every other date in the sheet (`careerDate`, provenance line). **Owner to confirm** the exact-figure choice (Questions 2).
5. **Testable without jsdom.** Frontend vitest runs in `node`. The view model is pure (`accountability-model.ts`), and the component is checked with `react-dom/server` `renderToStaticMarkup` in a `.test.tsx` file: widen `frontend/vitest.config.ts` `include` to `src/**/*.test.{ts,tsx}` and set `esbuild: { jsx: "automatic" }`. This also closes the 2.2 deferral "no component tests (no jsdom)" for this component.

## Tasks / Subtasks

- [x] **Task 1: Shapes and read side** (AC: 3, 5)
  - [x] 1.1 `shared/src/types/power-explorer.ts`: add `DeclaredAssets`, `CriminalCases` (Decision 1); change `PersonProfile.accountability` to Decision 3 (`assets: DeclaredAssets | null`, `criminalCases: CriminalCases | null`, add `electionsUpdatedAt`, drop `updatedAt`).
  - [x] 1.2 `backend/src/lib/data/accountability.ts`: the two Zod schemas (`total`/`count` `z.number().int().nonnegative()`, `affidavitYear` int 1950..`new Date().getFullYear()`, `fetchedAt` `/^\d{4}-\d{2}-\d{2}$/`, `summary` `z.string().trim().min(1).max(300)`, `sourceUrl` `z.string().url().nullable()`, refine `cases.length <= count`) and `parseAssets` / `parseCases` per Decision 1. Tests in `backend/src/lib/data/__tests__/accountability.test.ts`: valid kept; null → null with no log; legacy ADR shapes → null + one log each; negative total, fractional count, `cases.length > count`, bad date → null.
  - [x] 1.3 `backend/prisma/schema.prisma` `ElectionCandidate`: `updatedAt DateTime @default(now()) @updatedAt`. Run `npm run db:generate -w backend`.
  - [x] 1.4 `backend/src/lib/data/profiles.ts` `getPersonProfile`: select `updatedAt` on `elections`; `assets: parseAssets(person.assets, person.id)`, `criminalCases: parseCases(person.criminalCases, person.id)`, `electionsUpdatedAt` = max `updatedAt` as `ymd`, or null when no rows; remove the `updatedAt: null` shortcut and its comment. Update `profiles.test.ts` (the accountability `toEqual` at ~line 124, the missing-data case at ~line 134; add: invalid JSON → null) and the fixture in `routes/__tests__/graph-profile.test.ts:24`.
- [x] **Task 2: Other readers of these columns** (AC: 3; regression)
  - [x] 2.1 `backend/src/lib/services/discovery.service.ts` (~line 110) casts `person.assets` / `person.criminalCases` raw for `/representatives`. Return the parsed values instead (`parseAssets`, `parseCases`).
  - [x] 2.2 `frontend/src/components/representatives/RepresentativeDiscovery.tsx`: type `assets?: DeclaredAssets | null`, `criminalCases?: CriminalCases | null` (from `@/types/power-explorer`); read `assets.total` (was `totalAssets`) and `criminalCases.count` (was `.length`); keep its existing `formatMoney` and look. Its red/green StatBox colouring is outside the Power Explorer and is left as is (note it in deferred work).
- [x] **Task 3: View model and component** (AC: 1, 2, 4–7)
  - [x] 3.1 `frontend/src/components/power-explorer/accountability-model.ts` (pure): `accountabilityGroups(data)` → always exactly 3 groups `[{ id: "assets" | "cases" | "elections", heading: string, value: … | null, footer: string | null, missing: string | null }]` in that order. `formatRupees(n)` (Decision 4). Footer `t("profile.accountabilityFooter", { source, date })` when the group has data and a date; when it has data but no date (`electionsUpdatedAt` null with rows), `t("profile.sourceOnly", { source })`. `missing` = `t("profile.notAvailable", { source })` when no data. No branch on any field other than presence of data.
  - [x] 3.2 `AccountabilityBlock.tsx` (`"use client"` not needed unless hooks; named export `AccountabilityBlock({ data })`): renders the groups: `<h4>` heading (same style as today: `text-sm font-semibold text-ink`); assets row `<p className="font-mono tabular-nums text-sm text-ink">₹… · Affidavit 2024</p>`; cases count in `font-mono tabular-nums`, then `<ul>` of summaries (body font, `row` style); elections `<ul>` rows with year in `font-mono tabular-nums`; footer `<p className="font-mono text-xs text-ink-muted">`; missing line in the group's slot (`text-sm text-ink-muted`). No colour on counts.
  - [x] 3.3 `ProfileSheet.tsx`: the `accountability` section body becomes `<AccountabilityBlock data={person.accountability} />`. Delete the old body, the `group` helper, and `asText` (line ~36) if nothing else uses it (grep). Keep the section frame, skeleton and error/retry from 2.1 untouched.
  - [x] 3.4 `frontend/messages/en.json`: rename the group headings to "Declared assets", "Criminal cases (declared)", "Election history"; add `profile.affidavitYear` "Affidavit {year}", `profile.accountabilityFooter` "Source: {source} · Last updated {date}", `profile.sourceOnly` "Source: {source}", `profile.result.won` "Won" / `profile.result.lost` "Lost" (replace `profile.won`/`profile.lost` if nothing else uses them); remove `profile.updated` if unused. All strings via `t()`.
- [x] **Task 4: Tests** (AC: 8)
  - [x] 4.1 `frontend/vitest.config.ts`: `include: ["src/**/*.test.{ts,tsx}"]`, `esbuild: { jsx: "automatic" }` (Decision 5).
  - [x] 4.2 `__tests__/accountability-model.test.ts`: three fixtures (full; assets only + elections without date; all missing). For each: 3 groups, ids `["assets","cases","elections"]`, same headings; full shows "₹1,23,45,678" and "Affidavit 2024"; zero-case fixture shows count 0 and is not "missing"; missing groups carry "Data not available from ADR/MyNeta." / "…Election Commission of India.".
  - [x] 4.3 `__tests__/AccountabilityBlock.test.tsx`: `renderToStaticMarkup(<AccountabilityBlock data={…} />)` for the three fixtures; assert the three `<h4>` headings appear in the same order in all three outputs, every group has exactly one footer-or-missing line, and the markup has no colour classes beyond the shared ones (e.g. no `text-red`, `text-green`).
  - [x] 4.4 `npm test -w backend`, `npm test -w frontend`, both typechecks, `npm run build -w frontend`, `npm run check:boundaries -w frontend`.
- [x] **Task 5: Verify and deploy** (AC: all)
  - [x] 5.1 Browser (390×844 and 1280×800) against a local dev server with `**/api/graph/person/**` intercepted in Playwright (pattern from Story 2.2) for the three fixtures: same layout in all three; footer inside the half-snap view with the figures (review-neutrality "within the natural crop boundary"). Prod has no Person reachable from the graph (0 Tenures until Story 5.4), so this is the only visual check.
  - [x] 5.2 Prod: DB dump to `~/backups/loktantra/pre-2.4-<stamp>.dump`; in `/home/ubuntu/deploys/lok-tantra` after `git pull --ff-only`: rebuild backend + worker (`export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker`), then `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma db push` (plan must show only the added column). Check `GET /api/graph/person/<any person id>?date=<today>` returns the new `accountability` shape with nulls, and `/api/representatives` still answers. Never write sample accountability data to prod.

### Review Findings

- [x] [Review][Decision] Missing groups have no footer — AC 4/8 say every group has a footer in the same position; Task 3.1 sets `footer: null` when a group has no data and lets the "Data not available from <source>." line take the slot. Kush 2026-12-16: keep as is (the missing line names the source and takes the footer slot); dismissed.
- [x] [Review][Patch] Two assertions of the "missing accountability … no active tenure" test moved into the new invalid-JSON test [backend/src/lib/data/__tests__/profiles.test.ts]
- [x] [Review][Patch] "Affidavit <year>" not in the data register (AC 6); the figure line should be `font-mono tabular-nums` as Task 3.2 shows [frontend/src/components/power-explorer/AccountabilityBlock.tsx]
- [x] [Review][Patch] PARTIAL fixture has data in all three groups, so no test mixes present and missing groups (AC 8, Task 4.2 "assets only + elections without date") [frontend/src/components/power-explorer/__tests__/accountability-fixtures.ts]
- [x] [Review][Patch] Task 2.2 deferred-work note (red/green StatBox on /representatives) never written [_bmad-output/implementation-artifacts/deferred-work.md]
- [x] [Review][Patch] `/representatives` `formatMoney` shows a declared total of 0 as "N/A" (zero is data, AC 5) [frontend/src/components/representatives/RepresentativeDiscovery.tsx]
- [x] [Review][Patch] `sourceUrl` accepts any scheme (`javascript:`, `data:`); limit to http(s) before anything links it [backend/src/lib/data/accountability.ts:7]
- [x] [Review][Patch] `fetchedAt` regex accepts impossible dates (`2026-13-45`), shown as "Last updated" [backend/src/lib/data/accountability.ts:8]
- [x] [Review][Defer] Legacy-shaped rows log `console.error` on every read [backend/src/lib/data/accountability.ts:22] — deferred, ends when Story 5.2 removes the ADR ingestor (prod has 0 such rows)
- [x] [Review][Defer] `sourceUrl` stored and validated but never shown as a link to the affidavit [frontend/src/components/power-explorer/accountability-model.ts] — deferred, not in the ACs
- [x] [Review][Defer] `ymd()` formats in UTC, so a "Last updated" date written 00:00–05:30 IST shows the previous day [backend/src/lib/data/profiles.ts:15] — deferred, pre-existing helper
- [x] [Review][Defer] `affidavitYear <= new Date().getFullYear()` uses the server year (UTC); a 1 January IST affidavit fails for a few hours [backend/src/lib/data/accountability.ts:6] — deferred, edge case

## Dev Notes

### What already exists (reuse, don't rebuild)

- `ProfileSheet.tsx` `sections.accountability` (~line 216): plain 2.1 body (raw JSON via `asText`, `profile.notAvailable`, a single "Last updated" line that is always hidden because `updatedAt` is null). Section order, skeleton, "Could not load …" + Retry and `sectionsFor("person")` = `["career","powers","accountability"]` stay as they are.
- `profiles.ts` `getPersonProfile` already selects `assets`, `criminalCases` and `elections` (`ElectionCandidate`, `orderBy election.year desc`, `isWinner`, constituency name) and maps elections to `ProfileElection { constituency, year, result }`. Constants `ACCOUNTABILITY_SOURCE = "ADR/MyNeta"`, `ELECTIONS_SOURCE = "Election Commission of India"`.
- `power-statements.ts` (Story 2.3) is the model for a Zod read side: `safeParse`, keep valid, log what was dropped with the id and the first issue.
- `t()` from `@/lib/i18n` works in node vitest (`profile-model.test.ts` uses it). Typed keys: `MessageKey`.
- Data register: `font-mono` is mapped to Source Sans in the Gazette theme (`globals.css` `--font-mono`), so add `tabular-nums` for aligned figures.

### Current state of files this story changes

| File | Today | This story | Preserve |
|---|---|---|---|
| `shared/src/types/power-explorer.ts` | `accountability.assets/criminalCases: unknown \| null`, `updatedAt: string \| null` | typed shapes, `electionsUpdatedAt`, no `updatedAt` | `ProfileElection`, everything else in `PersonProfile` |
| `backend/src/lib/data/profiles.ts` | raw JSON passthrough, `updatedAt: null` shortcut | parse, real dates | office logic (2.3), `currentOffices`, tenures |
| `backend/src/lib/services/discovery.service.ts` | raw casts | parsed values | everything else in the representative payload |
| `frontend/.../RepresentativeDiscovery.tsx` | `assets.totalAssets`, `criminalCases.length` | `assets.total`, `criminalCases.count` | layout, `formatMoney` |
| `ProfileSheet.tsx` | inline accountability body | `<AccountabilityBlock>` | other sections, frames |
| `backend/prisma/schema.prisma` | `ElectionCandidate` without timestamps | `updatedAt` | all relations, indexes |

### Guardrails

- Neutrality is structural (DESIGN.md accountability-block, NFR-6, review-neutrality critical finding): the template is the enforcement. No props besides `data`, no conditional layout, no sorting other than election year, no highlighting of large figures or many cases, no colour by value.
- Zero is a value: `count: 0` renders "0"; only `null` is "not available".
- NFR-7: figures and summaries come from deterministic parsing of the affidavit (Story 5.6). This story writes no data and must not invent or seed any, in tests' fixtures only.
- Don't touch `backend/src/lib/etl/ingestors/adr.ingestor.ts` (legacy, not scheduled, removed by Story 5.2); its old shape reads as missing.
- API rules (CLAUDE.md): no new route; `GET /api/graph/person/:id` keeps its Zod params, error envelope and 404.

### Previous story intelligence

- 2.1 review: accountability JSON rendered raw (deferred to here); "Last updated" decided null-and-hidden until the ingest records a date (Decision 2 now records one).
- 2.2 review: no component tests (no jsdom) → Decision 5. Career dates show ISO; keep that.
- 2.3: Zod read side with logging, `t()` for every string including separators (the review caught a literal " · "), per-item keys by index, deploy = dump → rebuild → `db push` → checks on live routes.
- Prod has no Person on the graph until Story 5.4 (Tenures) and no accountability data until Story 5.6: verify with intercepted fixtures, report that plainly.

### Questions for Kush (defaults applied; the story proceeds with them)

1. Elections "Last updated": add `ElectionCandidate.updatedAt` (default) or show only the latest election year ("As of the 2024 election") with no date.
2. Assets figure: exact declared rupees in Indian grouping (default) or rounded crore/lakh like `/representatives` ("₹4.52 Cr").

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.4, FR-5, NFR-6, NFR-7, UX-DR8]
- [Source: _bmad-output/planning-artifacts/architecture.md#FR-5 rows, §5.5 Neutrality Enforcement Patterns, §5.6]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md#accountability-block, typography.data]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md#Voice and Tone, Component Patterns, State Patterns]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-06-08/review-neutrality.md (critical: comparative symmetry; high: share crop)]
- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.6 (writer of these shapes)]
- [Source: _bmad-output/implementation-artifacts/2-1-profile-sheet-component.md, 2-2-career-path.md, 2-3-office-powers-constitutional-grounding.md (Review Findings), deferred-work.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)
### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- Defaults applied for both Questions (Kush said "build story 2.4 and deploy"): `ElectionCandidate.updatedAt` added; exact rupees in Indian grouping.
- Read side: `backend/src/lib/data/accountability.ts` (`assetsSchema`, `casesSchema`, `parseAssets`, `parseCases`); null → null silently, anything invalid (incl. the legacy ADR shapes) → null + one log with the person id, field and first issue. Person-level `accountability.updatedAt` replaced by per-group `fetchedAt` and `electionsUpdatedAt` (latest `ElectionCandidate.updatedAt`).
- `/representatives`: `discovery.service.ts` returns the parsed values; `RepresentativeDiscovery.tsx` reads `assets.total` and `criminalCases.count`. Its Liabilities StatBox is removed: the new shape has no liabilities (AC 2 does not ask for them). Its red/green StatBox colours are untouched (outside the Power Explorer; noted for deferred work).
- View model `accountability-model.ts` (`accountabilityGroups`, `formatRupees`): the only branch is presence of data. Footer "Source: X · Last updated D", or "Source: X" when rows exist without a date. Separator through `t("profile.separator")`. `AccountabilityBlock.tsx` takes `data` only; `ProfileSheet.tsx` uses it and drops `asText` and the old group helper. Group headings: "Declared assets", "Criminal cases (declared)", "Election history".
- Tests: frontend vitest now includes `.test.tsx` with `esbuild.jsx = "automatic"`; `AccountabilityBlock.test.tsx` renders with `react-dom/server` for the three fixtures. Backend 576 passed / 7 skipped (new `accountability.test.ts`, profiles invalid-JSON case), frontend 129 passed, both typechecks, build, boundaries ok.
- Browser (390×844 and 1280×800): local `next dev` against the prod API, office route holder and person route intercepted with the full / partial / missing fixtures. All six runs show the same three headings in order; full shows "₹1,23,45,678 · Affidavit 2024", two summaries, two elections and dated footers; partial shows "0 · Affidavit 2019" (not missing) and an undated elections footer; missing shows the three "Data not available from …" lines. Footers sit with their figures inside the half-snap view at 390×844. Screenshots were in the session scratchpad only.
- Prod (2026-12-16): dump `~/backups/loktantra/pre-2.4-20261216-0608.dump`; backend + worker built at 6298dec; `prisma db push` added `ElectionCandidate.updatedAt`; services restarted. Live `/api/graph/person/<id>` returns the new shape with nulls; `/api/representatives` answers 200; no backend errors in the logs. Vercel built 6298dec. Prod still has no accountability data and no Person on the graph (Stories 5.4, 5.6), so nothing new is visible there yet.

### File List

- shared/src/types/power-explorer.ts
- backend/prisma/schema.prisma
- backend/src/lib/data/accountability.ts (new)
- backend/src/lib/data/__tests__/accountability.test.ts (new)
- backend/src/lib/data/profiles.ts
- backend/src/lib/data/__tests__/profiles.test.ts
- backend/src/routes/__tests__/graph-profile.test.ts
- backend/src/lib/services/discovery.service.ts
- frontend/src/components/representatives/RepresentativeDiscovery.tsx
- frontend/src/components/power-explorer/accountability-model.ts (new)
- frontend/src/components/power-explorer/AccountabilityBlock.tsx (new)
- frontend/src/components/power-explorer/ProfileSheet.tsx
- frontend/src/components/power-explorer/__tests__/accountability-fixtures.ts (new)
- frontend/src/components/power-explorer/__tests__/accountability-model.test.ts (new)
- frontend/src/components/power-explorer/__tests__/AccountabilityBlock.test.tsx (new)
- frontend/messages/en.json
- frontend/vitest.config.ts

## Change Log

- 2026-12-16: Story created (bmad-create-story). Status → ready-for-dev.
- 2026-12-16: Implemented and deployed (dev-story). Status → review.
- 2026-12-16: Code review (3 layers): 1 decision (kept), 7 patches applied, 4 deferred, 12 dismissed. Status → done.
