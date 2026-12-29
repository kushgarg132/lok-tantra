# Redesign Phase 3: Home and Power Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the graph with a board of twelve offices at `/power` whose links are checked facts, and give Home the PIN lookup, today's holders and one Article.

**Architecture:** One typed file holds every link, removal rule and term with its quote and source. A new Postgres view, `GET /api/views/power`, returns the twelve offices with all their terms and the dated events. The browser resolves any date itself with the shared tenure rules, so moving the slider needs no request. The old explorer, its store and its libraries are deleted.

**Tech Stack:** Next.js 16.5.1 (App Router), React 19.3.1 (`ViewTransition`), Tailwind 4 on Astryx tokens, Vitest (node environment, `react-dom/server`), Playwright with axe, Lighthouse CI, Fastify 5, Prisma, Neo4j.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md` (sections 4, 5, 6, 7, 8, 10); approved layouts in `docs/superpowers/specs/assets/refract-dusk/comp.html`

## For the owner: read before approving

**What goes away.** Old addresses keep working through redirects.

| Page | Dropped | Why | Kept, and where |
|---|---|---|---|
| `/power-explorer` | The graph, drag and zoom, expanding boxes, the 3-snap sheet | Replaced by the board | Holders, each office's powers, Articles, removal, date slider, search: `/power`. The holder's declared cases and assets are not on the board; they belong to the person's page `/p`, public once `COVERAGE_PUBLIC` is on |
| `/graph` | Alliance map, power tree, election heatmap | Alliance totals have no dated source and disagree with other pages; the tree repeats the board; the heatmap repeats Elections | Nothing |
| `/atlas` | Bubble map of States | Built from an undated static file | Nothing now. State pages arrive with Your area (phase 4) |
| `/timeline` | The page and its category filter | | All 21 events become named stops on the Power slider, with their text |
| `/democracy-live` | "Live" ticker, toasts, invented event stream, hard-coded sessions, court cases, election updates and ordinances | The stream is a simulation, not news | The 74 stored bills move to `/acts` |

**One change from the spec (5.3).** The spec takes holders from `GET /api/graph/temporal`. That graph has no Lok Sabha or Rajya Sabha, returns no stable office name, and is joined together partly by the wrong "reports to" links this phase removes. This plan reads the same terms from Postgres, with the same tenure and hiding rules.

**Gaps you will see.** The Attorney General has no office record and the UPSC Chairman has no holder; Task 3 prepares both from official pages. The CAG has only the 2024 holder on record, so earlier dates say "No holder on our record", never "vacant".

**Your part before release:** read the printed list of links once (Task 8). It is the spec's release gate.

## Global Constraints

- Every link, removal text, term and start date has a source. Quotes are copied, never paraphrased. Constitution text must be the text in force: Article 124(2) without the National Judicial Appointments Commission wording, which some copies still print.
- Five link kinds only: appoints, elects, answers to, chairs, reports to. Two line colours only: what this office does to others, and what others do to it. The label always carries the meaning.
- A missing record is worded "No holder on our record". "Vacant" appears only for an open `Vacancy` row, for today only.
- Never run `seed-neo4j.ts` against the live graph. Never `db push` or `migrate dev` against the live database. This phase needs no migration.
- Run `backend/scripts/backup-db.sh pre-power-offices` before any live data write.
- A hidden Fact leaves every cached page within 10 minutes: cached reads go through `apiGet`/`apiGetOr` with `FACT_REVALIDATE`; `cache-headers` tests stay green.
- `next build` never calls the backend: pages that fetch are `dynamic = "force-dynamic"`.
- First-load script at most 204,800 bytes on `/` and `/power`; main thread blocked at most 200 ms. Astryx components load only behind `dynamic()`.
- Board cards are solid. Glass is for the navigation, Ask box, sheet and side panel, at most three blurred surfaces at once.
- Movement is 150 to 320 ms, on `transform` and `opacity` only, and instant under `prefers-reduced-motion`.
- Visible text goes in `frontend/messages/en.json`, read with `t()`. Link facts are the exception: they live in the links file. Tap targets are at least 44 px. No `saffron`, `navy`, `chakra` or `slate` classes in new code.
- Work on a branch in its own worktree. The commit pushed as HEAD has a subject ending `[skip ci]`; Vercel builds the frontend from the push. End commit messages with the co-author line of the session.

## Review Focus

1. `/power?office=nonsense&on=2031-02-30` (typed or old link): the board opens on today with nothing selected and a short notice, never an error or blank page (Task 4).
2. A date when an office exists but we hold no term, such as the CAG in 1990 or the Speaker in 1958: "No holder on our record", not "vacant" and not "did not exist" (Task 4).
3. A shared answer or bookmark with `/power-explorer?focus=<old id>&on=2015-01-01`: lands on the right card at that date (Tasks 2 and 6).
4. The backend is down or slow: Power still shows the twelve offices and their links, and says holders could not be loaded (Task 5).
5. A PIN that covers two constituencies, an unknown PIN, and five digits: both MPs with a note, a plain "not found", and a hint before any request (Task 7).

---

### Task 1: The checked list of offices and links

**Files:**
- Create: `shared/src/data/office-cards.ts`, `shared/src/data/office-links.ts`, `frontend/src/lib/power/__tests__/office-links.test.ts`, `backend/scripts/print-office-links.ts`

**Interfaces:**
- Produces, in `office-cards.ts` (small: it may enter any bundle):

```ts
export type OfficeId = "president" | "pm" | "council-of-ministers" | "cabinet-secretary" | "attorney-general"
  | "vice-president" | "lok-sabha" | "rajya-sabha" | "supreme-court" | "eci" | "cag" | "upsc"; // = Institution.slug
