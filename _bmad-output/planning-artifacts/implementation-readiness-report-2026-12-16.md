---
stepsCompleted: [1, 2, 3, 4, 5, 6]
scope: "Part II — Coverage Expansion"
documentsIncluded:
  prd: "prds/prd-lok-tantra-2026-12-16/prd.md"
  architecture: "architecture.md (Part II)"
  epics: "epics.md (Part II, Epics 8-13)"
  ux: "../../docs/superpowers/specs/2026-12-15-ui-redesign-design.md (no dedicated UX doc for Part II pages)"
  reference: ["prds/prd-lok-tantra-2026-06-08/prd.md", "ux-designs/ux-lok-tantra-2026-06-08/"]
---

# Implementation Readiness Assessment Report

**Date:** 2026-12-16
**Project:** lok-tantra

## Document Inventory

| Type | File | Use |
|---|---|---|
| PRD | `prds/prd-lok-tantra-2026-12-16/prd.md` (32 KB, 2026-12-16) | In scope |
| PRD | `prds/prd-lok-tantra-2026-06-08/prd.md` (30 KB) | Reference (glossary, PE IDs) |
| Architecture | `architecture.md` Part II (85 KB, 2026-12-16) | In scope |
| Epics | `epics.md` Part II, Epics 8–13 (114 KB, 2026-12-16) | In scope |
| UX | `docs/superpowers/specs/2026-12-15-ui-redesign-design.md` | In scope as UX source |
| UX | `ux-designs/ux-lok-tantra-2026-06-08/` | Reference (Power Explorer) |

**Issues:** no duplicates. Warning: no dedicated UX design for the 11 new Part II pages.

## PRD Analysis

### Functional Requirements
22 FRs, CV-FR-1 to CV-FR-22, as listed verbatim-in-substance in `epics.md` "II Requirements Inventory → Functional Requirements" (checked against the final PRD on 2026-12-16, including the later CV-FR-20 wording on the 10-minute cache window and State Ministers in Tier B). Total FRs: 22.

### Non-Functional Requirements
14 NFRs, CV-NFR-1 to CV-NFR-14 (PRD §5 Cross-Cutting NFRs and §6 Constraints and Guardrails), as listed in `epics.md` "II Requirements Inventory → Non-Functional Requirements". Total NFRs: 14.

### Additional Requirements
- Launch gates (PRD §8.1): Tier A CV-SM-1 met; legal sign-off and legal pages live; District shown only for States that passed their sample audit.
- Open items with owners (PRD §11): PIN source, reachability spike, ADR permission, legal reviewer, domain, PE-PRD OQ1/4/5.
- Assumptions still unconfirmed (PRD §12): Tier A 14-day / Tier B 30-day flag, 2% revert ceiling, 50-item queue pause, 7-day Error Report median. Epics add one: District audit pass mark ≥ 90% (Story 11.3).

### PRD Completeness Assessment
Complete and final: FRs carry testable consequences, NFRs are quantified, owner decisions and overrides are logged in `.decision-log.md`. Weaknesses: five numeric assumptions remain unconfirmed; three open items gate Epic 10 and Story 12.8.

## Epic Coverage Validation

### Coverage Matrix

