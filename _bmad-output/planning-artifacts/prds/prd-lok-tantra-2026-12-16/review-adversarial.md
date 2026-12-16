# Adversarial Review: PRD "Complete Coverage of Indian Democracy"

Reviewed: `prd.md` against `research-data-sources.md`, `backend/prisma/schema.prisma` and `2026-12-05-continuous-data-updater-design.md`. Date 2026-12-16. Lens: solo owner/reviewer, one Oracle VM, public launch, neutrality, defamation, DPDP Act 2023. Legal points are product-risk flags, not legal advice.

**Verdict:** the vision is sound and the guardrails are well intentioned, but the MVP as written promises coverage the researched sources cannot deliver, cannot be reviewed by one person, and ships person-level criminal-case data without a hard legal gate. Do not take it to architecture until the criticals are fixed.

**Counts:** critical 5, high 11, medium 12, low 6 (34 total).

---

## Critical

### C1. Coverage targets exceed what the sources can deliver (SM-1, FR-2, FR-4, FR-7)
- PRD: SM-1 "Union >= 99%, Parliament >= 99%, State >= 98%, District >= 70%". FR-2 puts Union Secretaries, SC judges, every Union MoS, State HC judges, Chief Secretary, DGP, SEC in the catalogue.
- Reality: research says districts are "50-70% accurate at any time", no feed, ~780 NIC sites, highest churn. Union/State secretaries and HC judges are "not feasible" or "high maintenance" (PDF/scan, 25 heterogeneous HC sites). Wikidata is unusable for them. Coverage in the PRD counts "has a sourced holder", not "is right", so 70% District coverage with 50-70% accuracy means a third or more of shown DM/SP names are wrong at launch.
- Fix: split each Layer into Tier A (President, VP, PM, Council of Ministers, CJI and SC judges, heads of ~10 constitutional bodies, LS, RS, Governors, CMs, MLAs, Speakers) and Tier B (secretaries, HC judges, Chief Secretary/DGP, ministers per state). Put 99/98% targets on Tier A only. Set Tier B and District targets as measured-and-published ("best effort, shown on the dashboard"), not launch gates. Require accuracy on a sampled District audit as a precondition for showing a District holder at all.

### C2. FR-3 PIN code to constituency has no data source (FR-3, UJ-2)
- PRD: a PIN returns its District and the Assembly and Lok Sabha constituencies; ambiguity asks the user to pick.
- Reality: the research lists no authoritative PIN to AC/PC mapping. DataMeet gives polygons (2008 delimitation, "some PIN codes"), LGD gives codes, not PINs. Schema `PinCode` has one `constituencyId` and one `districtId`, so it cannot represent a PIN spanning several constituencies, and PIN areas are not polygons. UJ-2 (Neha) is the headline voter journey and rests on this.
- Fix: decide the source before architecture (India Post PIN to district + DataMeet polygon overlay with centroid, or ECI/CEO "find your constituency by locality/ward"). Make FR-3 launch scope "State -> District -> constituency picker" with PIN as best-effort, labelled approximate, many-to-many. Add a `PinCodeConstituency` join model to the plan.

### C3. One reviewer cannot sustain the review load (§6.4, FR-19, FR-20, UJ-5, §6.2, §5 audit)
- PRD: Review Queue under ~30 min/day; 72 h turnaround on criminal/asset Error Reports; monthly 100-person audit; identity-match review; district corrections; bulk approve.
- Reality: ~4,120 MLAs, ~550 ministers, ~420 MLCs, ~780 district x 3 offices with ~1.5-2 year tenure (roughly 1,200+ DM/SP/judge changes a year, over 3 a day), plus transfers that arrive as PDF orders. UJ-5 assumes 6 flagged matches out of 288 new MLAs; new MLAs are mostly *new Persons* with no ExternalId, and updater matching rule 2 (exact name + one field) will flag far more. Election weeks (five 2026 state elections, more in 2027) swamp the queue; "bulk approve" is exactly what SM-C3 forbids. 72 h SLA has no backup person (illness, travel).
- Fix: (a) budget review minutes per source in the PRD (e.g. State rosters: one bulk batch per election, sampled); (b) make District read-only "not reviewed" with auto-expiry and no promise of correction speed; (c) add a rollout rule "no new Layer or State enters scope until the previous one's weekly queue is below N items"; (d) replace the 72 h SLA with "acknowledged in 72 h, resolved best-effort" plus an auto-hide switch for disputed criminal-case fields (see C4); (e) cut the monthly audit to 30 items per Layer or drop to quarterly.