export type BoardColumn = "government" | "parliament" | "watchdogs";
export interface OfficeCard { id: OfficeId; name: string; column: BoardColumn; holderTitle: string; holderRole: string | null }
export const OFFICE_CARDS: OfficeCard[]; // in board order
export const officeByTitle: (title: string) => OfficeId | null; // exact holderTitle match
```

- Produces, in `office-links.ts`:

```ts
export type LinkKind = "appoints" | "elects" | "answers-to" | "chairs" | "reports-to";
/** `article`: the number when /constitution can open it, else null and the chip opens `url`. */
export interface Source { label: string; article: string | null; quote: string; url: string }
export interface OfficeLink { from: OfficeId; to: OfficeId; kind: LinkKind; source: Source; note?: string; start?: string; end?: string }
export interface OfficeFacts { id: OfficeId; existsFrom: { date: string; source: Source }; removal: { text: string; sources: Source[] }; term: { text: string; sources: Source[] } }
export const OFFICE_LINKS: OfficeLink[];
export const OFFICE_FACTS: Record<OfficeId, OfficeFacts>;
```

`holderTitle` equals `Position.title`; `holderRole` is the word shown when the holder heads the body:

| id | column | holderTitle | holderRole |
|---|---|---|---|
| president | government | President of India | null |
| pm | government | Prime Minister of India | null |
| council-of-ministers | government | Prime Minister of India | Led by |
| cabinet-secretary | government | Cabinet Secretary of India | null |
| attorney-general | government | Attorney General for India | null |
| vice-president | parliament | Vice President of India | null |
| lok-sabha | parliament | Speaker of the Lok Sabha | Speaker |
| rajya-sabha | parliament | Vice President of India | Chairman |
| supreme-court | watchdogs | Chief Justice of India | Chief Justice |
| eci | watchdogs | Chief Election Commissioner of India | Chief Election Commissioner |
| cag | watchdogs | Comptroller and Auditor General of India | null |
| upsc | watchdogs | Chairman of the Union Public Service Commission | Chairman |

`officeByTitle` returns the first match in this order, so "Prime Minister of India" gives `pm` and "Vice President of India" gives `vice-president`.

The links. "Table" means the quote was read in `ConstitutionArticle` on 2026-12-29. "Copy" means it was read only in an unofficial copy, so check it against the official text first.

| from | kind | to | Source | Read in |
|---|---|---|---|---|
| president | appoints | pm | Art. 75(1) | Table |
| president | appoints | council-of-ministers | Art. 75(1); note: on the Prime Minister's advice | Table |
| president | appoints | attorney-general | Art. 76(1) | Table |
| president | appoints | supreme-court | Art. 124(2); note: judges, after consultation | Table |
| president | appoints | eci | Art. 324(2); note: see below | Table |
| president | appoints | cag | Art. 148(1) | Table |
| president | appoints | upsc | Art. 316(1); note: Chairman and members | Copy |
| pm | chairs | council-of-ministers | Art. 74(1) "with the Prime Minister at the head" | Table |
| council-of-ministers | answers-to | lok-sabha | Art. 75(3) | Table |
| vice-president | chairs | rajya-sabha | Art. 64 | Table |
| lok-sabha, rajya-sabha | elects | president | Art. 54; note: elected members, with elected MLAs | Table |
| lok-sabha, rajya-sabha | elects | vice-president | Art. 66(1); note: members of both Houses | Copy |
| cag | reports-to | president | Art. 151(1); note: laid before each House | Table |
| upsc | reports-to | president | Art. 323(1); note: laid before each House | Table |
| cabinet-secretary | reports-to | pm | An official page (`cabsec.gov.in`) or the Allocation of Business Rules | Not read yet |

If no official text supports the last row, leave the link out and say so in the Task 8 list. The board must not show it on trust.

Removal and term facts to write, one or two plain sentences each:

| id | Removal | Term |
|---|---|---|
| president | Impeachment, two-thirds of each House's total membership: Art. 61 | Five years: Art. 56 (not read yet) |
| pm, council-of-ministers | Hold office during the President's pleasure, and answer to the Lok Sabha: Art. 75(2), 75(3) | No fixed term: Art. 75 |
| cabinet-secretary | Official source needed | Official source needed |
| attorney-general | President's pleasure: Art. 76(4) | No fixed term: Art. 76(4) |
| vice-president | Rajya Sabha resolution by a majority of all its then members, agreed by the Lok Sabha, 14 days' notice: Art. 67(b) | Five years: Art. 67 |
| lok-sabha | The House: dissolved by the President, Art. 85(2). The Speaker: a resolution of the House, Art. 94(c) | Five years unless dissolved sooner: Art. 83(2) |
| rajya-sabha | Cannot be dissolved: Art. 83(1) | About a third of members retire every second year: Art. 83(1) |
| supreme-court | President's order after an address by each House, for proved misbehaviour or incapacity: Art. 124(4) | Until the age of 65: Art. 124(2) |
| eci | The Chief Election Commissioner: only like a Supreme Court judge, Art. 324(5). Other Commissioners: only on the Chief's recommendation, 2023 Act s. 11(3) | Six years or age 65, whichever is first: 2023 Act s. 9(1) |
| cag | Only like a Supreme Court judge: Art. 148(1) | Official source needed (the CAG's 1971 Act) |
| upsc | President's order for misbehaviour after a Supreme Court inquiry: Art. 317(1) | Six years or age 65: Art. 316(2) |

The Election Commission link's `note`: "Since the 2023 Act, a committee of the Prime Minister, the Leader of the Opposition in the Lok Sabha and a Cabinet Minister recommends the name (s. 7)." Model it as a second `OfficeLink` with `start` = the Act's commencement date and the first with `end` = the day before, so 2015 does not show it. The Act: `https://egazette.gov.in/WriteReadData/2023/250952.pdf` (this host timed out from the VM on 2026-12-29; a copy is on `scobserver.in`). Take the commencement date from its Gazette notification.

