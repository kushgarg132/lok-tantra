# Research: data sources for current office-holders in India

Date: 2026-12-16. Method: live probes from the VM (curl, Wikidata SPARQL) plus background knowledge. Items marked **[probed]** were checked live today; items marked **[unverified]** come from prior knowledge and must be confirmed before building (several government sites blocked or timed out from this VM: tcpd/lokdhaba.ashoka.edu.in, rajyasabha.nic.in, main.sci.gov.in, ncv.kerala.gov.in returned no response, so those are unverified or may need a different egress/UA).

Design rule that falls out of this: no single source gives "every office". Use official portals as primary (cite-able, fresh), Wikidata as the cross-reference/ID spine and fallback, ADR/MyNeta + ECI for candidates, LGD for geography codes. Store every fact as (person, office, start, end, source_url, fetched_at).

---

## 0. Cross-cutting sources

### Wikidata (SPARQL: https://query.wikidata.org/sparql, API https://www.wikidata.org/w/api.php)
- Licence CC0. Machine-readable, stable QIDs, has external IDs (sansad, ECI, MyNeta, LGD P-codes for places) useful as a join spine.
- **Measured coverage today [probed]** (statements with position held P39 and no end time P582):
  - `Member of the 18th Lok Sabha` (Q125498038): **79** current holders, vs ~540 real. 71 of 79 carry constituency + party qualifiers. Coverage ~15%.
  - Generic `Member of the Lok Sabha` (Q16556694) with start >= 2024-06 and no end: **2** (people are mostly modelled with the term-specific item, and poorly updated).
  - `Member of Rajya Sabha` (Q17324844) open-ended statements: **958** (about 4x the real 245: many stale never-closed statements). Needs filtering by sansad/RS cross-check.
  - All positions that are subclass of "member of a Legislative Assembly of India" (Q3526627), open-ended: **6,020** (real ~4,120 MLAs; so stale rows dominate).
  - UP MLAs started >= 2022-03 with no end: **24 of 403** (6%). Tamil Nadu MLAs started >= 2021-05: **2 of 234** (1%).
  - `Chief Minister of Maharashtra` (Q221922): current holder Devendra Fadnavis (start 2024-12-05), correct. CM items are generally well kept (high-profile).
  - Humans with citizenship India: ~106k.
- Verdict: **good for top-tier offices (President, VP, PM, CMs, Governors, famous ministers), unreliable for MLAs, MPs, bureaucrats, judges**. Never use "no end date" as "currently holds". Use as ID spine, photo/ dob/ social links, and a cross-check, not as the primary.
- Pitfall: SPARQL label regex over all of Wikidata times out (60s limit). Query by QID, find QIDs via `wbsearchentities`.
- Freshness: edits are live, but only whenever a volunteer updates; Wikidata dumps weekly. For the updater, use `Special:EntityData/Qxxx.json` or SPARQL with a position QID allow-list.

### LGD, Local Government Directory (https://lgdirectory.gov.in) [probed: site 200, download endpoint reachable]
- Canonical codes for state, district, sub-district (tehsil/taluka), block, village, gram panchayat, urban local body (ULB), plus Assembly/Parliamentary constituency mapping. Government of India (MoPR) master; also published on data.gov.in.
- Format: "Download Directory" page gives CSV/Excel/PDF per entity type and state (form-driven, session + captcha on some actions); not a clean REST API. Open Government Data licence (GODL-India) in practice [unverified exact licence text].
- Freshness: changes (new districts, renamed villages) are updated by states with lag; versioned. Rough counts: 36 states/UTs, ~780 districts, ~6,700 sub-districts/tehsils, ~6,700 blocks, ~6.4 lakh villages, ~2.6 lakh panchayats (gram + block + zila), ~4,900 ULBs [unverified, from memory].
- Role: **use as the geography spine for every layer** (store `lgd_code`). It lists bodies, not people (no sarpanch names).

