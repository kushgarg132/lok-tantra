# Story 13.5: Report an Error UI

Status: review

## Story

As a reader,
I want to report a wrong Fact in a few taps,
so that it gets fixed.

Implements: CV-FR-19 (UI); UX-DR31; CV-UJ-6. The backend is Story 13.4 (`POST /api/reports`, `GET /api/reports/:token`).

## Acceptance Criteria

1. `ReportError` sheet on every Fact block of `/p`, `/o`, `/place`, `/groups` and the Answer Card `holder` and `table` blocks.
2. `/report/[token]` shows status; report text is never published.

## State on 2026-12-20 (this checkout)

| Surface | State | This story |
|---|---|---|
| `/p/[slug]` (`PersonTemplate`) | built (8.14, 8.16, 9.8) | sheet on every Fact block |
| `/place/[code]` (`PlaceTemplate`) | built (8.15) | sheet on every seat |
| `/o` (Office page) | not in this checkout (built in parallel on another branch) | **not wired**: add `<ReportError>` to its Fact blocks when it merges (refs below) |
| `/groups` | not built (Story 12.8, backlog) | not wired: 12.8 adds it |
| Answer Card `holder` / `table` blocks | not built (Stories 12.2, 12.8, backlog); `components/answer/blocks/` has no such block | not wired: 12.2 / 12.8 add it |

## Decisions