`existsFrom` is when the office began under the Republic. Most Articles begin on 26 January 1950, but Article 394 starts Article 324 at once on 26 November 1949. Check each date; do not derive it from the earliest term, which is only the start of our data. The Prime Minister's is 1947-08-15.

Official text: the PDF linked from `https://legislative.gov.in/constitution-of-india/`. The page fills its links with script, so open it in a browser.

- [x] **Step 1: Write the failing tests** in `frontend/src/lib/power/__tests__/office-links.test.ts`

```ts
const sources = [...OFFICE_LINKS.map((l) => l.source),
  ...Object.values(OFFICE_FACTS).flatMap((f) => [f.existsFrom.source, ...f.removal.sources, ...f.term.sources])];
const norm = (s: string) => s.replace(/\(\w{1,2}\)\s*/g, "").replace(/\s+/g, " ").toLowerCase();

it("has the twelve cards, once each", () => expect(new Set(OFFICE_CARDS.map((c) => c.id)).size).toBe(12));
it("every fact has a quote and an official https source", () => {
  expect(sources.length).toBeGreaterThan(30);
  for (const s of sources) {
    expect(s.quote.length, s.label).toBeGreaterThan(15);
    expect(new URL(s.url).hostname, s.label).toMatch(/\.(gov|nic)\.in$/);
  }
});
it("every office has a removal and a term with a source", () => {
  for (const c of OFFICE_CARDS) {
    expect(OFFICE_FACTS[c.id].removal.sources.length, c.id).toBeGreaterThan(0);
    expect(OFFICE_FACTS[c.id].term.sources.length, c.id).toBeGreaterThan(0);
  }
});
it("a cited Article we hold contains the quote; one we do not hold is not linked in the app", () => {
  for (const s of sources) {
    const n = /^Article (\d+[A-Z]*)/.exec(s.label)?.[1];
    const held = ARTICLES_DATA.find((a) => a.number === n);
    expect(s.article, s.label).toBe(held ? n : null);
    if (held) expect(norm(held.text), s.label).toContain(norm(s.quote));
  }
});
it("no link joins an office to itself or repeats on one date", () => {
  for (const l of OFFICE_LINKS) expect(l.from).not.toBe(l.to);
  for (const date of ["1950-02-01", "2015-01-01", "2026-12-29"]) {
    const keys = OFFICE_LINKS.filter((l) => (!l.start || l.start <= date) && (!l.end || date <= l.end)).map((l) => `${l.from}|${l.to}|${l.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  }
});
it("the old seed's errors are gone", () => {
  const has = (from: string, to: string) => OFFICE_LINKS.some((l) => l.from === from && l.to === to && l.kind === "appoints");
  expect(has("pm", "council-of-ministers")).toBe(false);
  expect(OFFICE_LINKS.some((l) => l.from === "president" && l.kind === "reports-to")).toBe(false);
});
```

- [x] **Step 2: Run** `npm test -w frontend -- office-links`. Expected: FAIL, the data files do not exist.
- [x] **Step 3: Read each fact in the official text, then write both files.** A fact with no official source is left out of the links, or its `text` says "Not set out in the Constitution" with the source that shows it. A `ConstitutionArticle` text that is condensed or misses clause numbers is fine: the test ignores clause marks.
- [x] **Step 4: Run** the same command. Expected: PASS. Then check the live table agrees with `ARTICLES_DATA` for every cited Article (read-only `select number, text from "ConstitutionArticle" where number in (...)`). A difference is reported, not silently fixed.
- [x] **Step 5: Write `print-office-links.ts`**: prints a Markdown table of every link, removal, term and start date with label, quote and URL, for the owner. Run `npx tsx scripts/print-office-links.ts` in `backend/`. Expected: one row per fact.
- [x] **Step 6: Commit** `feat(power): twelve offices and their links, each with a quote and a source`

---

### Task 2: One view with holders and events

**Files:**
- Create: `shared/src/types/views/power.ts`, `backend/src/lib/data/power.ts`, `backend/src/routes/views/power.ts`, `backend/src/routes/__tests__/views-power.test.ts`
- Modify: `backend/src/routes/views/index.ts`, `backend/src/lib/data/__tests__/suppression.contract.test.ts` (classify the new reader)

**Interfaces:**
- Consumes: `OFFICE_CARDS` (Task 1).
- Produces:

```ts
export interface PowerTerm { personId: string; name: string; photoUrl: string | null; party: string | null; startDate: string; startDateApproximate: boolean; endDate: string | null; sourceUrl: string | null }
export interface PowerOffice { id: OfficeId; /** Institution id, holder Position id and slug: what an old ?focus= may carry */ focusIds: string[]; vacantSince: string | null; powers: PowerStatement[]; terms: PowerTerm[] } // terms oldest first
export interface PowerEvent { date: string; displayDate: string; title: string; description: string }
export interface PowerView { offices: PowerOffice[]; events: PowerEvent[] }
export function getPowerView(now?: Date): Promise<PowerView>; // lib/data/power.ts
```

- [x] **Step 1: Write the failing tests** through `buildApp({ rateLimit: false })` with the Prisma stand-in the neighbouring view tests use:

```ts
it("returns the twelve offices in board order, even with an empty database", ...) // ids equal OFFICE_CARDS ids, terms []
it("gives the Council of Ministers the Prime Minister's terms and the Rajya Sabha the Vice President's", ...)
it("carries the old ids so ?focus= links resolve", ...) // focusIds contains institution id, position id, slug
it("leaves out a hidden Person, Tenure, Institution or event", ...) // no "HIDDEN" anywhere in the body
it("sets vacantSince only from an open Vacancy with no current holder", ...)
it("gives the powers of the Office, or of its Institution when the Office has none", ...) // parseStatements
it("answers 400 to an unknown query parameter", ...) // schema { querystring: z.object({}).strict() }
```

- [x] **Step 2: Run** `npm test -w backend -- views-power suppression.contract`. Expected: FAIL.
- [x] **Step 3: Implement.** One `position.findMany` by `title in` the holder titles, with `HOLDER_SELECT`-style narrow selects, plus `getTimelineViewEvents` widened to return `date`. Hide with `loadSuppressions`/`withSuppression` as in `lib/data/office.ts`. A hidden Institution returns its card with no terms.
- [x] **Step 4: Run** the same command, then `npm run typecheck -w backend`. Expected: PASS.
- [x] **Step 5: Measure** the JSON with a read-only call of `getPowerView` on the live database. Expected: under 60 KB before compression; if larger, drop `sourceUrl` for ended terms.
- [x] **Step 6: Commit** `feat(power): one view with the twelve offices, their terms and dated events`

---

### Task 3: The two missing holders, and correct links in Neo4j

**Files:**
- Modify: `backend/prisma/data/office-catalogue.json`, `backend/scripts/seed-neo4j.ts` (the `parentId` block and `appointmentEdges`)
- Create: `backend/src/lib/neo4j/office-edges.ts`, `backend/src/lib/neo4j/__tests__/office-edges.test.ts`, `backend/scripts/fix-office-links.ts`

**Interfaces:**
- Consumes: `OFFICE_LINKS`.
- Produces: `plannedEdges(links: OfficeLink[], date: string): { from: OfficeId; to: OfficeId; type: "APPOINTS" | "ELECTS" | "ANSWERS_TO" | "CHAIRS" | "REPORTS_TO"; basis: string }[]` in `office-edges.ts`, imported by the script and the seed.

- [x] **Step 1: Write the failing tests**

```ts
it("maps each kind to one relationship type, for links in force on the date", ...)
it("carries the Article label as the basis", ...) // "Article 75(1)"
it("is idempotent: planning twice gives the same edges", ...)
```

- [x] **Step 2: Run** `npm test -w backend -- office-edges`. Expected: FAIL.
- [x] **Step 3: Implement.** The script runs in one transaction. It deletes only `REPORTS_TO` between two `Institution` nodes, and `APPOINTS` between two of the twelve slugs, then merges `plannedEdges`. It prints counts before and after, and does nothing without `--apply`. In the seed: links come from the same function, `parentId` creates only `PART_OF`, and the State-level appointments (Governor, Chief Minister, High Courts) keep their edges with the spelling "Conventional" corrected and "supreme-court appoints high-courts" removed (Article 217: the President appoints).
- [x] **Step 4: Prove the old API still answers.** On a throwaway Neo4j seeded by the new code (`NEO4J_TEST_URI`), run the temporal graph integration tests. Expected: PASS, and the graph from `pm` still reaches the President. Today's live counts for comparison: 19 `REPORTS_TO`, 12 `APPOINTS`, 3 `PART_OF` between institutions.
- [x] **Step 5: Add "Attorney General for India"** to the office catalogue (key `union.attorney-general`, institution `attorney-general`, layer `UNION`, tier `A`, basis `Art. 76`, single holder), and run the catalogue's tests. Expected: PASS; update any fixed count of 338 to 339.
- [x] **Step 6: Prepare two hand-entry files** (format in `docs/etl-pipelines.md`) for the current Attorney General and UPSC Chairman, with name, start date and the official page (`legalaffairs.gov.in`, `upsc.gov.in`). Do not write either name from memory. If an official page gives no start date, leave that holder out and report it.
- [x] **Step 7: Commit** `fix(graph): office links come from the checked list, not from parent records`

Live writes happen in Task 8, not here.

---

### Task 4: The board's logic

**Files:**
- Create: `frontend/src/lib/power/power-model.ts`, `frontend/src/lib/power/__tests__/power-model.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2 types; `resolveOfficeState` from `shared/src/data/tenure-rules.ts`; `shared/src/dates.ts` for date checks.
- Produces:

```ts
export type Holder = { kind: "held"; term: PowerTerm } | { kind: "vacant"; since: string } | { kind: "no-record" } | { kind: "not-yet"; from: string };
export function holderAt(id: OfficeId, office: PowerOffice | undefined, date: string, today: string): Holder;
export interface BoardLink { other: OfficeId; direction: "out" | "in"; labels: string[]; links: OfficeLink[] }
export function linksOf(id: OfficeId, date: string): BoardLink[]; // one entry per linked office
export interface Stop { date: string; label: string; detail: string | null }
export function stops(view: PowerView, today: string): Stop[]; // ascending, one per date, last is today
export function stopIndexAt(stops: Stop[], date: string): number; // last stop on or before the date
export interface PowerParams { office: OfficeId | null; on: string | null; notice: "unknown-office" | "bad-date" | null }
export function parseParams(p: { office?: string; focus?: string; on?: string }, view: PowerView, today: string): PowerParams;
export function powerHref(p: { office: OfficeId | null; on: string | null }): string; // "/power", "/power?office=eci&on=2015-01-01"
export function findOffices(q: string, view: PowerView, date: string): { id: OfficeId; match: "office" | "holder" }[];
```

Labels, first form when this office acts and second when it is acted on: Appoints / Appointed by; Elects (for the two Houses: "Helps elect") / Elected by; Answers to / Holds to account; Chairs / Chaired by; Reports to / Gets reports from. `direction` is "out" when the selected office acts on the other: appoints, elects, chairs, and holds to account. A pair with links both ways is one entry with two labels, coloured by the first link in the file.

