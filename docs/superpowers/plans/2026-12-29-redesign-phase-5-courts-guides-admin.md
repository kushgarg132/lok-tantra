# Courts, Administration, Guides, Record pages and Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every remaining page gets the new design, nothing on them is typed in without a source, and the old look and its code are gone.

**Architecture:** Courts and Administration move under Power and read our own judge and office records; the few typed facts they need live in two shared files, each with a source. Guides become one list page and one page per guide, written as data. Person, office, place and group pages keep their data and get a new layout. Admin is restyled only. The last task deletes old components, classes, stores and API routes.

**Tech Stack:** Next.js 16, React 19, Tailwind 4 on Astryx tokens, Fastify 5, Prisma, Vitest, Playwright. No new dependency; Zustand and React Query go if nothing uses them at the end.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md`, sections 4, 6, 7, 8 and 10. "For the owner" below settles what the spec left to each phase's plan.

## For the owner

**What I found on today's pages (2026-12-29)**

| Page | Problem |
|---|---|
| Simulator, "Coalition" | Tells the visitor "Your party (BJP) won 240 seats" and lets them trade ministries for support. Not neutral |
| Simulator, "Confidence motion" | The way to win votes is to promise funds and posts to MPs |
| Simulator, "Amendment" | A typed list of "BJP-ruled States" decides who ratifies |
| Learn | The 5 paths and 54 modules in the database are all empty. The visible lessons are typed in without sources, some with loaded titles ("India's Darkest Hour") |
| Courts and Administration | The appeals chart and police powers cite the old criminal procedure code (CrPC), replaced on 1 July 2024. Citizen Action still cites its Section 144 |
| Courts | A drawn "judgment graph", benches and judges' names typed by hand |
| Administration | Roles in the Prime Minister's Office, ministries and police ranks typed by hand, without sources |

**What replaces them**

| Page | Shows | From |
|---|---|---|
| **Courts** (`/power/courts`) | How a case climbs from district court to High Court to Supreme Court; all 25 High Courts with seat, States, benches, Chief Justice, and judges on our record; the five writs | The Constitution, the new procedure code (BNSS), our own judge records, the Department of Justice list |
| **Administration** (`/power/administration`) | Two ladders, Union and State to village; the three All India Services; the ministries with their ministers | Article 312, official manuals, our own minister records |
| **Guides** (`/guides`) | Six "how to" guides: use RTI, register to vote, file a grievance, file a public interest case, protest lawfully, stand for election | The Act or the official portal, named under each step |
| | Two "how it works" guides: how a bill becomes law, how the Constitution is amended | The Articles |
| | Eight short lessons (Constitution, federalism, elections, courts, Parliament, executive, emergency, ethics), with up to five questions each. Today's RTI, PIL and lawmaking topics are covered by the guides above | The Articles; a question stays only if a named Article answers it |
| **Person, office, place, group** | Same facts, new layout with photos. Still hidden until the launch | Unchanged |
| **Coverage, legal, shared answers, error report** | Same content, checked against the new design | Unchanged |
| **Admin** | Same functions, new look, no emoji icons, phone layout | Unchanged |

**What goes away**

- The coalition and confidence simulators, and the ruling-party list. **Task 1 takes these off the live site first, on its own.**
- The empty learning paths, the intermediate, advanced, UPSC and research levels, progress scores, and quiz questions no Article answers.
- Courts: judgment graph, list of largest benches, judicial review panel (it repeats the Articles). Landmark cases stay under Constitution.
- Administration: roles in the Prime Minister's Office, police ranks, district powers, the policy flow.
- Old addresses redirect: `/judiciary`, `/bureaucracy`, `/learn`, `/simulator`, `/citizen-action`.
- Old API addresses that no page of ours uses (list in Task 9). Anyone outside who reads them would get an error.

**Kept as it is, for a later decision by you:** the graph database (Neo4j). No page uses it since phase 3. It costs about 1 GB of memory. Removing it means changing the data updater, so it deserves its own small plan.

**Two releases:** 5a after Task 5 (Courts, Administration, Guides), 5b after Task 9 (record pages, Admin, clean-up). You see pictures and are asked before each. Task 1 goes live with your approval of this plan.

## Global Constraints

- First-load script at most 204,800 bytes on every public page touched; largest paint at most 2.5 s; layout shift at most 0.1; main thread blocked at most 200 ms.
- Astryx components only behind `dynamic()`; text of the interface in `frontend/messages/en.json`; no `saffron`, `navy`, `chakra` or `slate` class and no party name or colour in a guide.
- No typed fact without a source on the same page. A fact that could not be checked is not shown.
- Criminal procedure is cited from the Bharatiya Nagarik Suraksha Sanhita, 2023; no CrPC, IPC or Evidence Act section as current law.
- Facts are read only through `lib/data/*` with `withSuppression()`. Judges other than Chief Justices, and every page behind `COVERAGE_PUBLIC`, stay hidden until launch. No column, sort or export names criminal cases on group pages (P6).
- The admin area keeps every function, `requireRole` guard and existing test.
- No request to `www.eci.gov.in` or `old.eci.gov.in`; respect robots.txt; a source that refuses is read by hand or left out.
- Works at 390, 768 and 1440 px, in both themes, by keyboard; tap targets at least 44 px; `prefers-reduced-motion` respected.
- Release order as in `docs/deployment.md`: backend and data first, `main` last. No old API route is removed in the same release that stops using it.

## Review Focus

- A High Court with no Chief Justice on record, or an acting one: says so, never shows a blank or the previous one as current.
- A High Court for several States (Gauhati, Punjab and Haryana, Bombay) is one row, found by the name of each of its States.
- An old address with something after it (`/learn?x=1`, `/judiciary/`) still lands on its new page, not on a 404.
- A person page with a very long name, no photo, no party and only past offices, on a phone, before and after launch.
- An admin with a slow or failing backend: a rejected approval or hide shows its error and keeps what was typed.

---

### Task 1: Take the party simulators off the live site

**Files:** Modify `frontend/src/components/simulator/LawmakingSimulator.tsx`, `ConstitutionalAmendmentSim.tsx`; Delete `CoalitionNegotiationSim.tsx`, `ConfidenceMotionSim.tsx`; Test `frontend/src/components/simulator/__tests__/neutral.test.ts`

- [x] **Step 1:** Failing test: no file in `components/simulator` contains a party name from `shared/src/data/ls-2024.json` or the words "ruled"; the simulator lists exactly the bill and the amendment.
- [x] **Step 2:** Run `npx vitest run src/components/simulator` in `frontend/`. Expected: FAIL naming `CoalitionNegotiationSim.tsx`.
- [x] **Step 3:** Delete the two files and their cards; replace the ruling-party shortcut by "select half the States". Run again. Expected: PASS.
- [x] **Step 4:** Whole frontend suite, build, commit `fix(simulator): …`, release to `main` alone, check `/simulator` live.

### Task 2: Checked facts for Courts and Administration

**Files:** Create `shared/src/data/courts.ts`, `shared/src/data/administration.ts`; Test `backend/src/lib/data/__tests__/institution-facts.test.ts`

**Interfaces:** Produces
- `type Sourced = { label: string; quote?: string; article?: string; url: string }`
- `HIGH_COURTS: { key: string; name: string; seat: string; states: string[]; benches: string[]; strength: number | null; source: Sourced }[]` (`key` as in the office catalogue, `hc.allahabad`)
- `COURT_STEPS: { id: "magistrate" | "sessions" | "civil" | "high" | "supreme"; title: string; hears: string; appealTo: string | null; source: Sourced }[]`
- `WRITS: { name: string; meaning: string; use: string; source: Sourced }[]`
- `LADDERS: { union: Rung[]; state: Rung[] }`, `Rung = { title: string; does: string; source: Sourced }`; `SERVICES: { name: string; short: string; source: Sourced }[]`

- [x] **Step 1:** Failing tests: 25 High Courts, every key exists in `office-catalogue.json`, every State code covered exactly as in `lib/data/high-courts.ts`; five writs; three services; every entry has a source with an `https` address; every `article` quote is in `constitution.json` (reuse `flat()` of `constitution-text.test.ts`); no "CrPC", "IPC", "Section 144".
- [x] **Step 2:** Run it. Expected: FAIL, modules missing.
- [x] **Step 3:** Fill the files from the Constitution, the BNSS and CPC texts, the Department of Justice's list of judge strength, Article 312 and the manuals of DoPT. A strength without a dated official list is `null`; a rung without a source is left out. Record each source and what was left out in the ledger.
- [x] **Step 4:** PASS, commit.

### Task 3: Courts page

**Files:** Create `frontend/src/app/power/courts/{page,loading}.tsx`, `frontend/src/components/power/{Courts,HighCourtFinder}.tsx`; Modify `backend/src/routes/views/judiciary.ts` (new `GET /api/views/courts`), `next.config.mjs`; Test beside each

**Interfaces:** Consumes Task 2. Produces `CourtsView = { supreme: { chief: Holder | null; judges: number | null }; high: { key: string; chief: Holder | null; acting: boolean; judges: number | null }[]; asOf: string | null }`.

- [x] **Step 1:** Failing route tests: suppression hides a Chief Justice's name; an acting Chief Justice is marked; `judges` counts current terms only and is null when that court's list was never loaded; no other judge's name in the answer while `COVERAGE_PUBLIC` is off.
- [x] **Step 2:** Failing page tests: ladder in order with its sources; 25 rows; finder matches name, seat and every State; "No Chief Justice on our record" wording; link to `/power/hierarchy?chart=courts` and `/constitution?show=cases`.
- [x] **Step 3:** Build. Ladder as an ordered list with a line, High Courts as a table that becomes cards at 390 px. Tests PASS.
- [x] **Step 4:** `/judiciary` redirects, checked in `redirects.test.ts`. Commit.

### Task 4: Administration page

**Files:** Create `frontend/src/app/power/administration/{page,loading}.tsx`, `frontend/src/components/power/Administration.tsx`; Modify `next.config.mjs`; Test beside it

**Interfaces:** Consumes Task 2 `LADDERS`, `SERVICES` and the existing `GET /api/views/hierarchy?chart=union` for ministries and ministers. No new route.

- [x] **Step 1:** Failing tests: both ladders with a source per rung; three services; ministries come from the chart's `ministries`, sorted by name, each with its minister or "No minister on our record"; page still shows the ladders when the backend is down.
- [x] **Step 2:** Build, PASS. `/bureaucracy` redirects. Power gets a sub-navigation: Offices, Hierarchy, Courts, Administration (`aria-current` on the open one, 44 px targets, scrolls sideways at 390 px).
- [x] **Step 3:** Commit.

### Task 5: Guides, review and release 5a

**Files:** Create `shared/src/data/guides.ts`, `frontend/src/app/guides/{page,loading}.tsx`, `frontend/src/app/guides/[slug]/page.tsx`, `frontend/src/components/guides/{GuideList,Guide,Questions}.tsx`; Modify Home and `SiteFooter` (links), `next.config.mjs`; Test beside each

**Interfaces:** Produces
- `Guide = { slug: string; kind: "do" | "how" | "lesson"; title: string; lead: string; facts?: { cost?: string; time?: string }; steps: { title: string; text: string; source: Sourced }[]; template?: string; questions?: { ask: string; options: string[]; answer: number; why: string; article: string }[] }`
- slugs: `rti`, `vote`, `grievance`, `pil`, `protest`, `contest`; `bill`, `amendment`; lessons `constitution`, `federalism`, `elections`, `judiciary`, `legislature`, `executive`, `emergency`, `ethics`.

- [x] **Step 1:** Failing data tests: 16 unique slugs; every step has a source; every question names an Article that exists and has one right answer in range; no party name; no old criminal code; no "!".
- [x] **Step 2:** Write the guides. Each step is checked against the Act or portal named beside it on the day it is written; a cost or time that cannot be confirmed is left out. Lessons: at most 200 words each. PASS.
- [x] **Step 3:** Failing page tests: list grouped as "Do something", "How it works", "Learn the basics"; steps numbered; template with a copy button that says "Copied"; a question answers in place, by keyboard, and says why; unknown slug is a 404.
- [x] **Step 4:** Build, PASS. `/citizen-action`, `/learn` and `/simulator` redirect to `/guides`. Commit.
- [x] **Step 5:** Checks of spec section 10 on the new pages; pictures at 390, 768 and 1440 px in both themes; Unslop pass; sizes into spec section 8.
- [x] **Step 6:** Show the owner pages and the list of facts left out. Release 5a only after a yes.

### Task 6: Person, office, place and group pages

**Files:** Modify `frontend/src/components/coverage/{PersonTemplate,OfficeTemplate,PlaceTemplate,PlacePicker,GroupTemplate,GroupTable,ReportError,ProvenanceLine,badges}.tsx`, `backend/src/lib/data/office.ts`; Test: the existing files in `coverage/__tests__` and `backend/src/routes/__tests__/office-view.test.ts`

- [x] **Step 1:** Failing backend test: a hidden party's name is not in the office view (known gap in `lib/data/office.ts`). Fix, PASS.
- [x] **Step 2:** Failing layout tests: Person opens with photo or initials, name, current office and since when, then sections in the same order for every party; sources fold into one "Sources and dates" line per block but stay on the page; Office shows holder, then earlier holders as a dated list; Place shows seats and leadership as cards; the group table becomes cards at 390 px.
- [x] **Step 3:** Build with the tokens and `PersonPhoto` in use; every existing test stays green, the P6 tests unchanged.
- [x] **Step 4:** Look at each with `COVERAGE_PUBLIC=true` on the test copy: a minister, an MP, a judge, a person with only past offices, an office with no holder, a State, a constituency, a council. Malformed `?code=tn` on `/power/hierarchy` answers 404. Commit.

### Task 7: Coverage, legal, shared answer and report pages

**Files:** Modify `frontend/src/components/coverage/CoverageReport.tsx`, `components/legal/*`, `app/a/[slug]/page.tsx`, `app/report/[token]/page.tsx`, `app/photo-credits/page.tsx`, `app/error.tsx`, `components/moderation/FlagContent.tsx`

- [x] **Step 1:** Run the picture, axe, overflow and tap-size check on each. List every fault in the ledger.
- [x] **Step 2:** For each fault a failing test where one is possible, then the fix. `FlagContent` moves to the new tokens. Commit.

### Task 8: Admin

**Files:** Modify `frontend/src/app/admin/**/page.tsx`, the 16 files of `frontend/src/components/admin/`; Create `frontend/src/components/admin/AdminNav.tsx`, `frontend/src/app/admin/layout.tsx`; Test: existing six files plus `admin-nav.test.tsx`

- [x] **Step 1:** Failing tests: the nav lists the same eight destinations as today's cards with `aria-current`; no emoji and no old colour class in `components/admin` or `app/admin`; no scene on admin pages; a failed approve, hide, import or merge shows the error and keeps the form.
- [x] **Step 2:** Restyle with solid surfaces and denser spacing; tables scroll inside their own box at 390 px; dangerous actions keep their confirmation. No request, field or guard changes: the six existing test files pass without edits other than class names.
- [x] **Step 3:** Walk each screen as a test admin on the test copy: approve, reject, undo, import, hide, unhide, merge, resolve a report. Commit.

### Task 9: Remove the old, review and release 5b

**Files:** Delete `components/{judiciary,bureaucracy,learn,simulator}`, `app/{judiciary,bureaucracy,learn,simulator,citizen-action,dev}`, `store/`, `shared/src/data/learn/`, `shared/src/data/lok-sabha-results.ts`; Modify `globals.css`, `lib/constants.ts`, `package.json`, `CLAUDE.md`; backend routes below

- [ ] **Step 1:** Failing test `no-old-look.test.ts`: no `saffron`, `navy`, `chakra`, `ashoka`, `slate-`, `glass-` or `card-` class in `frontend/src`, no import of `zustand` or `@tanstack/react-query`.
- [ ] **Step 2:** Delete until it passes; remove unused packages, messages, and the `dark` class once nothing needs it.
- [ ] **Step 3:** Backend: read the Nginx access log since release 5a, then remove `/api/{timeline,parties,institutions,simulator,learn,citizen-action,bureaucracy,judiciary,elections}`, `/api/representatives/discover`, the views `/api/views/{judiciary,bureaucracy,learn,citizen-action,timeline}` and their readers in `lib/data`. A route with an outside reader stays and is listed for the owner. If less than a day has passed since release 5a, this step ships later on its own (pages held in caches may still ask). No table is dropped. `/api/graph` stays.
- [ ] **Step 4:** `seed.ts` no longer loads learning paths or typed courts; both seeds still run twice on a fresh database.
- [ ] **Step 5:** Whole suites, type checks, lint, boundaries, build, browser tests including admin sign-in on phone and desktop, Lighthouse on every public page, sizes into spec section 8.
- [ ] **Step 6:** One independent review of the whole branch, one fix pass, ledger closed.
- [ ] **Step 7:** Show the owner the pages. Release 5b only after a yes. Then the live walk, clean-up of worktrees `redesign-p2` and `redesign-p3` after asking, and the project notes.