### data.gov.in (OGD, https://www.data.gov.in) [probed: 200]
- API key + resource id per dataset, JSON/CSV/XML. Licence GODL-India.
- Contains LGD dumps, some MP datasets (Lok Sabha question/attendance exports published by Lok Sabha Secretariat), ministry datasets. Many datasets are one-off, years stale; check `last updated` per resource. Not a people-directory of record.

---

## Layer 1. Union executive, judiciary, constitutional bodies

| Office | Best source | Format | Notes |
|---|---|---|---|
| President, VP | https://presidentofindia.nic.in, https://vicepresidentofindia.nic.in; Wikidata | HTML, Wikidata | Single holder; trivial to hand-maintain. |
| PM + Council of Ministers (~70-75 people) | https://www.pmindia.gov.in/en/council-of-ministers/ [probed: 301 redirect works]; https://cabsec.gov.in [probed 200]; https://www.india.gov.in; PIB gazette notifications | HTML scrape; PIB press releases for reshuffles | Portfolios change on reshuffles (rare, announced via PIB + gazette). Wikidata reasonably good for ministers. Many ministers are also MPs, so join to sansad.in via name + constituency. |
| Cabinet Secretary, Union Secretaries/Additional Secretaries | https://cabsec.gov.in; https://documents.doptcirculars.nic.in (DoPT orders); https://doppw.gov.in; each ministry's "Who's who/ Contact" page; IAS Civil List (https://cadre.ias.gov.in [unverified]) | HTML, PDF (appointment orders), civil list PDFs | Appointments Committee of Cabinet (ACC) orders in PDF; transfers weekly. ~90 Secretary-level posts + ~300 AS. Scrape ministry sites, high maintenance. |
| Supreme Court judges (34 sanctioned) | https://www.sci.gov.in (judges page) [unverified: main.sci.gov.in timed out from VM]; https://doj.gov.in (Dept of Justice, appointment notifications, vacancy list); Wikidata | HTML, PDF | Small set; retirement dates (age 65) are deterministic so tenure ends are predictable from DOB. Collegium resolutions are PDFs. |
| High Court judges (~1,100 sanctioned, ~750 working) | Each HC site (25 HCs) "Judges" page; https://doj.gov.in/ vacancy position; Supreme Court Observer / Bar & Bench for news | HTML per court, inconsistent | Heterogeneous HC websites, many NIC-templated. Retire at 62. Transfers and elevations frequent. |
| CAG, CEC + 2 ECs, UPSC chair + members, Finance Commission, NHRC, CVC, CIC, NCW, NCSC etc. | Each body's own website: cag.gov.in, eci.gov.in, upsc.gov.in, fincomindia.nic.in, nhrc.nic.in, cvc.gov.in, cic.gov.in; Wikidata for head | HTML | Few people each; ~40 bodies x ~5. Appointment via gazette. Hand-seed + monitor. |
| RBI Governor + Deputy Governors | https://www.rbi.org.in/Scripts/AboutusDisplay.aspx (about us / board) | HTML | 5 people. Press release on change. |

- Freshness: official sites updated within days of change for top posts; stale for mid-level bureaucrats.
- Pitfalls: government sites often block non-browser UAs, are down intermittently, serve PDFs/scans (OCR), and use title-forms of names (Shri/Smt, initials like "A.K. Sharma"). Transliteration variants (Rajeev/Rajiv).
- Estimated people: ~2+~80 (executive) + ~34 SC + ~750 HC + ~60 heads/members + ~90-400 secretaries ≈ **~1,000-1,400** (without HC judges ~300-600).

---

## Layer 2. Parliament

