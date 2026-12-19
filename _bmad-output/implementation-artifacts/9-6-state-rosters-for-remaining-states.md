# Story 9.6: State Rosters for Remaining States

Status: review

## Story

As Ravi,
I want every State's ministers,
so that no State is missing.

Implements: CV-FR-6 (State Ministers); M6. Builds on Story 9.5 (engine `adapters/state-rosters.ts`, pilots TN, SK, ML, deployed 2026-12-19).

## Acceptance Criteria

1. Remaining States are added in batches of up to 8, each batch a checklist with one config and fixture per State.
2. A State whose site cannot be scraped is loaded by manual import and listed as such in the story file.
3. State Minister Coverage per State appears in the 8.9 report (Tier B, no target).

## Spike S6: remaining States (2026-12-19, during story creation)

Starts from Spike S5 (9.5 story file). Probe from the VM with `USER_AGENT` from `fetch.ts`: one robots.txt and one or two candidate roster pages per host (State portal paths and Legislative Assembly sites), 1 s apart. Pages saved in the session scratchpad; save them again during dev for the fixtures.

Catalogue codes (`office-catalogue.json`, 31 `state.<IN-xx>.minister` Offices, all Tier B, multi-holder): note `IN-CG` (Chhattisgarh) and `IN-TS` (Telangana), not CT/TG.

| State | Result | Path |
|---|---|---|
| IN-NL | **Scrapable.** `https://nagaland.gov.in/ministers`: one table (`#`, Name, Portfolio, Social Media), 12 rows. The title leads the portfolio cell: "Chief Minister, Finance, ...", "Deputy Chief Minister, Planning and Transformation, ...". The CM row ends with "any other Portfolios not allocated" (dropped by the 9.5 catch-all filter). | scrape, batch 1 |
| IN-TR | **Scrapable.** `https://tripura.gov.in/council-ministers`: Drupal table (Name/Photo, Departments, Contacts). Name cell is `<strong>Hon'ble Chief Minister<br> Prof. (Dr.) Manik Saha</strong>`: title line, then name line. Departments in `<ol><li>`. A section row `<td colspan="3"><h2>Cabinet Ministers</h2></td>` must not become a minister. Contacts cell (phones, emails) never selected. | scrape, batch 1 |
| IN-AR | **Scrapable, names only.** `https://arunachalpradesh.gov.in/cabinet-minister.php`: table (Sl No, Name of Minister, Position, Contact Details); `.minister-name`, `.portfolio-info` holds only "Hon'ble Chief Minister (in Chair)", "Hon'ble Deputy Chief Minister", "Minister". No portfolios on the page. | scrape (Tenures only), batch 1 |
| IN-PY | **Scrapable.** `https://py.gov.in/ministers`: cards `div.col-sm-12.table-bordered`, role `h2` ("Hon'ble Chief Minister", "Hon'ble Home Minister"), name `h3`, portfolios `.item-list li`. Address, mobile and email sit in a `<p>` in the same card: never select it. The CM's list ends with "Other subjects which are not allocated to any other Ministers" (catch-all filter). | scrape, batch 1 |
| IN-DL | robots.txt 403 (`httpGet`: disallow all); names only, emails on the page. | manual import |
| IN-WB | PDF only (oath list, 01 June 2026). | manual import |
| IN-HR | Portal links to `haryanaassembly.gov.in/.../Council_Ministers.htm`; that host does not answer the VM. | manual import |
| IN-KA, IN-PB, IN-MP, IN-AS, IN-UK | Portal hosts do not answer the VM (S5). Assembly sites tried: `kla.kar.nic.in`, `punjabassembly.nic.in`, `mpvidhansabha.nic.in`, `assamassembly.gov.in` time out or refuse; `ukvidhansabha.uk.gov.in` answers 401. | manual import |
| IN-UP | Portal 503 (S5 and again); `uplegisassembly.gov.in` ministers page is a 1.9 KB shell. | manual import |
| IN-KL, IN-GJ, IN-OD, IN-GA, IN-RJ, IN-HP, IN-MH, IN-TS | Portal home 200 but no server-rendered roster: `kerala.gov.in/ministers` 404, `gujaratindia.gov.in/.../council-of-ministers.htm` 404, `odisha.gov.in/council-of-ministers` 404, `goa.gov.in` robots.txt 403, `rajasthan.gov.in/pages/sm/council-of-ministers` "Page not found", `himachal.nic.in/.../council-of-ministers.html` 1.3 KB shell, `maharashtra.gov.in/1125/Council-of-Ministers` serves news items, `telangana.gov.in/council-of-ministers/` 246 bytes. Assembly sites: Gujarat, HP, Telangana time out; Kerala, Odisha, Goa, Maharashtra 404. | manual import |
| IN-BR, IN-CG, IN-JK | Portal hosts do not answer the VM (S5); `vidhansabha.bih.nic.in` and `jkla.nic.in` time out; `cgvidhansabha.gov.in` 404. | manual import |
| IN-AP, IN-MZ | JavaScript shells (S5; `mizoram.gov.in/page/council-of-ministers` 1.4 KB); `aplegislature.org` times out. | manual import |
| IN-JH, IN-MN | No roster found (S5); `jharkhand.gov.in/council-of-ministers` 404, Manipur hosts time out. | manual import |

