# Story 13.7: Legal Pages and Notices

Status: done

<!-- Created by bmad-create-story 2026-12-18 from epics.md Part II (Story 13.7), architecture.md Part II (D22, V3), CV-PRD (prd-lok-tantra-2026-12-16) CV-FR-20, §6.1, §6.2, CV-NFR-10/11 (epics.md requirements list), Story 8.6 (Admin Hide, noticeRef), and a read of frontend/next.config.mjs, frontend/src/lib/api/{server,coverage}.ts, lib/api/__tests__/fact-revalidate.test.ts, components/shell/AppShell.tsx, BottomNav.tsx, lib/i18n.ts, messages/en.json, app/me/page.tsx, components/coverage/PlaceTemplate.tsx, backend routes auth.ts / admin-suppressions.ts and prisma models User, AuditLog, AnswerCard, Suppression on 2026-12-18. Depends on 8.6 (done). Story 13.10 (launch gate) needs this story's written legal sign-off. -->

## Story

As Kush,
I want the legal basics live,
so that LokTantra can name real people safely.

## Acceptance Criteria

1. `/terms`, `/privacy` (DPDP notice, grievance contact, removal requests from Persons who never held office) and `/takedown`, linked from every page footer.
2. A legal notice is entered as a `Suppression` with `noticeRef` (8.6); the takedown page states that cached pages clear within 10 minutes.
3. A header test asserts `s-maxage` plus `stale-while-revalidate` ≤ 600 s on people and place pages.

## Decisions (orchestrator, 2026-12-18)

- **No hard-coded person.** No name, email or phone of any person is written into the code or messages. The grievance contact comes from `NEXT_PUBLIC_GRIEVANCE_EMAIL` (documented in `frontend/.env.example`). While it is unset or not an address, the pages say the grievance contact is being set up, and the Privacy page points to `/takedown`. The owner sets it later (Vercel env + redeploy: the legal pages are static and bake the value at build).
- **Text is a draft for the owner's review.** Plain, factual, neutral. It states only what the code does today (data stored, cookie, rate limits, audit log, stored Answer Cards, adapter field allow-list). It does not claim certification, a named Grievance Officer, a Data Protection Officer, or any compliance not implemented. Written legal sign-off is a Story 13.10 launch gate; until then this text is not legal advice and not final.
- **i18n.** Every string lives in `frontend/messages/en.json` under `legal.*` and `footer.*`, read with `t()` from `@/lib/i18n`, as the existing pages do.

## Tasks / Subtasks

- [x] Task 1: Grievance contact from config (AC: 1)
  - [x] 1.1 `frontend/src/components/legal/grievance.ts`: `grievanceEmail(): string | null` reads `process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL`, trims, returns it only if it looks like one address (`^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$`), else null.
  - [x] 1.2 `GrievanceContact` component: a `mailto:` link when set, else `legal.grievance.pending` text (+ link to `/takedown` on the Privacy page).
  - [x] 1.3 `frontend/.env.example`: `NEXT_PUBLIC_GRIEVANCE_EMAIL=""` with a comment.
