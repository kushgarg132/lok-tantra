# Implementation Readiness Re-check: Part II, revision 2

**Date:** 2026-12-16. **Scope:** `epics.md` from "# Part II" (Epics 8-13, 64 stories) against the CV-PRD, architecture Part II, the earlier review and report, and the repo (`backend/prisma/schema.prisma`, `.github/workflows/ci.yml`, `backend/src/lib/data`, `backend/src/lib/updater`, `routes/`).

## Verdict: READY WITH NOTES

All 5 critical and 20 of 21 major earlier findings are resolved with a testable AC; the 4 partial FR coverages are closed. Three new majors and a handful of minors remain. None blocks starting Epic 8 (8.1-8.4 are unaffected). Fix N1 before 8.12, N3 before 8.5, N2 before 10.8.

## 1. Earlier findings

### Critical

| ID | Status | Evidence |
|---|---|---|
| C1 | Resolved | 8.7 builds the Coverage query and ADMIN report in Epic 8; 8.3 AC4 creates 543 + 245 seat Positions; Epic 13 intro says 13.1 needs 9.1 |
| C2 | Resolved | 8.1 AC4 `backup-db.sh` with `pg_restore --list`; 8.2 AC1-2, 10.1 AC1, 10.3 AC1-2, 10.4 AC1-3 each require a backup plus a consumer list with `grep` and a green Definition of Done |
| C3 | Resolved | 8.4 AC3 creates `PersonAlias`; 8.9 AC1 emits aliases; 10.6 AC1 and 12.1 AC1 are index-only |
| C4 | Resolved | 8.5 AC2-3 list the readers, move the routes, add a CI test over all `lib/data` exports; 8.12 AC3 builds `BetaBadge` and `StaleFlag`; the Definition of Done extends the suppression test per story |
| C5 | Resolved | 10.6 (matching and `MergeLog`) now precedes 10.7-10.10; history split into 10.8 (LS) and 10.9 (per State) with sample and duplicate-rate ACs |

### Major

| ID | Status | Evidence |
|---|---|---|
| M1 | Resolved | Seat Positions: 8.3 AC4, 10.2 AC2, 10.12 AC1, 11.1 AC4, all with asserted counts |
| M2 | Resolved | 8.4 AC1 extends `DataSource` into `Source`, keeps its rows, deprecates `DataProvenance` |
| M3 | Resolved | 8.6 AC1 (existing tests unchanged), AC2 (`freeTextFields` + `redactPII`), AC4 (20 MB, MIME, 400/413, audit) |
| M4 | Resolved | 8.9 AC2 (seed match, zero duplicates) and 8.10 (history, closed PCs, `historyFrom`) |
| M5 | Resolved | 9.2 (President, VP, PM, Speakers, LoPs, 6 h); CJI moved to 9.8 AC1 |
| M6 | Partial | Engine/pilot split done (9.5, 11.4) and 9.4, 9.7 are small. Batch stories 9.6, 9.9, 10.9, 11.5 still carry a single AC set for 8-36 States or courts (see N2) |
| M7 | Resolved | 8.6 AC5 owns the 80% hold and `REVIEW_QUEUE_PAUSE_AT`; 9.5, 11.4 reference it |
| M8 | Resolved | Bulk approve is 8.8, before 10.7-10.10; 10.10 AC3 sets a 30-row review budget |
| M9 | Resolved | 10.10 AC1 (parse path, no OCR) and AC2 (PII fixture masked) |
| M10 | Resolved | 10.1 AC2-5: backfill, existing election tables and routes untouched and green, admin status action, rollback note |
| M11 | Resolved | 10.1 AC4 sets status; 10.7 AC2-4 (predecessor closed, NOTA, withdrawn, tie, re-poll, no partial apply) |
| M12 | Resolved | 11.1 AC2 links `District` and `PinCode`; 11.2 `DistrictConstituency` with spike S4 |
| M13 | Resolved | `beta` flag on the holder block in 12.2 AC2; District `?on=` in 11.6 AC3 |
| M14 | Resolved | Epic 12 builds on 8-11; 12.10 AC1-3 (`PinCodeConstituency` migration, 400, empty, Source named, spike S3); endpoints match D26 in 12.1 AC2 |
| M15 | Resolved | 12.2 AC1 (invalid LLM output falls to RAG), AC3 (frontend render), AC4 (old cards, Part I tests); 12.7 AC1 (`entityRefs` migration) |
| M16 | Resolved | 12.4 AC1-2 (normalisation, 20+20 cases); 12.5 AC1-2 (config, IST reset, Redis down) |
| M17 | Resolved | 13.4 AC1-3 (`kind`, synthetic run, `Entity.field#id`, 21st report returns 409, honeypot); 13.5 AC1 lists the surfaces |
| M18 | Resolved | Exposure rule (`COVERAGE_PUBLIC`, `noindex`) plus 13.10; but see N1 (rule does not cover the API) |
| M19 | Resolved | Split into 8.8 (bulk approve, 10-row spot-check) and 13.6 (hand entry, counts) |
| M20 | Resolved | 8.1 AC2-3, AC5 (host CLAUDE.md edit moved to a manual task) |
| M21 | Resolved | 8.13 AC4 (`/representatives` redirect, nav, test migration); Definition of Done carries the lint and axe gates |