### C4. Criminal-case data: stale, sortable, and exposed to defamation (FR-10, FR-15, UJ-3, §6.2)
- PRD: shows "declared criminal cases", yet FR-15/UJ-3 let users sort and export by "number of declared criminal cases". §6.2 says never summarise into a label; §7 forbids rankings; FR-15 says never by a "score".
- Problems: (1) a sortable count column is a de facto ranking and contradicts §6.2/§7/Neutrality NFR. (2) Affidavits are as at nomination (research: "sitting-member pages stale between elections"); a case shown "pending" can be acquitted or quashed years later, and the PRD has no requirement to re-check or to show "as of nomination date {d}" prominently. (3) The practical source is MyNeta/ADR, a third-party analysis, not the ECI affidavit, so "as filed" is not what is stored; ADR labels "serious/not serious", which is exactly the label §6.2 forbids. (4) Affidavit PDFs are scans; transcription errors become the product's statement. (5) Stored as a single `Person.criminalCases` Json that the updater overwrites, with no per-election history.
- Fix: remove criminal-case count as a sort/export key (allow only per-person display). Require every case line to show "Declared in affidavit of {election year}, filed {date}; later outcome not tracked by LokTantra" and link the ECI/ADR page. Store ADR text verbatim, do not reproduce ADR's "serious" tag. Add a one-switch takedown (hide field pending review) for any case-level dispute. Exclude criminal-case fields from auto-apply in the updater (human check on first import per election).

### C5. Legal review is a "note", not a launch gate; mandatory public-launch legal artefacts are missing (§6.1, §6.2, §10 Q3)
- PRD: "`[NOTE FOR PM: get legal review before launch.]`" and open question 3 "who reviews?".
- Missing for a public site that names real people: Terms of use and disclaimer, privacy policy and DPDP notice (including for Error Report submitters), a grievance/contact officer, a published takedown/correction path for legal notices and court orders (intermediary due diligence under the IT Act and IT Rules), a defamation-notice process separate from "Error Report", handling of deceased persons, a policy on minors/under-18 candidates, and a cookie/analytics position. Several DPDP points are arguable (affidavit data is published under legal obligation; candidates who lost; aggregation and persistent profiles are the exposure) and need a lawyer's opinion, not a PM note.
- Fix: make "written legal sign-off on §6.1/§6.2 and a published Terms/Privacy/Takedown page" a launch-blocking requirement (new FR, "Legal and policy pages") and move Q3 into a pre-architecture decision with an owner and date. Add an auto-hide-on-notice mechanism to FR-20.

---

## High

### H1. Rajya Sabha and State sources are unreachable or unverified, yet MVP targets are hard (FR-5, FR-6, SM-1, §10 Q4)
Research: rajyasabha.nic.in returned nothing; `api_rs/members` 403; several state sites, ECI (bot-blocked), sansad RS paths unverified. FR-5 demands RS >= 99% and FR-6 MLA >= 98% per State. Open Question 4 (residential proxy / other egress) is unresolved but the MVP is committed. Using a proxy to evade blocking also conflicts with §6.3 "respect robots.txt".
Fix: make the RS and per-state MLA targets conditional on a spike: "source reachable from the VM with a documented path". Otherwise fall back to manually seeded rosters (RS = 245 rows, updatable from ECI biennial notices) and say so. Resolve Q4 before epics, and rule out evasion proxies.

### H2. Source licences and permissions are unresolved but MVP depends on them (§6.3, FR-9, FR-10, FR-11, §10 Q1-2)
Research flags MyNeta/ADR bulk use "advisable to ask permission", TCPD CC BY-NC-SA, PRS terms "[unverified]", sansad.in endpoint undocumented and may add auth, DataMeet per-dataset licence, photos undecided. FR-9 shows photos "where licensed" with no licence rule; FR-10/15 are the main differentiator and use MyNeta. Q1 (monetisation) gates TCPD yet is open. Attribution obligations (CC BY, ODbL) are not a requirement.
Fix: add an FR "Source terms register" (per source: licence, attribution text, permission status, fallback) and make written ADR permission, or an ECI-only affidavit path, a prerequisite for FR-10. Decide monetisation (free, no ads) now; pick Wikimedia Commons plus official portraits with attribution displayed.