| Requirement | Stories |
|---|---|
| CV-FR-1 | 8.3, 10.1, 11.1 |
| CV-FR-2 | 8.3, 9.1, 9.3, 9.8 |
| CV-FR-3 | 8.9, 10.8, 11.4, 12.1, 12.8 |
| CV-FR-4 | 9.3, 9.5, 9.6, 13.5 (President/VP/PM/CJI via existing `wikidata-offices`) |
| CV-FR-5 | 8.6, 8.7, 8.9, 10.4 |
| CV-FR-6 | 9.2, 9.4, 9.6, 9.7, 10.4, 10.5, 10.9 |
| CV-FR-7 | 11.2, 11.3, 11.4 |
| CV-FR-8 | 9.2, 9.8, 9.9, 10.5 |
| CV-FR-9 | 8.8 |
| CV-FR-10 | 10.2, 10.6, 10.8 |
| CV-FR-11 | 8.10 |
| CV-FR-12 | 8.6, 10.7 |
| CV-FR-13 | 12.2, 12.3 |
| CV-FR-14 | 12.4 |
| CV-FR-15 | 12.6, 12.7 |
| CV-FR-16 | 8.2 |
| CV-FR-17 | 13.1 |
| CV-FR-18 | 10.3, 13.3 |
| CV-FR-19 | 13.4 |
| CV-FR-20 | 8.4, 13.6 |
| CV-FR-21 | 10.3, 13.5 |
| CV-FR-22 | 13.7 |
| CV-NFR-1..14 | all cited (8.1, 8.2, 8.4, 8.5, 8.8, 9.4, 10.6, 11.2, 11.4, 12.1, 12.3, 12.6, 13.2, 13.5, 13.6, 13.8) |
| UX-DR26..34 | all cited (8.2, 8.8, 8.9, 10.8, 11.4, 12.6, 12.8, 13.1, 13.4, 13.7) |

### Missing or Partial Coverage (consequence level)
- **CV-FR-9 photos (partial):** "photo where licensed … attribution shown" (and V8 `fieldProvenance.photo`) is in no story's AC. Fix: add an AC to 8.8.
- **CV-FR-9 Candidate Records on the Person page (partial):** 10.8 adds Affidavits but not the results list (votes, vote share). Fix: extend 10.8 AC2.
- **CV-FR-14 Gap counts for Kush (partial):** 12.4 writes `Gap` rows; no story shows counts by Office/Layer. Fix: add an ADMIN Gap view to 12.4 or 13.3.
- **CV-FR-4 48 h for CJI (check):** Story 9.6 `judges` is weekly; CJI 48 h relies on `wikidata-offices` (6 h) already covering CJI. Fix: state this in 9.6.

### Coverage Statistics
- Total PRD FRs: 22; covered in epics: 22 (100%); 4 partial at consequence level.
- NFRs: 14/14 cited. UX-DRs: 9/9 cited.

## UX Alignment Assessment

### UX Document Status
No dedicated UX design for Part II. UX source: the UI redesign spec (Ask-first, five hubs, Gazette design system from Story 7.3, answer-card anatomy, performance gates §10) plus UX-DR26–34 derived from the PRD.

### Alignment
- **UX ↔ PRD:** principle 4 (context travels with content) ↔ CV-FR-9/16 `ProvenanceLine`; neutrality principle 5 ↔ CV-NFR-1; hubs ↔ D29 routes (`/me`, `/place`, `/groups` under My Representatives and Power).
- **UX ↔ Architecture:** D27 cache-first supports redesign §10 performance gates; D24 `holder`/`table` blocks extend the redesign §6 card anatomy; D30 components build on the Gazette design system.

### Warnings
- **No layouts for 11 new pages** (Person, Office, Place × 4 kinds, Groups, Coverage, Report status, 3 legal). Dev agents will each lay out pages from text ACs; risk of visual drift. Mitigation options: run `bmad-ux` for Part II pages, or add a "layout per redesign hub pattern + screenshot review" AC to 8.8, 8.9, 12.6, 13.1.
- The redesign's "share card" for holder and table answers is not specified for the new blocks (D24). Minor.

## Epic Quality Review

Full review: `review-epics-part2-quality.md` (5 critical, 21 major, 13 minor). Spot-checked against the repo on 2026-12-16: `ChangeProposal` has no `kind` column and a required `runId`; `.github/workflows/ci.yml:90` runs `prisma db push`; `ElectionCandidate`/`criminalCases` have 8 live consumers (`rules/person.ts`, `apply/person.ts`, `discovery.service.ts`, `data/accountability.ts`, `data/profiles.ts`, `RepresentativeDiscovery.tsx`, `AffidavitPanel.tsx`, `accountability-model.ts`); `DataSource`, `DataProvenance`, `PinCode`, `ElectionResult` already exist. All confirmed.