### Minor (15 bullets in the review)

All Resolved: epic framing (Epic 8 intro); 8.2 ordering (8.3 before 8.4, AC6); 8.3 committed ECI file only; spike S1; `/p/[slug]`, photo and Hindi (8.12 AC2, 4, 5); `ActivityRecord` and PRS matching (8.14); catalogue file and `tenureId` (9.1); adapter ids (9.4, 9.7); "coverage shortfall" wording (9.10); `AuditSample` owner and Wilson interval (11.3, 13.2); 12.1, 12.6 and 12.9 bounds, retention, CSV escaping and truncation; 13.3 thresholds; 13.7 AC3 header test; 13.9 Neo4j dump and encryption; Definition of Done.

### Earlier report's 4 partial FRs and UX

| Item | Status | Evidence |
|---|---|---|
| CV-FR-9 photos | Resolved | 8.12 AC4 |
| CV-FR-9 Candidate Records | Resolved | 10.11 AC2 |
| CV-FR-14 Gap counts | Resolved | 12.6 AC3 |
| CV-FR-4 CJI 48 h | Resolved | 9.8 AC1 |
| UX warning: no layouts for the new pages, no share-card spec | Open | No `bmad-ux` run and no layout/screenshot AC; Definition of Done has only the axe and performance gates |

**Totals:** C 5 Resolved. M 20 Resolved, 1 Partial. Minors 15 Resolved. Earlier partials 4 Resolved. UX warning 1 Open.

## 2. FR and NFR coverage

All 22 FRs and 14 NFRs map to at least one story AC. Thin spots, none blocking:

- **CV-NFR-4 (scale):** no AC exercises about 200,000 Persons or 500,000 Candidate Records against the page gates (only pagination ≤ 100). Add a seeded-volume test to 10.6 or 10.9.
- **CV-NFR-11:** the "legal notices acknowledged within 72 h" commitment is in no AC. Add it to 13.7 AC2 (takedown page text).
- **CV-FR-17:** "oldest Last Checked per Layer" is computed in 8.7 but 13.1 AC2 does not say the page shows it, nor its per-State breakdown. `CoverageSnapshot` migration is implicit.
- **CV-NFR-13:** TCPD exclusion has no AC (10.8 and 10.9 use ECI reports only, so it holds in practice).
- **CV-FR-12:** "uncertain matches never auto-merge" is stated only through the review-candidates flow (8.9 AC1, 10.6). Add one explicit AC to 10.6.
- **CV-NFR-7:** the per-IP rate limit on Ask is assumed from Part I; 12.5 covers only the daily cap.

## 3. New problems

### Major