Result: 4 more scrapable States (NL, TR, AR, PY), 24 manual. With the 3 pilots, 7 of 31 are scraped.

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 Batches.** Batch 1 = the four scrapable States (one config + one fixture each). Batches 2 to 4 = the 24 manual States, 8 each, in this order: B2 `IN-DL, IN-WB, IN-HR, IN-KA, IN-PB, IN-MP, IN-AS, IN-UK`; B3 `IN-UP, IN-KL, IN-GJ, IN-OD, IN-GA, IN-RJ, IN-HP, IN-MH`; B4 `IN-TS, IN-JH, IN-MN, IN-BR, IN-CG, IN-JK, IN-AP, IN-MZ`. A manual State has a config but no page fixture (AC 1's "fixture" for them is the shared roster-JSON fixture of D-3); each batch is one checklist in Tasks.
- **D-2 Engine additions for batch 1 (small; keep 9.5 behaviour for the pilots).**
  - `nameLine` (optional integer, default: the whole cell): which line of the name cell is the name; negative counts from the end (Tripura: `-1`). The other lines are available as the role when `role` is not set (Tripura: line 0 holds "Hon'ble Chief Minister").
  - `portfolio` optional: a State without portfolios on its page (Arunachal) loads Tenures only; the "no row has a portfolio" check applies only when `portfolio` is set. Portfolio closes still never run for such a State, because it owns no Portfolio rows.
  - Section headers are excluded by the `row` selector, not by code (Tripura: `table tbody tr:has(td:nth-child(2))`).
  - Do not add the D-2 draft fields (`cmPattern`, `honorifics`, `portfolioSplit`) unless a batch-1 State needs one; none does per the spike (Nagaland's title is in the portfolio cell, which `role` can point at, as Meghalaya).
- **D-3 Manual States: a roster-JSON import, same engine.** A config with `"manual": true` has `state`, `stateName`, `url` (the official page or document the owner reads, for provenance), `publisher`, `expect` and no selectors; its adapter is `manualOnly: true` (no schedule) with `importTypes: ["json"]`. The import body is the engine's own `Roster` shape: `{ "state": "IN-xx", "oathDate": "YYYY-MM-DD", "rows": [{ "name", "cm"?, "alias"?, "portfolios": [] }] }`, validated with a strict Zod schema in `importBody` and then given the same checks as `parseRoster` (count in `expect`, exactly one CM, unique keys, honorific cleaning, portfolio filters). `oathDate` replaces `firstLoad.date` for manual States (make `firstLoad` optional when `manual`); it is used only on the first load, like `firstLoad.date`. Everything after the parse (matching, review, closes, dates) is unchanged. One fixture `__fixtures__/state-rosters/roster-import.json` and tests cover the path. Document the format in `docs/etl-pipelines.md` next to the hand-entry format; the owner fills it from the official list (PDF, gazette, Raj Bhavan press release) and uploads it at `/admin/imports`.
- **D-4 Oath dates (batch 1 `firstLoad.date`).** Take each from an official source and cite it in the config `note`: Nagaland and Tripura councils sworn in March 2023, Arunachal June 2024, Puducherry after the 2026 Assembly election. The dev agent must verify the exact dates (do not copy these months as dates). If an official date cannot be found, use the stored CM Tenure's start only if it matches the current council, else the run date, and say so in the note.
- **D-5 DataSource rows.** One migration adds the 28 `DataSource` rows (`src_state_rosters_in_xx`, as 9.5's `20261219160000_state_rosters_pilots`), `ON CONFLICT DO NOTHING`.
- **D-6 Coverage (AC 3).** Already computed: `GET /api/admin/coverage?institution=state-council-of-ministers` returns one Tier B row per State (`lib/data/coverage.ts`, `states`). A multi-holder Office counts once, covered by any sourced open holder (ponytail note in `coverage.ts`). Add one route test that asserts per-State rows for that institution scope; no new code unless the test shows a gap. No target (Tier B).
- **D-7 Privacy.** Same as 9.5 D-7. Batch-1 fixtures keep roster markup only; Tripura's contacts column and Puducherry's address `<p>` are removed from the fixture, but the selectors must also not reach them on the live page (check the live page in dev, not only the fixture). Add the four to `privacy-allowlist.test.ts`.

## Tasks / Subtasks

- [x] T1 Engine (AC 1, 2)
  - [x] `nameLine`, optional `portfolio` (D-2), `manual` configs with roster-JSON import (D-3); `configSchema` stays strict.
  - [x] Tests: Tripura two-line name cell, a names-only State, roster-JSON import (valid, wrong state, bad shape, count outside `expect`, two CMs).
- [x] T2 Batch 1 (scrape): one config + fixture each
  - [x] IN-NL
  - [x] IN-TR
  - [x] IN-AR (Tenures only)
  - [x] IN-PY
- [x] T3 Batch 2 (manual import): one config each
  - [x] IN-DL, IN-WB, IN-HR, IN-KA, IN-PB, IN-MP, IN-AS, IN-UK
- [x] T4 Batch 3 (manual import): one config each
  - [x] IN-UP, IN-KL, IN-GJ, IN-OD, IN-GA, IN-RJ, IN-HP, IN-MH
- [x] T5 Batch 4 (manual import): one config each
  - [x] IN-TS, IN-JH, IN-MN, IN-BR, IN-CG, IN-JK, IN-AP, IN-MZ
- [x] T6 Migration (D-5); test lists (`import.test.ts`, `admin-imports.test.ts`, `privacy-allowlist.test.ts`); coverage route test (D-6, AC 3).
- [ ] T7 Rehearsal on a prod copy (as 9.5 T5) for batch 1 and one manual State from the fixture; `docs/etl-pipelines.md` (engine options, roster-JSON format, the manual list); host `CLAUDE.md` row after deploy.
  - [x] Rehearsal and docs
  - [ ] Host `CLAUDE.md` row (after deploy)

## Dev Notes

- **Engine:** `backend/src/lib/updater/adapters/state-rosters.ts` (`configSchema`, `parseRoster`, `rosterAdapter`, `STATE_CONFIGS`). Configs in `adapters/state-rosters/<IN-xx>.json`, imported as JSON modules and listed in `STATE_CONFIGS`. Fixtures `adapters/__fixtures__/state-rosters/<IN-xx>-<date>.html`. Tests `adapters/__tests__/state-rosters.test.ts` (fake Prisma; it supports `hasSome` since the 9.5 review).
- **What 9.5's review settled (keep):** one id system per State (`systemOf(state)` = `state-roster-<in-xx>`), key = `matchKey` (initials kept); honorifics need a dot or space after them; text read per element and `<br>` so soft wraps stay one portfolio; catch-all and contact-shaped lines dropped; a page with no portfolio fails (only when `portfolio` is configured, D-2); two rows on one person fail the run; a rejected new person stops blocking closes; CM check on first and last full words; CM portfolio key per CM person; `first` = no minister Tenure of this source yet.
- **Import path:** `lib/updater/import.ts` checks `importTypes`, then calls `importBody(body)`; throw `ImportInvalid` with a readable message. A JSON import of the same body hashes the same and is skipped as unchanged, so a corrected roster must differ.
- **Expansion pause:** every roster adapter is `expansion: true`. Rows waiting for a person or Tenure no longer count toward `REVIEW_QUEUE_PAUSE_AT` (9.5 review), but the queue was 86 at the 9.5 deploy, so the pilots had not run yet. Imports are never paused.
- **Deferred items from 9.5 still open** (`deferred-work.md`): a department name with its own comma is split (ML "Department of Labour, Employment & Skill Development"); dates by wall clock; a held close not withdrawn when the row returns. Fix only if a batch-1 State is hit.
- **Do not** add Deputy CM Positions (none in the catalogue), store contacts, or run `seed-neo4j` (Tier A filter pending, host CLAUDE.md).

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 9.6.
- Story 9.5 file (Spike S5, D-1 to D-7, review findings).
- `docs/etl-pipelines.md` section `state-rosters-<in-xx>`; hand-entry format (Story 9.2) for the manual-import doc style.
- Architecture D34 (`state-rosters (weekly)`).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Batch-1 parse on the live pages saved 2026-12-19: NL 12 rows / 22 portfolios, TR 12 / 35, AR 12 / 0, PY 6 / 45.
- Rehearsal on a copy of prod (`loktantra-20261219-224812-pre-9-5.dump` in scratch DB `loktantra_rh`, both roster migrations applied, Redis and Neo4j on a dead port): per State, run 1 sends new people to review and applies the CM's portfolios; after approving the clean ones, run 2 applies the rest with 0 failures. Stored = page: AR 11 ministers / 0, TR 11 / 35, PY 5 / 45, Karnataka (manual JSON: the stored CM plus two made-up ministers) 2 / 4. Nagaland: "T.R Zeliang" held as `possible_duplicate` of the stored "T. R. Zeliang" (his Tenure and 2 portfolios wait), as designed; the other 10 / 20 applied. Scratch DB dropped.
- The first rehearsal held Karnataka's CM portfolios as `start_before_tenure`: the roster's oath date preceded the stored CM Tenure (2026-06-03). Fixed: a CM portfolio starts no earlier than the CM's Tenure (test added).

### Completion Notes List

- Engine (D-2): optional `role`, `portfolio`, `nameLine`; `portfolioSplit: "lines"` added for `<li>` lists (Tripura, Puducherry: "Science, Technology and Environment" is one item). Changed in dev: D-2 said not to add split options unless a batch-1 State needs one; two do. `Smti` added to the honorifics (Nagaland, Arunachal).
- Manual States (D-3): `"manual": true` configs, `manualOnly` adapters with `importTypes: ["json"]`; `parseRosterJson` (strict Zod) shares `checkRoster` and the cleaning with `parseRoster`; `oathDate` dates the first load; proposals cite the import's document URL. `expect` for manual States is `[1, max council size]` (Art. 164(1A): 15% of the Assembly, at least 12; Delhi 10%, Art. 239AA; J&K 10%, J&K Reorganisation Act s.16).
- Oath dates (D-4), checked 2026-12-19: NL 2023-03-07 (ipr.nagaland.gov.in), TR 2023-03-08 (press reports of the ceremony), AR 2024-06-13 (Governor's Secretariat press release 240613), PY 2026-05-13 (Akashvani news; President's appointment in the Puducherry Gazette, 9 May 2026).
- Coverage (D-6, AC 3): no code change; test asserts per-State Tier B rows for `institution: "state-council-of-ministers"`.
- Migration `20261220090000_state_rosters_remaining`: 28 `DataSource` rows (upsert).
- Tests: state-rosters 20/20; backend 1515 passed (27 skipped), typecheck clean.

### File List

- backend/src/lib/updater/adapters/state-rosters.ts
- backend/src/lib/updater/adapters/state-rosters/IN-NL.json, IN-TR.json, IN-AR.json, IN-PY.json (new, scraped)
- backend/src/lib/updater/adapters/state-rosters/IN-AP, AS, BR, CG, DL, GA, GJ, HP, HR, JH, JK, KA, KL, MH, MN, MP, MZ, OD, PB, RJ, TS, UK, UP, WB .json (new, manual)
- backend/src/lib/updater/adapters/__fixtures__/state-rosters/IN-NL-2026-12-19.html, IN-TR-2026-12-19.html, IN-AR-2026-12-19.html, IN-PY-2026-12-19.html, roster-import.json (new)
- backend/src/lib/updater/adapters/__tests__/state-rosters.test.ts, privacy-allowlist.test.ts
- backend/src/lib/updater/__tests__/import.test.ts, backend/src/routes/__tests__/admin-imports.test.ts, backend/src/lib/data/__tests__/coverage.test.ts
- backend/prisma/migrations/20261220090000_state_rosters_remaining/migration.sql (new)
- docs/etl-pipelines.md