- [x] **Step 1: Write the failing tests**

```ts
it("CAG in 1990: exists, but we hold no term", () => expect(holderAt("cag", cagFrom2024, "1990-01-01", today)).toEqual({ kind: "no-record" }));
it("Speaker in 1958, a gap in our data, is not called vacant", () => expect(holderAt("lok-sabha", speakers, "1958-01-01", today).kind).toBe("no-record"));
it("before the office began", () => expect(holderAt("upsc", empty, "1948-01-01", today).kind).toBe("not-yet"));
it("vacant only today, from an open Vacancy", ...) // same office, past date: "no-record"
it("a handover day shows the newer holder", ...) // 2022-07-25: Droupadi Murmu
it("no data at all still answers", () => expect(holderAt("pm", undefined, today, today)).toEqual({ kind: "no-record" }));
it("Election Commission: appointed by the President, no committee note in 2015", ...)
it("one entry per linked office, both labels kept", ...) // president and lok-sabha for vice-president, and the pm/council pair
it("stops: one per date, event title wins over a change of holder, ends today", ...)
it("a stop from a change of holder names the person and office", ...) // "Droupadi Murmu becomes President"
it("params: unknown office and impossible date", () =>
  expect(parseParams({ office: "nonsense", on: "2031-02-30" }, view, today)).toEqual({ office: null, on: null, notice: "unknown-office" }));
it("params: a future date falls back to today with a notice", ...)
it("params: an old focus id selects its office; office wins over focus", ...)
it("params: a repeated or empty parameter does not throw", ...)
it("search finds 'murmu', 'election' and 'cag', ignores case, and returns [] for 'zzz' and ''", ...)
```