- **N1. Exposure rule gates pages only (8.12, 8.13, 9.11, 10.11, 12.2, 12.3, 12.8).** `COVERAGE_PUBLIC` is described as a frontend flag. The same data is served unflagged by `/api/views/*`, `/api/groups`, the `people` result in `/api/search`, and the new Ask intents (12.2, 12.3 `person` returns affidavit cases). Public named-Person data therefore goes live before the report, legal and hide safeguards of Epic 13. No story builds the flag mechanism itself (404 except ADMIN, `noindex`). Fix: add an AC to 8.12 that builds the flag (backend and frontend), and have the new endpoints and intents return 404 or "not available" without it, tested.
- **N2. 10.8 and 10.9 name no adapter, and 10.9 is 36 State batches in one story (also 9.6, 9.9, 11.5).** 8.6 AC4 says manual import runs a named adapter's `parse()`. The ECI statistical-report files (xlsx, per State) are a different shape from the live `eci-results` feed (10.7), and no story builds a parser for them. Fix: name an adapter (for example `eci-statistical`) in 10.8, with fixtures and `.strict()` schema. Make batch stories checklists with one AC and fixture per State or court, or split per region.
- **N3. 8.5 and 8.6 are too big for one dev session.** 8.5 wraps about 10 readers, moves four routes onto `lib/data`, adds a CI enumeration test, two admin endpoints and a screen. 8.6 holds the adapter contract, the privacy test, the polite fetcher, the import endpoint and the guard. Fix: split 8.5 into (a) `Suppression` plus reader wrapping and the CI test and (b) the admin endpoints and screen. Split 8.6 into (a) contract, privacy and fetch and (b) import and guard.

### Minor

- **N4. Wrong path.** The updater lives at `backend/src/lib/updater/` (`adapters/`, `apply/`, `rules/`, `guard.ts`, `fetch.ts`, `match.ts`), but 8.6, 10.4 and 10.5 write `updater/...` under the "backend paths are under `backend/src/`" note. `lib/updater/coverage.ts` already exists beside the new `lib/data/coverage.ts` (8.7); state whether to reuse it.
- **N5. Order inside Epic 12.** 12.2 AC1 falls back to a Gap that 12.6 creates. 12.2 and 12.3 can ship LLM phrasing before the checker (12.4) and cap (12.5). Fix: template-only text until 12.4 and 12.5 land, and a stub "no sourced answer" in 12.2.
- **N6. Source feasibility.** The `sansad.in/api_ls/member` URL in 8.9 is asserted with no spike (S1 covers Rajya Sabha only). 8.10 names no source for 1st-17th Lok Sabha members or for pre-2008 constituency lists. 8.10 also creates about 8,000 Persons before `MergeLog` (10.6); acceptable with the zero-duplicate query, but note it.
- **N7. Spikes.** 9.5 picks pilot States "reachable in spike S1/S2 notes", but S1 is Rajya Sabha and S2 is ECI. No spike covers State or District NIC site reachability (CV-PRD §11 lists a reachability spike). Add S5 or widen S1.
- **N8. 12.10 AC1** drops data from `PinCode.constituencyId` without a "verified backup first" line (the C2 pattern). 13.4 AC1 does not say what `kind` defaults to for existing rows.
- **N9. Review numbers.** 8.8 draws 10 rows; 10.10 uses 30. Say that 10.10 overrides N for affidavit groups.
- **N10. Architecture drift.** D29 says `/p/[id]-[slug]`; 8.12 deliberately uses `/p/[slug]` with a parsed id. Update D29.
- **N11. Wide stories, acceptable.** 10.11 (picker, candidate list, affidavit display) and 12.6 (four capabilities) are borderline; split if the dev agent runs long.

## 4. Recommended next steps

1. Edit `epics.md`: N1 (add flag AC to 8.12 and API gating), N3 (split 8.5, 8.6), N2 (name the adapter in 10.8; batch checklists), then N4-N10 as cheap fixes plus the NFR-4, NFR-11 and FR-17 AC additions.
2. Optionally run `bmad-ux` for the new pages (UX warning still open).
3. Before Epic 10: spike S2 and the ADR permission request (CV-PRD §11).
4. Epic 8 may start now with 8.1-8.4.
