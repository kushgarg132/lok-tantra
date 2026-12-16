---
title: Complete Coverage of Indian Democracy
status: final
created: 2026-12-16
updated: 2026-12-16
---

# PRD: Complete Coverage of Indian Democracy

## 0. Document Purpose

This PRD defines what it takes for LokTantra to answer any factual question about who holds public office in India, at every level from the Union down to the district, with real, current, sourced people. It is written for the product owner (Kush) and for the downstream architecture and epics/stories workflows.

It extends, and does not repeat:

- the **Power Explorer PRD** (`prds/prd-lok-tantra-2026-06-08/prd.md`, here **PE-PRD**). Its Glossary terms are reused unchanged unless §3 says otherwise. Its IDs are cited as PE-UJ-n, PE-FR-n, PE-SM-n.
- the **UI redesign spec** (`docs/superpowers/specs/2026-12-15-ui-redesign-design.md`): Ask is the home screen, Aman is the primary user, and the five hubs are the information architecture.
- the **Continuous Data Updater spec** (`docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`). This PRD reverses that spec's out-of-scope line ("State-level offices, MPs/MLAs as office holders") and lists the updater changes it needs in §9.
- the **data-source research** for this PRD (`research-data-sources.md`, this folder).

To avoid clashing with PE-PRD, this PRD's IDs carry a `CV-` prefix (CV-UJ-n, CV-FR-n, CV-SM-n). Reviews and the reconciliation that shaped this version are in `review-rubric.md`, `review-adversarial.md` and `reconcile-inputs.md` in this folder; owner decisions, including reviewer recommendations the owner overrode, are in `.decision-log.md`.

## 1. Vision

On 2026-12-16 LokTantra knew four current office holders by name. A citizen who asks "Who is my MLA?", "Who is the DM of Jaipur?" or "Who are Bihar's ministers?" gets nothing. Coverage, not interface, is now the product's main gap.

This PRD makes LokTantra the most complete neutral record of India's public office holders: every Union office, both Houses of Parliament, every State and UT government, legislature and High Court, and every district's administration, each tied to a real Person with a dated Tenure and a cited Source. Ask answers from that record and only from that record, so every answer can be checked.

Freshness is part of the promise. Offices change hands through elections, reshuffles and transfers, so the record updates itself from official and public sources, shows each Fact's Last Checked date, and says plainly when a part of the record is less reliable (Tier B, District) or not covered (Local Body).

## 2. Target User

### 2.1 Jobs To Be Done