- [x] **Step 2: Run** `npm test -w frontend -- power-model`. Expected: FAIL.
- [x] **Step 3: Implement.** `holderAt` checks `existsFrom` first, so the "not-established" answer of `resolveOfficeState` (which only means "before our first term") becomes "no-record". `findOffices` matches the short names people type (CAG, CEC, PM, CJI, UPSC) through a constant in this file.
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(power): holders, links and stops for any date`

---

### Task 5: The board, panel, slider and search at `/power`

**Files:**
- Create: `frontend/src/app/power/page.tsx`, `frontend/src/components/power/{PowerBoard,OfficeCardButton,BoardLines,OfficePanel,DateSlider,OfficeSearch}.tsx`, `frontend/src/components/power/__tests__/power-board.test.tsx`, `frontend/e2e/power.spec.ts`
- Rewrite: `frontend/src/components/ui/Sheet.tsx`; delete `sheet-model.ts`, `sheet-stack.tsx` and their tests
- Modify: `frontend/messages/en.json`, `frontend/next.config.mjs` (cache header list), `frontend/src/components/shell/Scene.tsx`, `frontend/lighthouserc.json`, `frontend/src/components/shell/ExplainThis.tsx`

**Interfaces:**
- Consumes: everything Task 4 produces.
- Produces: `Sheet({ open, onClose, label, footer?, returnFocus?, children })`: a glass side panel (360 px, right) from 1024 px, a glass bottom sheet of at most 60dvh below it. Not modal, no drag, no snap points. Escape and Close shut it and focus returns to the opener. `<PowerBoard view={PowerView | null} initial={PowerParams} today={string} />`.

Fixed behaviour:
- The page is `force-dynamic`, reads `/api/views/power` with `apiGetOr(..., null, { revalidate: FACT_REVALIDATE })`, computes today in India time, and renders the chosen office and date on the server, so a shared link works before script runs. **Do not add `loading.tsx`-style placeholders for holders:** links and offices always render.
- Cards are real `<button aria-pressed>` elements in three `<section>`s with headings. DOM order is the reading order. Tab moves through cards; no custom arrow keys.
- Selecting: the card lifts by `transform`, linked cards show their label inside the card, others go to 45% opacity but stay readable by a screen reader and tappable. Text on a dimmed card is still announced. A visually hidden live line says, for example, "Election Commission selected, 1 linked office".
- Lines are one SVG behind the cards from 1024 px, measured with `getBoundingClientRect` on select and on resize. One path per linked office. Below 1024 px: no lines, two cards per row.
- The Constitution is a plain line of text under the board linking to `/constitution`, not a button on the board.
- URL: `history.replaceState` with `powerHref` on select, clear and slider release, so Back leaves the page rather than replaying taps.
- Slider: a native `<input type="range">` over stop indexes, with `aria-valuetext` of date and label, previous and next buttons, and a "Today" button when off today. The stop's detail text shows under it. No request is made while moving.
- Panel order: holder and since (approximate dates as "about 1950"), how they get the job, who they answer to, what they do to others, removal, term, powers (first three, then a "Show all" button), sources. Each Article chip links to `/constitution?article=N` or the official page. "Report a mistake" uses the existing `ReportError`.

- [x] **Step 1: Write the failing render tests** (`react-dom/server`)

```tsx
it("shows twelve offices and 'Tap an office' with nothing dimmed", ...)
it("without holders (view null) still shows offices and links, and says holders could not be loaded", ...)
it("an office chosen in the URL arrives selected with its panel open", ...) // eci: "Appointed by", "President of India", "Article 324(2)"
it("shows the notice for an unknown office", ...)
it("an office that did not exist yet says so", ...)
```

- [x] **Step 2: Write the failing browser tests** in `e2e/power.spec.ts`, phone and desktop, both themes

```ts
test("tap Election Commission: President is labelled, UPSC is dim, panel gives removal and Article", ...)
test("tap again and Escape both clear; focus is back on the card", ...)
test("keyboard only: Tab to a card, Enter, Tab into the panel, Escape", ...)
test("slider to 2015 changes the President, moves no card, writes ?on=, sends no request", ...) // compare card boxes
test("search 'murmu' selects President; a search with no match says so", ...)
test("/power?office=nonsense&on=2031-02-30 opens on today with the notice", ...)
test("no sideways scroll at 390, 768 and 1440; axe finds nothing serious", ...)
test("reduced motion: selection has no transition", ...)
```

- [x] **Step 3: Run** `npm test -w frontend -- power-board` and the browser spec. Expected: FAIL.
- [x] **Step 4: Rewrite `Sheet`**, then build the board, panel, slider and search. Follow the comp's Power layout for each theme; spacing on the 4 px grid.
- [x] **Step 5: Run** both. Expected: PASS. Look at screenshots at 390, 768 and 1440 px in both themes and compare them with the comp.
- [x] **Step 6: Measure** `/power` with Lighthouse CI on a production build. Expected: script at most 204,800 bytes, blocked time at most 200 ms.
- [x] **Step 7: Commit** `feat(power): the office board with links, removal, dates and search`

---

### Task 6: Switch over, and remove what it replaces

**Files:**
- Modify: `frontend/next.config.mjs`, `frontend/src/components/shell/{hubs.ts,Scene.tsx}`, `frontend/src/components/answer/{answer-model.ts,AnswerCard.tsx}`, `backend/src/routes/ask.ts:147`, `frontend/src/app/acts/page.tsx`, `frontend/src/components/coverage/ReportError.tsx`, `frontend/lighthouserc.json`, `frontend/e2e/{glass,account,theme}.spec.ts`, `frontend/src/app/__tests__/loading.test.ts`, `frontend/package.json`, `CLAUDE.md`
- Create: `frontend/src/components/acts/BillsList.tsx`
- Move: `frontend/src/lib/power-explorer/{tenure-resolver.ts,__fixtures__}` only if still imported
- Delete: `frontend/src/app/{power-explorer,graph,atlas,timeline,democracy-live}`, `frontend/src/components/{power-explorer,graph,atlas,live}`, `frontend/src/store/{powerExplorerStore,liveStore}.ts`, `frontend/src/components/ui/HoverCard.tsx`, `frontend/spikes/scrub-perf`, `shared/src/data/{graph,live}`, and their tests

**Interfaces:**
- Consumes: `officeByTitle`, `powerHref`.
- Produces: `exploreHref(card)` returns `/power?...` for the relation, holder and default cases.

- [x] **Step 1: Write the failing tests**

```ts
// answer-model.test.ts
it("a relation card opens its office on the board", ...)   // node "Election Commission of India" -> /power?focus=<id>&on=<asOf>
it("a holder card for a board office opens the board", ...) // "Chief Election Commissioner of India" -> /power?office=eci&on=<asOf>
it("a holder card for any other office keeps /o/<id>", ...)
// redirects.test.ts, on the exported nextConfig.redirects()
it.each(["/power-explorer", "/power-structure", "/graph", "/atlas", "/timeline", "/democracy-live"])("%s goes to /power, permanently, in one hop", ...)
```

and in `e2e/power.spec.ts`: `/power-explorer?focus=<eci institution id>&on=2015-01-01` ends on `/power` with Election Commission selected in 2015.

- [x] **Step 2: Run** them. Expected: FAIL.
- [x] **Step 3: Move the bills.** `BillsList` shows title, status, ministry, dates, summary with its AI note and source, from `/api/views/bills`, in a "Bills in Parliament" section on `/acts`. Reuse the wording of `ParliamentPanel`; no hard-coded sessions come along. Check every field the old panel showed for a stored bill is still shown.
- [x] **Step 4: Switch the links and add the redirects.** Next keeps the query on a redirect, so `focus` and `on` survive. `/power-structure` points straight to `/power`.
- [x] **Step 5: Replace the last small users.** The citation chip opens `Sheet` at every width, so `HoverCard` goes. `ReportError` uses the Astryx `Dialog` behind `dynamic()`.
- [x] **Step 6: Delete the files listed**, after `grep -rn` shows no importer for each. Two known ones: `backend/src/lib/data/__tests__/temporal-parity.test.ts` imports the client resolver and its fixtures, so delete the resolver only with that test and only if `power-model.ts` does not use it; `backend/src/lib/search/indexers/elections.indexer.ts` imports `shared/src/data/atlas/india.ts`, so that file stays.
- [x] **Step 7: Remove packages with no importer left:** expected `cytoscape`, `d3`, `recharts`, `motion`, `@radix-ui/react-dialog`, `@radix-ui/react-hover-card` and their types. Check each with `grep`; run `npm install` and commit the lock file.
- [x] **Step 8: Run** `npm test`, `npm run typecheck -w frontend`, `npm run lint -w frontend`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`. Expected: PASS. `grep -rn "power-explorer\|democracy-live" frontend/src backend/src shared/src` finds only the redirects, old type and API file names, and comments that still hold true.
- [x] **Step 9: Update `CLAUDE.md`** (structure, visualisation line, Known Gaps) and commit `feat(power): /power replaces the graph, atlas, timeline and live pages`