### 🔴 Critical Violations
- **C1** Coverage targets in 8.6/8.7/9.2/10.9 cannot be verified until 13.1 builds Coverage. Move `lib/data/coverage.ts` + an ADMIN report into Epic 8.
- **C2** Destructive drops (8.1 `Person.contact`; 10.2 `ElectionCandidate`, `Person.assets`, `Person.criminalCases`) list no consumers and run before any off-VM backup. Add consumer lists, green build/lint/tests, and a verified `pg_dump` before each destructive migration.
- **C3** `PersonAlias` is never created or filled, but 8.8, 10.7, 12.1 use it. Create it in 8.2/8.3; adapters emit aliases.
- **C4** Suppression and freshness are not enforced where Facts first appear: existing `lib/data` readers not listed for wrapping; 8.4's test needs later endpoints; `BetaBadge`/`StaleFlag` first built in 11.4. List readers, add an all-readers CI test, extend the suppression test per story, move the badges to 8.8.
- **C5** 10.5 bulk-creates Persons before 10.7 matching and MergeLog. Reorder 10.7 before 10.5/10.6; split 10.5.

### 🟠 Major Issues
M1 seat and District Positions have no owner · M2 `Source` vs existing `DataSource`/`DataProvenance` · M3 8.5 regression, free-text allowances, upload limits · M4 8.6 history to the 1st LS and duplicate check · M5 President/VP/PM/Speaker/Chairs story missing; 9.5→9.6 forward reference · M6 9.4/9.5/9.6/11.2 too large · M7 queue-size gate and 80% hold arrive after feeds run · M8 first-import review of ~500k affidavits vs review budget; bulk approve only in 13.5 · M9 PII in verbatim case text; scanned PDFs · M10 existing election models ignored in 10.1 · M11 nothing sets `Election.status`; NOTA/ties/re-polls · M12 existing `District`/`PinCode` not linked; District→Constituency mapping missing · M13 11.4 Answer Card AC needs 12.2; District `?on=` missing · M14 Epic 12 hidden dependency on 11; `PinCode` vs `PinCodeConstituency`; endpoint overlap · M15 Ask backward compatibility, card rendering, 12.2 too big · M16 checker and cap unspecified · M17 `ChangeProposal.kind`/`runId`, Fact reference format, sheet retrofit list · M18 named Persons public before hide/legal/report exist · M19 13.5 three stories in one · M20 CI `db push`, Prisma CLI in image, host CLAUDE.md edit in a story · M21 new routes overlap `/representatives`, elections, judiciary pages.

### 🟡 Minor Concerns
13 items in the review file (incl. CSV formula injection in 12.7, backup encryption in 13.8, a cross-cutting Definition of Done).

## Summary and Recommendations

### Overall Readiness Status
**NEEDS WORK.** The PRD and architecture are ready; the Part II epics are not.

### Critical Issues Requiring Immediate Action
1. Story ordering and ownership: Coverage computation (C1), `PersonAlias` (C3), seat and District Positions (M1), guard gates (M7), identity matching before bulk imports (C5), bulk approve before affidavits (M8).
2. Brownfield safety: consumer inventories and backups before destructive migrations (C2, M2, M10, M12, M14, M17, M20, M21).
3. Exposure before safeguards: suppression on all readers and freshness badges with the first pages (C4); hide, legal pages and reports before named Persons go public, or keep pages noindexed until Epic 13 (M18).

### Recommended Next Steps
1. Revise Part II of `epics.md` for C1–C5 and M1–M21 (reorder, split and add ACs); minor items where cheap.
2. Re-run this readiness check on the revised epics.
3. Before Epic 10: reachability spike and ADR permission (CV-PRD §11).
4. Optionally run `bmad-ux` for the 11 new pages (UX warning above).

### Final Note
This assessment found 4 partial FR coverages, 2 UX warnings and 39 epic-quality findings (5 critical, 21 major, 13 minor). Address the critical issues before implementation. These findings can be used to improve the artifacts, or you may choose to proceed as-is.