- [x] Task 2: Legal pages (AC: 1, 2)
  - [x] 2.1 `components/legal/LegalPage.tsx`: shared layout (Gazette patterns of `app/me/page.tsx`: `article` `max-w-3xl`, `font-display` h1, `labelCaps` updated line, `border-t border-line` sections, `focusRing` links). Sections are message-key lists, so the three pages stay data, not markup.
  - [x] 2.2 `app/terms/page.tsx`, `app/privacy/page.tsx`, `app/takedown/page.tsx`: static server components (no API read, no `dynamic`), `metadata` title + description.
  - [x] 2.3 Privacy covers: what is published about public persons (only what a public role or filed Affidavit makes public; no phone, address, email, ID numbers or relatives' names; §6.1), what is kept about visitors (account: email, name, bcrypt password hash or Google profile name and picture; `lt_session` cookie; IP for rate limits and the security audit log; questions sent to Ask stored as shareable Answer Cards without the asker), DPDP rights request (access, correction, erasure of a visitor's own data) through the grievance contact, removal requests from a Person who never held office (reviewed case by case, reply given; Affidavits of candidates are public records, so removal is not promised; CV-NFR-10).
  - [x] 2.4 Takedown covers: what to send (page link, the exact Fact, the reason, copy of the notice or court order, a way to reply), what happens (acknowledged within 72 hours, the disputed field hidden on receipt pending review: CV-NFR-11, §6.2), hide timing (at once on the site's data and Ask; cached pages within 10 minutes: V3), outcome (restored, corrected with a Source, or kept hidden).
  - [x] 2.5 Terms covers: what LokTantra is (independent, not a government site, no party affiliation), Sources (every Fact cites one; may be incomplete or out of date; not legal advice), use (read, link, quote with attribution; no abusive automated access), accounts (one person, keep password private, may be closed on misuse), corrections (→ `/takedown`), changes (the date at the top).
- [x] Task 3: Footer on every page (AC: 1)
  - [x] 3.1 `components/shell/SiteFooter.tsx` (`<footer>` with `<nav aria-label>`: Terms, Privacy, Takedown), rendered by `AppShell` after `main`, so every page (including `/admin`, not-found and error pages under the root layout) has it.
  - [x] 3.2 Move the mobile bottom padding (fixed `BottomNav` + `AskBar`) from `main` to the footer so the fixed bars never cover the links.
- [x] Task 4: Cache headers for people and place pages (AC: 3, 2)
  - [x] 4.1 `next.config.mjs`: `/(p|place|me)/:path*` and `/(p|place|me)` get `FACT_CACHE` = `public, s-maxage=60, stale-while-revalidate=60` (as built; see Completion Notes) only when `COVERAGE_PUBLIC === "true"` at build; otherwise `private, no-store` (while the flag is off an ADMIN's page must never land in a shared cache).
  - [x] 4.2 The existing Fact-page rule (`/(constitution|parties|elections|judiciary|power-explorer)`, `stale-while-revalidate=86400`) breaks the 10-minute promise on the Takedown page; set it to `FACT_CACHE` as well; lower `FACT_REVALIDATE` to 480 so data cache + CDN ≤ 600 s.
  - [x] 4.3 Test `frontend/src/lib/api/__tests__/cache-headers.test.ts`: imports `next.config.mjs`, asserts for `/p/x`, `/place/IN`, `/me` (flag on) `s-maxage + stale-while-revalidate ≤ 600` and `public`; flag off `private, no-store`; and every rule matching a Fact page keeps the sum ≤ 600.
- [x] Task 5: noticeRef workflow (AC: 2)
  - [x] 5.1 `/admin/suppressions` form label/hint: say a legal notice or court order reference goes in the notice field (the mechanism is 8.6; no API change).
  - [x] 5.2 `docs/deployment.md`: short "Legal notice" runbook: acknowledge within 72 h, hide with `noticeRef`, cached pages clear within 10 minutes, review, unhide or correct.
- [x] Task 6: Tests and checks
  - [x] 6.1 Render tests (`renderToStaticMarkup`, node): each page renders its h1 and sections; Privacy and Takedown show the pending text without the env var and a `mailto:` with it; Takedown text says 10 minutes; no `@` address appears in any page without the env; footer has the three links; `grievanceEmail` rejects junk.
  - [x] 6.2 `npm test -w frontend`, `typecheck`, `check:boundaries`, `next build --webpack` green.

### Review Findings (2026-12-18)

- [x] [Review][Patch] The 480 + 120 sum missed that `unstable_cache` serves an expired entry once more, so the CDN can store one last stale render (worst case about 720 s): `FACT_REVALIDATE` 360, test asserts `FACT_REVALIDATE + 2 × (s-maxage + swr) ≤ 600` [server.ts, cache-headers.test.ts] (blind+edge)
- [x] [Review][Patch] The read-only Fact APIs (`/api/parties|timeline|institutions|judiciary`) kept `s-maxage=300, stale-while-revalidate=3600`: now `FACT_CACHE`; the dead `graph/:path*` part (never matched) removed [next.config.mjs] (blind+edge)
- [x] [Review][Patch] The takedown page and runbook said Ask drops a hidden field at once; stored answers do not until Story 12.7: the text now says shared answers are updated separately [en.json, deployment.md, CLAUDE.md] (blind+edge)
- [x] [Review][Patch] The coverage header rule covered `p|place|me` only: now every `COVERAGE_PAGES` entry (`o`, `groups` added); `COVERAGE_PAGES` exported and a test keeps the two lists equal [next.config.mjs, flags.ts] (edge)
- [x] [Review][Patch] Legal text went live from every footer before the owner's sign-off, Terms saying "By using the site you accept them": a Draft note on each legal page, that sentence removed [LegalPage.tsx, en.json] (blind)
- [x] [Review][Patch] Privacy draft understated what is handled: Google's sign-in cookies, the user agent in the security log, hosting request logs, and questions sent to the AI provider when AI answers are on [en.json] (blind+edge)
- [x] [Review][Patch] Stale "10 min" comment [bureaucracy/page.tsx] (edge)
- [ ] [Review][Defer] Hard bound: a page nobody opens keeps its expired data entry, and its next visit gets one stale render however late; and stored Ask answers are not refreshed on a hide. Story 13.10 needs on-demand revalidation (a suppression write calls a secret-guarded revalidate route) and Story 12.7 before launch (blind+edge)
- [ ] [Review][Defer] The coverage header is chosen at build, the page's access check per request; a runtime flag different from the build's could cache an admin page. Low on Vercel (env snapshotted per deployment); a middleware `no-store` when the flag is off would close it (edge)

Owner actions: set `NEXT_PUBLIC_GRIEVANCE_EMAIL` in Vercel and redeploy (until then privacy and takedown have no channel); review the legal text before 13.10.

Dismissed: footer padding hiding Power Explorer controls on mobile (the canvas height already subtracts the bars; no page has its own sticky bottom element); relatives' names (5.6 keeps no relative's name; affidavit data stores none).

## Dev Notes

### Current state (read 2026-12-18)
- **No footer exists.** CLAUDE.md still names `components/layout/` (Header, Footer), but the shell is `components/shell/AppShell.tsx` (TopNav, `main`, AskBar, BottomNav, ExplainThis, CommandDialog). AppShell is a client component in the root layout; a plain footer component can render inside it. `main` carries `pb-[calc(7.5rem+env(safe-area-inset-bottom))]` (or 3.5rem without AskBar) on mobile for the fixed bars; preserve that spacing by moving it to the footer.
- **i18n:** `t(key, vars)` over a flat `messages/en.json` (`MessageKey = keyof typeof en`). Keys are dotted strings, e.g. `"me.title"`.
- **Cache:** `FACT_REVALIDATE = 600` (data cache). Coverage pages (`/p`, `/place`, `/me`) are `force-dynamic` and, while `COVERAGE_PUBLIC` is off, forward the visitor's `lt_session` to the backend (`coverageGet`): their response is per-user. Next sets `Cache-Control` from next.config `headers()` first; `send-payload` only sets its own when none is set (node_modules/next/dist/server/send-payload.js) — verify against `next start`.
- **Suppression / noticeRef:** done in 8.6 (`POST /api/admin/suppressions` with optional `noticeRef` ≤ 200 chars, audit + EntityEvent, screen `/admin/suppressions`). Nothing to build in the backend.
- **Stored visitor data** (for the Privacy text): `User` (email, name, image, bcrypt `password` or Google `Account`, role); `AuditLog` (ipAddress, userAgent on auth and admin actions); rate limiter keys by IP in Redis; `AnswerCard` (question text + answer, public at `/a/<slug>`, no user link). No analytics package in the frontend.

### Guardrails
- Static pages only: no new API route, no Next route handler (Story 6.4 rule, V3 note).
- Neutral wording; no party names; no person names (Decisions).
- Don't touch `sprint-status.yaml`.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 13.7]
- [Source: _bmad-output/planning-artifacts/architecture.md D22 (line ~941), V3 (line ~1152)]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md CV-FR-20, §6.1, §6.2]
- [Source: _bmad-output/planning-artifacts/epics.md CV-NFR-10, CV-NFR-11 (line ~1044)]
- [Source: _bmad-output/implementation-artifacts/8-6-admin-hide.md]

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- AC 1: `/terms`, `/privacy`, `/takedown` are static (`○` in the build), share `components/legal/LegalPage.tsx`, all strings `legal.*` / `footer.*` in `messages/en.json`. `SiteFooter` renders in `AppShell` after `main`, so every page under the root layout has it; the mobile padding for the fixed AskBar/BottomNav moved from `main` to the footer (Playwright, 390 px and 1280 px: the last footer link is not covered).
- Grievance contact: `NEXT_PUBLIC_GRIEVANCE_EMAIL` only (`grievanceEmail()` accepts one plain address). Unset: Privacy says the contact is being set up and links `/takedown`; Takedown says it cannot receive notices until the contact is listed. No person's name, email or phone is in the code or messages (a test asserts no address renders without the env var).
- AC 2: noticeRef path is 8.6's (no backend change). The admin hide form now explains the notice reference and the 72-hour acknowledgement; runbook in `docs/deployment.md` ("Legal notices and takedown"). The Takedown page states "Pages already cached clear within 10 minutes".
- AC 3 and the 10-minute promise: the old hub rule (`stale-while-revalidate=86400`) and a 300 + 300 s CDN window on top of the 600 s data cache would have broken "within 10 minutes". As built: `FACT_CACHE = "public, s-maxage=60, stale-while-revalidate=60"` (no browser `max-age`) for the Fact hubs and, when `COVERAGE_PUBLIC=true` at build, `/p`, `/place`, `/me`; `FACT_REVALIDATE` 600 → 480; `fact-revalidate.test.ts` now caps page values at `FACT_REVALIDATE`. While the flag is off those three paths send `private, no-store` (an ADMIN's per-request page must not enter a shared cache). Verified on `next start` (flag off build): `/constitution` → `public, s-maxage=60, stale-while-revalidate=60`; `/p/x`, `/place/IN`, `/me` → `private, no-store`, so next.config headers do apply to dynamic pages self-hosted.
- Residual cache risks (not fixed, for review): (1) Vercel's handling of next.config `Cache-Control` on dynamic function responses was not checked; after the next deploy run `curl -sI https://lok-tantra-iota.vercel.app/constitution | grep -i cache-control`. (2) Next's data cache and the CDN's stale-while-revalidate each serve one stale response after expiry, so on a page with no traffic for a while the first visitor after a hide can still get the old render once. (3) Changing `COVERAGE_PUBLIC` needs a rebuild for the header rule (as for the nav).
- **Owner review before launch (Story 13.10 gate):** the legal text is a plain draft, not legal advice. Check especially: the 72-hour acknowledgement promise; "hidden when the notice is received"; the DPDP rights wording (no Grievance Officer or DPO is named, no response deadline is promised); the removal-request stance for candidates who never held office; whether governing law/jurisdiction, age limits or a liability clause are wanted in the Terms; then set `NEXT_PUBLIC_GRIEVANCE_EMAIL` in Vercel and redeploy. Update `LEGAL_UPDATED` in `components/legal/grievance.ts` with any text change.
- Checks: `npm test -w frontend` 34 files / 284 tests pass (11 new); `typecheck` and `check:boundaries` pass; `next build --webpack` with `API_BASE_URL` set passes. Backend not touched.

### Change Log

- 2026-12-18: Story 13.7 implemented (legal pages, footer, Fact-page cache bound).

### File List
- CLAUDE.md
- docs/deployment.md
- frontend/.env.example
- frontend/messages/en.json
- frontend/next.config.mjs
- frontend/src/app/privacy/page.tsx (new)
- frontend/src/app/takedown/page.tsx (new)
- frontend/src/app/terms/page.tsx (new)
- frontend/src/components/admin/SuppressionAdmin.tsx
- frontend/src/components/legal/LegalPage.tsx (new)
- frontend/src/components/legal/grievance.ts (new)
- frontend/src/components/legal/__tests__/legal-pages.test.tsx (new)
- frontend/src/components/shell/AppShell.tsx
- frontend/src/components/shell/SiteFooter.tsx (new)
- frontend/src/lib/api/server.ts
- frontend/src/lib/api/__tests__/cache-headers.test.ts (new)
- frontend/src/lib/api/__tests__/coverage.test.ts
- frontend/src/lib/api/__tests__/fact-revalidate.test.ts
- 2026-12-18: Code review: 7 patches applied, 2 deferred (13.10 / 12.7), 2 dismissed. Status → done.
