# Your area, Constitution and Elections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The three remaining main places get the new design, and every figure on them comes from a named official record.

**Architecture:** Typed-in tables are replaced before the pages are drawn. A script turns the Election Commission's 2024 report into one checked data file, and the backend views read that file, our own member records and the stored assembly results. Each page is a server-rendered summary with one small client part for search or filtering.

**Tech Stack:** Next.js 16, React 19, Tailwind 4 on Astryx tokens, Fastify 5, Prisma, Vitest, Playwright. No new dependency; D3 is removed.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md`, sections 4, 6, 7, 8 and 10. "For the owner" below settles what the spec left to each phase's plan.

## For the owner

**What I found on today's pages (2026-12-29)**

| Page | Problem |
|---|---|
| Funding, "MP Affidavits" | 15 entries that belong to no real person ("MP, Western UP (BJP)", assets 612 crore). Removed from the live site on 2026-12-29, with the influence map and the constituency table. The page calls them "composite/illustrative" in 10-pixel text and names ADR as the source |
| Funding, "Influence Map" | Lines from parties to policies ("Awarded contracts", "Clearances") without a source |
| Elections, "Constituencies" | Typed by hand, with errors. It says Nikhil Kumaraswamy won Mandya; the Election Commission's report says H. D. Kumaraswamy, 851,881 votes. Votes for Azamgarh and Indore are wrong too |
| Elections, "Rajya Sabha" | Typed by hand; it says 88 BJP members, our own member record has 117 |
| Elections, "Coalitions" | One of three typed sets of alliance totals that disagree with each other |
| Parties | A left-to-right "ideology spectrum" with no source |
| Constitution | 127 Articles, at least one of them shortened |

**What replaces them**

| Shown | From | Checked |
|---|---|---|
| Lok Sabha 2024: seats, vote share, and all 543 results with winner, runner-up and margin | Election Commission report 33 (already on this server) | Read today: 542 contested seats and Surat (uncontested), BJP 240 with Surat, INC 99 |
| Rajya Sabha today, by party | Our own member record, with its date | Yes |
| Assembly elections 2022 to 2026, seats by party | The Election Commission reports already loaded | Yes. Seat totals become public; names of MLAs stay behind the launch flag |
| Earlier Lok Sabhas: seats, largest party, turnout | Each row checked against the Election Commission's report; a row that cannot be checked is left out | Task 2 |
| Electoral bonds: received by party, largest buyers | The Election Commission's published bond files; a row that cannot be checked is left out | Task 2 |
| The full text of every Article | The Legislative Department's official edition | Task 5 |

**What goes away**

- Funding: MP affidavits, influence map, sector flows. Real affidavits come with the ADR permission.
- Elections: coalitions, State turnout, the constituency table typed by hand, the party tracker for four parties.
- Parties: the ideology spectrum, ideology labels, history blurbs, party presidents. The rest becomes a table on Elections; `/parties` leads there.
- Constitution: the graph, the separate AI search (Ask does this), key-concept tiles, and the comparison tables that repeat the Articles.
- Party colours, on every page. Parties are text and neutral dots.

**How the pages look**

- **Your area** opens on one PIN code field, with State and name as the other two ways. The answer is four equal cards: MP, MLA, Chief Minister, Governor, with photo, name, party as text and source. The MLA card says "Not published yet" until launch.
- **Constitution** is a reader: Parts on the left, the Article in the middle, its cases and explanation on the right. On a phone it is one column with a "Parts" sheet. Filters: Rights, Duties and principles, Amendments, Cases, Doctrines. Acts and Bills are a second tab.
- **Elections** opens with the 2024 result as one large seat chart and a table, then find your seat, States, Rajya Sabha, earlier elections, and money.

## Global Constraints

- First-load script at most 204,800 bytes on `/me`, `/representatives`, `/constitution`, `/elections`; largest paint at most 2.5 s; layout shift at most 0.1; main thread blocked at most 200 ms.
- Astryx components only behind `dynamic()`; text in `frontend/messages/en.json`; no `saffron`, `navy`, `chakra` or `slate` class and no party colour in new code.
- No figure without a source line on the same page. A figure that could not be checked is not shown.
- Facts are read only through `lib/data/*` with `withSuppression()`. MLA names, place pages and `/me` place data stay behind `COVERAGE_PUBLIC`.
- Every House total equals its real strength, and a test fails when it does not.
- Works at 390, 768 and 1440 px, in both themes, by keyboard; tap targets at least 44 px; `prefers-reduced-motion` respected.
- Every old address redirects: `/acts`, `/parties`, `/funding`, `/representatives` (when launched), and `/constitution?article=75` still opens Article 75.

## Review Focus

1. A PIN code that covers two constituencies, or none: the visitor chooses, or is told plainly; never a wrong MP.
2. A seat vacated or won in a bye-election since 2024: Elections says "elected in 2024", Your area shows who sits now.
3. `?article=` with an unknown, repealed or lettered number ("31", "21A", "999"): the reader opens at the start with a short notice, or shows "Repealed".
4. Two constituencies with one name (Aurangabad in Bihar and Maharashtra): the State is always shown.
5. The backend is slow or down: each page says what could not be loaded and still shows its own text.

---

### Task 1: The 2024 result as one checked file

**Files:** Create `backend/scripts/build-ls-2024.ts`, `shared/src/data/ls-2024.json`, `shared/src/types/views/ls-results.ts`; Test `backend/src/lib/data/__tests__/ls-2024.test.ts`.

**Interfaces:**
- Consumes: `readReport(bytes, isState): Promise<ReportSeat[]>` in `adapters/eci-stats/read.ts`, abbreviations in `eci-stats/parties.json`.
- Produces: `LsResults { source: { url: string; name: string }; parties: { code: string; name: string; seats: number; share: number }[]; seats: LsSeat[] }`, `LsSeat { state: string; no: number; name: string; winner: string; party: string; votes: number | null; runnerUp: string | null; runnerUpParty: string | null; margin: number | null }`.

- [ ] **Step 1:** Tests: 543 seats; party seats add up to 543; BJP 240, INC 99, SP 37, AITC 29; shares total 100 ± 0.1 with NOTA; Mandya is H. D. Kumaraswamy, JD(S), 851,881; Surat is uncontested with `votes: null`; every State's seat count equals its `PC` Jurisdictions in the fixture; no party code without a written-out name.
- [ ] **Step 2:** Run them: fail, no file. **Step 3:** Write the script (Surat is added from the Election Commission's own result, with its address in a comment). **Step 4:** Run: pass. **Step 5:** Commit.

### Task 2: Check the older figures

**Files:** Create `shared/src/data/ls-history.ts`, `shared/src/data/electoral-bonds.ts`; Test `backend/src/lib/data/__tests__/checked-figures.test.ts`.

**Interfaces:** Produces `LS_HISTORY: { year: number; seats: number; largestParty: string; largestSeats: number; turnout: number; source: string }[]`, `BONDS: { parties: Row[]; buyers: Row[]; source: string }` with `Row { name: string; crore: number }`.

- [ ] **Step 1:** Test: every row has an `eci.gov.in` source; years are unique and ascending; `largestSeats < seats`.
- [ ] **Step 2:** Read each row in its report. Leave out what cannot be read, and list it in the ledger for the owner. **Step 3:** Pass, commit.

### Task 3: Elections

**Files:** Modify `backend/src/routes/views/elections.ts`, `shared/src/types/views/elections.ts`, `frontend/src/app/elections/page.tsx`; Create `backend/src/lib/data/house-parties.ts`, `frontend/src/components/elections/{SeatChart,SeatFinder,ResultTable,MoneySection}.tsx`; Delete the old panels, `shared/src/data/funding`, `shared/src/data/lok-sabha-results.ts`, `components/funding`, `app/funding`, `app/parties`; redirects in `next.config.mjs`.

**Interfaces:**
- Consumes: `LsResults`, `LS_HISTORY`, `BONDS`.
- Produces: `ElectionsView { ls: Omit<LsResults, "seats">; rs: { parties: { name: string; seats: number }[]; total: number; asOf: string }; assemblies: { state: string; year: number; total: number; parties: { name: string; seats: number }[] }[]; history: typeof LS_HISTORY; bonds: typeof BONDS }`; `GET /api/views/elections/seats?state=&q=&limit=&offset=` returning `{ items: LsSeat[]; total: number }`.

- [ ] **Step 1:** Backend tests: Rajya Sabha and assembly totals never exceed the House's strength; vacant seats are counted as vacant; a suppressed Tenure is not counted; the seats route filters by State and name, `limit` at most 100, 400 on bad input; no candidate name in the assembly part.
- [ ] **Step 2:** Fail, build, pass. **Step 3:** Page tests: seat chart has a text table with the same numbers; no inline colour from data; "elected in 2024" wording; the three failure texts. **Step 4:** Fail, build, pass. **Step 5:** Redirect tests for `/funding` and `/parties`. **Step 6:** Commit.

### Task 4: Your area

**Files:** Modify `frontend/src/app/{me,representatives}/page.tsx`, `backend/src/routes/representatives.ts`; Create `backend/src/lib/data/my-area.ts`, `frontend/src/components/area/{AreaFinder,AreaCards}.tsx`; Delete `RepresentativeDiscovery.tsx`.

**Interfaces:** Produces `GET /api/views/area?pin=|pc=|state=` returning `AreaView { choices: { code: string; name: string; state: string }[]; cards: { role: "mp" | "mla" | "cm" | "governor"; status: "held" | "vacant" | "unknown" | "unpublished"; name: string | null; party: string | null; photo: Photo | null; since: string | null; sourceUrl: string | null }[] }`. Both pages draw the same component; the address keeps the choice, so Back and sharing work.

- [ ] **Step 1:** Tests: one constituency gives four cards; two give choices and no cards; none gives an empty `choices` and a plain message; before launch the MLA card is `unpublished` and carries no name in the JSON; a Union Territory without an assembly has no Chief Minister card. **Step 2:** Fail, build, pass. **Step 3:** Commit.

### Task 5: The full text of the Constitution

**Files:** Create `backend/scripts/read-constitution.ts`, `backend/prisma/data/constitution.json`; Modify the seed `prisma/seed-constitution.ts`; Test `backend/src/lib/data/__tests__/constitution-text.test.ts`.

**Interfaces:** Produces `{ edition: string; url: string; articles: { number: string; part: string; title: string; text: string; repealed: boolean }[] }`; the seed updates `title` and `text` and leaves our explanations and links alone.

- [ ] **Step 1:** Tests: Articles 1 to 395 are present or marked repealed; 21A, 51A, 239AA and 300A exist; no text contains "…" or "[" from an abridgement; every quote in `office-links.ts` and `hierarchy-links.ts` is found in its Article's text. **Step 2:** Fail, build, pass. **Step 3:** Compare 20 Articles picked at random with the PDF by eye. **Step 4:** Commit. Live data changes only at release, after `backup-db.sh pre-constitution`.

### Task 6: The Constitution reader, with Acts

**Files:** Modify `frontend/src/app/constitution/page.tsx`, `backend/src/routes/views/constitution.ts`; Create `frontend/src/lib/constitution/reader-model.ts`, `frontend/src/components/constitution/{Reader,PartsNav,ArticleSide,ActsList}.tsx`, `app/constitution/acts/page.tsx`; Delete the nine old panels, `app/acts`, and the `d3` packages.

**Interfaces:** Produces `GET /api/views/constitution` (Parts, numbers and titles only, no text) and `GET /api/views/constitution/article/:number` (text, explanation, cases, related Articles); `readerAt(index, params): { article: string; notice: "unknown" | null }`.

- [ ] **Step 1:** Model tests: "75", "21A", lower case "21a", "999", none; next and previous follow the Constitution's order ("21", "21A", "22"). **Step 2:** Page tests: filters show counts; "20 of 106 amendments" wording; repealed Article; title and address change with the Article. **Step 3:** Fail, build, pass; script size on the page under the limit. **Step 4:** Commit.

### Task 7: Review and release

- [ ] **Step 1:** All suites, type checks, lint, boundaries, build; browser walk of the spec's journey 4.3 step 5; screenshots at 390, 768, 1440 in both themes; Unslop pass; Lighthouse on the four pages; sizes into spec section 8.
- [ ] **Step 2:** One whole-branch review by a fresh reviewer; one fix pass.
- [ ] **Step 3: Owner's gate.** Screenshots and the list of rows left out in Task 2. No page goes live before approval.
- [ ] **Step 4:** Backup, backend, Constitution seed, pages, live walk.

---

## Not in this plan

- Loading all 8,000 candidates of 2024 as people: the results file needs only winners and runners-up.
- Lok Sabha results by constituency before 2024: only the 2024 report is on this server.
- Place, person and office pages, Courts, Administration, Guides, Admin: phase 5.
