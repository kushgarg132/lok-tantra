# Story 5.8: Bills Feed

Status: in-progress

## Story

As a user,
I want new bills and bill status changes to appear on their own,
so that the bills pages stay current.

**Implements:** FR-10 (Architecture Decision 8; AI per Story 5.7 / NFR-7).

## Acceptance Criteria

1. Adapter `prs-bills` reads the PRS bill tracker and sansad.in bill pages; daily.
2. Proposes new Bill and Bill status changes; new Bills get an AI summary via Story 5.7 (reviewed).
3. Rules: status moves only forward in the defined order; non-empty title.
4. Vitest with saved pages: new bill, status advance, backward status rejected.
5. The existing bills page shows each record's source link and last-updated date, read from `DataProvenance`.

## Decisions

- **D-1 Source: PRS Bill Track only; sansad.in not read (deviation from AC 1, owner to confirm).** `https://prsindia.org/billtrack` is one server-rendered page with every tracked bill (980 rows on 2026-12-18: title, link, PRS status). Each bill page (`/billtrack/<slug>`) gives the Ministry, a dated timeline ("Introduced / Lok Sabha / Aug 10, 2026", "Passed / Rajya Sabha / …"), PRS's description and the "Bill Text" PDF link. sansad.in's bill list (`/ls/legislation/bills`) is a Next.js page whose server HTML holds only labels; the bills load from an undocumented API in the browser, so there is no page to read and no shape to write a fixture from. PRS takes its dates from Parliament's records. Owner may later ask for a sansad.in cross-check once its API is documented.
- **D-2 Scope: Parliament bills titled 2024 or later** (the 18th Lok Sabha onward, as the existing page's "Recent Bills — 18th Lok Sabha"). PRS statuses kept: Pending, Introduced, In Committee, Passed, Lapsed, Withdrawn, Negatived, Introduced-Negatived. Not bills: Draft, Rules, Model Act, Ordinance: In force, Repromulgated, Replaced by an Act (ordinances), Report, Infructuous. On 2026-12-18 that is ~73 bills.
- **D-3 Polite fetch.** PRS's robots.txt sets `Crawl-delay: 10`; `httpGet` honours it. One listing request a day, plus a bill page only for a bill that is new to us or whose stored status can still move (not `passed`, `enacted`, `lapsed`, `withdrawn`, `negatived`) and is not already the listing's. Cap 60 bill pages a run (10 minutes); the rest wait for the next day. The first run reads ~73 pages over two days.
- **D-4 Status order** (`BILL_STATUSES`, the existing page's vocabulary plus `passed` and `negatived`): `introduced` < `committee` < `passed-ls` | `passed-rs` < `passed` (both Houses) < `enacted`; `lapsed`, `withdrawn`, `negatived` are final. Derived from the bill page: a House with a "Passed" entry wins over committee (a bill passed by one House and sent to the other's committee is `passed-<house>`); both Houses passed is `passed`; PRS's Lapsed / Withdrawn / Negatived labels are final. The feed never writes `enacted` (PRS does not report assent apart from the Act link); Story 5.9 links Acts.
- **D-5 Rule `status_backward`:** an update whose status ranks below the stored one, the other House at the same rank (`passed-ls` to `passed-rs`), or any change out of a final status. Rule `title_empty`: a blank title. Both send the proposal to review. The applier repeats the order check on every non-undo update, since an approval may come after a later status applied.
- **D-6 Identity.** A bill's PRS slug is its id: `ExternalId(entityType "bill", system "prs-bill", value <slug>)`, written by the applier on create (and removed by apply.ts on an undo's delete). `matchKey` is `prs-bill:<slug>`. No Bill schema change.
- **D-7 Proposals.** New bill: `create` with `title`, `type`, `introducedIn`, `introducedOn`, `status`, `ministry`, `fullTextUrl`, plus `ai: [{ kind: "bill", field: "summary", text }]`; always reviewed (`ai_review`). Known bill: `update` with `{ status }` only; the runner drops it when unchanged.
- **D-8 What the model reads.** `httpGet` returns text, so the Bill Text PDF cannot be read yet. The model reads the bill's title and PRS's description from the bill page (CC BY 4.0), which restates the bill's provisions. shortcut: upgrade to the PDF text once `httpGet` can return bytes (Story 5.11 needs the same for judgments). A bill page without a description gets no AI request; the create is then not reviewed for AI.
- **D-9 Type.** Bill.type from the title only: `constitutional` ("Constitution (…Amendment) Bill"), `money` ("Appropriation"), `finance` ("The Finance Bill"), else `bill` (not classified: a Money Bill certificate is not read). The page shows no type badge for `bill`.
- **D-10 AC 5 page.** The "existing bills page" is the Parliament tab of `/democracy-live` (`ParliamentPanel`, static `BILLS` from `shared/src/data/live`). New view `GET /api/views/bills` (bills with their latest `DataProvenance`: `rawData.sourceUrl` and `fetchedAt`, plus the Source's publisher); the page fetches it server-side and the panel shows stored bills with "Source: PRS Legislative Research · Updated <date>". With no stored bills it keeps the static list, labelled as sample data. Bill becomes a Fact entity (`FACT_ENTITIES`), read through `lib/data/bills.ts` with `withSuppression()`.
- **D-11 Source row** `prs-bills` by data migration `20261218190000_prs_bills_source` (publisher PRS Legislative Research, CC BY 4.0, `permissionStatus: "open"`, as `activity`).
- **D-12 Cadence** daily 05:15 (`15 5 * * *`).

## Tasks / Subtasks

- [ ] T1 Adapter `prs-bills`: listing parse, bill page reduce, fetch selection and cap, parse to create/update proposals with AI request (AC 1, 2; D-1–D-3, D-6–D-9)
- [ ] T2 Rules `bill` (`title_empty`, `status_backward`) with a prepare step loading stored statuses (AC 3; D-4, D-5)
- [ ] T3 Applier `bill`: load/create/update/delete, ExternalId on create, forward check (D-5, D-6)
- [ ] T4 Register adapter, rules, applier; Source row migration (D-11)
- [ ] T5 Tests with saved PRS pages: new bill, status advance, backward status rejected, listing filter, fetch selection, applier; privacy allowlist fixture (AC 4)
- [ ] T6 `GET /api/views/bills`, `lib/data/bills.ts` (suppression), shared type, ParliamentPanel shows source link and updated date (AC 5; D-10)
- [ ] T7 `docs/etl-pipelines.md` adapter section

## Dev Notes

- Updater: `backend/src/lib/updater/` (`run.ts`, `types.ts`, `contract.ts` `proposalSchema(entityType, op, after, person, ai)`); adapters registry `adapters/index.ts`, appliers `apply/index.ts`, rules `rules/index.ts`. Pattern to copy: `adapters/activity.ts` (PRS, CSV) and `adapters/myneta.ts` (cheerio, page reduce in `fetch()`, skip-and-log failed pages).
- AI (Story 5.7, `docs/etl-pipelines.md` §4c): `ai: [{ kind: "bill", field: "summary", text }]` with `proposalSchema(..., true)`; never `latestWins`; `after` must not require `summary`; the applier accepts `summary: null` or missing. The runner fills it; AI is off on the VM, so summaries stay pending.
- apply.ts writes `DataProvenance` (`fetchedAt` = run start, `rawData.sourceUrl`) for every applied proposal: AC 5 reads the latest row per bill.
- Tests: `__tests__/fake-prisma.ts` (no orderBy), `adapters/__tests__/privacy-allowlist.test.ts` needs a fixture per adapter; `lib/data/__tests__/suppression.contract.test.ts` classifies every `lib/data` export and hits every `/api/views/*`.
- Fixtures: `adapters/__fixtures__/prs-bills/` from pages fetched 2026-12-18 (generic UA, Crawl-delay honoured, 3 PRS requests + 2 sansad.in requests); trimmed to the parts parsed. Variants for status cases are edits of the real page (README there).
- Parallel stories 5.9 (`india-code`) and 5.11 (`sci-judgments`) also add to the registries: keep edits to appended lines.

### References

- `_bmad-output/planning-artifacts/epics.md` Story 5.8, FR-10
- `_bmad-output/implementation-artifacts/5-7-ai-wrapper-plain-language-summaries.md`
- `docs/etl-pipelines.md` §2, §4c, §5

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

### File List