### Lok Sabha: sansad.in JSON API [probed, works, no key]
- `GET https://sansad.in/api_ls/member` returns **all 5,427 members since 1952 in one 5.5 MB JSON response**. Fields: mpsno (stable ID), name parts, gender, party full/short, stateName, constName, status (`Sitting`/`Former`/`Resigned`/`Died`/`Ceased`), lastLoksabha, noOfTerms, dob/age, qualification, profession, email, phone, addresses, imageUrl, updatedAt.
- **Today: 539 `Sitting` members all with lastLoksabha=18** (543 seats, 4 vacancies/by-polls), `updatedAt` recent (2026-10-05 sample row). This is the best single source in the whole project: official, current, complete, structured.
- Caveat: unauthenticated endpoint is undocumented and may change or add auth; contains personal phone/home addresses (do not republish personal phone/address: DPDP Act 2023 exposure; keep official email/office only). Other endpoints visible: `api_ls/committee`, `api_ls/question` (Spring HAL roots respond; paths need discovery from the site's network tab); `api_ls/bill` 404; `api_rs/member*` 404/403 (Rajya Sabha needs a different path or is gated).
- sansad.in also hosts: debates, questions (starred/unstarred, PDF + metadata), bills, committee membership, member attendance (PDF/HTML). Digital Sansad is an Angular SPA backed by these JSON APIs, so network-tab reverse-engineering is the route.

### Rajya Sabha (245 seats, 233 elected + 12 nominated)
- https://rajyasabha.nic.in (no response from this VM [probed: 000]) and sansad.in RS section (`/rs/members`). Member list with state, party, term end dates. `api_rs/members` returned 403 so some path exists but is guarded. Fallback: scrape `sansad.in/rs/members` or the RS site HTML, plus Wikidata (958 open statements = too noisy).
- RS terms are staggered (6 years, 1/3 retire every 2 years) so term end dates are knowable; ECI biennial election notices give successors.

### PRS Legislative Research (https://prsindia.org) [probed 200]
- MP Track (`/mptrack`): attendance, debates, questions, private member bills per MP for 17th and 18th LS; bill tracker; committee reports; state legislature trackers. Free to read; no official API; CC BY-style reuse terms with attribution for much content [unverified: confirm licence per page]. HTML scrape or request data. Good for citation and interpretation, slower freshness than sansad.in.
- Use PRS for *context* (bill summaries, "vital stats"), sansad.in for *records*.

### Committees
- sansad.in committee pages (LS/RS/joint); ~24 departmentally related standing committees + financial committees; membership reconstituted yearly (Sept-Oct). Membership lists are HTML/PDF. Medium scraping effort.

- Estimated people: 539 + ~245 = **~785** current MPs (~790 incl. vacancy-fill), ~5,400 historical LS members available.
- Pitfall: constituency names are spelled differently across sansad, ECI, LGD (e.g. "Bangalore"/"Bengaluru"); keep an alias table keyed by ECI constituency number + state.

---

## Layer 3. States and UTs (28 states + 8 UTs = 36)

| Office | Best source | Format / pitfalls |
|---|---|---|
| Governors, Lt Governors, Administrators (~36) | https://www.india.gov.in/my-government/whos-who/governors (and `/whos-who`) [unverified path]; Raj Bhavan sites; Wikidata (decent) | HTML. Changes on presidential notification (PIB). |
| Chief Ministers (36 incl. 3 UTs with CM: Delhi, Puducherry, J&K) | Wikidata (checked: CM items are well maintained; Maharashtra correct); state portals; ECI results; PIB swearing-in | Wikidata is the best quick source for CM, verify against state site. |
| State ministers (~500-600 across 31 council-of-ministers states) | State government portals (NIC-hosted, e.g. `<state>.gov.in`), CM office pages, Wikipedia "X ministry" lists; Wikidata sparse | HTML scrape per state, 31 different layouts. Portfolio reshuffles frequent. Highest-maintenance sub-layer. |
| Speakers / Deputy Speakers, Chairmen of Councils | State legislature websites | HTML; ~36 + ~36 |
| MLAs (4,123 total: 4,036 in states + 87 in UT assemblies; exact ~4,120) | (a) ECI election results (Form 21E / statistical reports PDF + results.eci.gov.in) for who won; (b) state assembly sites (member lists, often PDF/HTML); (c) MyNeta "Sitting MLAs" lists by state (https://www.myneta.info); (d) Wikidata (poor: 1-6%) | See Layer 6. Bye-elections, disqualifications, deaths cause drift between general elections; need by-election feed from ECI. |
| MLCs (~426 across 6 bicameral states: UP, Bihar, Maharashtra, Karnataka, Telangana, AP) | State Legislative Council sites; MyNeta | Low data quality; indirect elections (graduates, teachers, local bodies, MLA quota) means no ECI constituency results in the usual shape. Scrape effort. |
| High Court judges | Layer 1 | |
| Chief Secretary, DGP, Principal Secretaries | State portals + state "Who's who"; DoPT/MHA orders; Wikipedia lists; news (transfers weekly) | Hardest to keep fresh. Chief Secretary + DGP (72 people) are feasible; secretaries are not. |
| State Election Commissioner (~36) | Each SEC site (e.g. `sec.<state>.gov.in`) | HTML; slow changes. |
| State Information Commissioner, Lokayukta, PSC chair | Each body site | Optional tier. |

- Freshness: assembly rosters change at elections (5-year cycles, staggered; 2026 had Assam, Kerala, TN, WB, Puducherry), then slowly through by-elections.
- Pitfalls: state sites are NIC-hosted and rate-limit/captcha; many publish PDFs of "Brief Biodata"; Hindi/regional-script names with multiple English spellings; no uniform ID. Join to ECI constituency numbers (AC no. + state) and LGD codes.
- Estimated people: 36 Gov + 36 CM + ~550 ministers + ~72 Speakers/chairs + **~4,120 MLAs + ~426 MLCs** + 72 CS/DGP + 36 SEC ≈ **~5,350** (excl. HC judges).

---

## Layer 4. Districts (~780)

- **DM/Collector, SP/Commissioner of Police, CEO zila parishad, District Judge**: district NIC sites (`<district>.nic.in`, `<district>.gov.in`) list "District Administration" officers; ~780 sites x 4 roles. Contact directories often updated by hand and are frequently stale. Alternates: IAS/IPS gradation lists (PDF, annual), state transfer orders (gazette PDFs, daily), DoPT cadre lists, Wikipedia district pages (mostly stale), news.
- District Judges: district courts sites on eCourts (https://districts.ecourts.gov.in/<district>) list judges per establishment; eCourts also has captcha-protected search.
- Format: HTML scrape (variable), PDF orders. No central feed. No API. Transfers of DM/SP are the most frequent churn in the system (average tenure ~1.5-2 years).
- Coverage: reachable but quality low, perhaps 50-70% accurate at any time without per-state work; need per-state scrapers and monitoring of transfer-order notifications.
- Estimated people: ~780 x ~4 = **~3,100** (DM 780, SP ~780 incl. commissionerates, CEO ZP ~700, district judge ~780).
- LGD gives district codes to anchor each row; ECI's DEO (District Election Officer = DM) lists on state CEO sites are a decent DM cross-check (https://eci.gov.in and each state's CEO site list DEOs/EROs with phone).

---

## Layer 5. Local bodies

| Body | Source | Reality |
|---|---|---|
| Municipal Corporations / Councils: mayors, chairpersons, councillors (~4,900 ULBs; ~100k+ councillors) | State Urban Development dept sites, municipal corporation websites (e.g. BBMP, MCD, BMC, GHMC), State Election Commission result pages | MCD/BMC/GHMC have councillor lists (HTML, PDF). Small-town ULBs have nothing online. No national list. |
| Zila Parishad, Panchayat Samiti/Block Panchayat presidents and members | State Panchayati Raj dept sites; State Election Commission results | Fragmented by state. |
| **Gram panchayats (~2.6 lakh): sarpanch/pradhan** | **eGramSwaraj (https://egramswaraj.gov.in) [probed 200]**: Panchayat Profile, plan & finance data per GP (LGD-coded), including elected representatives details in "Panchayat Profile" for some states [unverified depth]; MoPR "Local Body Directory"/LGD "Panchayat" download lists (names of bodies, not persons); state SEC results portals (one per state); "Panchayat Darpan"/ "Panchayat Nirnay" (MoPR) | Elected representative names are captured in eGramSwaraj/ "ePRI" profiles with inconsistent completeness; often updated only when elections (5-yearly, staggered by state) occur. Many sarpanch names live only in state portals as PDF/Excel result sheets. Total elected PRI representatives ~31 lakh (incl. ~14 lakh women). |
| Bangalore/Mumbai etc. wards | Corporation sites + SEC results | Per-city scraper. |

- Verdict: ULBs of metros (top ~50 corporations, ~5k councillors) achievable via city-by-city scrape. Gram-level people is a **data-sourcing/partnership problem, not an engineering one**: no national, open, person-level, current feed. Consider surfacing the *office and LGD code* with "unknown holder" and a crowdsourced/verified-claim flow, rather than scraping.
- Estimated people: ~31 lakh elected PRI reps (2.6 lakh sarpanches), ~1.4 lakh urban councillors (approx). Realistic automated: **~5-10k** (metro councillors + select zila/block heads).

---

## Layer 6. Candidates and elections

### ECI (https://eci.gov.in, results https://results.eci.gov.in [probed 200, tiny 555 B JS shell])
- Official results since 2009+ in HTML (JS-rendered; backing JSON endpoints found in network tab, unstable URLs); statistical reports per election (PDF/Excel: "Detailed results" xlsx per general election, which is the clean artifact); Form 20/21E PDFs. Delimitation: Delimitation Commission orders (2008 current; J&K 2022); next freeze lifts after first census post-2026 [unverified].
- Candidate affidavits (Form 26): https://affidavit.eci.gov.in (PDFs, scanned images, many handwritten). Authoritative but hard to parse.
- ECI website is aggressive on bot blocking (Akamai-like 403s/302). Plan on Playwright or manual monthly dumps.

### MyNeta / ADR (https://www.myneta.info, Association for Democratic Reforms) [probed 200]
- **Best structured candidate affidavit analysis**: per candidate for every state/LS election since ~2002: assets, liabilities, education, criminal cases (IPC sections, serious/not), PAN/ITR flag. Per-election pages `myneta.info/<election>/`, e.g. `LokSabha2024`. Sitting MPs/MLAs summaries.
- Format: HTML only, no official API; tabular and consistent, so scraping is easy. Licence: ADR content is reusable with attribution for non-commercial/public-interest purposes; explicit permission advisable for bulk [unverified; contact ADR]. Rate-limit respectfully.
- Freshness: results/analysis within days of an election; sitting-member pages stale between elections (assets as at nomination). Names linked via candidate IDs.
- Pitfalls: one person has different candidate IDs across elections; matching to sansad `mpsno` needs name + constituency + year fuzzy match; affidavit data are self-declared, so cite as "declared".

### Lok Dhaba / TCPD (Ashoka University; https://lokdhaba.ashoka.edu.in, https://tcpd.ashoka.edu.in) [probed: unreachable from this VM, 000]
- Cleaned, coded election data since 1962 (LS) and 1951+ (state assemblies): candidate-level CSV with ECI constituency numbers, vote counts, margins, party, incumbency flags, plus TCPD Indian Elections Data, GED. Licence CC BY-NC-SA 4.0 [unverified: confirm]; non-commercial constraint matters. Updated after each election cycle, months of lag. Best for *history and analytics*, not current roster.

### DataMeet Maps (https://github.com/datameet/maps) [probed 200]
- Community shapefiles/GeoJSON for states, districts, parliamentary constituencies (2008 delimitation), assembly constituencies, sub-districts, some PIN-codes. Licence: CC BY 4.0 / ODbL varies per dataset [unverified]. Static (post-2008 delimitation), not updated for district reorganisations (new districts since 2019 etc.). Combine with LGD codes; Survey of India boundary is restricted (political boundary liability: use Government-approved India boundary, esp. J&K/Ladakh/Arunachal, to avoid legal exposure under the Criminal Procedure/ Geospatial Information Regulation Act 2021).

### Other
- Trivedi Centre Lok Dhaba variants; Election Commission "Voter Helpline" API (private). Kaggle copies of results (stale). **Open Cities/ Factly/ HowIndiaVotes** (https://www.howindiavotes.com) provide charts, not licensed data.

- Estimated people: 18th LS 8,360 candidates (2024); 2024-26 state elections ~25k; all historical LS candidates ~90k; with state assemblies, ~400k+ candidate records across MyNeta. Current-term candidates (MPs + MLAs) = same as Layers 2-3.

---

## Feasibility verdict by layer

| # | Layer | Verdict | Best source | People (est.) |
|---|---|---|---|---|
| 1 | Union (exec, constitutional heads, SC) | **Automatable with scraping effort** (top ~100 posts: automatable now via Wikidata + official sites; secretaries/HC judges need scraping; PDFs) | pmindia.gov.in, cabsec.gov.in, doj.gov.in, sci.gov.in, Wikidata | ~1,000-1,400 (incl. ~750 HC judges) |
| 2 | Parliament (LS + RS) | **LS: automatable now** (sansad.in JSON, 539 sitting live). **RS: automatable with scraping effort**. Committees/attendance: with scraping | sansad.in `api_ls/member`; PRS MP Track for context | ~785 current (539 + 245) |
| 3 | States/UTs | **Automatable with scraping effort**: Governors/CMs automatable now via Wikidata+checks; MLAs via ECI + MyNeta + assembly sites; ministers/CS/DGP per-state scraping; MLC messy | ECI results + MyNeta + state portals; Wikidata for CM/Gov | ~5,350 (4,120 MLAs, 426 MLCs, ~550 ministers) |
| 4 | Districts | **Automatable with scraping effort** at best (780 NIC sites, stale, high churn); partial coverage realistic (~50-70%) | district NIC sites, transfer orders, DEO lists | ~3,100 |
| 5 | Local bodies | **Not realistic** nationally. Metro councillors (top ~50 cities) = scraping effort. GP sarpanches = not realistic (no national open feed) | eGramSwaraj, LGD codes, state SEC portals | ~31 lakh elected PRI reps total; ~5-10k realistic |
| 6 | Candidates/elections | **Automatable now** for history + current MPs/MLAs (MyNeta + TCPD + ECI xlsx); affidavits parsing needs effort; boundaries via DataMeet + LGD | MyNeta/ADR, ECI statistical reports, TCPD, DataMeet | ~400k candidate records; boundaries ~4,120 AC + 543 PC polygons |

### Suggested ingestion order (maximum value first)
1. sansad.in LS member API (daily) for 539 MPs, joined to MyNeta for assets/cases.
2. LGD for geography codes; ECI constituency numbers for AC/PC; DataMeet for polygons.
3. Wikidata for CM/Governor/Union ministers/President/VP/PM plus IDs and photos; verify vs official sites weekly.
4. ECI/MyNeta for ~4,120 MLAs; by-election diff job.
5. Rajya Sabha scraper; Union ministers page scraper (cabsec/pmindia); SC judges.
6. Defer districts/local; show "office known, holder not yet verified" with LGD code instead of guessing.

### Freshness and trust guidance
- Every fact needs `source_url`, `retrieved_at`, `as_of` and `confidence`. Never infer "current" from the absence of an end date (Wikidata RS shows 958 open vs 245 real).
- Frequent-churn offices (DM, SP, Secretaries, ministers during reshuffles): re-check weekly; elected offices: re-check on election/by-election calendar; judges: compute retirement from DOB (SC 65, HC 62).
- Legal/ethics: do not store or publish MPs' personal phone numbers or home addresses even though the API returns them; no private-individual data beyond office-holder public record (DPDP Act 2023). Respect robots.txt and rate limits; ECI/NIC may block the VM IP.
