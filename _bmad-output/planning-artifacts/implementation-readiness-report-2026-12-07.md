---
stepsCompleted: [1, 2, 3, 4, 5, 6]
filesIncluded:
  - prds/prd-lok-tantra-2026-06-08/prd.md
  - architecture.md
  - epics.md
  - ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md
  - ux-designs/ux-lok-tantra-2026-06-08/EXPERIENCE.md
---

# Implementation Readiness Assessment Report

**Date:** 2026-12-07
**Project:** lok-tantra

## Document Inventory

| Type | File |
|---|---|
| PRD | prds/prd-lok-tantra-2026-06-08/prd.md |
| Architecture | architecture.md |
| Epics & Stories | epics.md |
| UX | ux-designs/ux-lok-tantra-2026-06-08/DESIGN.md, EXPERIENCE.md |

No duplicates; no missing documents. UX review files (accessibility, neutrality, rubric) excluded as supporting review notes.

## PRD Analysis

### Functional Requirements

FR-1: View the national power graph. A user opens the Power Graph and sees the current national-layer structure (President, PM, Union Cabinet & Ministers, central institutions, judiciary apex) centered on the PM's Office. Initial render is interactive on mobile within the performance budget; every visible Node shows its occupant's name and photo, or an explicit vacant/unknown state.

FR-2: Drill through a Node's connections. Tapping a Node expands its superior, subordinate and peer Nodes without losing place; every direct Edge is labeled with its relationship type; the user can collapse back without a reload. State, MP/MLA and constituency Nodes are out of scope.

FR-3: View a Person's career path. Prior Tenures (Office + date range) in chronological order; tapping a step moves Time Travel to that period centered on the Person; each step shows only Office, dates and factual transition mechanism, never narrative.

FR-4: View an Office's powers. Plain-language description sourced from its Constitutional Citation(s); every Office shows at least one grounding or "convention, not codified".

FR-5: View a Person's Accountability Data. Declared assets, criminal cases and election history from ADR/MyNeta, with source and last-updated date; missing data shown as "not available"; identical template and depth for every Person.

FR-6: Inspect a constitutional citation inline. Tapping a citation opens a plain-language explainer as an overlay that preserves graph position, with a link to the full text in `/constitution`.

FR-7: Time Travel. A continuous scrubber from 15 Aug 1947 (or the chosen start date) to today re-renders the graph with Tenures active on that date; last-known-state resolution; start dates inclusive; three Office states (occupied, vacant, not yet established/discontinued) rendered distinctly; year-only dates shown as approximate; re-render within the FR-1 budget.

FR-8: Search the power graph. Search by Person name, Office title or party; selecting a result centers the graph on that Node and keeps the Time Travel date; paginated, debounced.

FR-9: Office holders stay current. A source-recorded change is applied or queued for review within 24 hours; each applied Tenure carries source link and fetch date; historical Tenures for mapped Offices are backfilled with a per-Office coverage report.

FR-10: Civic records stay current. Accountability Data, election results, bills, acts and Constitution Bench judgments refresh from official sources on a fixed schedule; each record shows source and last-updated date; a source that stops returning data raises an admin alert and leaves data untouched.

FR-11: Uncertain changes wait for review. An admin can review, approve, edit, reject or undo any detected change; rule failures, unmatched records and AI-written text are never shown before approval; mass-change runs are held as a whole; every change can be undone and every review action is logged.

Total FRs: 11

### Non-Functional Requirements

The PRD has no numbered NFR list; NFRs are stated as FR consequences and §5/§6 constraints. Extracted:

NFR-A (Performance): graph load and Time Travel re-render interactive on mobile; budget set by a spike (OQ#1), with a pre-approved anchored-scrubber fallback.
NFR-B (Neutrality, prominence): Node layout, size and ordering determined structurally or chronologically, never editorially.
NFR-C (Neutrality, color): party color is a secondary, LokTantra-defined neutral palette cue, never party branding or a primary organizer.
NFR-D (Neutrality, symmetry): identical data depth, fields and template for every Person/Office of equivalent rank.
NFR-E (Context travels): source attribution, Time Travel date and citations render inline and visible on every shareable view.
NFR-F (Source-verifiability): all Accountability Data carries source and last-updated date.
NFR-G (Privacy): Accountability Data limited to public-record facts; no inference, ranking, scoring or commentary.
NFR-H (AI use): AI never decides a fact; AI output limited to summaries and fallback PDF field reading, always human-reviewed.
NFR-I (Platform): mobile-first responsive web; no native app.

Total NFRs: 9

### Additional Requirements

- Full replacement of `/power-structure` and `PowerHierarchyExplorer` (§6, §8.1); redirect plan is OQ#2.
- Non-goals: no news feed, no user-generated content, no editorializing, not a full biography, updater never curates content (§7).
- Out of MVP: state governments, MPs/MLAs/constituencies, Activity Data, snapshot/bookmark (§8.2).
- Open Questions: OQ#1 performance budget (spike), OQ#2 migration plan, OQ#3 historical data depth (resolution path via Story 5.3), OQ#4 search infrastructure, OQ#5 data model for three Office states.

### PRD Completeness Assessment

- FRs are numbered, testable and traceable to user journeys; FR-9..FR-11 are newly added and testable.
- NFRs are not numbered in the PRD; the epics document carries its own NFR-1..NFR-7 list. Mapping is checked in step 3.
- OQ#1 (performance budget) is still open by design; it is resolved by a spike story, not by the PRD.
- OQ#3 now has a resolution path, but the final start date is a decision Kush makes after Story 5.3's coverage report.
- FR-10 covers data for existing non-Power-Explorer pages (bills, acts, elections, judgments). The PRD title and vision still describe only the Power Explorer; scope is clear from §4.6 and §8.1.

## Epic Coverage Validation

### Coverage Matrix

| FR | PRD requirement (short) | Epic / story coverage | Status |
|---|---|---|---|
| FR-1 | View national power graph | Epic 1: Stories 1.3, 1.4 | ✓ Covered |
| FR-2 | Drill through connections | Epic 1: Story 1.5 | ✓ Covered |
| FR-3 | Career path | Epic 2: Story 2.2 | ✓ Covered |
| FR-4 | Office powers | Epic 2: Story 2.3 | ✓ Covered |
| FR-5 | Accountability Data | Epic 2: Story 2.4 (display); Epic 5: Stories 5.5, 5.9 (data) | ✓ Covered |
| FR-6 | Citation inline | Epic 1: Story 1.6 | ✓ Covered |
| FR-7 | Time Travel | Epic 3: Stories 3.1–3.5; data from Story 5.3 | ✓ Covered |
| FR-8 | Search | Epic 4: Stories 4.1, 4.2 | ✓ Covered |
| FR-9 | Office holders current + backfill | Epic 5: Stories 5.1, 5.3, 5.4 | ✓ Covered |
| FR-10 | Civic records current | Epic 5: Stories 5.5, 5.7–5.10 | ⚠ Partial |
| FR-11 | Review Queue | Epic 5: Stories 5.1, 5.2 | ✓ Covered |

No FRs exist in the epics that are absent from the PRD.

### Missing Requirements

**FR-10 (partial):** the consequence "each record shows its source and last-updated date" is covered for Accountability Data (Story 2.4) but no story makes the existing bills, acts, elections and judgments pages display source and last-updated date.
- Impact: medium. Data would refresh, but those pages would not show provenance, against PRD §5 Source-Verifiability.
- Recommendation: add an acceptance criterion to Stories 5.7–5.10 ("the existing page for this entity shows source link and last-updated date from `DataProvenance`").

**FR-7 / FR-9 linkage (minor):** Story 3.3 AC2 fixes the track range at 1947-08-15, while PRD OQ#3 now sets the start date from Story 5.3's coverage report.
- Recommendation: change Story 3.3 AC2 to "Track range: the start date chosen from the Story 5.3 coverage report (target 1947-08-15) to today".

### Coverage Statistics

- Total PRD FRs: 11
- Fully covered: 10
- Partially covered: 1 (FR-10)
- Coverage: 100% traced, 91% fully covered

## UX Alignment Assessment

### UX Document Status

Found: `DESIGN.md` (visual) and `EXPERIENCE.md` (behavior), both final, both sourced from the PRD. UX journeys match PRD UJ-1 and UJ-2 verbatim.

### Alignment Issues

| # | Issue | Where | Severity |
|---|---|---|---|
| U1 | **Tap does two things.** EXPERIENCE says tapping a Node expands it via `graph-traverse` and also that the profile sheet is reached by tapping a Node. Story 1.5 makes tap = traverse; Story 2.1 makes tap = open profile. No rule says which tap does which. | EXPERIENCE Component Patterns; Stories 1.5, 2.1 | Major |
| U2 | **Profile data source conflict.** EXPERIENCE "Profile sheet loading" says sections fetch independently with skeleton rows; Story 2.1 AC9 says no independent fetch (data from graph APIs). But Story 1.3's node payload has no career history or Accountability Data, so the sheet cannot be filled from it. | EXPERIENCE State Patterns; Stories 1.3, 2.1, 2.2, 2.4 | Major |
| U3 | **Career path API missing.** Story 2.2 AC6 reads all of a Person's Tenures via `GET /api/graph/temporal` with the Person's ID; Story 1.3 defines no person parameter, and Architecture §5.3 has no person-tenures endpoint. | Story 2.2, Story 1.3, Architecture §5.3 | Major |
| U4 | **Initial-load failure not covered.** EXPERIENCE proposes cached last-good graph + inline notice on fetch failure; Story 1.4 has no error state (Story 3.5 AC5 covers only scrub validation errors). | EXPERIENCE State Patterns; Story 1.4 | Minor |
| U5 | **Profile opening snap point.** EXPERIENCE: opens at half; Story 2.1 does not say. | Story 2.1 | Minor |
| U6 | **Citation over profile.** EXPERIENCE: citation stacks one level over the profile sheet and returns to it on dismiss; Story 1.6 does not cover opening from inside a profile. | Story 1.6 | Minor |
| U7 | **Search empty-state copy.** EXPERIENCE: "No matches for '[query]'."; Story 4.2 AC7: "No results for '[query]' at [formatted date]". | Story 4.2 | Minor |

### Architecture Support

- Canvas rendering with a hidden companion DOM list (Decision 4) supports the accessibility floor.
- Continuous scrub with anchored fallback (Decision 5) supports Time Travel UX and the spike in Story 3.1.
- Neutral party palette, symmetry templates and inline provenance are enforced by Architecture §5.5.
- Gap: no endpoint for a Person's full Tenure list or Accountability Data (see U2, U3).

### Warnings

- The Data Updater's `/admin/updates` Review Queue has no UX spec. Acceptable: admin-only, reuses existing `/admin` styling; Story 5.2 acceptance criteria define its behavior.

## Epic Quality Review

### Epic structure

| Epic | User value | Independence | Notes |
|---|---|---|---|
| 1 Power Graph Foundation & Navigation | Yes (browse the graph) | Stands alone | Stories 1.1–1.3 are developer stories; acceptable foundation in a brownfield app |
| 2 Person & Office Profiles | Yes | Uses Epic 1 only | Story 2.1 AC10 scrubber stub avoids a forward dependency on Epic 3 |
| 3 Time Travel | Yes | Functions on Epic 1–2 output with whatever Tenures exist; full 1947 range needs Epic 5 backfill | Cross-epic data dependency on Epic 5 (see M1) |
| 4 Search & Discovery | Yes | Uses Epic 1 | — |
| 5 Continuous Data Updater | Yes (data stays current; admin review) | Uses Epic 1 Tenure model; Story 5.3 publishes Story 1.2 events | Stories 5.1 and 5.6 are developer stories |

### 🔴 Critical Violations

**C1. Production has no Neo4j, but Epics 1, 3 and 4 need it.** Story 5.4 (deploy) runs after Epics 1–2, and the approved spec and Architecture Deferred Decisions exclude Neo4j from the VM. Stories 1.3, 3.2 and 4.1 query Neo4j directly ("temporal queries always hit Neo4j"). Deployed as written, the Power Explorer would fail in production.
- Remediation: Story 5.4 deploys Neo4j as well (Compose service, no host port, seeded via `scripts/seed-neo4j.ts`, `neo4j-sync` worker running); remove "Neo4j on the production VM" from Architecture Deferred Decisions. Elasticsearch stays deferred.

### 🟠 Major Issues

**M1. Epic 3 relies on Epic 5 data.** Time Travel's 1947 range needs Story 5.3's backfill; Epic 5 is numbered after Epic 3. Sequencing (5.1–5.4 before Epic 3) is documented in Epic 5, but sprint planning orders by epic number.
- Remediation: sprint-status must order Stories 5.1–5.4 before Epic 3 explicitly; keep the sequencing note.

**M2. Career path and Accountability Data have no API** (UX U2, U3). Story 2.2 AC6 relies on a person parameter Story 1.3 does not define; Story 2.1 AC9 forbids a separate fetch, yet the graph payload carries neither all Tenures nor Accountability Data.
- Remediation: add to Story 2.1 a `GET /api/graph/person/:id` (all Tenures, Accountability Data, provenance) fetched when the sheet opens, with skeleton rows per EXPERIENCE; drop AC9's "no independent data fetch"; change Story 2.2 AC6 to that endpoint.

**M3. Tap rule undefined** (UX U1). Stories 1.5 and 2.1 both claim a Node tap.
- Remediation: tap a non-focused Node = traverse and focus (1.5); tap the focused Node = open profile sheet at half (2.1). State it in both stories.

**M4. Story 5.5 cannot find MyNeta records.** AC1 fetches only Persons that already have a `myneta` ExternalId, but nothing creates those IDs.
- Remediation: Story 5.5 first reads MyNeta's winners list for the current Lok Sabha and Rajya Sabha members, matches through `match.ts` (unmatched to review), then fetches each matched candidate page.

**M5. Performance spike comes after the renderer.** Story 3.1 decides continuous vs. anchored scrub, but Story 1.4 builds the Cytoscape renderer first, and PRD OQ#1 asks for the spike before a budget is set.
- Remediation: run Story 3.1 right after Story 1.3 (it only needs Cytoscape and a mock resolver).

**M6. Story 5.1 is oversized.** Twelve ACs: four models, fetch, matching, rules, guard, applier, undo, worker queue, scheduler rewrite, removal of old ingestors.
- Remediation: split into 5.1a (models, adapter interface, fetch/hash, matching, rules, guard, applier, undo) and 5.1b (worker `source-sync` queue, scheduler, zero-item alert, removal of placeholder ingestors and dead cron entries).

**M7. Story 1.1 is still in review** with an unmet AC8 (migration parity) and seven deferred items, including two API-convention breaches (200 with null instead of 404; `Promise.all` without isolation).
- Remediation: finish the 1.1 code review; record AC8 as deferred by decision; schedule the 404 and error-isolation fixes inside Story 1.3, which reworks the same routes.

### 🟡 Minor Concerns

- Story 2.1 AC5 says a Person has no Office Powers section; Story 2.3 AC1 shows the current Office's powers on Person nodes. Align 2.1 AC5 to 2.3.
- Story 3.3 AC2 hard-codes 1947-08-15; tie to the start date chosen from Story 5.3's coverage report (also step 3).
- Stories 5.7–5.10 lack "As a / I want / so that" statements.
- No story uses Given/When/Then; ACs are numbered declarative statements throughout. Consistent and testable, so accepted.
- Stories 5.7–5.10 do not make existing bills/acts/elections/judgments pages show source and last-updated date (FR-10 partial, step 3).
- UX minors U4–U7 (initial-load failure, profile snap point, citation over profile, empty-state copy).

### Database creation timing

- Story 1.1 creates only `Tenure`. Story 5.1 creates four updater tables, all used by 5.1 itself. No upfront-all-tables violation.

### Brownfield checks

- Integration points are covered: `/power-structure` redirect (1.4), `currentHolderId` migration (1.1), existing ETL replacement (5.1), existing admin and observability reuse (5.2).
- No CI/CD story: the repo has `.github/workflows/ci.yml` and `cd.yml`, but the VM deploy uses Direct mode; Story 5.4 covers deployment.

## Summary and Recommendations

### Overall Readiness Status

**NEEDS WORK.** Requirements are fully traced (11 of 11 FRs mapped, 10 fully covered), and the UX and architecture are sound. One critical deployment gap and seven major story-level issues should be fixed in the epics before sprint planning. All fixes are edits to existing stories; no new epic and no PRD change is needed.

### Critical Issues Requiring Immediate Action

1. **C1:** Story 5.4 must deploy Neo4j (and the `neo4j-sync` worker); otherwise the Power Explorer cannot run in production.

### Recommended Next Steps

1. Edit `epics.md`: C1 (Story 5.4 + Architecture Deferred Decisions), M2 (person endpoint in Story 2.1, Story 2.2 AC6), M3 (tap rule in 1.5 and 2.1), M4 (MyNeta discovery in 5.5), M6 (split 5.1 into 5.1a/5.1b), and the minors (2.1 AC5, 3.3 AC2, user statements for 5.7–5.10, provenance AC for 5.7–5.10, UX U4–U7).
2. In sprint planning: order Story 3.1 right after 1.3 (M5) and Stories 5.1–5.4 before Epic 3 (M1).
3. Finish Story 1.1's code review (M7) and move its API fixes into Story 1.3.

### Final Note

This assessment found 1 critical, 7 major and 6 minor issues across 4 categories (coverage, UX alignment, dependencies, story quality). Address the critical issue before implementation; the major issues are cheap to fix now and expensive to discover mid-story.

**Assessed:** 2026-12-07, Implementation Readiness workflow (PM role), for Kush.

## Resolution (2026-12-07)

Fixes applied to `epics.md`, `architecture.md` and the PRD:

- C1: Story 5.5 (deploy) now includes Neo4j, the `neo4j-sync` consumer and Neo4j seeding; the Architecture Deferred Decision now defers only Elasticsearch.
- M2: Story 2.1 AC9 adds `GET /api/graph/person/:id` and `GET /api/graph/office/:id` with skeleton and error states; Story 2.2 AC6 uses the person endpoint.
- M3: tap rule stated in Story 1.5 AC9 and Story 2.1 AC1.
- M4: Story 5.6 (MyNeta) discovers records from the current Lok Sabha and Rajya Sabha winners lists.
- M6: Story 5.1 split; the worker, scheduler, zero-item alert and legacy removal are the new Story 5.2. Later Epic 5 stories are renumbered +1 (office holders 5.4, deploy 5.5, AI wrapper 5.7, feeds 5.8–5.11); PRD and architecture references updated.
- M7: Story 1.1's deferred API fixes are Story 1.3 AC11.
- Minors: 2.1 AC5 aligned with 2.3; 3.3 AC2 tied to the Story 5.4 coverage report; user statements and a provenance AC added to 5.8–5.11; UX U4 (1.4 AC15), U5 (2.1 AC1), U6 (1.6 AC9), U7 (4.2 AC7).
- M1 and M5 are sequencing: handled in sprint planning.
