# PRD Quality Review — Complete Coverage of Indian Democracy (LokTantra)

## Overall verdict
A strong, specific draft. The thesis ("most complete neutral record, every fact sourced and dated") is concrete, FRs mostly carry testable consequences, and non-goals, counter-metrics and guardrails are unusually honest. What is at risk: the MVP is effectively the whole product with no phased launch slice, a launch-gating source-access problem is parked as an open question, one core feature (sort by declared criminal cases) quietly conflicts with the PRD's own neutrality and defamation stance, and legal review is not a launch gate despite a public launch.

## Decision-readiness — adequate
Decisions are mostly stated as decisions (Ask answers only from the record, District ships as beta, Local Body deferred), and the 3 `[NOTE FOR PM]` callouts sit at real tensions (DPDP, monetisation vs TCPD, the "as deep as possible" Local Body gap). Open Questions 1 and 3 are genuinely open. But Q4 (Rajya Sabha and state sites "unreachable from the VM") is not a question; it is a dependency that FR-5 (">= 99%" Rajya Sabha) and SM-1 rely on. Q5 (history depth) duplicates the tagged assumption in §8.1 ("back to at least 2004"), so it is both decided and open.

The largest unacknowledged trade-off is FR-15/UJ-3 ("sort by declared assets or number of declared criminal cases") against §7 ("No ratings, scores, rankings") and §6.2 ("never summarised into a label"). A sortable count of pending cases is a ranking by another name.

### Findings
- **high** Source-access blocker framed as a question (§10 Q4, FR-5, SM-1) — Launch targets of 99% Rajya Sabha and 98% State coverage depend on feeds the research could not reach. No decision, owner or fallback is stated. *Fix:* convert to a `[NOTE FOR PM]` with options (alternate fetch region, manual seed, descope per State) and say what SM-1 does if a source stays unreachable.
- **high** Sort-by-criminal-cases tension unnamed (FR-15, UJ-3, §7, §6.2) — The stated neutrality and defamation guardrails are not reconciled with a sortable case count. *Fix:* decide explicitly (allow sort, with counts labelled "declared, status as filed", no default sort, plus legal sign-off), and add a `[NOTE FOR PM]`.
- **medium** Capacity trade-off has no priority rule (§6.4, SM-C3, SM-4, §6.2) — One reviewer, ~30 min/day, a monthly 100-holder audit, a 72 h Error Report SLA, and 288-row MLA batches. SM-C3 says "slow the rollout", but SM-1 is a launch target; no order says which yields. *Fix:* estimate review load per Layer and state which target gives way.
- **low** Q5 duplicates the §8.1 assumption — keep it as either an assumption or an open question.
- **low** FR-9 shows "photo where licensed" while §10 Q2 (photo licence) is undecided — mark FR-9 photos as blocked on Q2.

## Substance over theater — strong
The Vision names a concrete gap ("knows four current office holders by name") and could not be dropped into another PRD. Five named journey protagonists each drive specific FRs (Neha → FR-3/9/10, Ravi → FR-15, Priya → FR-8, Kush → FR-20). NFRs carry product-specific thresholds (the 100-holder audit, ~15,000 Offices). No innovation theater.

### Findings
- **low** Performance and Accessibility are by reference only (§5: "redesign §9 budget", "WCAG 2.1 AA, as in PE-PRD") — fine for chain use, but restate the numeric budget once so stories do not need to chase it.

## Strategic coherence — adequate
The thesis is clear: coverage plus visible provenance and freshness, answered only from the record. Features follow it, and counter-metrics (SM-C1–C3) each name what they counterbalance, which is better than most PRDs. Weak points are the MVP shape and the metrics' denominators.

### Findings
- **high** MVP is the whole product (§8.1 vs §4.2) — §4.2 says Layers "roll out in the order of source reliability", but §8.1 launches all four Layers, all 20 FRs, history to 2004 and District at 70%. For a public launch there is no minimum launchable slice and no per-Layer launch gate. *Fix:* define phases (e.g. Union + Parliament + State executive, then MLAs and Person pages, then District beta) with explicit gate criteria from SM-1.
- **medium** SM-2 is gameable and no outcome metric exists (§9) — "in-scope Ask questions" is undefined and classified by the owner, so out-of-scope labelling inflates the 90%. All metrics measure data quality; none measures that citizens get value (return use, shares of cards). *Fix:* define in-scope by a fixed question set or sampled log, and add one outcome metric or state the omission deliberately.
- **low** SM-4 sample is statistically weak (§5, SM-4) — 100 holders cannot distinguish 98% from ~94% with confidence. *Fix:* stratify per Layer or state the confidence bound.

## Done-ness clarity — adequate
Most FRs have testable consequences (FR-1 counts vs LGD, FR-5 ">= 99% against the official members list", FR-8 "no record before {year}"). Gaps are concentrated in the trust features, which are the product's promise.