- **D-1 Modal, not the graph's `Sheet`.** `components/ui/Sheet.tsx` is non-modal on purpose (no focus trap, the graph stays usable). A report is a form: `ReportError` uses Radix Dialog directly (as `ui/Dialog.tsx` does) for the focus trap, Escape, focus return to the trigger and `aria-labelledby`/`aria-describedby`, laid out as a bottom sheet below `md` and a centred dialog from `md`. Labels on every control (house `Input`, `label htmlFor` on the select and textarea); errors in `role="alert"`, the sent state in `role="status"`; 44 px targets.
- **D-2 One trigger per Fact block, a field picker inside.** CV-UJ-6: "picks the field". Each block passes `fields: { ref, label }[]`; with more than one, the sheet shows a select ("What is wrong"); `*` ("Something else") reports the whole row. The trigger's accessible name names the block ("Report an error: Asha Verma"), so a screen-reader list of buttons is unambiguous.
- **D-3 Fact references (P5 `Entity.field#id`, validated by the backend's `parseFactRef`).**
  - Person header: `Person.name`, `Person.dateOfBirth`, `Person.photoUrl`, `Person.*` on the Person id.
  - Each Office (Tenure): `Tenure.personId` (who holds it), `startDate`, `endDate`, `partyName`, `*`.
  - Lok Sabhas: `Person.lokSabhaTerms`.
  - Party spell: joined from Tenures (its id is a Tenure id) → `Tenure.partyName#<id>`; from the party table (`PersonPartyHistory`, not a Fact entity) → `Person.*#<personId>`.
  - Activity block: one field per figure, `ActivityRecord.value#<record id>`.
  - Place seat: held → `Tenure.personId|partyName|startDate#<tenureId>`; vacant or unknown → `Position.*#<seat id>` (a Vacancy is not a Fact entity).
  - For `/o` (when it merges): the holder block uses the Tenure refs above; the Office itself `Position.*#<id>`.
- **D-4 Two ids added to the views** (backend + `shared/` types, no schema change): `SeatHolder.tenureId` (jurisdiction view) and `PersonActivity.figures[].id` (person view). Without them a seat holder or an activity figure has no reference.
- **D-5 Body.** JSON to `/api/reports` through `apiFetch` (same origin, `content-type: application/json`, the backend's CSRF defence). Empty fields are left out (an empty `link` would fail the backend's URL check); the client checks "value or note" and an http(s) link first, with the backend's own rules. Honeypot `website`: an off-screen, `aria-hidden`, `tabIndex=-1` input, sent when filled. Each refusal has its own message (400, 404 fact gone, 409 cap, 429 rate, 503 paused).
- **D-6 The status link is shown once.** The sent state shows `/report/<token>` and says it cannot be sent again (no email exists). A closed sheet after sending starts blank; an unsent draft survives a close.
- **D-7 `/report/[token]`: status only.** Server page, `loadReport` (`lib/api/reports.ts`) checks the token shape (43 base64url chars) before any fetch, reads `GET /api/reports/:token` with `cache: "no-store"` (the status changes on review, and the Next data cache key would hold the token), 404 → `notFound()`, other errors throw to `error.tsx`. Shows the status sentence and the date sent, never the `ref` or report text. `noindex`, `referrer: no-referrer`, and in `next.config.mjs` `Cache-Control: private, no-store` plus `Referrer-Policy: no-referrer` on `/report/:path*`. Not behind `COVERAGE_PUBLIC`: the link is private and shows no Fact.

## Tasks / Subtasks

- [x] T1 `report-model.ts` (refs, draft check, body, refusal messages) and `ReportError.tsx` (AC 1)
- [x] T2 Wire `/p` and `/place` Fact blocks; `tenureId` and figure ids in the views (D-3, D-4)
- [x] T3 `/report/[token]` page, `loadReport`, not-found, cache and Referer headers (AC 2)
- [x] T4 Strings `report.*` in `frontend/messages/en.json`; shared wire types `shared/src/types/reports.ts`
- [x] T5 Tests: model, refs per block on both templates, status page, `loadReport`, `/report` cache header; existing template tests updated
- [ ] T6 `/o`, `/groups`, Answer Card `holder`/`table`: when those surfaces exist (see State)

## Dev Notes

- Fact blocks: `components/coverage/` (`ProvenanceLine` stays always visible; the report trigger sits under it).
- Tests render with `react-dom/server` (no jsdom); the Radix portal renders nothing on the server, so `report-refs.test.tsx` stubs `ReportError` to list each block's refs.
- Backend: `routes/reports.ts`, `lib/updater/report.ts` (Story 13.4).

### References

- epics.md Story 13.5; UX-DR31; CV-FR-19 and CV-UJ-6 in `prds/prd-lok-tantra-2026-12-16/prd.md`; architecture.md D19, D30, P5.

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- Frontend: typecheck clean; `npm test -w frontend` 39 files, 305 tests passed; `check:boundaries` ok.
- Backend: typecheck clean; touched `lib/data/person.ts`, `lib/data/jurisdiction.ts` (one field each) and the jurisdiction view test (asserts `tenureId`). Full backend suite: 104 files passed, 5 skipped; 1582 tests passed, 27 skipped (run with `@bull-board` linked from the main checkout: the worktree had no install of it).
- Not done (no surface yet): `/o`, `/groups`, Answer Card `holder`/`table` (T6). Not deployed.
- The Review Queue card for a report (13.4 deferred finding) is unchanged: Story 13.6.

### File List

- frontend/src/components/coverage/ReportError.tsx (new)
- frontend/src/components/coverage/report-model.ts (new)
- frontend/src/components/coverage/PersonTemplate.tsx
- frontend/src/components/coverage/PlaceTemplate.tsx
- frontend/src/app/report/[token]/page.tsx (new)
- frontend/src/app/report/[token]/not-found.tsx (new)
- frontend/src/lib/api/reports.ts (new)
- frontend/next.config.mjs
- frontend/messages/en.json
- frontend/src/components/coverage/__tests__/report-model.test.ts (new)
- frontend/src/components/coverage/__tests__/report-refs.test.tsx (new)
- frontend/src/components/coverage/__tests__/person-template.test.tsx
- frontend/src/components/coverage/__tests__/place-template.test.tsx
- frontend/src/app/report/[token]/__tests__/page.test.tsx (new)
- frontend/src/lib/api/__tests__/reports.test.ts (new)
- frontend/src/lib/api/__tests__/cache-headers.test.ts
- shared/src/types/reports.ts (new)
- shared/src/types/views/person.ts
- shared/src/types/views/jurisdiction.ts
- backend/src/lib/data/person.ts
- backend/src/lib/data/jurisdiction.ts
- backend/src/routes/__tests__/jurisdiction-view.test.ts