### H3. The Prisma schema cannot represent the PRD's core concepts (Glossary, FR-1, FR-3, FR-10, FR-12, FR-16, FR-19, FR-14)
Gaps against `schema.prisma`:
- No Jurisdiction/Layer: `Position` has only `institutionId`; `StateUT`, `District`, `Constituency` are unrelated tables; no `lgd_code` on District/StateUT, no `validFrom/To` on District beyond formed/abolished, no Position to Jurisdiction link, so "Office belongs to one Jurisdiction" and Coverage per State/District are not queryable.
- Fact/Source/Last Checked: `DataProvenance` is per entity, not per field; no `lastCheckedAt` on Tenure/Person fields. FR-16 "every Fact" cannot be met as modelled.
- No Affidavit/Candidate Record model: `Person.assets` and `Person.criminalCases` are single Json blobs (latest overwrites); `ElectionCandidate` has votes only, no affidavit, no margin/vote share.
- No portfolio model with dates (FR-2), no legislative activity (FR-11), no alias names (FR-9), no ErrorReport, Gap log, merge log (FR-12 undo), place alias table, Coverage snapshots (FR-17).
- `Tenure` unique `(personId, positionId, startDate)` has no single-holder or overlap guard; ~4,120 + 788 seat Positions are not in the catalogue yet.
- `Person.contact Json` exists, conflicting with §6.1.
Fix: add an "Architecture inputs" section listing these as required model changes, and state which are MVP. Do this before epics; it changes story count materially.

### H4. 500,000 Candidate Records include private individuals (FR-9, FR-10, §5 Scale, §6.1)
Losing and long-past candidates are not office holders; the PRD stores their affidavits, assets and criminal cases (higher defamation and DPDP exposure than sitting officials) but only mentions a "removal path ... for non-affidavit data". Spouse and dependant assets are part of affidavits, contradicting "no family details" in §6.1.
Fix: MVP shows affidavit detail only for people who held (or hold) a Tenure; losing candidates get result rows only (name, party, votes). Show candidate's own declared figures and omit spouse/dependant breakdown. Add a retention/removal rule for non-office-holders.

### H5. MVP is a full-product scope for a solo "fast path" launch (§8.1)
FR-1 to FR-20, all four Layers, history to 1952 (LS) and 2004 (assemblies), affidavits, legislative activity, comparisons, CSV export, coverage dashboard, public error reports and a review queue. The updater spec itself lists "State-level offices, MPs/MLAs as office holders" as out of scope, so the largest feeds are still unbuilt. No phasing, no estimate, no cut line.
Fix: define a launch slice (e.g. Union + LS + RS + CM/Governor + one or two states fully + Person pages + Ask on those) and a post-launch Phase 2 (remaining states, districts, comparisons, legislative activity, history). Re-tag FR-7, FR-11, FR-15, deep history as Phase 2.

