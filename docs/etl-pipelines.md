# ETL Pipelines & Data Ingestion

LokTantra does not rely on user-generated content. Civic data comes from official sources through the
data updater (Epic 5, Architecture Decision 8), run by the BullMQ worker. Full design:
[`docs/superpowers/specs/2026-12-05-continuous-data-updater-design.md`](superpowers/specs/2026-12-05-continuous-data-updater-design.md).

---

## 1. Pipeline Architecture

```
Job scheduler, one per adapter (registered at worker start, backend/src/worker/source-sync.ts)
    │  enqueues { adapterId } on the adapter's cron pattern
    ▼
BullMQ queue `source-sync` (backend/src/lib/etl/queue.ts)
    │  concurrency 1 in the single worker, so runs of one adapter never overlap
    ▼
processSourceSync (worker) → runAdapter (backend/src/lib/updater/run.ts)
    ├── fetch     HTTP; content hash per document, unchanged → not parsed
    ├── parse     adapter code → proposals (no DB writes, no AI)
    ├── match     ExternalId → exact name + one agreeing field → review with candidates
    ├── validate  per-entity rule functions + run guard (mass changes hold the run)
    ├── apply     one $transaction with the row's Source + lastCheckedAt, DataProvenance (deprecated) + EntityEvent, or queue for review
    └── checked   rows of every fetched doc not disputed by an open proposal get lastCheckedAt = run start (Story 8.4), even when unchanged
    ▼
PostgreSQL (source of truth); tenure writes publish Neo4j sync events after commit
```

The worker runs separately from the API: `npm run worker -w backend` (compose service `worker` on the VM). Run one worker only: nothing but `concurrency: 1` keeps two runs of an adapter apart.

---

## 2. Adapters

Registered in `backend/src/lib/updater/adapters/index.ts` (`ADAPTERS`). Registered: `sansad-ls` (Story 8.11, below), `hand-entry` (Story 9.2, import-only, below) and `wikidata-offices` (Story 5.4: 11 national offices, incl. both Leaders of the Opposition since 9.2; since 9.3 also the 31 CMs and 36 Governors/LGs/Administrators. An open statement that starts before another known term of its Office goes to review as `later_holder`, and so does an open one that is not the latest. Wikidata lags on Governors by months, so hand entries fill the gap; it also reads Prisma to decide create/update/close, a known exception to "adapters never write Prisma": it never writes). `myneta` (Story 5.6) is registered but **locked** (below). `india-code` (Story 5.9, below) is registered but **manual only** (no schedule). Story 5.8 adds `prs-bills`; `sci-judgments` (Story 5.11, below) is **import-only** (no schedule).
Media ingestion (profile photos, logos) is separate: queue `image-ingest`, on demand.

---

### `sansad-ls`: members of the current Lok Sabha (Story 8.11)

Runs daily at 02:45. `fetch()` builds one document from four public `sansad.in/api_ls` endpoints:

| Endpoint | Gives |
|---|---|
| `member?loksabha=18&locale=en` and `hi` | roster: name, party, State, Constituency, status, birth date |
| `member/vacantConstituency` | vacant seats |
| `member/positionHeld?mpCode=` | dates of election, resignation and death, one request per member |

- The API also returns phones, home addresses, emails and family details. `fetch()` copies a fixed list of fields, so these never reach a proposal or the database. Do not log or store a raw response.
- `positionHeld` is asked only for members whose term is not stored, or has just ended. The first run takes about 10 minutes, later runs a few seconds.
- It writes people (with a Hindi alias), Tenures (`partyName`, `termNo` 18) and Vacancies. Ids: `sansad-ls` for a person, `sansad-ls-term` (`<member>:18`) for a Tenure.
- "June 2024" is stored as 2024-06-01 with `startDateApproximate`. A missing or unreadable date goes to review.
- An unknown State or Constituency stops the run. Add the new spelling to `STATE_ALIASES` or `SEAT_ALIASES` in the adapter.
- The first import is held by the run guard: approve it by group (§4a), people before Tenures.
- A member who sits again after a term that ended gets a second term (`<member>:18:2`). A move to another seat waits for review: set the end date of the old term, and the next run proposes the new one.
- A Vacancy closes the run after the new member's Tenure is stored.
- For the 19th Lok Sabha, changing `CURRENT_LS` is not enough: the adapter does not close the Tenures of the old House yet. Add that first (Elections, Epic 10).

### `sansad-ls-history`: who sat in which Lok Sabha (Story 8.12)

Runs weekly (Sunday 03:15). It reads the rosters of the 1st to the 18th Lok Sabha (`member?loksabha=<n>`, English and Hindi, 36 requests) and writes one field, `Person.lokSabhaTerms`, for example `[2, 4, 5, 6, 7]`.

- **No seat, party or Tenure.** `sansad.in` repeats a member's latest seat and party in every earlier House, so both would be wrong. They come from the ECI reports (Story 10.8).
- It does nothing until at least 90% of the current members are stored, so approve the `sansad-ls` import first. A current member is never created here.
- The first import is held by the run guard. Its groups are the people already on record and the former members by their last House.
- About 90 people wait for a single review: they share a name with a stored person or with another member. Two different Parliament ids are never put on one person: approving the second fails. When two ids match one stored person in a run, both wait as `possible_duplicate`: pick the stored person for the right one and reject the other; merging is Story 10.6.
- A House with fewer than 400 members in the answer stops the run. `sansad.in` answers an unknown House with an empty list, which would erase that House from everyone.
- Undoing a match by name also removes the Parliament id it saved, so the same match is not applied again.
- The public lists and the search index leave these former members out (`LISTED` in `lib/data/representatives.ts`), because they have no Office, State or party on record yet.

**Two numbers for one member.** sansad.in gives some members a new number in a later House. "This is ..." in the Review Queue accepts a second number when the two records share no House; the next run stores their Houses together. Two records that share a House are two people, so that match is refused.

### `rajya-sabha`: sitting members (Story 8.13)

Runs weekly (Monday 03:30), about 5 requests to the public `sansad.in/api_rs/member` endpoints: `sitting-members?mpFlag=1` (name, Hindi name, party, State, term dates), the full list for members who left since 2024, and `term-years` for a re-elected member.

- The API also returns phones, home addresses and emails. `fetch()` copies a fixed list of fields, as in `sansad-ls`.
- It writes people, Tenures and Vacancies. Ids: `rajya-sabha` for a person, `rajya-sabha-term` (`<member>:<term start>`) for a Tenure. These member ids are not the Lok Sabha's ids.
- A State's seats are numbered slots. The Source does not say which seat a member fills: a re-elected member keeps the seat; a new one gets the seat that was free the longest when the term began. A term a human rejected or undid keeps its seat, so it is not proposed again on another. Nominated members sit under India.
- A Vacancy starts when the last holder's term ended. On the first import, a single empty seat takes the State's last death or resignation.
- A Vacancy closes in the run after the new member's Tenure is stored. The document lists the open terms and vacant seats here, so that run parses again even when the roster is the same.
- More members than seats, an unknown State, or fewer members than the Source counts, stops the run.
- If the Source corrects the start date of a term, the queue shows a close without a date and a new term for one member. Approve neither: undo the old term first.
- If the Source corrects a member's State, the person changes but the term stays on the old State's seat: undo the term.
- The biennial retirements close more than 10% of the Tenures, so that run is held. Approve the closes before the new Tenures.

### `activity`: MP activity from PRS (Story 8.16)

Runs weekly (Tuesday 04:45): one request for the PRS MP Track CSV of the 18th Lok Sabha (`prsindia.org/mptrack/download?id=25`, CC BY 4.0). sansad.in has no activity feed we can read.

