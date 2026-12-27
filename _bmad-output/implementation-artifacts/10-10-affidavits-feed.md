# Story 10.10: Affidavits Feed

Status: review

## Story

As Neha,
I want each candidate's declared assets, education and cases,
so that I can check before I vote.

Implements: CV-FR-10 (data); D34 `affidavits`; CV-NFR-11, CV-NFR-13; M8, M9. Acceptance criteria: `epics.md`, Story 10.10.

## Who can read affidavit data while `COVERAGE_PUBLIC` is off

Before this story two public answers carried declared assets and cases. No affidavit was stored, so nothing had been shown.
`canSeeAffidavits()` (`lib/auth/guard.ts`) now decides per request, reads the role from the database, and sets
`private, no-store`, so an admin's answer is never cached for the public. The readers leave the data out unless told otherwise.

| Path | State |
|---|---|
| `GET /api/graph/person/:id` (Power Explorer panel) | **was public**; gated here. The rest of the panel stays public |
| `GET /api/representatives/:id` (`discovery.service`) | **was public**; gated here. The rest of the panel stays public |
| `GET /api/answers/:slug` with a stored group card (its rows hold declared assets) | was ADMIN only; `no-store` added |
| `POST /api/ask`, "Is X corrupt?" | ADMIN only already: others are declined before the lookup. Not a stored card |
| `POST /api/ask`, the group intent | ADMIN only already; it shares the gate of the other structured cards |
| `GET /api/views/person/:id`, `/api/views/jurisdiction/:code` | behind `requireCoveragePublic` already, `no-store` |
| `GET /api/groups/:kind/:id` and its `.csv` export | behind `requireCoveragePublic` already, `no-store`; assets only, never cases |
| Search index (`representatives.indexer`) and `/api/search` | holds no affidavit data; a test checks the query and the document |
| `/api/representatives`, `/api/representatives/discover`, `/api/graph/temporal`, `/expand`, `/search`, `/api/coverage` | read no affidavit |
| `POST /api/reports` | accepts the address of an affidavit Fact and answers whether that id exists; never a value. Ids are random and shown on gated pages only |
| Next.js pages and CDN headers | `/p`, `/place`, `/groups`, `/me` are `private, no-store`; no header rule makes the two panel APIs cacheable |

`routes/__tests__/affidavit-gate.test.ts` sends each path as nobody, USER, MODERATOR, ADMIN and a demoted admin, and fails when a new file
starts to read affidavit data.

## The feed

Adapter `affidavits` (`lib/updater/adapters/affidavits.ts`), manual import of a typed JSON. Format and steps: `docs/etl-pipelines.md#affidavits`.

### Decisions

- **No fetch.** `affidavit.eci.gov.in` answered from the VM on 2026-12-27 and its robots.txt allows all. The one candidate page looked at had no
  assets, liabilities, education or cases as text, only a file to download, next to the father's or husband's name, the address, age and gender.
  There is nothing to parse, and reading the pages would bring in data we must not hold.
- **Only government addresses** (`.gov.in`, `.nic.in`) for the document and the filing, so a MyNeta page cannot come in through this adapter.
- **Unknown keys are refused**, so a "serious" tag has no way in.
- **The whole file is refused** when a row has no single candidate. The reason gives row and seat, not the name, because it is logged.
- **`freeTextFields` may now be a list of rows of strings** (the cases). `redactPII()` also masks a relative's name and "R/o ..." for every adapter.
- **Sample of 30** for the entity type `affidavit`, so `myneta` gets it too. One file is one group: one Election per file.
- **Pause for imports:** `pauseImports` on the adapter. The existing `expansion` pause covers scheduled runs only.
- **The panel names the affidavit's own publisher** instead of a fixed "ADR/MyNeta".

### Not covered

- No real affidavit was read or typed. The format is ours, and the fixture is fictional.
- Names other than a relative's (co-accused, complainants) are not detected. The person who types and the reviewer must leave them out.
- Before the results are loaded there are no candidates to attach to, so "before I vote" needs the nominations loaded first
  (`eci-results` JSON keeps only withdrawn and rejected ones before the poll).
- Nothing is shown to the public while `COVERAGE_PUBLIC` is off.