The graph API (`/api/graph/*`), Neo4j and its sync stay. They have no page user after this phase; retiring them is a separate decision for the owner.

---

### Task 7: Home, and page transitions

**Files:**
- Create: `shared/src/data/home-articles.ts`, `frontend/src/components/home/{PinLookup,InOfficeToday,ArticleToday}.tsx`, `frontend/src/components/home/home-model.ts`, `frontend/src/components/home/__tests__/home.test.tsx`, `frontend/e2e/home.spec.ts`
- Modify: `frontend/src/app/page.tsx`, `frontend/src/components/answer/AskHome.tsx`, `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css`, `frontend/messages/en.json`

**Interfaces:**
- Consumes: `PowerView`, `holderAt`, `powerHref`.
- Produces:

```ts
export const HOME_ARTICLES: string[]; // 14, 19, 21, 32, 40, 44, 50, 51A, 72, 74, 110, 123, 143, 226, 280, 300A, 312, 324, 352, 356, 368
export function articleOfDay(today: string, numbers?: string[]): string; // days since 1970-01-01 modulo the length
export function pinState(input: string): { digits: string; hint: "six-digits" | "first-digit" | null }; // spaces dropped; 0 cannot be first
export type PinResult = { kind: "mps"; mps: { id: string; name: string; party: string; constituency: string; state: string }[] } | { kind: "none" } | { kind: "error" };
export function pinResult(status: number, body: unknown): PinResult; // Lok Sabha only
```