### Findings
- **high** FR-16 has no consequences (§4.5) — "Every Fact stores and displays Last Checked" is the headline freshness promise, with no definition of what resets it, whether derived Facts (portfolios, party history) count, or how it is verified. *Fix:* add testable consequences (what "confirmed" means, display rule, null handling).
- **medium** Placeholders and undefined thresholds — FR-2 "6,1xx Offices"; FR-1 "all current Assembly Constituencies" has no count; FR-17 "Layers below their target Coverage" has no target in the FR (it is in SM-1); FR-20 "sorted by Layer importance" is undefined; FR-14 "neutral decline" is unspecified. *Fix:* fill counts, point FR-17 at SM-1 numbers, define the sort key and decline copy.
- **medium** FR-13 "No answer contains a Fact that is not in the database" has no stated test method (free-text LLM output). *Fix:* name the check (structured answer cards, claim-to-row verification, or a golden question set) or say answers are assembled only from rows.
- **medium** FR-3 PIN-to-constituency is asserted without a feasibility note — PIN areas do not align to constituency boundaries. UJ-2 says "pick her locality", FR-3 says only "asked to choose", with no source for locality-level mapping. *Fix:* say what the user chooses between and what the fallback is when no mapping exists. (I did not check this against `research-data-sources.md`.)

## Scope honesty — adequate
Strong: a real Non-Goals section, a separate Out of Scope list with the reason for Local Body, 8 indexed assumptions, and 3 PM notes. Weaker: invented numbers are untagged, and legal exposure is flagged but not gated.

### Findings
- **high** Legal review is not a launch gate (§6.1 note, §10 Q3, §8) — The PRD stores criminal-case data and affidavit data for ~500,000 Candidate Records, including losing candidates who never held office. "Get legal review before launch" and "who reviews?" is not owned, and §8 launch scope has no gate. *Fix:* make legal sign-off an explicit launch criterion in §8.1 with an owner.
- **medium** Untagged invented targets — SM-1 (99/99/98/70), SM-2 90%, SM-3 7/30 days, SM-5 3 days, FR-5 99%, and §5 scale figures (~15,000 / 500,000 / 200,000) are inferences but not `[ASSUMPTION]`-tagged or indexed. *Fix:* tag and index them.
- **medium** Guardrails with no owning FR (§6.1, §6.3) — the DPDP contact point and removal path, per-source licence recording, and robots.txt respect have no FR or testable consequence, so stories will not be derived from them. *Fix:* add FRs (data-request/takedown, source registry).
- **low** No Party entity (Glossary, FR-9) — "party history" and party-level groups (FR-15 "a party's MPs") are used, yet Party is not a defined object and party organisation or office-bearers are neither in nor out of scope. *Fix:* add a Glossary entry and a Non-Goal or scope line.

## Downstream usability — adequate
FR-1 to FR-20, UJ-1 to UJ-6, SM-1 to SM-5 and SM-C1 to SM-C3 are contiguous and unique, and the "Realizes UJ-n" and "Validates FR-n" links resolve. The Glossary exists and is mostly used consistently.

### Findings
- **medium** Glossary gaps and drift — `ChangeProposal` (Review Queue), Candidate (used in the Affidavit definition), Party, Portfolio, Session, and "council of ministers" are used as nouns without entries. "Gap" is defined as two things (an unanswered question, and an Office with no holder). "Coverage" is defined per Office but FR-6 uses "MLA Coverage". *Fix:* add entries; split Gap into two terms.
- **medium** UJ behaviours with no FR — UJ-2 "shares the card", UJ-1 "Explore" and the district page contents (DM, SP, District Judge, MLAs, MP, State above), and the Jurisdiction page itself are not specified as FRs. UJ-1 shows the beta label always, while FR-7 applies "may be outdated" only after 60 days; the two are not clearly separate. *Fix:* add FR(s) for Jurisdiction page and sharing; separate the "beta" label from the staleness label.
- **medium** No existing-vs-new delta for brownfield (§0, §1) — The PRD "builds on" the updater, `ChangeProposal` and Positions, but FRs do not say which behaviours exist (auto-apply, undo) and which are new (FR-12 identity merge/undo, FR-19, FR-20 bulk approve). Story sizing will guess. *Fix:* mark each FR new / extends / existing.

## Shape fit — strong
A multi-persona public civic product is correctly shaped: named-protagonist journeys, a Glossary, and counter-metrics. The legal constraints behave like a compliance appendix (see the guardrails finding above), which is the main place the shape under-delivers. UJ-6's protagonist is "A reader" (unnamed), the one floating journey; the others, including the owner journey UJ-5, are named. No over-formalisation noted.

## Mechanical notes
- IDs: FR-1..20, UJ-1..6, SM-1..5 and SM-C1..3 are contiguous, with no duplicates and no broken cross-references.
- Assumptions Index roundtrip: all 8 index entries have inline tags. The §4.2 index entry "FR-4, FR-6 — 48-hour target" has no inline tag on FR-6's own 48-hour bullet. Untagged numeric targets are listed above.
- UJ-6 has no named protagonist ("A reader"); the PE-PRD journey references (PE-UJ-1, PE-UJ-2) resolve outside this document and were not checked.
- Required sections for the stakes are present (Vision, Users, Glossary, FRs, NFRs, Non-Goals, MVP, SMs, Open Questions, Assumptions); the exception is the gating of legal review in launch criteria.