- **Functional:** find who holds any Office, at any level, now or on a past date, and see that Person's record.
- **Functional:** find "my" representatives and officials from a place.
- **Functional:** look across a group (a cabinet, an assembly, a party's members) on public-record facts.
- **Emotional:** trust the answer without cross-checking it, because the Source and check date are visible.
- **Social:** share an answer that cannot be dismissed as partisan.

### 2.2 Non-Users (v1)

- People seeking opinions, predictions, ratings or rankings of politicians.
- People seeking officials' personal contact details.
- Officials wanting to manage their own profile (no claim flow).

### 2.3 Key User Journeys

Aman (PE-UJ-1, redesign §2) remains the primary user.

- **CV-UJ-1. Aman finds who runs his district.** Aman, a 22-year-old student in Jaipur, sees news about a local land dispute. On his phone, not logged in, he asks "Who is the DM of Jaipur?". The Answer Card names the current District Collector, the since-date, the Source and both dates ("source updated 12 Nov · we checked 3 days ago"), with a "beta" label, all visible without tapping. He taps Explore and lands on the Jaipur district page: DM, SP, Principal District Judge, the district's MLAs and MP, and the State government above. **Edge case:** if the entry has passed its District flag threshold (§6.3), the card shows the last known holder with "may be outdated".

- **CV-UJ-2. Neha checks her MLA's affidavit before voting.** Neha, a first-time voter in Lucknow, picks Uttar Pradesh → Lucknow → her Assembly Constituency (or types her PIN code, which suggests likely constituencies marked "approximate"). She sees her MLA and MP. On the MLA's Person page she reads party history, Tenures, and each election's Affidavit: declared assets and liabilities, education, and declared criminal cases, each line marked "Declared in affidavit of 2022; later outcome not tracked by LokTantra" with a link to the filing. She shares the card.

- **CV-UJ-3. Ravi, a journalist, looks across a state cabinet.** Ravi asks "Bihar council of ministers". He gets the full list in protocol order with portfolios, can re-sort by name, party, Tenure length or declared assets, opens any Person page for affidavit detail, and exports the table with a Source column.

- **CV-UJ-4. Priya shows how a state's leadership changed.** Priya (PE-UJ-2) opens Maharashtra and uses Time Travel to move to 2019. The CM and Governor update to who held office then; offices without history before a year say "no record before {year}".

- **CV-UJ-5. Kush handles an election result.** After a state election, the updater runs in election mode and proposes the new assembly. Matched sitting members and Offices apply automatically; new Persons and uncertain matches wait in the Review Queue, grouped by Constituency with the source row beside each. Criminal-case fields wait for a first-import check. Kush works through them over the results week.

- **CV-UJ-6. A reader reports an error.** A reader sees the wrong SP for Pune, taps "Report an error", picks the field, gives the correct name and a link. The report reaches the Review Queue; the reader can follow its status by a private link. Once fixed, the Fact shows the new Source.

## 3. Glossary

Terms from PE-PRD §3 apply unchanged: **Person, Office, Tenure, Time Travel, Accountability Data, Activity Data, Data Updater, Review Queue, Constitutional Citation, Node, Edge, Power Graph.** This PRD changes two of them and adds the rest.

**Changed from PE-PRD:**
- **Person** — a real individual who has held one or more Offices **or has a Candidate Record**. (PE-PRD covered office holders only.)
- **Activity Data** — now in scope for MPs (attendance, questions, debates, private member bills) and for MLAs where a legislature publishes it (PE-PRD deferred it).

**New:**
- **Institution** — a body containing Offices, e.g. "Government of Bihar", "Lok Sabha", "High Court of Bombay".
- **Jurisdiction** — the area an Office serves: India, a State/UT, a District, a Constituency, or (later) a Local Body. Jurisdictions nest and carry official codes (LGD for State and District, ECI numbers for Constituencies) and validity dates.
- **Layer** — one of Union, Parliament, State, District, Local Body. Every Office belongs to one Layer.
- **Tier** — **Tier A**: Offices with a reliable source (President, VP, PM, Union Council of Ministers, CJI and Supreme Court judges, heads of constitutional bodies, all MPs, presiding officers, Governors/LGs, CMs, all MLAs and MLCs, State Speakers, High Court Chief Justices). **Tier B**: Offices kept on a best-effort basis (Union Secretaries, Cabinet Secretary, High Court judges, State Ministers and their portfolios, Chief Secretaries, DGPs, State Election Commissioners). All District Offices are Tier B.
- **Office Holder** — the Person whose Tenure in an Office is open on a given date.
- **Vacant** — an Office confirmed by a Source to have no holder (e.g. an unfilled seat). Not a gap in coverage.
- **Candidate Record** — one Person's candidacy in one election: Constituency, party, result, votes, vote share, and Affidavit.
- **Affidavit** — the sworn disclosure filed with a nomination: assets, liabilities, education, declared criminal cases. Part of Accountability Data. Stored per Candidate Record, never overwritten by a later one.
- **Fact** — any single stored value shown to users.
- **Derived Fact** — a Fact computed from other Facts by a stated rule (e.g. a judge's retirement date from date of birth), shown as "computed from {source field}".
- **Source** — where a Fact came from: publisher, URL, retrieved-at time, licence.
- **Source Updated** — when the Source itself last changed, where the Source says so.
- **Last Checked** — when LokTantra last fetched the Source and found the Fact unchanged.
- **Coverage** — for a Layer, Tier or Jurisdiction: Offices with a sourced current Office Holder ÷ (Offices − Vacant Offices).
- **Gap** — a question Ask could not answer from stored Facts, or an Office with neither a holder nor a Vacant status.
- **Error Report** — a reader's claim that a Fact is wrong. Enters the Review Queue as a `ChangeProposal`.
- **Answer Card** — as in the redesign spec §6.

## 4. Features

### 4.1 Office and Jurisdiction Registry

**Description:** Every Office LokTantra covers exists in a catalogue before people are attached, so Coverage and Gaps can be measured. Realizes CV-UJ-1, CV-UJ-2, CV-UJ-4.

#### CV-FR-1: Jurisdiction hierarchy
The system holds India → 36 States/UTs → all current Districts, and all Lok Sabha and Assembly Constituencies with their State, each with official code and validity dates.

**Consequences (testable):**
- District rows match an LGD import (manual download accepted, since LGD is captcha-gated); the import date is stored.
- All 543 Lok Sabha and all current Assembly Constituencies exist with ECI number and SC/ST reservation.
- A District split or a delimitation closes the old Jurisdiction instead of deleting it.
- Place names keep aliases (e.g. Aurangabad / Chhatrapati Sambhajinagar), and search finds either.

#### CV-FR-2: Office catalogue
The catalogue lists every Office per Layer and Tier:
- **Union:** President, VP, PM, every Union Minister and Minister of State with portfolios, Supreme Court judges, heads of constitutional and key statutory bodies (CAG, CEC and ECs, UPSC, Finance Commission, NHRC, CVC, CIC, RBI Governor), Cabinet Secretary, Union Secretaries.
- **Parliament:** every Lok Sabha and Rajya Sabha seat, presiding officers.
- **State (each State/UT):** Governor or LG, CM, every State Minister with portfolios, Speaker and Deputy Speaker, every Assembly seat and Council seat, High Court Chief Justice and judges, Chief Secretary, DGP, State Election Commissioner.
- **District (each District):** District Collector/DM, SP or Police Commissioner, Principal District Judge.

**Consequences (testable):**
- The catalogue reports its Office count per Layer and Tier.
- Every Office is linked to one Institution, one Jurisdiction, one Layer and one Tier.
- Portfolios are dated, so a reshuffle closes old portfolios rather than overwriting them.
- Each Office carries its Constitutional Citation where one exists (PE-PRD rule).

#### CV-FR-3: Place lookup
A user can reach their Jurisdictions by picking State → District → Constituency, or by searching a place name. A PIN code search is offered as a helper. Realizes CV-UJ-2.

**Consequences (testable):**
- The picker works for every State, District and Constituency.
- A PIN code returns candidate Districts and Constituencies marked "approximate" (a PIN can map to several); the user confirms one.
- The PIN mapping source is named in the data and on the page.

### 4.2 Office Holder Coverage

**Description:** Every Office gets its current Office Holder and past Tenures from Sources through the Data Updater. All Layers except Local Body are in launch scope (owner decision, §8). Tier A carries hard targets; Tier B and District are best-effort and published as measured. Realizes CV-UJ-1 to CV-UJ-4.

#### CV-FR-4: Union Layer holders
Every Union Office has its current Office Holder and Tenure history.

**Consequences (testable):**
- Tier A Union Offices reach ≥ 99% Coverage; every Office in the Union seed list has a holder with a Source, or is Vacant.
- Changes to President, VP, PM and CJI are reflected within 48 hours of the official notification; Union Minister and portfolio changes within 7 days.
- Kush can enter a breaking change by hand, with a Source URL, and it applies like any other change (CV-FR-21).

#### CV-FR-5: Parliament holders
Every current Lok Sabha and Rajya Sabha member is linked to their seat, party and Tenure, with past Lok Sabhas back to the 1st.

**Consequences (testable):**
- Lok Sabha Coverage ≥ 99% against the ECI seat count.
- Rajya Sabha Coverage ≥ 99%, using a Source reachable from the host. If none is reachable, a seeded roster (245 rows) is used, kept current from ECI and Rajya Sabha notices, and labelled as such.
- Personal phone numbers, home addresses and email addresses in source feeds are dropped at the adapter and never stored (§6.1).

#### CV-FR-6: State Layer holders
Every State/UT has all its State Offices filled from Sources.

**Consequences (testable):**
- Tier A State Offices (Governor/LG, CM, MLAs, MLCs, Speaker, High Court Chief Justice) reach ≥ 98% Coverage per State.
- CM and Governor changes are reflected within 48 hours; State Minister changes within 7 days.
- Tier B State Offices show their Coverage on the dashboard; they have no launch target.

#### CV-FR-7: District Layer holders (beta)
Every District has its DM, SP/Commissioner and Principal District Judge, labelled beta.

**Consequences (testable):**
- Every District Fact shows Source Updated (where known) and Last Checked.
- District Facts follow §6.3: flagged "may be outdated" after 60 days unconfirmed, hidden after 180.
- Every page and Answer Card that shows a District Fact shows the beta label.
- District entries are shown only after a sample audit of that State's District entries passes (§5).

#### CV-FR-8: Time Travel for all Layers
Time Travel (PE-PRD) extends to State and District Jurisdictions and keeps PE-PRD's rules: dates between transitions show the last known state, approximate dates are marked, and the URL carries the date (`?on=`).

**Consequences (testable):**
- For a past date, only Tenures open on that date are shown.
- Offices whose history does not reach a date show "no record before {year}".
- Launch history depth: all Lok Sabhas; CMs and Governors as far back as Sources allow; State assemblies from 2004.

### 4.3 Person Record

**Description:** Every Person gets one page built from one template, whatever their rank or party. Realizes CV-UJ-2, CV-UJ-3.

#### CV-FR-9: Person page
A Person page shows name and known spellings (including Hindi where a Source gives it), photo where licensed, all Tenures, party history, Candidate Records with results and vote share, Affidavits per election, and Activity Data where available.

**Consequences (testable):**
- Every Fact shows its Source and Last Checked in a provenance line that is visible without a tap on any shareable surface (redesign §3 principle 4).
- Missing data is shown as "not available", never omitted (PE-PRD neutrality rule).
- Photos come only from Wikimedia Commons or from Sources with recorded permission; licence, author and link are stored and the attribution is shown.

#### CV-FR-10: Affidavit display
For each Candidate Record with an Affidavit, the Person page shows declared assets, liabilities, education and declared criminal cases, for every candidate, winning or losing (owner decision, §8).

**Consequences (testable):**
- Every criminal-case line shows "Declared in affidavit of {election year}; later outcome not tracked by LokTantra", the sections and status as filed, and a link to the filing or source page.
- Text from ADR/MyNeta is stored verbatim; ADR's "serious" classification is not shown.
- No label such as "criminal" or "tainted" appears anywhere, including Ask.
- Assets are shown as declared totals per election side by side, without commentary. Family members are not named.
- Any criminal-case or asset field can be hidden at once by Kush, pending review (CV-FR-21).

#### CV-FR-11: Activity Data
For MPs, and MLAs where the legislature publishes it, the Person page shows attendance, questions, debates and private member bills per session.

**Consequences (testable):**
- Each figure links to its Source.
- Where a legislature publishes nothing, the section says "not published by this legislature", never zero.

#### CV-FR-12: Identity matching
Records about one Person from different Sources join into one Person, using the Data Updater's matching order (ExternalId, then name plus one agreeing field, then candidates for review).

**Consequences (testable):**
- Uncertain matches never merge automatically; they go to the Review Queue with the candidate Persons side by side.
- Matching uses public fields only (name, constituency, party, election year, age as declared); it never stores a relation's name as a key.
- A merge can be undone from the Review Queue without data loss.

### 4.4 Ask Over Full Coverage

**Description:** Ask answers from stored Facts only, using the redesign's Answer Card contract. Realizes CV-UJ-1 to CV-UJ-3.

#### CV-FR-13: Answers from the record only
Ask turns a question into a structured query over stored Facts and builds the Answer Card from the results. A language model may interpret the question and phrase short connecting text, never supply a Fact.

**Consequences (testable):**
- A checker confirms that every name, date and number in an Answer Card matches a stored row; a card that fails is not shown.
- When a name or place matches more than one record, Ask asks which one before answering.

#### CV-FR-14: Honest gaps and declines
When Ask cannot answer, it uses the redesign's no-answer state ("No sourced answer found"), says which Layer or Office is missing, and logs a Gap.

**Consequences (testable):**
- Gaps are counted by Office and Layer for Kush.
- Opinion and prediction questions get a neutral decline with related factual questions.
- Questions such as "Is {Person} corrupt / a criminal?" get a fixed template: the Person's declared cases from their Affidavits with dates and links, and no yes/no.

#### CV-FR-15: Group views
Ask and the hubs can list a group (a cabinet, an assembly, a party's MPs) as a table.

**Consequences (testable):**
- Default order is protocol order where one exists, otherwise alphabetical; the page states which.
- Users may sort by name, party, Constituency, Tenure length, declared assets and attendance. Criminal-case counts are not a sort key, column or export field; cases appear only on Person pages.
- Group tables export as CSV with a Source column, up to the full group (e.g. one assembly).

### 4.5 Freshness and Trust

#### CV-FR-16: Source Updated and Last Checked
Every Fact stores Source Updated (when known) and Last Checked.

**Consequences (testable):**
- Last Checked changes only when the Source was fetched and the Fact compared.
- Derived Facts show "computed from {field}" and the date of the field they derive from.
- The provenance line shows both dates.

#### CV-FR-17: Public coverage page
A public page shows Coverage per Layer, Tier and State, the oldest Last Checked per Layer, and Local Body as "not covered".

**Consequences (testable):**
- The page shows its own refresh time and refreshes at least daily.
- Tier B and District figures appear with the same prominence as Tier A.

#### CV-FR-18: Feed health
Kush is alerted (on the existing admin observability page and the host's status feed) when a Source fails, changes shape, or returns far fewer rows than its previous run; that run is held.

**Consequences (testable):**
- A run returning < 80% of the previous run's rows for the same query is held.
- A Source silent past its expected cadence raises a stale alert (updater 7-day rule).

### 4.6 Corrections, Legal and Review

#### CV-FR-19: Report an error
Any reader can report an error on any Fact: the field, a suggested value, an optional link and note. No login.

**Consequences (testable):**
- Reports enter the Review Queue as `ChangeProposal`s and are applied only through the updater's applier.
- No email is collected; the reporter gets a private status link.
- Report text is never published.
- Reports are rate-limited per IP and capped per Fact; Kush sees report volume per party to spot coordinated campaigns.

#### CV-FR-20: Legal pages and notices
The site publishes Terms of Use, a Privacy Policy with DPDP notice, a grievance contact, and a takedown and correction process for legal notices and court orders.

**Consequences (testable):**
- All pages are live and linked from every page footer before launch.
- A legal notice about a Fact hides it at once in the API and Ask, and on cached pages within 10 minutes, pending review.
- Written legal sign-off on §6.1 and §6.2 exists before launch.

#### CV-FR-21: Review Queue
Kush reviews `ChangeProposal`s and Error Reports in one queue.

**Consequences (testable):**
- Rule-passing deterministic changes apply automatically, except criminal-case fields, which need Kush's check on first import for each election.
- Kush can edit a proposal before approving it, pick the right Person for an unmatched record (saving an ExternalId), and bulk-approve a group from one run after spot-checking it.
- Kush can hide any Fact at once and enter a breaking change by hand with a Source URL.
- Every applied change is undoable and logged with who approved it.

### 4.7 Map and Boundary Rules

#### CV-FR-22: Boundaries
Any map or boundary shown uses only the Government of India's official outline of India and its States, as the Geospatial Information Regulation rules require.

**Consequences (testable):**
- The boundary source is recorded and shown with every map.
- Seats in areas such as PoK and Gilgit-Baltistan follow the official delimitation listing and are shown as listed.

## 5. Cross-Cutting NFRs

- **Neutrality:** one template per Office rank for every Person; no party colours; no rankings or scores; default orders as in CV-FR-15; equal prominence for all Tiers on the coverage page.
- **Accuracy audit:** each month, a sample of 30 current Office Holders per Layer is checked against a second, independent Source; the result and its error margin are published on the coverage page. Target ≥ 98% correct for Tier A.
- **Performance:** Person and Jurisdiction pages meet the redesign's performance gates (redesign §10) on a mid-tier Android over 4G, served cache-first so that election-day traffic hits Vercel's cache, not the VM.
- **Scale:** ~15,000 current Offices, ~500,000 Candidate Records and ~200,000 Persons, without breaking the page gates; every list endpoint paginates (project rules).
- **Search:** Person and place search covers English and Hindi spellings and known aliases.
- **Availability and backup:** daily backup copied off the VM, and a restore test each quarter.
- **Ask cost and abuse:** per-IP rate limit and a daily cap on language model calls; when the cap is hit, Ask still answers from structured queries without generated text.
- **Accessibility:** WCAG 2.1 AA (PE-PRD).
- **Language:** English UI at launch, i18n-ready.

## 6. Constraints and Guardrails

### 6.1 Privacy (DPDP Act, 2023)
- Store only what a public role or a filed Affidavit makes public. Adapters keep a list of allowed fields; a test fails if any adapter emits a forbidden one (phone, address, email, ID numbers, relatives' names).
- Existing `Person.contact` data is removed.
- Date of birth is stored only from official profiles, and only where a rule needs it (judges' retirement).
- Losing candidates' Affidavits are shown (owner decision). A removal request from a Person who never held office is handled through the grievance process in CV-FR-20.

### 6.2 Legal and defamation
- Criminal-case data follows CV-FR-10 and CV-FR-15: per Person only, quoted, dated, linked, never labelled, ranked or counted in a table.
- No Fact without a Source; Derived Facts cite their rule.
- Legal sign-off is a launch gate (CV-FR-20).
- Legal and defamation notices are acknowledged within 72 hours, and the disputed field is hidden on receipt.

### 6.3 Freshness thresholds

| Layer / Tier | Check cadence | Flag "may be outdated" | Hide |
|---|---|---|---|
| Union, Parliament, State: Tier A | daily | 14 days unconfirmed | never (show flag) |
| Union, State: Tier B | weekly | 30 days | never (show flag) |
| District | weekly | 60 days | 180 days |

### 6.4 Source terms
- A source register records, per Source: licence, attribution text, permission status and fallback.
- Monetisation is "maybe later" (owner decision), so only Sources that allow commercial reuse, or that have given written permission, are used. TCPD/Lok Dhaba (CC BY-NC-SA) is excluded unless permission is obtained. Written permission from ADR is sought for bulk MyNeta use; until it arrives, Affidavits come from ECI filings.
- Scrapers respect robots.txt and rate limits; no proxies to get around blocks.

### 6.5 Operations
- One reviewer (Kush). Review effort is budgeted per Source, and a new State enters automatic updates only when the Review Queue is under 50 open items. Outside election-result weeks the target is under ~30 minutes a day.
- The public site stays on `lok-tantra-iota.vercel.app` and the `nip.io` API at launch (owner decision); a real domain is an open item (§11).

## 7. Non-Goals (Explicit)

- No ratings, scores, rankings or "report cards" of politicians.
- No opinions, predictions, news summaries or editorial selection of news.
- No Fact from a language model's general knowledge.
- No profile claiming or self-editing by officials.
- No personal contact directory.
- No Local Body coverage at launch.

## 8. MVP Scope

Owner decisions on 2026-12-16 set the scope: launch all Layers except Local Body together (reviewers recommended phasing; overridden), show Affidavits for all candidates (reviewers recommended office holders only; overridden), keep monetisation open, and stay on the current domains.

### 8.1 In Scope (launch)
- CV-FR-1 to CV-FR-3: Jurisdictions, Office catalogue, place lookup.
- CV-FR-4 to CV-FR-8: Union, Parliament, State and District (beta) holders with Time Travel.
- CV-FR-9 to CV-FR-12: Person pages, Affidavits, Activity Data, identity matching.
- CV-FR-13 to CV-FR-15: Ask over the record, gaps, group views.
- CV-FR-16 to CV-FR-22: freshness, coverage page, feed health, error reports, legal pages, Review Queue, boundaries.
- **Launch gates:** CV-SM-1 met for Tier A; legal sign-off and legal pages live; District entries only for States that passed their sample audit.

### 8.2 Out of Scope for MVP
- **Local Body Layer** (mayors, councillors, panchayat heads): no open national source; about 31 lakh elected panchayat representatives. After launch, metro municipal corporations first, city by city.
- Sub-district administration (SDM, Tehsildar, BDO).
- Hindi UI (Hindi name search is in scope).
- Profile claiming by officials.

## 9. Architecture Inputs

These follow from the FRs and must be settled in architecture before epics.

**Data model changes** (current `schema.prisma` lacks them):
- Jurisdiction and Layer/Tier on `Position`; LGD codes on StateUT and District; validity dates on District.
- Per-Fact Source, Source Updated and Last Checked (today `DataProvenance` is per entity).
- Candidate Record and Affidavit per election (today `Person.assets` and `Person.criminalCases` are single blobs that overwrite).
- Dated portfolios; Activity Data; Person and place aliases; Vacant status.
- ErrorReport-as-ChangeProposal, Gap log, merge log, coverage snapshots.
- PIN-to-Constituency as many-to-many with a source.
- Single-holder overlap guard for single-seat Offices.
- Removal of `Person.contact`.

**Data Updater changes** (current updater spec does not cover them):
- New adapters: sansad Lok Sabha members, Rajya Sabha (with seeded fallback), State rosters (CM, Governor, ministers), ECI results and Affidavits, MyNeta (subject to permission), High Court and Supreme Court judges, District officers.
- Election mode for the run guard: expected turnover from the seat count, so a results run is not held as a whole.
- Per-field auto-apply policy: criminal-case fields never auto-apply on first import.
- Field allow-lists per adapter (§6.1).
- Neo4j sync and the daily cap on language model calls revisited for the larger volume.

**Ask:** structured query first, checker gate on output (CV-FR-13), alias tables for disambiguation.

## 10. Success Metrics

**Primary**
- **CV-SM-1: Tier A Coverage at launch** — Union and Parliament ≥ 99%, State ≥ 98%. Tier B and District are published, not targeted. Validates CV-FR-4 to CV-FR-7.
- **CV-SM-2: Answer rate** — on a fixed test set of ~200 questions per Layer, ≥ 90% answered correctly within 3 months of launch; live Gap rate tracked alongside. Validates CV-FR-13, CV-FR-14.

**Secondary**
- **CV-SM-3: Freshness** — p90 Last Checked age within the §6.3 check cadence per Layer. Validates CV-FR-16, CV-FR-18.
- **CV-SM-4: Accuracy** — Tier A ≥ 98% in the monthly independent audit (§5). Validates CV-FR-12, CV-FR-21.
- **CV-SM-5: Error Report turnaround** — median under 7 days; legal notices acknowledged within 72 hours. Validates CV-FR-19 to CV-FR-21.
- **CV-SM-6: Use** — weekly people asking questions, and share-card use (tracked, not optimised). PE-SM-2 (share rate) and PE-SM-3 (Time Travel use) continue.

**Counter-metrics (do not optimise)**
- **CV-SM-C1: Revert rate** — if more than 2% of auto-applied changes in a month are reverted, tighten rules instead of chasing Coverage. Counterbalances CV-SM-1.
- **CV-SM-C2: Unsourced answer content** — any Answer Card Fact without a stored row is a defect, whatever it does to CV-SM-2. Counterbalances CV-SM-2.
- **CV-SM-C3: Review overload** — if the Review Queue stays above 50 items for a week outside an election, pause adding new Sources. Counterbalances CV-SM-1, CV-SM-3.
- **CV-SM-C4: Legal notices** — count of legal or takedown notices; any rise triggers a review of the guardrails. Counterbalances CV-SM-6.

## 11. Open Questions

Not blocking architecture; each has an owner and a point to revisit (logged in `.decision-log.md`).

1. **PIN source** — which PIN-to-Constituency mapping to use (India Post + DataMeet overlay, or ECI locality search). Owner: architecture. Revisit: architecture.
2. **Unreachable sources** — Rajya Sabha, ECI and some State sites did not respond from the VM. Run a reachability spike before epics. Owner: Kush. Revisit: before epics.
3. **ADR permission** — written permission for bulk MyNeta use. Owner: Kush. Revisit: before Affidavit epic.
4. **Legal reviewer** — who gives the legal sign-off. Owner: Kush. Revisit: before launch.
5. **Domain** — stay on Vercel/nip.io (owner decision), or move to a real domain later. Risks noted by reviewers: trust and shared Let's Encrypt limits on nip.io. Owner: Kush. Revisit: before launch.
6. **PE-PRD carry-overs** — PE-PRD open questions OQ1, OQ4 and OQ5 still apply where they touch Offices and Time Travel. Owner: architecture.

## 12. Assumptions Index

Confirmed by Kush on 2026-12-16; numbers adjusted after review are marked.

- 48-hour target for President, VP, PM, CJI, CMs, Governors; 7 days for ministers (narrowed after review).
- Tier A State Coverage ≥ 98% per State.
- District flag at 60 days unconfirmed, hide at 180 days (hide added after review).
- Feed run held below 80% of previous rows.
- Monthly audit: 30 per Layer against an independent Source, ≥ 98% Tier A (changed from 100 random, after review).
- Legal notices acknowledged within 72 hours with the field hidden on receipt (changed from 72-hour resolution).
- Review Queue under ~30 minutes a day outside election weeks; new States paused above 50 open items.
- State assembly history from 2004.

Added during review triage, not yet confirmed by Kush:
- Tier A flag after 14 days unconfirmed; Tier B after 30 days (§6.3).
- Revert-rate ceiling 2% a month (CV-SM-C1); Review Queue pause at 50 items (CV-SM-C3).
- Error Report median turnaround under 7 days (CV-SM-5).