Fixed behaviour:
- Order on every width: Ask box, two suggested questions (the first two of `SUGGESTED_QUESTIONS`), then three clear cards: Who represents you, In office today, One Article. An answer replaces the three cards, as Ask does now.
- In office today: President, Prime Minister, Chief Justice of India, always. Each links to its card with `powerHref`.
- PIN uses the public `GET /api/representatives/discover?pincode=`. **Keep Lok Sabha results only.** More than one result shows all, with "This PIN covers more than one constituency". When the backend falls back to a whole State (more than 5 results), show "not found" with a link to `/representatives`, not a list of 80 MPs.
- `page.tsx` is `force-dynamic`. It reads the power view and the constitution view with `apiGetOr` and passes only three holders and one Article (number, title, first 240 characters at a word break) to the client. If either fails, its card is left out; the Ask box never waits on an error.
- Clear cards are not blurred. `/` is static today; once it is `force-dynamic` it needs its own entry with `FACT_CACHE` in `next.config.mjs`, or the CDN stops keeping it. The cache-headers test covers it.
- Page transitions: wrap the page content in React's `<ViewTransition>`, a 200 ms cross-fade on opacity; the navigation has its own transition name so it stays still. No `next.config` flag is needed in 16.5 (the flag was removed in 16.3); confirm in `node_modules/next/dist/docs/`. Under reduced motion the duration is 0.

- [x] **Step 1: Write the failing unit tests**

```ts
it("the Article is the same all day and every listed one comes up", ...) // 21 consecutive days give 21 different numbers
it("every listed Article exists in ARTICLES_DATA", ...)
it("pin: '30 7001' is complete, '30700' asks for six digits, '012345' is refused", ...)
it("pin: two constituencies give two MPs, MLAs are left out, an empty list and a State-wide list are 'none', a 500 is 'error'", ...)
it("home without holders or Article still shows the Ask box and PIN", ...)
```

- [x] **Step 2: Write the failing browser test** of spec 4.3, phone and desktop, both themes, with the Ask answer and the PIN reply stubbed at the network: ask who appoints the Chief Election Commissioner; the answer shows its Article; "See it in Power" opens the board with Election Commission selected; the panel states who appoints and who can remove; back on Home a PIN gives the MP. Add: five digits send no request.
- [x] **Step 3: Run** both. Expected: FAIL.
- [x] **Step 4: Implement**, following layout A in both themes. The answer card's button text becomes "See it in Power" when it leads to `/power`.
- [x] **Step 5: Run** both, and re-record screenshots that changed on purpose. Expected: PASS. Look at 390, 768 and 1440 px in both themes.
- [x] **Step 6: Commit** `feat(home): your MP by PIN, three holders and one Article under the Ask box`

---

### Task 8: Review and release

**Files:**
- Modify: spec section 8 (measured sizes), this plan (ticks), `docs/deployment.md` if a step changed

- [x] **Step 1: Owner's gate.** Send the owner the output of `print-office-links.ts`. Do not release before they approve it. Fix what they correct, with a source.
- [x] **Step 2: Unslop audit** of Home and Power. Show the findings, then fix spacing, colour, type, layout and copy in that order.
- [x] **Step 3: Full checks,** independent suites side by side: backend tests, frontend tests, typecheck, lint, boundaries, build; Playwright on phone and desktop; Lighthouse on all listed pages. Expected: PASS and within limits. Write the sizes into spec section 8.
- [x] **Step 4: Whole-branch review** against the spec, this plan's Review Focus and the dropped-content table.
- [x] **Step 5: Backend first.** Merge and push the commits of Tasks 1 to 3 (nothing visible changes), with `[skip ci]` on HEAD. In `/home/ubuntu/deploys/lok-tantra`: `git pull --ff-only`, then build and start `backend` and `worker` as in `docs/deployment.md`. No migration. Check `/api/views/power` returns 12 offices.
- [x] **Step 6: Then the pages.** Merge and push the rest with `[skip ci]` on HEAD; Vercel builds it. Pull and rebuild the backend once more for the Ask link in `routes/ask.ts`.
- [x] **Step 7: Live data, after a verified `backup-db.sh pre-power-offices`.** Run the office catalogue seed (upserts), then the two hand-entry imports. Save the current office links of the live graph to a file in `~/backups/loktantra/`, run `fix-office-links.ts` without `--apply`, read the counts, then run it with `--apply`. Do not run `seed-neo4j.ts`. Expected: no `REPORTS_TO` left between institutions except those in the list; `/api/graph/temporal` still answers.
- [x] **Step 8: Check live:** the 4.3 journey with a real question and a real PIN, on phone and desktop widths and in both themes; all six old addresses; `/acts` shows the bills; no console errors; CDN HIT on `/` and `/power`.
- [x] **Step 9: Tell the owner** what shipped, what was left out for want of a source, and that the five-person test of goal 2 is theirs to arrange. It does not block.

---

**Released 2026-12-29.** The backend and pages went out from one commit (backend first), because `main` had moved. Attorney General and the 37 office links are live. The UPSC Chairman waits in the Review Queue: 26 other people on our record are named Ajay Kumar, and a person must confirm he is a new one.

## Not in this phase

- Your area, Elections and Constitution redesigns (phase 4); `/power/courts`, `/power/administration`, Guides, coverage pages and admin (phase 5).
- Governors, NITI Aayog and State offices on the board.
- Past CAGs, Speakers and Attorneys General missing from our records. The board says so; loading them is a data task.
- Retiring Neo4j and `/api/graph/*`.
- Google sign-in on the live site: needs `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in Vercel, from the owner.