- `fetch()` and an import (`importBody`, before the upload is stored) keep 11 columns: no age, gender or education is stored or parsed. A renamed column fails the run, and so does a figure no member has (a changed format), instead of showing everyone as not reported. PRS's free-text note is reduced to a code (`MINISTER`, `SPEAKER`, `LEADER_OF_OPPOSITION`, `NOT_REPORTED`) and the period it names.
- One `activity` update per member; the entity id is the Person id. It writes four `ActivityRecord` rows (attendance %, questions, debates, private member's bills) for `LS-18` / `term`: totals for the House to date. A figure PRS does not report stays null with its note, never 0.
- Matching: the saved `prs-mptrack` id, else the one member of that seat in the 18th Lok Sabha with that name (from their Tenures); otherwise review with candidates: the generic name match has no Lok Sabha number, so run.ts never auto-matches an `activity` row. So matches wait until the Lok Sabha Tenures are approved.
- Every member's figures change each week, so this adapter allows updates up to 110% of the members with figures (`maxUpdateRatio`). The first import has none stored and is always held for review. A count lower than the stored one (`figure_decrease`) or a stored figure turning null (`figure_dropped`) needs a human. Each run replaces the open proposals of the last (`latestWins`), and the applier refuses an approval whose counts are lower than those stored (an older file). A member whose figures did not change is not proposed.
- Import: `/admin/imports` takes the CSV from the MP Track page's "Download Data", if PRS ever blocks the VM.

### `myneta`: declared assets and criminal cases (Story 5.6), LOCKED {#myneta}

ADR has not granted permission for bulk use of MyNeta (CV-NFR-13). The Source row `myneta` (migration `20261218170000_myneta_source`) has `permissionStatus: "pending"`. While it is anything but `"granted"`:

- the `source-sync` job returns `{ status: "locked", reason }` with a warning in the worker log, and runs nothing (no `UpdateRun`, no request, no proposal); imports of a locked adapter are refused the same way (`requiresPermission` on the adapter);
- `fetch()` checks the row again before its first request, so a direct `runAdapter` call cannot reach myneta.info either.

The weekly schedule (Wednesday 05:30) is therefore a no-op. There is no manual import: an uploaded MyNeta page is bulk use too.

What it does once unlocked:

- **Winners lists** (`LISTS` in the adapter: Lok Sabha 2024, Rajya Sabha 2024). A winner without a `myneta` id becomes a **mapping-only** proposal: a person hint (Lok Sabha: Constituency, `(SC)`/`(ST)` dropped; Rajya Sabha: State code; a State that does not resolve gives a name-only hint, which stays unmatched) and an empty `after`. `run.ts` matches it by the exact rules. Every new mapping waits for review (`reviewNewIds`: `new_mapping` when matched, `unmatched` with candidates otherwise), never auto-applied. Approving saves the id (`<site>:<candidate_id>`, e.g. `LokSabha2024:101`) and writes nothing else: a list row never writes or erases a record.
- **Candidate pages**, from the next run on, for every person with a `myneta` id: assets total, case count and one line per declared case built from structured columns only: IPC/BNS section numbers, "charges framed: Yes/No", "Convicted:" for the convicted table. The free-text "other details" column is never read (it can name complainants, victims or co-accused). `fetch()` reduces each page to these fields, so snapshots and `parse()` never see the page, a relative's name, age, address, education, PAN or ADR's "serious" tag.
- A failing candidate page (404, 5xx, over the size limit) is skipped and logged by key; a 429/503 with `Retry-After` or a robots refusal stops the run (queue retry). Permission is checked again between lists and every 50 pages: if withdrawn, the run stops and uses nothing.
- Stored as `Affidavit` and `AffidavitCase` on the person's candidacy in that election (Story 10.4): the proposal is `affidavit.update` and its entity id is a `CandidateRecord` id, so each election keeps its own affidavit. A mapped winner without exactly one won candidacy on record for that election is skipped with a warning and its page is not read; it is read on the first run after the results are loaded.
- Rules: `assets_invalid` / `cases_invalid` (a figure that is not a whole rupee amount or count, e.g. "Rs 12,3x,000"), `cases_mismatch` (case lines ≠ declared count), `filing_url_invalid`. The affidavit applier also refuses, on an approval, a malformed figure or link.
- Every first import waits for review (per-field policy, below); a page equal to the stored affidavit moves only its `lastCheckedAt`.
- While locked, the Source (`permissionStatus: "pending"`) is left out of the stale-data alert and the freshness view, and the admin manual-sync probe refuses `ADR_MYNETA`.
- Limits: one `myneta` id per person, so the next election needs re-mapping (Epic 10); only one Rajya Sabha election site is listed.

**To unlock** (owner, after ADR's written permission):

1. `UPDATE "DataSource" SET "permissionStatus" = 'granted', "licence" = '<terms>', "attributionText" = '<ADR wording>' WHERE "name" = 'myneta';`
2. The parser was written from the known page layout without fetching myneta.info (fixtures in `adapters/__fixtures__/myneta/` are hand-written). Before the first run, fetch one winners list and one candidate page by hand, compare them with the fixtures and fix `winnersOf` / `pageOf` and the site names in `LISTS` (each Rajya Sabha election still in office).
3. Load the results of the elections in `LISTS` first (Stories 10.7, 10.8): affidavits attach to candidacies.
4. Queue a run (`scripts/source-job.ts run myneta`) and approve the held run by group.

### `sci-judgments`: Constitution Bench judgments (Story 5.11) {#sci-judgments}

**Import-only** (`importOnly`, owner decision 2026-12-18): no schedule. sci.gov.in answers 403 (Akamai) to the VM, robots.txt included, and its judgments-by-date search needs an image CAPTCHA. Source row `sci-judgments` (migration `20261218194000_sci_judgments`, `permissionStatus 'open'`: judgments are public documents, Copyright Act s.52(1)(q)(iv)).

**How to run it:** run the judgments-by-date search (`https://www.sci.gov.in/judgements-judgement-date/`) in a browser, save the results page as `.html`, and upload it at `/admin/imports` (adapter `sci-judgments`) with the search page's URL and **a key naming the date range** (e.g. `2026-12-01..2026-12-15`, required): each range is its own document, so the 80% shrink hold never compares two ranges. A file without the results table (the search form, the CAPTCHA) is refused. The fixtures are hand-written from the site's column names; compare a real saved page with `__fixtures__/sci-judgments/listing.html` before the first import.

- **What is stored.** The doc keeps only the candidate rows (a PDF link on `sci.gov.in` or a subdomain, and a bench of 5 or more judges or no bench given) with diary number, case number, parties, judge count, date, neutral citation and PDF link, plus `total`, the count of every listed row (`countItems`). Other rows (their litigants), advocates and "Judgment By" are dropped before the snapshot or the stored upload.
- **Parsing.** Judges are counted per segment naming a Justice (or ending "J."), split on `<br>`, `<div>`, commas, semicolons, "and" and "&". The date comes from the link text, else the "Judgment" cell, else the `dd-Mon-yyyy` in the PDF file name. `citation` is the neutral citation (`2026 INSC 1101`) or null.
- **Identity.** One judgment = diary number + judgment date (`sci:<diary>:<date>`; without a date, the PDF file name stands in for it). Extra PDFs of one key (concurring opinions, re-uploads) are ignored. A key is not proposed when it is stored (`ExternalId` system `sci`; a hidden case keeps it), has an open proposal (PENDING, NEEDS_REVIEW), was rejected, or was closed for a bench under 5.
- **Review.** Every proposal is `NEEDS_REVIEW` (`ai_review`): an AI summary is always requested; a `judgment` request (bench, date) only when the listing lacks either. After any AI fill the rules run again on the filled values (`run.ts`, also for pending fills): a bench read as under 5 closes the proposal (`FAILED`, note `bench < 5`). The card says "Bench or date read by AI: check the PDF"; a reviewer can edit the bench as a number and write the summary.
- **Apply.** Rules: `bench_below_five`, `date_future`, `year_mismatch`. The applier refuses a bench still unknown or below 5 (also when AI filled it; a numeric string is taken as a number), a missing year, a blank summary ("write a summary before approving"), or a missing "Supreme Court of India" Court. A stored case with the same year and the same parties (normalized) or neutral citation is **attached**, not duplicated: it gets the `ExternalId` and any missing bench, date or PDF link, and its undo clears only those. Otherwise it creates the `LandmarkCase` (`benchSize`, `pdfUrl`, a factual `significance` line).
- **PDF text** (only from `fetch()`, which no schedule calls while import-only; an import's AI input is the listing line): at most 10 PDFs per fetch, downloaded with a streaming 20 MB cap, parsed in a `worker_threads` Worker (256 MB heap, 20 s timeout, 10 MB compressed cap; a failure skips that PDF). The counsel block ("For the Petitioner(s)…" up to the judgment or order) and lines naming an advocate, AOR or counsel are removed, then `redactPII()`, before the text is stored or sent to the model. Known risk: `pdf-parse` 1.1.1 bundles pdf.js 1.10 (2017), unmaintained; the Worker limits contain it, and a newer parser is the fix if the feed goes live.
- The judiciary page shows each updater-written case's source link and last-updated date from its latest `DataProvenance` row (`getCaseSources`, `lib/data/judiciary.ts`).

### `hand-entry`: holders and vacancies from one official document (Story 9.2) {#hand-entry}

For an Office no feed gets right: Wikidata has no Rajya Sabha Deputy Chairman after 2004 and still shows Ghulam Nabi Azad as Leader of the Opposition there. This adapter is import-only (`importOnly`): no scheduled run exists. An ADMIN uploads a small JSON file at `/admin/imports` (adapter `hand-entry`). The `url` is the document the entries come from, such as a PIB release, a gazette or a Secretariat page. One file holds the entries of one document. Every Tenure or Vacancy it writes keeps that URL (`sourceUrl`), and the public provenance links it.

```json
{ "entries": [
  { "op": "addTenure",  "office": "parliament.rajya-sabha-deputy-chairman", "person": { "wikidata": "Q21228917", "name": "Harivansh" }, "startDate": "2026-04-17" },
  { "op": "endTenure",  "office": "parliament.rajya-sabha-leader-of-opposition", "person": { "wikidata": "Q3595131", "name": "Ghulam Nabi Azad" }, "endDate": "2021-02-15" },
  { "op": "addVacancy", "office": "parliament.lok-sabha-deputy-speaker", "startsOn": "2019-06-23" },
  { "op": "endVacancy", "office": "parliament.lok-sabha-deputy-speaker", "endsOn": "2027-01-10" }
] }
```

**One breaking change, no file** (Story 13.6): the "Hand entry" form at the top of `/admin/imports` takes one entry (change, Office key, person, date, Source URL) and sends it as a one-entry file of this format with the key `hand-<epoch ms>`. For several entries of one document, a past term's `endDate`, `startDateApproximate` or a `department`, upload a file. Every hand-entry proposal, from the form or a file, is stored with `ChangeProposal.kind = "hand_entry"` (feed proposals are `source`).

- `office` is the Office's catalogue key (Story 9.1, `backend/prisma/data/office-catalogue.json`).
- `person` is `{ "wikidata": QID, "name": ... }`, `{ "personId": ... }` for a stored person, or (`addTenure` only) `{ "name": ... }` for a new person without a Wikidata item.
  - With a name only, the same name in the same document is one person. A stored namesake sends the new person to review: approve the person there, then the term.
  - A QID nobody has yet creates the person through the usual matching: a namesake goes to review.
  - Using the QID lets the `wikidata-offices` feed recognise the person later.
- `addTenure` may carry `endDate` for a past term, and `startDateApproximate`. `department` (Story 9.7, Union Secretaries) names the department of an open term and is stored as its Portfolio. A second entry of the same person on the same Office with another `department` (an additional charge) adds only that Portfolio: put the main post first, in the same file.
- `endTenure` closes the person's open term on that Office. `endVacancy` closes the Office's open vacancy. The upload is refused when there is none, or more than one.
- Dates are `YYYY-MM-DD`. Unknown keys are refused. The upload error names the entry, never its value.
- Name each file after its document, e.g. `pib-2252918.json`. The file name is the document key, and a file already processed for a key is refused. A file is a change list, so the 80% check does not apply.
- A file has at most one vacancy entry per Office. To end one vacancy and open the next, upload two files in order.
- The run guard still applies: more than 3 ends (`endTenure` + `endVacancy`) in one file hold it for review.
- A check by another Source does not take over a row whose last write was a hand entry. Example: Wikidata still has Azad's statement, but his term keeps the hand-entry Source and document, because its end came from there.
- The usual rules apply:
  - A second open holder of an Office is an `overlap` and goes to review. An open term that starts before another known term of the Office is a `later_holder` and goes to review (Story 9.3).
  - A future date waits for review.
  - Each change can be undone from the Review Queue.
- Wikidata never re-opens a term, so an `endTenure` on a term the feed created stays closed.
- If Wikidata later adds a statement for a term entered by hand, the feed proposes it as a second open term (`overlap`, or `later_holder` when it starts earlier). Reject it in review.

**Heads of towns.** `shared/src/data/local-bodies.ts` lists the towns covered, each with its District and the PIN codes of its post offices. `prisma/seed-local-bodies.ts` stores each as a `LOCAL` Jurisdiction under its District, with the Office `local.<code>.head`. The holder is an `addTenure` on that key, with `party` (kept on the term as `partyName`) when the document names it. `/representatives` shows the head for those PIN codes only, with a note that it applies inside the town limits. There is no feed: each change is a new hand entry. Rajasthan's 309 towns come from the 2026 results on sarpanchelection.com; the 222 mayors of other States from Wikipedia's "List of current Indian mayors" (corporations under an administrator, and mayors in doubt, are left out).

### `prs-bills`: new bills and status changes (Story 5.8) {#prs-bills}

Runs daily (05:15). Source: PRS Legislative Research's Bill Track (`prsindia.org/billtrack`, CC BY 4.0; Source row `prs-bills`). sansad.in's bill list is built in the browser from an undocumented API, so it is not read.

- One listing request (every tracked bill: title, link, PRS status). Kept: Parliament bills titled 2024 or later with a PRS status of Pending, Introduced, In Committee, Passed, Lapsed, Withdrawn, Negatived or Introduced-Negatived. Drafts, Rules, Model Acts and Ordinances are left out.
- A bill page (`/billtrack/<slug>`) is read only for a bill not stored yet, a stored bill whose status can still move, or a settled one the listing now labels otherwise, and never while a proposal about that bill waits for review. PRS asks for 10 s between requests (`Crawl-delay`), so a run reads at most 60 pages (10 minutes): pages never read come first, the rest in a daily rotation, so a longer list is read in full over a few days. `fetch()` reduces each page to its title, Ministry, dated steps, PRS's description and the Bill Text link, plus the stored status: approving or rejecting a proposal makes the next read of an unchanged page count as changed. A failing page is skipped. A 429 or 503 stops the page reads and the run uses the pages read so far (it fails only when none were read). A robots refusal or 401/403/451 goes to the worker's fetch-refused path (one alert, no retries). Stored bills missing from the listing are counted in a log warning.
- **Status order** (`BILL_STATUSES`): `introduced` → `committee` → `passed-ls` | `passed-rs` → `passed` (both Houses) → `enacted`; `lapsed`, `withdrawn` and `negatived` are final. A House with a "Passed" step wins over committee. The feed never writes `enacted`.
- **New bill:** a `create` (title, type, House and date introduced, status, Ministry, Bill Text URL) with an AI summary request (§4c), so it always waits for review. The model reads the title and PRS's description, or the title alone when the page has none (shortcut: the Bill Text PDF once `httpGet` can return bytes). While it waits, the bill's page is not read, so there is never a second `create`. Once it is approved, the next run reads the page again and brings the status up to date. A rejected `create` comes back only when the page changes.
- **Bill stored before the feed** (seeded or hand-made) with the same title (case, punctuation and a leading "The" ignored; the year is kept): an `update` of that Bill with `possible_duplicate`, for review. Approving it saves the PRS id on that Bill. A title shared by two stored Bills makes a `create` with `possible_duplicate`. Approving it saves the slug as the bill's `ExternalId` (`prs-bill`). `type` comes from the title only: `constitutional`, `money` (Appropriation), `finance`, else `bill` (not classified).
- **Known bill:** an `update` of `title`, `status`, `ministry` and `fullTextUrl`; nothing is proposed when they are unchanged. Rules: `status_backward` (a lower step, the other House at the same step, or out of a final status) and `title_empty` send it to review. The applier refuses an approval that would move a status back (an older page approved after a newer one applied), unless the proposal itself carries `status_backward`: approving that one in review is the human override. An undo restores the old values. On a create, the applier checks `status` and `type` against their lists (a reviewer's edit), and re-points a PRS id whose Bill was deleted.
- The run guard allows up to one status change per stored bill (`maxUpdateRatio: 1`): the rules and the applier stop regressions.
- **Bills page:** `GET /api/views/bills` (newest 100) feeds the bills on `/acts`: each bill with its source link and last-updated date from its latest `DataProvenance` row. With no stored bills the tab keeps its sample list, marked as such. `Bill` is a Fact entity (hide at `/admin/suppressions`).

**Matching by name** in the three Parliament adapters needs a birth date or Constituency that agrees, or for the Rajya Sabha a person already known from that House. A match by name and State only waits for review (`exists`).

**Possible duplicates** (`lookalikes()` in `match.ts`, all adapters): a new person waits for review when a stored person has the same name (or an alias with that name), a similar name with the same birth date, State or Constituency, or initials that agree ("J.P. Nadda": two in any State, one in the same State). This is checked when the run proposes the person, before a spot-check is drawn, and again when the change is approved, because another import can store the same person in between. A change sent back that way shows the stored person; approving it again means "a new person". People who already have another id in the same system are skipped, unless the name is the same.

### `india-code`: new Central Acts (Story 5.9), MANUAL ONLY {#india-code}

**No schedule.** The parser has never been checked against real India Code pages, so the adapter is `manualOnly`: the worker registers no job scheduler for it (and removes one left from before). A run happens only when queued by hand: `docker compose -f docker-compose.vm.yml run --rm --no-deps worker npx tsx scripts/source-job.ts run india-code`.

- **Listing.** The India Code Central Acts listing, newest first, 20 a page (`LISTING_URL`, `&offset=` per page). Pages are read back until a page holds a row this feed already knows (mapped, or proposed and not failed), at most `MAX_PAGES` (5, so 100 Acts). Each listing page is a doc `listing:<n>` (rows only, for the zero-items check).
- **Item pages.** For each new row (and each mapped Act still without a summary) the item page is read and reduced to `{ handle, title, number, enactedOn, year, longTitle[, refresh] }` (doc `act:<handle>`). A failing item page is skipped and logged; if more than half of the item pages read fail, the run fails. A robots refusal, or a 429/503 with `Retry-After`, stops the run.
- **Year.** The item page's Act Year, else the short title's trailing year, else the year of the enactment date.
- **New Act.** One `act` create per Act not stored yet: not when its India Code id (`ExternalId` `act` / `india-code` / handle) exists, nor when an Act with the same normalized title and year exists. When the year is unknown the title check is skipped and the Act goes to review (`no_year`).
- **Bill link.** `after.billId` (and `after.billTitle`, for the reviewer) is the one Bill with `actId` null, a status that is not lapsed, withdrawn or negatived, the same normalized title (`normTitle`: no "the", no trailing year, "bill" read as "act", no punctuation) and a title year equal to the Act's year or the year before. A Bill title without a year, several candidates or none gives `null`.
- **AI summary** (section 4c): `ai: [{ kind: "act", field: "summary", text: title + Long Title }]`, so every Act waits for review (`ai_review`). An item page without a Long Title gets no AI request and the check `no_long_title` instead.
- **Summary later.** A mapped Act with a null summary (approved before the AI filled it) gets a summary-only `update` (`after: { label: <title>, summary }`, with the same AI request), once per change of its page doc. The applier writes only a missing summary, never replaces one; undo sets it back to null.
- **Rules:** `no_title`, `no_enacted`, `no_year`, `year_mismatch` (`year` ≠ the year of `enactedOn`), `no_long_title`.
- **Applier `act`.** Create: checks `enactedOn` is a real date, takes a numeric-string year, refuses a duplicate (India Code id or same title and year stored meanwhile), saves the id, links the Bill only while it is still unlinked. A whitespace-only summary is stored as null, in the proposal too. Undo deletes the Act, unlinks only the Bill that create linked and removes the id.
- **Page.** `/acts` reads `GET /api/views/acts` (`limit` ≤ 100, `offset`), with each Act's source link and last-updated date from its latest `DataProvenance` row. `Act` is a Fact entity (hideable, Story 8.5); hiding its title, year or enactment date hides the whole Act.
- Source row `india-code` (migration `20261218192000_act_summary_india_code`, `permissionStatus: "open"`, no licence text).

**To re-enable the schedule** (owner):

1. On 2026-12-18 `indiacode.nic.in` redirected to `indiacode.gov.in`, whose `robots.txt` answered HTTP 500. `httpGet` reads that as "disallow all" (a run fails as `updater.fetch-refused`, section 4). Wait until `curl -sI https://indiacode.gov.in/robots.txt` answers 200 or 404, and check that it allows the listing and `/handle/` paths.
2. Fetch the listing (`LISTING_URL`, then with `&offset=20`) and one item page by hand. Compare them with the hand-written fixtures in `backend/src/lib/updater/adapters/__fixtures__/india-code/`, replace the fixtures with the real pages and fix `LISTING_URL`, `listingOf` or `actPageOf` until `india-code.test.ts` passes. Check nested tables on the item page: `actPageOf` takes the first cell whose text is exactly the label.
3. Queue one run by hand (above) and review the proposals.
4. Remove `manualOnly: true` from `adapters/india-code.ts`. The worker registers the weekly schedule (`15 5 * * 1`) at its next start.

### `union-ministers`: Union Council of Ministers with portfolios (Story 9.4) {#union-ministers}

Source: the Cabinet Secretariat's "List of Council of Ministers with portfolios" (`https://cabsec.gov.in/about-us/council-of-ministers`, Source row `union-ministers`, scraper source `CABSEC`). pmindia.gov.in answers 403 to the VM. Daily at 04:45 (since 2026-12-19, after the Lok Sabha and Rajya Sabha rosters were approved).

- **Document.** One doc `council`: the page's `__NEXT_DATA__` table parsed to JSON (`asOn`, ministers by rank: `pm`, `cabinet`, `mos-ic`, `mos`, each with its portfolio lines), plus the ids of what is stored now (`stored`), so a review decision makes the next run parse again. The doc URL carries the list's date (`#as-on=YYYY-MM-DD`): the next run reads it from `SourceSnapshot` to tell a new list from an edit. A page without the table or its "As on" date, or with fewer than 10 Cabinet Ministers or Ministers of State, fails the run.
- **Positions.** `union.cabinet-minister`, `union.minister-of-state-ic`, `union.minister-of-state` (Office catalogue, `multiHolder: true`, so `overlap` and `later_holder` do not apply). A minister has one Tenure on the Position of their rank; each portfolio line is a `Portfolio` row on it (`ministry` = the line as written, without its trailing `;`, `; and` or `.`). The PM's lines go on the PM's open Tenure, which `wikidata-offices` keeps; this feed writes no PM Tenure.
- **Persons.** By the `cabsec` id (the name key: normalized, one-letter initials and spaces dropped), else exactly one holder of a minister Tenure, then exactly one sitting member of either House, whose name or alias is the same once spaces are dropped ("Raj Nath Singh" = "Rajnath Singh"; initials must agree, so "Jyotiraditya M. Scindia" vs "Jyotiraditya Scindia" goes to review). "X alias Y" tries both. Two listed ministers resolving to one person both go to review; two sharing a name key fail the parse. A match proposes an `update` with no fields that saves the `cabsec` id. **No match never creates a person:** an `update` without an id goes to review (`unmatched`) with the closest names as candidates, and its Tenure and portfolios wait (`person_pending`, `tenure_pending`). Pick the person in the Review Queue; the next run loads them with the dates first proposed. Rehearsal (2026-12-19): 49 of 66 matched by name; the 18 others were roster spellings ("Krishan Pal Gurjar", "S. Jaishankar", "J.P. Nadda") or MPs whose roster row still waited for review.
- **Dates.** The list has none. A change is dated by "As on" when that date is after every date this feed wrote and after the last list it loaded, else by the run date (`startDateApproximate`). The first load is allowed only for the list of 30.11.2026 (`FIRST_LOAD.asOn`: the dates below were checked against it; a later first list fails until they are checked again). It uses the oath (2024-06-09) for Tenures, the allocation (2024-06-10) for portfolios, and `FIRST_LOAD_PORTFOLIO_STARTS` for lines moved since (Education, 2026-07-25).
- **Changes.** A minister or portfolio not listed any more is closed (never deleted or rewritten). While any listed minister is unresolved (waiting for a pick), nobody outside the resolved ministers is closed: the unresolved one may be that holder under a new spelling. Open portfolios on a Tenure another source closed (the PM's) close on its end date. A change still in review keeps its first dates when the list is parsed again. A rank change closes the Tenure and its portfolios and opens the new rank. Order in a run: person updates, portfolio closes, Tenure closes, Tenure creates, portfolio creates.
- **Run guard.** The first load's 67 person updates exceed 25% of no stored records, so it is held for a spot-check; approve it from the Review Queue. A reshuffle closing more than max(3, 10% of open Tenures + portfolios) is held the same way.
- **Import** (`/admin/imports`, type `html`): the saved page, parsed the same way. Its URL has no date, so the next fetched list is compared with the stored dates only.
- **Applier `portfolio`.** Create finds the person's open Tenure on the Position (or takes `tenureId`); it refuses a start before the Tenure (the rule `start_before_tenure` holds such a create first), or a second open row of the same ministry on it. Close sets `endDate`; undo of a close re-opens it only on an open Tenure without a newer open row of that ministry; undo of a create deletes the row. Undo of a minister Tenure with portfolio rows is refused: undo the rows first. A bulk approval that meets `tenure_pending` puts the change back for re-check, not `apply_failed`.
- **Multi-holder Positions** (`Position.multiHolder`, set by the migration for the three ranks and by `seed-offices.ts` from the catalogue): no `later_holder`, and `overlap` only when one person would hold two open Tenures on the Position.

### `state-rosters-<in-xx>`: State councils of ministers with portfolios (Stories 9.5, 9.6) {#state-rosters}

One engine (`adapters/state-rosters.ts`), one adapter per config in `adapters/state-rosters/<IN-xx>.json` (Source row `state-rosters-in-xx`, scraper source `STATE_PORTAL`). All 31 States and UTs with a council of ministers have an adapter. Scraped weekly, Tuesday 05:30: Tamil Nadu, Sikkim, Meghalaya (9.5 pilots), Nagaland, Tripura, Arunachal Pradesh (names only, no portfolios on the page), Puducherry (9.6). Manual, roster JSON only (the site does not answer the VM, has no server-rendered list, refuses robots, or publishes a PDF; Spike S6 in the 9.6 story): Andhra Pradesh, Assam, Bihar, Chhattisgarh, Delhi, Goa, Gujarat, Haryana, Himachal Pradesh, Jammu and Kashmir, Jharkhand, Karnataka, Kerala, Madhya Pradesh, Maharashtra, Manipur, Mizoram, Odisha, Punjab, Rajasthan, Telangana, Uttarakhand, Uttar Pradesh, West Bengal. Each is an `expansion` adapter: it pauses while the Review Queue holds `REVIEW_QUEUE_PAUSE_AT` open items. Spike S5 (which State sites answer the VM) is recorded in the 9.5 story file.

- **Config.** Strict JSON: `state`, `stateName`, `url`, `publisher`, `expect` (row count range, CM included). Scraped: CSS selectors `row` (one minister) and, inside it, `name`, optional `role` and `portfolio` (no `portfolio`: Tenures only); optional `nameLine` (which line of the name cell is the name, negative from the end; without `role` the other lines are the title, as Tripura's "Hon'ble Chief Minister / Prof. (Dr.) Manik Saha"); optional `portfolioSplit: "lines"` (one portfolio per element or line, commas kept, for `<li>` lists); `firstLoad` (`date` the current council took oath, with a `note` citing the source). Manual: `"manual": true` and no selectors; `url` is the official list the owner types from. A typo fails the test suite. Parsed with `cheerio`.
- **Parse.** Honorifics dropped (`Shri`, `Thiru`, `Tmt.`, `Hon'ble`/`Hon’ble`, `(Dr.)` ...) only when followed by a dot or a space, so "Shrikant" stays whole; a cell holding a title only is no row. An all-caps name is title-cased; a trailing one-word nickname in parentheses becomes an alias ("Prem Singh Tamang (Golay)"; not "(Retd.)" or "(MLA)"). Text is read per element and `<br>`, whitespace inside one collapsed, so a soft wrap in the source stays one portfolio; nested matches are read once. Portfolios split on commas, semicolons and those lines outside parentheses (an unclosed "(" is ignored), duplicates dropped; a title line ("Deputy Chief Minister"), a catch-all ("Any portfolios not allotted to any other Minister") and anything shaped like contact data (an `@`, a phone number, "Phone", "Address") are not portfolios. Fails on 0 rows, a count outside `expect`, not exactly one CM row (role or name matching "Chief Minister"), no row with a portfolio when a `portfolio` selector is configured (a broken selector; Arunachal and typed rosters may have none), a name or alias shaped like contact data, a name cell without the `nameLine` line, or two rows with one key.
- **Model.** A minister has one Tenure on `state.<IN-xx>.minister` (multi-holder) and one `Portfolio` row per portfolio, as in `union-ministers`. The CM row writes no Tenure: its portfolios go on the stored CM Tenure (`wikidata-offices`). A page naming another CM than the stored one (first and last full words compared, so one Sangma is not another) fails the run: update the CM first. A new CM Tenure makes the next run parse again.
- **Persons.** By the State's id (system `state-roster-<in-xx>`, value the name key with spaces dropped and initials kept, so "P. Ramesh" is not "K. Ramesh"; one system per State, so a person may hold an id in two States), else exactly one holder of an open minister Tenure in that State (spaces dropped, initials kept), else a new person (most State ministers are MLAs, not stored before Epic 10). `reviewNewIds`: every new id waits for review (`new_mapping`), so the first load is seen once; their Tenures wait as `person_pending` (rule preparation is told so through `RuleContext.newIdsWait`) and apply on the next run after approval. Two rows resolving to one person fail the run (fix the mapping). Waiting rows (`person_pending`, `tenure_pending`) do not count toward `REVIEW_QUEUE_PAUSE_AT`, so they never pause the run that clears them.
- **Dates.** The pages have none. First load: `firstLoad.date` (a typed roster: its `oathDate`, required then), approximate. A Portfolio never starts before its open Tenure (the CM's from `wikidata-offices`, or a minister's from another source). After it: the run date, approximate. A change still in review keeps its first dates.
- **Changes.** As `union-ministers`: closes never delete; while a listed row is unresolved, nobody outside the resolved ministers and the CM is closed; portfolios on a CM Tenure closed elsewhere end with it. A row whose new person the reviewer rejected is not loaded and no longer stops closes (a minister renamed on the page: reject the new person and add the new spelling as an alias of the stored person; the row then resolves and loads).
- **Import** (`/admin/imports`): a scraped State takes `html` (the saved page, same parse). A manual State takes `json` only, with the URL of the official document it was typed from (proposals cite it):

  ```json
  { "state": "IN-KA", "oathDate": "2023-05-20",
    "rows": [
      { "name": "Shri A. B. Example", "cm": true, "portfolios": ["Finance", "Science, Technology and Environment"] },
      { "name": "Smt. C. Example", "alias": "Nick", "portfolios": ["Home"] } ] }
  ```

  Every row is a minister; exactly one has `"cm": true` (its portfolios go on the stored CM Tenure, never earlier than that Tenure's start). Each `portfolios` entry is one portfolio (commas kept). Honorifics, catch-all and contact-shaped lines are cleaned as on a page; the same checks apply. A row may have `"since": "YYYY-MM-DD"`, the day that minister took office: it dates their Tenure exactly, their Portfolios approximately. `oathDate` dates the first load only. `oathDate` must be a real date, not in the future. The document includes what is stored for the State, so after approving the new people, upload the same file again: their waiting Tenures and Portfolios then apply (before any review, the same file is refused as already processed). Correcting a roster: upload the corrected file. Manual States are import-only: no schedule and no stale-data alert.
- **Add a State.** Save the page, write the config, add the trimmed page (roster markup only, contacts removed) under `adapters/__fixtures__/state-rosters/`, list it in `STATE_CONFIGS`, add a `DataSource` row (migration), and the test lists in `import.test.ts` and `admin-imports.test.ts`. A manual State: a config with `"manual": true`, `url` (the official list), `publisher` and `expect` (`[1, max council size]`: 15% of the Assembly, at least 12; Delhi and J&K 10%), listed in `STATE_CONFIGS` and the migration; the shared `roster-import.json` fixture covers it.

### `state-offices-<in-xx>`: Speaker, Deputy Speaker, Chief Secretary, head of police, State Election Commissioner (Story 9.10) {#state-offices}

One engine (`adapters/state-offices.ts`), one adapter per State and UT (36), one id system per Office of a State (`state-office-<in-xx>-<office>`). Matching, dates and closes are those of `union-bodies` (`holderProposals`): one holder per Office, new names wait for review, the former holder is closed only once the new one is a known person.

| Office | Scraped (pages read 2026-12-27) |
|---|---|
| Speaker | 27 Assemblies on NeVA (`<house>.neva.gov.in`): all with an Assembly except Goa, Kerala and Telangana (no Speaker on the page) and Karnataka (it still shows the former Chief Minister) |
| Deputy Speaker | the same pages, where they show one: 15 |
| Chief Secretary | Arunachal Pradesh, Haryana, Himachal Pradesh, Jharkhand, Manipur, Nagaland, Sikkim, Tripura |
| Head of police | Haryana, Jharkhand, Madhya Pradesh, Uttar Pradesh |
| State Election Commissioner | Gujarat, Kerala (with its start date), Odisha, Punjab, Tripura, Uttarakhand |

- **Stale pages.** The NeVA page also shows the Chief Minister. When that is not the stored one, the run fails: the page is behind (or update the CM first). Names are compared by two full words in any order.
- **Not on the page is not vacant.** An Office without a holder shows "not available" and counts as a Coverage shortfall. A vacancy is a `hand-entry` (`addVacancy` on `state.<IN-xx>.<office>`) with its document; close it (`endVacancy`) when the Office is filled.
- **Dates.** Only Kerala's page gives one; the others start on the first run that saw the name, approximate.
- A page that lags behind an import does not bring the former holder back.
- One page that fails, fails the State's run.
- Weekly, Friday 05:45. `expansion`: paused while 50 or more items wait in the Review Queue. Imports are not paused.

**Import** (`/admin/imports`, type `json`, every State and UT; the document's URL is stored as the Source link):

```json
{ "state": "IN-KA", "holders": [
  { "office": "chief-secretary", "name": "Smt. A. Example, IAS", "since": "2026-08-01" },
  { "office": "speaker", "name": "Shri B. Example" } ] }
```

`office` is `speaker`, `deputy-speaker`, `chief-secretary`, `police-head` or `state-election-commissioner`. Only the Offices named are touched. One file per official document. After approving the new people, upload the same file again so their terms apply. The UTs without an Assembly have no Speaker; Andaman & Nicobar, Chandigarh, Dadra & Nagar Haveli and Daman & Diu, Ladakh and Lakshadweep have only the Offices the catalogue lists for them.

### `council-members-<in-xx>`: Members of Legislative Councils (Story 10.12) {#council-members}

One engine (`adapters/council-members.ts`), one adapter per State with a Council, id system `council-member-<in-xx>`. The seats (`db:seed:council-seats`, 426) are numbered slots under the State, as in the Rajya Sabha: no source says which vacancy a member filled. An adapter refuses to run while its State's seats are not seeded.

| State | Seats | Path |
|---|---|---|
| Andhra Pradesh | 58 | scraped: `apc.neva.gov.in` |
| Bihar | 75 | scraped: `blc.neva.gov.in` |
| Uttar Pradesh | 100 | scraped: `uplc.neva.gov.in` (99 members on 2026-12-27; one seat is not in the list and stays "not available") |
| Karnataka | 75 | import only: NeVA lists 76 members for 75 seats, former ones among them, and `kla.kar.nic.in` has a broken certificate chain. Typed from Wikipedia |
| Maharashtra | 78 | import only: NeVA's list is empty, the newest list on `mls.org.in` is of June 2024. Typed from Wikipedia |
| Telangana | 40 | import only: NeVA lists one member, `legislature.telangana.gov.in` refuses the VM. Typed from Wikipedia |

- **Wikipedia** (owner's decision, 2027-01-01): Karnataka, Maharashtra and Telangana come from the member tables of `en.wikipedia.org/wiki/<State>_Legislative_Council`, read on that day (70, 73 and 36 members; the other seats are vacant there). The Source row names Wikipedia, so every term shows it. Nothing refreshes them: upload a new list after an election or a resignation. If a Council publishes a list, import that and change the Source row back in a migration.
- **NeVA** (`adapters/neva.ts`, the National eVidhan Application, one markup for every House). The member list answers only inside a session, so `httpGet` keeps the site's cookies for that host during one fetch; a Hindi site is switched to English with its own language link. Name, party and electorate are read. The cards also print birth dates, addresses, phones and emails: never selected. A name not in English fails the run.
- **Persons.** By the member's NeVA number (Bihar has two members called Ajay Kumar Singh), or by the name for a typed list; else the one open holder of that name in the Council. Every new id waits for review (`reviewNewIds`); after the approvals the next run (or the same file uploaded again) gives the seats.
- **Changes.** A member no longer listed is closed on the run date, only while every listed member is a known person. A new party updates the term.
- **Dates.** The lists have none: a term starts on the first run that saw the member, approximate. A typed list may give `since`.
- Weekly, Thursday 05:15. `expansion`: paused while 50 or more items wait in the Review Queue. Imports are not paused.

**Import** (`/admin/imports`, type `json`, the official list's URL as the document). Always the whole Council (at least 80% of the seats): members left out are closed.

```json
{ "state": "IN-KA", "members": [
  { "name": "Shri A. B. Example", "party": "Example Party", "since": "2024-06-18" },
  { "name": "Smt. C. Example", "nominated": true } ] }
```

`party`, `nominated`, `since`, `seat` (who elected them, shown to the reviewer) and `id` (the NeVA number) are optional. Two members of one name need an `id`, or an initial that tells them apart.

### `commons-photos`: photos of office holders (redesign phase 4a) {#commons-photos}

Weekly, Saturday 02:20. Wikipedia's lists of sitting members (`/wiki/<page>?action=raw`) say who holds which seat, Wikidata's query service names the Commons file (P18) of each article and of every person with a Wikidata id. It proposes `photoUrl` only, and only for a person without one. A member is matched by State, seat (Lok Sabha) and name; a member who only looks similar goes to the Review Queue with a `new_mapping` check, never by name alone. The API (`/w/api.php`) is disallowed by robots.txt and not used. The licence is checked later, when the photo is stored (`lib/media/person-photos.ts`).

Storing (queue `store-photos`, daily 05:10 IST, or `npx tsx scripts/store-photos.ts` in the worker container): for every person with a `photoUrl` it reads the file's Commons page, refuses a file without a known author or an open licence and any photo that comes from Parliament's own sites, and writes two WebP sizes to the `media` volume. `MediaAsset` keeps the licence, author and file page, or the reason for a refusal. `GET /api/media/photo/<name>` serves only the photo a person shows now, so hiding `Person.photoUrl` also stops the file. `/photo-credits` lists them all.

### `union-bodies`: heads of constitutional and statutory bodies (Story 9.7) {#union-bodies}

Runs weekly (Monday 04:15). It reads one holder from each body's own page and keeps that Office's one open Tenure in step.

| Office | Path |
|---|---|
| CAG (`union.cag`) | `union-bodies`, `cag.gov.in/en/page-cag-of-india`, start date from the page ("sworn in ... on 21st November 2024") |
| Cabinet Secretary (`union.cabinet-secretary`) | `union-bodies`, `cabsec.gov.in/about-us/cabinet-secretary`, start date from the page ("since 30 August 2024") |
| Chief Information Commissioner (`union.chief-information-commissioner`) | `union-bodies`, `cic.gov.in/cic-profile`; no date on the page, so the first load starts on the run date (approximate): correct it with a hand entry |
| Chief Election Commissioner | `wikidata-offices` |
| Election Commissioners, UPSC Chairman, Finance Commission Chairman, NHRC Chairperson, Central Vigilance Commissioner, RBI Governor | hand entry (below): their sites refuse the VM or render with JavaScript, and Wikidata is missing or stale for these offices (2026-12-20: it lists Urjit Patel as the sitting RBI Governor and has no position item for the Finance Commission, NHRC or CVC heads) |
| Union Secretaries (`union.secretary`, multi-holder) | hand entry; no official list renders server-side |

- A page that no longer has exactly one block with the expected title, or no name in it, fails the run: an Office is never emptied by a layout change.
- Each body has its own id system (`union-body-cag`, `union-body-cabinet-secretary`, `union-body-cic`), keyed by the name: a namesake on another body is never taken for this one.
- A new name is a new person (`reviewNewIds`): it waits in the Review Queue, and so does its Tenure. The old holder is closed only on the next run after that person is approved. An unknown name might be the holder under another spelling, so it never closes anyone.
- The new term starts, and the old one ends, on the page's date; on a page without one (CIC), on the date of the first run that saw the name (approximate start; a close cannot be marked approximate).
- One holder per Office: any other open term on it is closed on that date, also when the page's holder is already stored.
- The stored holder under the page's name (or an alias) keeps their Tenure; the run only saves the id on them, once, through review.
- A term another source closed (a hand entry) is not reopened while the page still names that person; only a page date after that end starts a new term.
- CAG and Cabinet Secretary are also on `wikidata-offices`, which has no start dates for them: its undated proposals in the Review Queue can be rejected once this feed's Tenure is in.

- Entered on 2027-01-01 from News On AIR (`www.newsonair.gov.in`, the public broadcaster; readable from the VM, unlike PIB): both Election Commissioners (start = report of the appointment, approximate), the UPSC Chairman (oath of 15 May 2025; waits in the Review Queue because of namesakes), and the Finance Commission Chairman as vacant from 18 November 2025, the day after the 16th Commission gave its report. End that vacancy when the 17th is constituted.

**Hand entries for these Offices.** Use the `hand-entry` format above with the Office key from the catalogue and the appointment notice as the document (`url`): a PIB release, the ACC order on `dopt.gov.in`, the RBI press release, or the body's own page. Each Union Secretary is an `addTenure` on `union.secretary` with `"department": "Department of Expenditure"` (Story 9.7): it goes in the review label and is stored as a Portfolio on the new Tenure (open terms only: an entry with `endDate` and `department` is refused). Use the date of taking charge where the document gives it. Look the person up first (`/admin` search): give the stored `personId` or the Wikidata QID, and a bare name only for someone who has neither.

### `judges-<court>`: High Court Chief Justices and judges (Story 9.9) {#judges}

One engine (`adapters/judges.ts`), one JSON config per court in `adapters/judges/hc-<court>.json`, one adapter per court (`judges-<court>`, id system `hc-<court>`, keyed by the name). Scraped courts run weekly (Wednesday 05:45). Every listed judge holds a Tenure on `hc.<court>.judges` (multi-holder); the Chief Justice also one on `hc.<court>.chief-justice`.

| Court | Path |
|---|---|
| Meghalaya | scraped: `meghalayahighcourt.nic.in/chief-justice-judges`, one label/value table per judge (`table` in the config: Name, Date of Birth, Joining at Meghalaya) |
| Delhi | scraped: `delhihighcourt.nic.in/web/CJ_Sitting_Judges` (4 pages) plus one profile per judge (~50 requests a run): born on, and the earliest "Judge of Delhi High Court ... on <date>" |
| Telangana | import-only (`"importOnly": true`, 2026-12-20): its robots.txt answers 400, which `httpGet` reads as "disallow all", so there is no scheduled run. Save `tshc.gov.in/processMenuTypes?id=6` in a browser and upload it (html) at `/admin/imports`; profiles are not followed, so starts are approximate |
| Andhra Pradesh | scraped: `aphc.gov.in/profiles.php`, a table per judge (Date of Birth) and the profile text in the same block ("Transferred to the High Court of Andhra Pradesh and sworn in as such on ..."); the "Date of Appointment" cell is the first appointment anywhere, so it is not read. The Chief Justice is told by the section heading (`cj: "h4"`) |
| Jammu & Kashmir and Ladakh | scraped: `jkhighcourt.nic.in/cjjk.php`; profiles are modals on the same page (`data-target="#..."`) |
| Manipur | scraped: `hcmimphal.nic.in/judges.html`, one table row per judge with "Date of Birth:" and the oath sentence |
| Rajasthan, Uttarakhand, Allahabad | scraped: names and the Chief Justice only (`hcraj.nic.in/hcraj/jphoto.php`, `highcourtofuttarakhand.gov.in/whos-who/`, `allahabadhighcourt.in/service/judgeListSeni.jsp`), so first-load starts are approximate. Allahabad's Chief Justice is not in its list: that Office stays as it is |
| Bombay, Calcutta, Chhattisgarh, Gauhati, Gujarat, Himachal Pradesh, Jharkhand, Karnataka, Kerala, Madhya Pradesh, Madras, Orissa, Patna, Punjab & Haryana, Sikkim, Tripura | manual (`"manual": true`). Import-only, a bench JSON typed from the court's official list. Why: no answer from the VM; robots.txt refuses (Gujarat, Punjab & Haryana: `Disallow: /`); the list may be partial (Orissa showed 12 judges); the page has the Chief Justice only (Tripura) |

- A page that no longer reads fails the run: a count outside the config's `expect`, two Chief Justices, two judges with one name key. A bench is never emptied by a layout change.
- An **Acting** Chief Justice is a judge only: the Chief Justice Office keeps its stored holder (or stays empty). The Courts page and chart then show no Chief Justice: they show the stored holder only while that person is among the court's judges (`dropFormerChiefs` in `lib/data/hierarchy.ts`; not Allahabad, whose list leaves the Chief Justice out). The office and place pages still show the stored holder.
- Dates: a start date is the earliest appointment to (or transfer to) this court the page gives (another court's dates are ignored); without one, the first run's date (approximate). The Chief Justice Tenure starts on the earliest "Chief Justice ... <this court> ... <date>"; a Chief Justice come from another court with no judge date here gets that date on the judges Office too. An Acting Chief Justice date on a judge is never read as their start. A date of birth from the court's page fills an empty one (with this Source, so the Person page shows "Retires on", 62-year rule); a different stored date of birth is left alone.
- New names wait in the Review Queue (`reviewNewIds`), with their Tenures. A judge no longer listed is closed on the run date, but only once every listed judge resolves to a person (an unresolved name may be that judge under another spelling).
- A new Chief Justice closes the previous one on the new one's start date.

**Manual courts.** Upload at `/admin/imports` (adapter `judges-<court>`, file type json, the official list's URL as the document):

```json
{ "court": "madras", "judges": [
  { "name": "Hon'ble Mr. Justice A. B. Rao", "cj": true, "appointedOn": "2019-01-02", "cjSince": "2024-01-02", "dateOfBirth": "1965-05-06" },
  { "name": "Justice C. D. Singh" }
] }
```

`appointedOn` is the date of appointment to this court as a judge, `cjSince` (Chief Justice row only) the date as its Chief Justice (without it the Chief Justice term starts on `appointedOn`, marked approximate), `dateOfBirth` only when the official page gives it; titles ("Hon'ble", "Justice", "Sri") are stripped. After approving the new people, upload the same file again so their Tenures apply. A scraped court also takes its saved list page (html) as an import; profiles are not followed then, so dates come only from the list.

### `judges-supreme-court`: Supreme Court judges (Story 9.8) {#judges-supreme-court}

The same engine, config `adapters/judges/supreme-court.json`, id system `sci-judge`. Import-only: `sci.gov.in` answers 403 to the VM.

1. Open `https://www.sci.gov.in/chief-justice-judges/` in a browser and save it as HTML. A `.mht` file is not accepted: save as "Webpage, HTML only".
2. Upload it at `/admin/imports`, adapter `judges-supreme-court`, with that address as the URL. Repeat after an appointment or a retirement.
3. Approve the new people, then upload the same file again with another key: their terms apply.

- Each judge, the Chief Justice included, gets a Tenure on `union.supreme-court-judge` from the page's date of appointment (DoA). A judge without one starts on the day of the import, approximate. The date of birth fills an empty one; "Retires on" is computed from it (65-year rule).
- The Chief Justice Office stays with `wikidata-offices`. A page that names another Chief Justice than the record is refused: update that Office first.

### `eci-results`: results, new MLAs and MPs (Story 10.7) {#eci-results}

Reads `results.eci.gov.in` every 15 minutes **while an Election is `counting`** (`due()`; with none counting the scheduled job does nothing). A run queued by hand always runs: `scripts/source-job.ts run eci-results`.

**Results day**

1. Add the Election if it is not on record: `POST /api/admin/elections` with `{"jurisdiction":"IN-BR","type":"assembly","year":2030,"kind":"general","totalSeats":243}`. A Lok Sabha election is on `IN`; a bye-election is on its seat (`AC-IN-BR-1`, `PC-IN-AS-9`), one Election per seat.
2. Set it to `counting`: `PATCH /api/admin/elections/<id>/status`.
3. New people wait on the held run's card, one group per Constituency: spot-check and bulk-approve them (§4a). The next run then stores their results, ends the old terms and opens the new ones.
4. When every seat is done, set it to `declared`. People approved after that need one run by hand.

**What it stores**

- Only a seat with a declared winner. A count in progress is never on record. Any failed request (an outage, a 5xx) fails the run and nothing is applied. Up to 3 seats of an Election may have no page (404): their poll was put off.
- `candidateRecord` rows: votes, share of all votes with NOTA (as ECI prints it), `won` or `lost` as declared, so a tie follows the draw of lots. NOTA is a row without a Person.
- The winner's Tenure from the day the result was first seen, the predecessor's end on that day, and the end of an open Vacancy. The predecessor stays until the winner is an approved Person, so the seat never looks empty.
- A sitting member who stands again in the seat applies without review when the name is the same and no other candidate of the seat has it. Everyone else is a new Person for the reviewer. ECI gives no candidate id: ours is the seat, the Election and the name (`eci:<seat>:<year>:<kind>`). A relative's name in a candidate's name ("S/O ...") is cut off.
- A re-poll or recount replaces the figures. If it changes the winner, the new term waits as `overlap`: undo the first winner's Tenure, then approve it. No end date is made up for a term that never was.
- Declared seats are read again once an hour. Rows another Source wrote last (`eci-stats`, Story 10.8) are left alone.
- A new MP is also in the `sansad-ls` feed, which has its own id for the term. It proposes a second one, held as `overlap`: reject it, or undo ours and approve it if you want that feed to keep the term up to date.

**Manual import** at `/admin/imports`, with the Election as key (`IN-BR:assembly:2030:general`, `AC-IN-BR-1:assembly:2030:bye`): a saved `candidateswise-….htm` page, or JSON. The Election must be `counting` or `declared`. After approving the new people, upload the same file again. Withdrawn and rejected nominations are not on the results site, so they come only this way:

```json
{ "seats": [ { "seat": "AC-IN-BR-1", "declaredOn": "2030-11-14", "candidates": [
  { "name": "A. B. Example", "party": "Example Party", "votes": 60000, "status": "won" },
  { "name": "C. D. Example", "party": "Independent", "votes": 40000, "status": "lost" },
  { "name": "E. F. Example", "party": null, "votes": null, "status": "rejected" },
  { "name": "NOTA", "party": null, "votes": 1200, "status": "nota" }
] } ] }
```

`status` is `won`, `lost`, `withdrawn`, `rejected` or `nota`. A seat with a result needs exactly one winner and `declaredOn`; a list of nominations only has `"declaredOn": null`.

**Checked against real pages** on 2026-12-27: the Assembly and Lok Sabha bye-elections of October 2026. **Not seen yet**: a general election's site, a seat still counting ("leading", "trailing"), an uncontested seat. Watch the first run on such a day. An unknown status is logged as `no known status on a result page` and the seat counts as not declared.

### `affidavits`: declared assets, liabilities, education and cases (Story 10.10) {#affidavits}

Manual import only. On 2026-12-27 a candidate page of `affidavit.eci.gov.in` showed no declared figure as text: the affidavit is a file to download. So a person reads the affidavit and types the fields; nothing is fetched and no file is OCR'd. MyNeta stays the separate, locked [`myneta`](#myneta) adapter, and its addresses are refused here.

1. The Election and its candidates must be on record first ([`eci-results`](#eci-results)). An affidavit is stored on its `CandidateRecord`.
2. Put **one Election in one file**. Each file draws its own spot-check, and a second, shorter file under the same key is held for its row count. A correction for a few candidates goes under a key with a suffix (`IN-BR:assembly:2025:general:fix-1`).
3. Upload it at `/admin/imports` with the Election as key and `https://affidavit.eci.gov.in/` as document URL:

```json
{ "affidavits": [ {
  "seat": "AC-IN-BR-1", "name": "A. B. Example", "party": "Example Party",
  "filingUrl": "https://affidavit.eci.gov.in/...",
  "totalAssets": 12345678, "totalLiabilities": 250000, "education": "Graduate", "caseCount": 1,
  "cases": [ { "text": "FIR 12/2020: rioting", "sections": "IPC 147, 149", "status": "Pending" } ]
} ] }
```

- Amounts are whole rupees. `party`, `totalLiabilities`, `education`, `sections` and `status` may be left out. Any other key is refused, so ADR's "serious" tag cannot be stored. `filingUrl` and the document URL must be on a `.gov.in` or `.nic.in` site.
- **Matching:** seat and name (the Person's, an alias, or the name on the results page). Namesakes in one seat need `party`. A row without exactly one candidate who contested refuses the whole file; the reason gives the row number and the seat, never the name.
- **Privacy:** `cases` and `education` go through `redactPII()` before the file is written to disk and again in the run. It masks phone, PAN, Aadhaar, email, address, and a name given as a relative ("S/o", "wife of", "पुत्र"). **It cannot see any other name**, such as a co-accused or a complainant: do not type them, and look for them in review. A police station with "Nagar" or "Road" in its name can be masked by mistake.
- **Review:** every first import waits. The spot-check is **30** random affidavits (other types: 10); the rest is approved together (§4a). Later, a changed amount or case follows the per-field policy.
- **Pause:** an upload is refused while the Review Queue has `REVIEW_QUEUE_PAUSE_AT` (default 50) open items or more. Two uploads sent before the first is processed can both pass.

### `eci-stats`: final results from the statistical reports (Stories 10.8, 10.9) {#eci-stats}

**Import-only**, at `/admin/imports`. Upload the "Detailed Results" table of an ECI statistical report (report 33 for a Lok Sabha, 10 for an Assembly), **xlsx or PDF**. Prefer the xlsx: in PDFs some names that wrap at a hyphen differ from the xlsx by a space. The old `.xls` format is not read. Columns are found by their headings (candidate, party, total votes, constituency; number, State, `SEATS` and `RESULT` when present), so an older report can be typed into the same columns. Sex, age, category, symbol and electors are never read. Relative names ("S/O ...", "F-...") are cut off.

**Before the upload**, the Election must be on record and `declared` (`POST /api/admin/elections`, then `PATCH .../status`, see `eci-results`). No history Elections are seeded.

| Election | Key |
|---|---|
| Latest Assembly | `IN-RJ:assembly:2023:general:2023-12-03` (day of the result) |
| Ended Assembly | `IN-RJ:assembly:2018:general:2018-12-11/2023-12-03` (result day / day the term ended) |
| Bye-election (one seat in the file) | `AC-IN-RJ-193:assembly:2025:bye:2025-11-14` |
| Lok Sabha, **one State per upload** | `IN:lok_sabha:2024:general:IN-UP` |

**The same file again** is refused as already processed. Add `:r2`, `:r3` to the key. This is needed after approving new people, and after the first load of a past House: seats that no longer exist are only created by the first load, and their results come with the second.

**What it stores**

- `candidateRecord` rows with the same ids as `eci-results`. These figures replace that feed's, and it never writes over them.
- Winners' Tenures. Ended Lok Sabha: start and end of the House (`houses.json`, start marked approximate), `termNo`. Current Lok Sabha: none (`sansad-ls` keeps them). Latest Assembly: open term from the result day. Ended Assembly: closed on the day in the key.
- A constituency that no longer exists: a closed `PC-…-X-…` or `AC-…-X-…` Jurisdiction with its seat Positions (2 or 3 for multi-member seats). A seat with the name of one on record is taken to be that seat. `historyFrom` on each seat is the earliest election loaded for it. A new constituency cannot be undone from the queue.

**Matching and review.** A new person is always reviewed, grouped "State, Lok Sabha/Assembly year, part N" (up to 1500 people a group). A winner of an ended House is also matched to a former member from `sansad-ls-history` who still waits for review (same name and House): the term then waits for that approval and no second person is proposed. Holds: `former_member_waiting` (a close name waits), `term_not_listed` (sansad.in does not list this person in that House), `two_seats` (won two seats of one House: keep the seat they kept), `former_state` (the report's State was divided or renamed), `possible_duplicate`, `exists`, `person_pending`. **Approve the `sansad-ls-history` people first** where you can: loading a Lok Sabha before that leaves every losing former member to be matched by hand.

**Limits.** The reports do not list bye-elections of the term, so a closed Tenure runs to the end of the House or Assembly even if the member left earlier. Lok Sabha 1985 and 1992 State polls take the House's start date. Scanned PDFs cannot be read.

**Checked** on 2026-12-27 against the detailed results of 20 Assemblies of 2023 to 2026 (xlsx and PDF) and, for three States, of Lok Sabha 2024 (PDF). On 2026-12-29 the 11 Assemblies of 2022 and 2023 that were missing also read (xlsx), and their winners match ECI's "List of Successful Candidates". **No report before 2022 has been read.** An uncontested seat printed with 0 votes (Akuluto, Nagaland 2023) is skipped: send it as `eci-results` JSON. Party abbreviations are written out only for 2022 and later (`parties.json`, from the "List of Political Parties Participated" reports).

### `lgd`: Districts (Story 11.1) {#lgd}

Import-only: every download of the Local Government Directory asks for a captcha, so a person saves the file.

1. Open `https://lgdirectory.gov.in/downloadDirectory.do`, choose "All Districts of India" (or "All Districts of a State") and "Xls Report", and solve the captcha.
2. Open the file in a spreadsheet and save it as CSV (UTF-8).
3. Upload it at `/admin/imports`, adapter `lgd`, URL `https://lgdirectory.gov.in/downloadDirectory.do`, key `districts` (or `districts-in-rj` for one State). Repeat about every three months.
4. Run `npm run report:districts -w backend`: it counts the Districts and their three Offices, and lists `District` rows without a Jurisdiction.

- The header row needs `State Code`, `District Code` and `District Name (In English)`; `LGD` before `Code` is accepted. Lines above it and other columns are ignored. Checked against the real file of 2027-01-02 (790 Districts). A header that does not fit is refused with the reason.
- The first list of a State applies at once: `LGD-<code>` Jurisdictions, aliases, and three Tier B Offices each (`district.LGD-<code>.collector`, `.police-head`, `.principal-judge`).
- Later lists: a new code opens a District, a code that is gone closes one, only in the States the file covers. The file has no dates, so both wait in the Review Queue (`district_change`) with the day of the import: set the day of the State's order, then approve. LGD may keep the old code for what is left of a split District; then only the new ones appear. A rename applies at once and the old name stays an alias.
- Creating a District cannot be undone (no Jurisdiction is deleted): upload a corrected file, which closes it.
- A file that leaves out more than a fifth of a State's Districts (and more than 3) is refused.
- Who holds a State's District Offices is public only after its sample check (Story 11.3, `lib/data/district-gate.ts`): once its officers are loaded, draw 30 at `/admin/audit-samples`, "District gate", and check each against a second source. Until 90% are correct the Office page says "not available" and no page, list or search names the officer. Officers added after a pass are shown without a new check, so draw again after a large load.
- Each District has a page, `/place/LGD-<code>` (Story 11.6), behind `COVERAGE_PUBLIC`. Ask, Institution pages and the graph leave its Offices out, and `hand-entry` takes no holder for them. The Coverage report counts them in the District Layer.

### `district-constituencies`: Districts of each constituency (Story 11.2) {#district-constituencies}

Import-only, after `lgd`. A CSV with two columns, one row per pair, one State per file (at most 500 constituencies):

```csv
constituency,district
AC-IN-RJ-1,<LGD District code>
PC-IN-RJ-1,<LGD District code>
```

- Upload it at `/admin/imports` with the URL of the official document it was made from, and one key per State (`mapping-in-rj`).
- Material: on `lgdirectory.gov.in/downloadDirectory.do` (captcha), "Constituency Coverage Details" or "State Wise Parliament Constituency and Assembly Constituency along with coverage", per State. Their columns are not known here; bring them into the two columns above.
- The rows of a constituency replace what is stored for it; constituencies the file does not name stay as they are. Unknown or closed codes, and pairs across two States, are refused. Pairs are stored in `DistrictConstituency` with Source, date and URL.
- `npm run report:districts -w backend` lists every current AC and PC without a current District and exits with 1 while there is one. Sikkim's Sangha seat (AC-IN-SK-32) has no area and is left out. Run it again after a District was closed.

### `district-officers-<in-xx>`: Collector, head of police, Principal District Judge (Stories 11.4, 11.5) {#district-officers}

One engine (`adapters/district-officers.ts`), one adapter per State, one entry per State in `adapters/district-officers/sites.json`: per District its names, its official site and its court's site. Matching, dates and closes are those of `union-bodies` (`holderProposals`), with one id system per Office of a District (`district-office-lgd-<code>-<office>`). All 36 States and UTs have an entry. No official District administration site could be read for Assam, Rajasthan or Chandigarh: their Collector and head of police come by import only. Partial gaps and the Offices filled per State in a test run: story file 11-5.

- **Needs `lgd` first.** It never creates a District. While a State has none on record, its scheduled run is skipped (`due`): no run, no request, no alert.
- **Finding the District.** The site's names are compared with the District's name and aliases in that State. No match, or two, and the District is left out and named in the `districts not read` log line. A page whose title names another State is refused (some Districts share a name).
- **Collector** (District Magistrate, Collector, Deputy Commissioner): the officer's card on the District's home page.
- **Head of police**: the card, or the "Who's Who" list while that list names the same Collector as the card. A list that names an earlier Collector is out of date and is not used. The head of a police district inside or beside the District (`SP, <place>`) is not taken.
- **Principal District Judge**: the card on `<district>.dcourts.gov.in`. Judges in additional charge are not taken.
- **Nothing found is not vacant.** Two names for one Office, a name not in English, or no name: the Office shows "not available". A missing card closes nothing.
- **Dates.** Terms start on the first run that saw the name, approximate. `sourceUpdatedAt` is the "Last Updated" day of the home page or court page, written on every run that confirms the term. The date on the lists is not stored: lists that name today's Collector still print 2018.
- **New people** wait in the Review Queue under the State's name, without a failed check, so the State's group can be approved after a spot-check. The next run opens their terms. A judge named on two courts' sites arrives as two people: merge them.
- One District's site that is down leaves its officers as they are. The run fails only when no site of the State can be read.
- Weekly, evenings, spread over the week. `expansion`: paused while 50 or more items wait in the Review Queue. Five Districts at a time, one request a second per host.

**Import** (`/admin/imports`, type `json`; the document's URL is stored as the Source link):

```json
{ "state": "IN-BR", "holders": [
  { "district": "LGD-<code>", "office": "collector", "name": "Shri A. Example, IAS", "since": "2026-08-01" },
  { "district": "Examplepur", "office": "principal-judge", "name": "Smt. B. Example" } ] }
```

`office` is `collector`, `police-head` or `principal-judge`; `district` is the code or a name on record. Only the Offices named are touched. After approving the new people, upload the same file again so their terms apply.

## 3. Queues (`backend/src/lib/etl/queue.ts`)

| Queue | Jobs |
|---|---|
| `source-sync` | `run` `{ adapterId }`, one per scheduled adapter run; `import` (manual import, section 4b), 1 attempt |
| `api-fetch` | `manual-sync` (admin "run" button: HEAD probe of a source), `dummy-job` |
| `image-ingest` | `ingest-entity`, `refresh-stale` |
| `neo4j-sync` | tenure sync events and the daily reconcile (own DLQ `neo4j-sync-dlq`) |
| `coverage-snapshot` | `snapshot`: one `CoverageSnapshot` a day at 03:30 IST, and one at worker start while the table is empty (Story 13.1; queue in `worker/coverage-snapshot.ts`, 3 attempts 1 min apart, then the dlq alert). The first run of a month (1st, 03:30 IST) also draws the accuracy audit: 30 random current holders per Layer into `AuditSample` (Story 13.2); later runs in that month draw only for a Layer that has no sample yet, so a missed 1st is caught up the next day and a retry adds nothing |

Default job options: 3 attempts, exponential backoff from 5 s, keep the last 100 completed and 1000 failed jobs. On `source-sync` the wait is the source's `Retry-After` when it sent one and it is longer (at most 24 h; `retryDelay` in `worker/source-sync.ts`).

---

## 4. Failures

| Failure | Result |
|---|---|
| A run throws (HTTP error, timeout, DB) | retried 3×; then a tombstone in the `dlq` queue and a critical `AlertEvent` `dlq.source-sync` |
| Unknown adapter id in a job | fails at once (no retry), `dlq` + alert |
| A changed document parses to no valid item when its previous parse had items (`expectsItems`; count kept per document on `SourceSnapshot`) | run failed, nothing applied, snapshots not saved (the next run checks again), one open critical `AlertEvent` `updater.zero-items` per adapter, no retry |
| A changed document parses to fewer than 80% of the items of its previous parse (`shrinkHold` in `guard.ts`, Story 8.8; needs a previous count, zero items is the row above) | run `held`, reason `rows <n> < 80% of <prev> (<key>)`, its clean proposals go to review, that document's snapshot is not saved (the next run checks it again); scheduled runs and imports alike |
| The Review Queue has `REVIEW_QUEUE_PAUSE_AT` (default 50) or more open items (error reports and rows waiting for a person or Tenure not counted) and the adapter is marked `expansion: true` | the scheduled job finishes as `{ status: "paused", openReview }` without a run and logs it; other adapters and imports are never paused |
| The adapter needs permission (`requiresPermission`, Story 5.6) and its Source row is missing or not `granted` | the job finishes as `{ status: "locked", reason }` without a run, logged as a warning; no request is sent; an import job's file is still deleted |
| An import job whose file is gone (e.g. requeued by hand) | fails at once, `dlq` + alert: upload the file again |
| The Source refuses the fetch: robots.txt disallows it (a robots.txt answering 5xx or 401/403 counts), or HTTP 401/403/451 (Story 5.9, `fetchRefused` in `worker/source-sync.ts`); a 429 too for an adapter marked `finalOn429` (Story 9.7: `wikidata-offices`, whose retries within minutes only kept WDQS limiting us; other adapters retry a 429 after its `Retry-After`) | fails at once, no retry, no `dlq` alert; one open warning `AlertEvent` `updater.fetch-refused` per adapter (resolve it once the Source answers) |
| Worker killed mid-run | the next run of that adapter closes the stale run and its unapplied proposals (`run interrupted`) |
| A schedule cannot be registered | the other adapters still register; `AlertEvent` `updater.schedule` |
| A proposal does not match its adapter's strict `schema` (Story 8.7) | run failed, nothing stored, no retry (the same output fails the same way), no `dlq` alert; one open critical `AlertEvent` `updater.schema-mismatch` per adapter (Story 13.3), resolved by the adapter's next run that parses; the error names the field path, never the value (if the alert cannot be written, the `dlq` path alerts) |
| robots.txt disallows the URL, or cannot be read (5xx, 403, network) | `RobotsDisallowedError` before the request, run failed, ordinary retry; a 404 robots.txt allows all |
| URL is a listed API exception (`ROBOTS_API_EXCEPTIONS` in `fetch.ts`; today only `query.wikidata.org/sparql`, owner decision 2026-12-16: no robots-allowed Wikidata route answers "who held office X") | fetched despite robots.txt (also when robots.txt cannot be read), still 1 req/s and identified; add an exception only with the owner's sign-off |
| OmniRoute unset, down, or the daily AI cap reached (Story 5.7) | the proposal is created `NEEDS_REVIEW` with `aiPending = true` and the field empty; the next run of that adapter fills it (section 4c) |
| A rule fails, a person is unmatched, or the run guard holds the run | proposals go to the Review Queue (`NEEDS_REVIEW`, Story 5.3) |
| A field marked `review` in `rules/policy.ts` gets its first value (`AffidavitCase.*`, the affidavit's assets, liabilities and case count; Story 10.5) | that proposal waits on the run's card without a failed check, so its group can be spot-checked and approved together; the run is `held` with reason `first import: <n> to review`; its other clean proposals apply. A later change of a stored value applies on its own; a case not stored before waits |
| A results Source (`electionOf` on the adapter) reads an Election that is `counting` or `declared` (election mode, Story 10.5) | the run is held only for zero items, or for more Tenures opened, closed or changed than the Election has seats, per Election; the ratios and the 80% row count do not apply to its docs. A document that had items and now has none still fails the run. Every other feed keeps the normal guard |

Every attempt writes a `ScraperRun` under the adapter's `scraperSource`; the admin observability dashboard
(`/admin/observability`) shows source health, alerts and queue depths.

Feed health (Story 13.3, D39; `lib/observability/feed-health.ts`): four rules of the alert engine, shown under Active Alerts
on `/admin/observability`, each naming its adapters:

| Rule | Fires when |
|---|---|
| `feed-failed` (critical) | the adapter's latest `UpdateRun` (any trigger) is `failed`, a schema mismatch excepted |
| `feed-schema-mismatch` (critical) | an `updater.schema-mismatch` alert is open for the adapter |
| `feed-held` (warning) | the adapter has an `UpdateRun` still `held` (it clears once reviewed) |
| `feed-silent` (warning) | the adapter's last scheduled run started more than twice the longest gap of its `cadence` ago (`cronMaxGapMs`: weekly = 14 days, daily = 2 days, every 6 h = 12 h) |

Never silent: import-only and manual-only adapters, an adapter that never ran (no anchor), and a `requiresPermission` adapter
still locked. An `expansion` adapter paused by a full Review Queue makes no run, so it shows as silent: that is meant (its data is
going stale). `cronMaxGapMs` reads day-of-week patterns only (day-of-month and month `*`); a monthly cadence is never silent until
it learns them.

---

## 4a. Review Queue (Story 5.3)

`/admin/updates` (ADMIN) lists `NEEDS_REVIEW` proposals. The service is `lib/updater/review.ts` and the API is `/api/admin/updates` (`routes/admin-updates.ts`). Every action writes an `AuditLog` row (`updates.*`), whether it succeeds or fails.

- **Approve** applies the proposal through `applyProposals` as `APPROVED`. The rules are not re-run, because approving is the human override. The applier still refuses bad rows; when it does, the item goes back to review with the reason (HTTP 422).
- **Edit then approve** may only change keys already in `after` whose value is text, boolean or null, and must keep the type. An empty value may take text or a boolean. The identity keys `personQid`, `personId`, `positionId` and `statementId` are locked. The original values are kept in `reviewNote` (`edited: {...}`). An edit that does not apply is put back. Reviewer notes are stored as `note: <text>`.
- **Reject** sets the item to `REJECTED`. A rejected or undone change does not come back while the Source repeats the same data (`turnedDown()` in `run.ts`); different data for the same item is proposed again.
- **Pick a candidate** (person proposals, and `activity` rows: the figures then go to the picked person) saves the `ExternalId` for the person hint. It is refused when the person already has another id in that system. A person create becomes `APPROVED` against the picked person, with no new row; it cannot be undone, because nothing was created. A person update is then applied to that person. An ExternalId that points at a deleted person can be re-pointed.
- **Undo** (Applied tab) calls `apply/undo.ts`.
- **Held runs** appear as one card each, with the run's guard-held proposals (the ones with no failed checks) in groups; see bulk approval below. Proposals with their own failed checks stay in the list. Reject all rejects the guard-held ones and marks the run `rejected`. A run whose guard-held proposals were all handled one by one is closed too, and its alert is resolved.
- **Runs held for their row count** (`UpdateRun.shrunk`, Story 8.8) may have no changes at all and always need the run-level decision. "Accept run" accepts the lower count (`SourceSnapshot.itemCount`), so the next run re-parses the document and passes; a count saved by a newer run is left alone. Reject all keeps the old count: the next run holds again until the source recovers.
- **Bulk approval** (Story 8.10, `spot-check.ts` and `bulk.ts`): a group is one run's guard-held proposals of one entity type, one op and one adapter label (`Proposal.group`, e.g. a State or an election).
- **Same person twice** (Story 10.6, `similar.ts` and `merge.ts`): names are compared in Postgres (`pg_trgm` over `name_key(name)` of `Person` and `PersonAlias`). The section "Same person twice" lists records with one name, compares two side by side, merges them and undoes a merge. Only an admin merges, never a run. A merge moves every row that names the dropped person (`PERSON_REFS`; a new table with a person column must be added there, a test checks it), and `MergeLog` keeps what the undo needs. The duplicate rate is in `GET /api/admin/coverage`.
  1. Start the spot-check: 10 random proposals (30 for affidavits, Story 10.10), or all when there are fewer. A group is drawn once.
  2. Approve each one. A rejection, an edit, a match to another person or an undo fails the check: the rest then appears in the review list one by one, and Reject all still covers it.
  3. Approve the rest. It goes through the applier, 200 per transaction. One that fails to apply moves to the list as `apply_failed`, with its reason in the note. After an interruption, approve again to take up what is left.
  4. The Applied tab lists the batch with Undo batch. It undoes each bulk-approved change (not the spot-checked ones) with the rules of a single undo, and lists what it could not undo. It answers 409 while a run or another undo of the same source is in progress. Undo tenures before the people they belong to.
  Approve people before their tenures: a tenure needs its person.
- Resolving a person clears the content hash of that source's `SourceSnapshot` rows and keeps their item counts, so the zero-items check and the row-count hold stay on. The next scheduled run then re-parses every doc, and held `overlap`/`person_pending`/`later_holder` tenures are re-checked.

Alerts appear in `/admin/observability` → Alerts:

| Rule | When | Resolved |
|---|---|---|
| `updater.held` (warning) | a run is held, one open alert per adapter | when that adapter has no held run left |
| `updater.review-stale` (warning) | any review item is older than 7 days; checked after every `source-sync` job | when none is |

## 4b. Manual import (Story 8.8)

For a source the updater cannot reach. An ADMIN uploads a saved file at `/admin/imports` (API: `POST /api/admin/imports`, `routes/admin-imports.ts`; checks in `lib/updater/import.ts`).

1. The API checks the upload: at most 20 MB; csv, json, html, pdf or xlsx, and a type the adapter lists in `importTypes`; extension, declared MIME type and content agree; `url` is http(s); a trial `parse()` gives at least one proposal inside the adapter's schema. Anything else is a 400 with the reason, which never quotes the file.
2. The file is written to `IMPORT_DIR` (volume `imports` on the VM) under a random name, and an `import` job goes on `source-sync`. Concurrency 1 there keeps it apart from a scheduled run of the same adapter. A file already processed for the same key is refused (400), because the run would skip it.
3. The worker runs the normal pipeline (`runAdapter` with `docs`): schema, redaction, rules, guards, apply or Review Queue. The file is deleted after the run, whatever its result.

The `UpdateRun` has `trigger: "import"` and `importMeta` (file name, size, sha256, url, key, uploader). The `Source` gets its `lastFetchedAt`, and every attempt writes an `updater.import` `AuditLog` row. The document key defaults to the file name without its extension; use the same key each time, because the 80% check compares with the previous parse of that key. `wikidata-offices` needs the office QID as key and takes the saved SPARQL JSON result. `hand-entry` takes its own JSON format (section 2).

## 4c. AI fields (Story 5.7) {#ai}

AI is used only for plain-language summaries (Bill, Act, Constitution Bench case) and as a fallback to read a judgment's bench size and date (NFR-7). Facts come from deterministic parsing. The one wrapper is `backend/src/lib/updater/ai.ts`:

```ts
aiComplete({ purpose: "summary" | "judgment", prompt: string, maxTokens: number }): Promise<string | null>
summarize(kind: "bill" | "act" | "case", sourceText: string): Promise<string | null>   // plain language, ≤ 120 words, ≤ 2,000 chars, no opinion
readJudgmentFields(pdfText: string): Promise<{ benchSize: number | null; dateDecided: string | null } | null>
// *Result forms (aiCompleteResult, summarizeResult, readJudgmentFieldsResult) also say why there is no output:
// "off" | "cap" | "unreachable" | "invalid"
```

`summarize` and `readJudgmentFields` are the only callers of `aiComplete`, and feeds call neither: **a feed marks fields, the runner fills them.**

1. Build the schema with AI allowed: `proposalSchema(entityType, op, after, person, true)` (5th argument). `checkAdapter` refuses it on a `latestWins` adapter: its open rows are superseded every run and would spend the cap again.
2. In `parse()`, add `ai` to the proposal (`AiRequest`, `types.ts`). The summary field is always `summary`, since no other field may take AI text:

```ts
{ entityType: "bill", op: "create", matchKey, after: { title, status }, sourceUrl,
  ai: [{ kind: "bill", field: "summary", text: billText }] }        // after.summary = summary
// Constitution Bench case without bench or date in the listing:
  ai: [{ kind: "case", field: "summary", text }, { kind: "judgment", text: pdfText }]  // fills after.benchSize / after.dateDecided only where null or absent
```

3. The adapter's strict `after` schema must not require `summary` (it is absent at parse). Its applier must accept `summary: null`: while the summary is pending the runner sets it to null, so a reviewer can write one by hand.

What the runner does:
- **When.** It calls AI only for proposals that survive dedup and the no-op check, so a repeat costs nothing.
- **Always reviewed.** Every proposal with `ai` gets the failed check `ai_review` and goes to `NEEDS_REVIEW`. It is never part of a held run's bulk group (`HELD_ROW` needs no failed check) and is never superseded by a re-parse. `aiGenerated = true` once output is written; `aiPending = true` while a request is not done.
- **Stored.** `ChangeProposal.aiInput` holds the requests with `done`, `tries` and `gaveUp`, and their text as the model gets it (12,000 characters for a summary, 8,000 for a judgment). `aiKeys` lists the keys AI writes.
- **Dedup.** Those keys are ignored when a re-parse is compared with open or turned-down proposals, also where the adapter sets them itself. A changed listing does not re-propose open items.
- **Later fill.** Each run first fills its source's pending proposals (still `NEEDS_REVIEW`), even when no doc changed. `counts.aiFilled` in the run log.
  - A bad answer (empty, cut off by the token limit or not ending a sentence, over 2,000 characters, unreadable JSON, HTTP 400/413/422) is a try. After 3 tries the request is given up (done, nothing written) and the row leaves `aiPending`. A bad row does not stop the next.
  - A field already written (a reviewer's edit) is never overwritten. The write only lands while `after` is what the fill read.
- **Breaker.** After the first `off`, `cap` or `unreachable` (network, timeout, 5xx, 429, auth, Redis) in a run, no more AI calls are made in that run; the rest stay pending.
- **Privacy.** `text` is official text only (bill, act, judgment). The runner passes it through `redactPII()` before it is stored or sent, like `freeTextFields`, and the privacy test skips it.

Review (`/admin/updates`):
- The card shows "AI-generated" or "AI summary pending", and "What the model read" (first 1,000 characters).
- `POST /api/admin/updates/:id/approve` takes `afterHash` (from the list, `afterHash` per row). It answers 409 `{ error: "Changed" }` when `after` changed since it was shown, for example by a late fill.
- A proposal still `aiPending` is refused with 409 unless the body has `allowPending: true`. The UI's "Approve without AI field" sends it.

Limits and setup:
- **Cap.** Redis key `ai:calls:<UTC date>`. `AI_DAILY_CALL_CAP` attempts per day: default 50 when unset or not a number, `0` means no calls. The Redis check times out after 2 s and fails closed.
- **Off.** With any of `OMNIROUTE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_MODEL` empty, AI is off (logged once). Provider timeout: 60 s. Never throws.
- **VM.** The worker joins the external `ai-gateway` network (`docker network create ai-gateway` on a fresh host; it exists on this VM). `OMNIROUTE_URL=http://omniroute:20128/v1` and a key from the OmniRoute dashboard (Endpoints) go in the deploy clone's `backend/.env`.

## 5. Adding an adapter

1. Implement `SourceAdapter` (`backend/src/lib/updater/types.ts`) in `backend/src/lib/updater/adapters/<id>.ts`: `id` (kebab-case), `cadence` (5-field cron), a strict Zod `schema` for the proposals `parse()` returns (`proposalSchema()` in `contract.ts`; `.strict()` everywhere, aliases as `after.aliases` via `aliasSchema`), `fetch()`, `parse(doc)`, `recordCounts()` for the run guard, `expectsItems`, and `freeTextFields` (top-level `after` keys holding free text; the runner passes them through `redactPII()`). The runner rejects any proposal outside the schema.
   Network access is only through `httpGet` (`fetch.ts`): at most 1 request/s per host (a `Crawl-delay` raises it, cap 30 s), `robots.txt` read once per origin and cached 24 h (first 512 KB; our `LokTantraUpdater` group, else `*`, same-agent groups merged), redirects followed by hand (at most 5) with each hop checked against its own robots.txt and host gap, `User-Agent` = project name and URL only. No conditional GET or in-fetch retries: the content hash and the queue retries cover them.
2. Add rules for any new entity type in `backend/src/lib/updater/rules/` and an applier in `apply/`.
3. Add it to `ADAPTERS`. The worker registers its schedule at the next start and removes schedules of adapters taken out.
4. Add the adapter to `FIXTURES` in `adapters/__tests__/privacy-allowlist.test.ts` (the test fails until it has fixtures): `parse()` output must carry no phone, email, address, Aadhaar or PAN outside `freeTextFields` (a string, or a list of rows of strings).
5. Optional (Story 8.8): `importTypes` to allow manual imports (pdf and xlsx arrive as `doc.bytes`, text types as `doc.body`), `importKey` when `parse()` depends on the document key, `expansion: true` for a new State or District config that should pause while the Review Queue is full.
6. Test `parse` with saved source responses in `adapters/__fixtures__/` (no live network in tests).