### H6. "Last Checked" can lie, and freshness targets contradict each other (FR-7, FR-16, SM-3, FR-4/6)
Last Checked = "confirmed against its Source". If a district NIC page is stale, a fresh Last Checked on a wrong name builds false trust. FR-7 flags District "may be outdated" at 60 days; SM-3 targets median < 30 days District and < 7 days elsewhere; research says DM/SP rechecks weekly. The median hides a long tail (FR-17's oldest-per-Layer helps but has no target).
Fix: show two timestamps ("source page last updated" where available, "we last checked"). Replace median with a p90 target. Align one threshold table in the PRD (check cadence, flag threshold, hide threshold) per Layer.

### H7. 48 h and "within days" targets have no source cadence behind them (FR-4, FR-6, UJ-5)
Wikidata adapter runs every 6 h but relies on volunteer edits; the updater has no feed for Union ministers or state ministers at all (research: 31 different layouts, scraped weekly at best); portfolio reshuffles come as PIB/gazette PDFs. A CM or Governor change at 48 h is plausible via Wikidata plus official sites; a state cabinet or Union reshuffle at 48 h is not with current adapters.
Fix: restrict the 48 h target to President, VP, PM, CMs, Governors, CJI; use "7 days" for ministers; document a manual "breaking change" path for Kush (one-click edit with source URL) in FR-20.

### H8. Point-in-time and historic depth have no source (FR-8, UJ-4, §8.1, §10 Q5)
UJ-4 promises Maharashtra's CM, Governor, cabinet and Speaker as of 2019. Research gives no source of historic cabinets, Speakers or Governors (Wikidata is poor outside top posts); sansad `member` has `lastLoksabha` and `noOfTerms`, not per-term dates; TCPD is non-commercial and unreachable; MyNeta history is candidates only, from ~2002, not roles. "All Lok Sabhas" with affidavits is impossible before 2002.
Fix: scope FR-8 launch to offices where tenure history exists (President, VP, PM, CM, LS/assembly members since a stated election year) and render "no record before {year}" elsewhere. Make UJ-4 use CM + Governor only, drop cabinet and Speaker from the acceptance journey. Resolve Q5 as 2004 or the earliest the chosen source supports.

### H9. Updater rules and thresholds collide with the PRD (FR-18, FR-20, §6.2, updater §3.4, §4)
- Run guard holds a run when `close` > max(3, 10%) or `update` > 25%; after any state election almost every MLA tenure changes, so every result run is "held" and the whole load lands in the queue (see C3). FR-18's 80% row-count rule is a second, uncoordinated threshold (the sansad endpoint returns 5,427 rows including Former, so count is a poor signal).
- The updater auto-applies deterministic MyNeta changes with `verificationStatus VERIFIED`; the PRD's defamation guardrails need criminal data to be human-gated.
- Updater `myneta` adapter writes only `Person.assets`/`criminalCases` for *matched persons*, which cannot produce Candidate Records or Affidavits per election (FR-10).
Fix: add an "Updater changes required" subsection: election-mode guard (expected-turnover from `Election.totalSeats`), per-field auto-apply policy (criminal data never auto), and new adapters for sansad LS/RS, state rosters, affidavits, which the updater spec does not include.

### H10. No operational/NFR coverage for a public launch on one VM (§5)
Missing: availability and backup targets (Postgres on a single disk; backups on the same disk per host notes), restore test, monitoring/on-call (a deskpet exists but no PRD requirement), election-day traffic spikes (results days are the peak and the VM also runs Neo4j with a 1 GB heap, Redis, Elasticsearch), Ask cost/abuse controls (public, LLM-backed, per-IP limit, daily cap exists only for updater AI), bot/scraper policy for the site, SEO/indexing and sharing cards (UJ-2 "she shares the card"), analytics and privacy. Public host is a `nip.io` subdomain: shared Let's Encrypt rate limits on nip.io, brand/trust issue for a "neutral authority", and no control of the domain.
Fix: add an NFR block: uptime target, daily offsite backup, restore drill, Ask rate/cost cap, cache-first serving of Person/Jurisdiction pages (static/ISR so Vercel absorbs spikes), and a real domain before launch.

### H11. Neutrality: map boundaries, brigading, name-specific Ask (§5, FR-14, FR-19, research Layer 6)
- Research flags the Geospatial Information Regulation Act 2021 and approved India boundary (J&K, Ladakh, Arunachal); the PRD has no requirement on maps or boundary source. Vacant J&K/"PoK" seats and delimitation edge cases are neutrality and legal landmines.
- Error Reports are anonymous and open: coordinated reporting against one party's members can flood the queue and sway the reviewer.
- Ask on a named person ("Is X corrupt?", "Is X a criminal?") is covered only by a general neutral decline; no requirement says the answer must be the affidavit statement with its date, not a yes/no.
- Photo, name and party ordering conventions (default sort alphabetical is good) are not specified for Group views (cabinet order, seating).
Fix: add FRs: (a) boundary policy using only the government-approved outline; (b) report-intake dedupe and per-target caps with the reviewer seeing report volume per party; (c) a templated answer for "is {person} ..." questions; (d) a default ordering rule (protocol or alphabetical, stated on page).

---

## Medium

### M1. Accuracy audit is not independent (§5, SM-4)
A sample of 100 from the same pipeline's sources checks consistency, not truth; with 100 items the 98% pass allows two errors and has a wide confidence interval; District excluded so the weakest Layer is unaudited; audit time is not in the 30 min/day budget.
Fix: sample against a second independent source (official site vs Wikidata/ECI), report the interval, include a small District sample, and budget time.

### M2. FR-13 "no answer contains a Fact not in the database" is not testable as written (FR-13, SM-C2)
No definition of how generated text is checked (a verifier that every name/date/number in the card matches a row). Current deployment has no `ANTHROPIC_API_KEY` and serves offline fallback cards; PRD does not say whether launch Ask is LLM-backed at all. Name ambiguity ("Ram Kumar", "Aurangabad"/Chhatrapati Sambhajinagar, "Jaipur" district vs constituency) has no disambiguation or alias requirement.
Fix: specify the answer pipeline (structured query -> template card; LLM only for intent parsing), a post-generation checker as a CI/runtime gate, a disambiguation prompt when >1 match, and a place/person alias table.

### M3. SM-2 "answer rate" is circular and unscoped (SM-2, FR-14)
"In-scope Ask question" is undefined and self-selected; Gaps themselves define scope. Ask also covers Constitution/civics (existing product) that this PRD does not.
Fix: define a fixed test set of ~200 representative questions per Layer and measure the answered share on it, plus live Gap rate.

### M4. Privacy enforcement is by policy, not by design (FR-5, FR-9, §6.1)
sansad returns phone and home address; schema has `Person.contact Json`, DOB, gender. §6.1 says "never store", but nothing says field allow-lists at the adapter layer, or what to do with DOB (needed for judges' retirement; sensitive-adjacent), or with already-stored contact data in seeds.
Fix: require adapter field allow-lists, a test that fails on forbidden keys, a migration to purge `contact`, and an explicit DOB policy (store year or full date only where source is the official profile).

### M5. Error Report intake has abuse and PII problems (FR-19)
No login plus status link: report notes may contain defamatory text and reporters' emails; no spam/abuse control beyond rate limit; no rule on whether report text is ever shown publicly.
Fix: never publish report text; honeypot and per-fact cap; collect no email (status via token), or add DPDP notice if collected.

### M6. Derived facts violate "no Fact without a Source" (§6.2, research judges)
Retirement dates computed from DOB (SC 65, HC 62) and "Coverage" metrics are facts with no Source.
Fix: label derived values "computed from {source field}", cite the rule, and still require the source for the DOB.

### M7. Coverage metric definition is gameable and wrong for vacancies (Glossary, SM-1)
Coverage = share of Offices with a sourced holder. Legitimate vacancies (LS has 4, MLA seats vacant, RS nominated) lower it; FR-5's "99% against the official members list" is tautological when the list is also the source. Counts wrong-but-sourced names as covered.
Fix: define Coverage = holders / (offices - confirmed vacancies), with a separate Vacant status; verify against an independent count (ECI seat counts).

### M8. UJ-5 estimate is unrealistic (UJ-5)
"6 flagged out of 288" ignores new Persons, transliteration variants and no shared ID between ECI, MyNeta and sansad. Using it as the design basis under-sizes the queue (see C3).
Fix: replace with a measured match rate from a trial run on one state and design the queue UX around the measured rate.

### M9. Photos and media (FR-9, §10 Q2)
Hotlinking sansad `imageUrl` or Wikimedia without licence/attribution is a risk; "where licensed" is not testable.
Fix: Wikimedia Commons only, store licence + author + link, display attribution; no hotlinking of government images unless permission recorded.

### M10. No adoption or launch-health metrics (§9)
Only data-quality metrics. A public launch needs reach/return metrics (visitors, Ask volume, share-card use, error-report rate) even if not optimised, and counter-metrics for complaints and takedown requests.
Fix: add SM-6 (weekly active askers) and SM-C4 (legal/takedown notices received).

### M11. English-only launch for an Indian public product (§5, §8.2)
Defensible for a solo owner, but a "complete coverage of Indian democracy" claim with only English sharply limits the target user (Aman is the primary persona) and name search needs Devanagari/regional spellings, which the research calls out as a real matching problem.
Fix: keep English UI, but require Hindi name aliases in search at launch (source: Wikidata labels, sansad Hindi fields) and say so.

### M12. FR-4 hard-codes a date-bound fixture (FR-4)
"The five national Offices empty on 2026-12-16" is a point-in-time test that rots.
Fix: replace with "all Offices in the Union seed list have a holder with a Source", keep the five as a regression list in the test fixtures, not the PRD.

---

## Low

- **L1.** FR-2 "State Layer: 6,1xx Offices" is a placeholder; compute from the research (~4,120 + 426 + ~550 + ~140) or drop the number.
- **L2.** Title line says "Working title — confirm." and `status: draft`; settle before epics.
- **L3.** FR-1 "district count matches the LGD directory" depends on a form-driven, captcha-protected download (research); name the extraction path or accept a manual import.
- **L4.** §11 Assumptions Index omits several tagged-or-implicit numbers: FR-5 99%, SM-1 99/98/70, SM-3 7/30 days, §5 scale figures.
- **L5.** Counter-metrics SM-C1/C3 have no thresholds ("a rise in reverted changes"), so they cannot trigger action; set a revert-rate ceiling.
- **L6.** FR-17 "numbers update daily" with FR-18 weekly feeds is fine but the dashboard should state its own refresh time; note layers excluded (Local Body) as "not covered" rather than blank.

---

## Suggested order of fixes
1. Legal gate and Terms/Privacy/Takedown FR (C5), criminal-case rules (C4), candidate scope (H4).
2. Re-tier targets and phase the MVP (C1, H5, H7, H8), settle source reachability and licences (H1, H2).
3. Decide PIN to constituency source (C2); write the schema inputs (H3); update the updater spec (H9).
4. Size the review load from a one-state trial before committing SLAs (C3, M8).
5. Add ops/NFR block and neutrality FRs (H10, H11), then the mediums.
