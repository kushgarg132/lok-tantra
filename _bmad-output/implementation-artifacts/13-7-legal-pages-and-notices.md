# Story 13.7: Legal Pages and Notices

Status: in-progress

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

- [ ] Task 1: Grievance contact from config (AC: 1)
  - [ ] 1.1 `frontend/src/components/legal/grievance.ts`: `grievanceEmail(): string | null` reads `process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL`, trims, returns it only if it looks like one address (`^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$`), else null.
  - [ ] 1.2 `GrievanceContact` component: a `mailto:` link when set, else `legal.grievance.pending` text (+ link to `/takedown` on the Privacy page).
  - [ ] 1.3 `frontend/.env.example`: `NEXT_PUBLIC_GRIEVANCE_EMAIL=""` with a comment.
- [ ] Task 2: Legal pages (AC: 1, 2)
  - [ ] 2.1 `components/legal/LegalPage.tsx`: shared layout (Gazette patterns of `app/me/page.tsx`: `article` `max-w-3xl`, `font-display` h1, `labelCaps` updated line, `border-t border-line` sections, `focusRing` links). Sections are message-key lists, so the three pages stay data, not markup.
  - [ ] 2.2 `app/terms/page.tsx`, `app/privacy/page.tsx`, `app/takedown/page.tsx`: static server components (no API read, no `dynamic`), `metadata` title + description.
  - [ ] 2.3 Privacy covers: what is published about public persons (only what a public role or filed Affidavit makes public; no phone, address, email, ID numbers or relatives' names; §6.1), what is kept about visitors (account: email, name, bcrypt password hash or Google profile name and picture; `lt_session` cookie; IP for rate limits and the security audit log; questions sent to Ask stored as shareable Answer Cards without the asker), DPDP rights request (access, correction, erasure of a visitor's own data) through the grievance contact, removal requests from a Person who never held office (reviewed case by case, reply given; Affidavits of candidates are public records, so removal is not promised; CV-NFR-10).
  - [ ] 2.4 Takedown covers: what to send (page link, the exact Fact, the reason, copy of the notice or court order, a way to reply), what happens (acknowledged within 72 hours, the disputed field hidden on receipt pending review: CV-NFR-11, §6.2), hide timing (at once on the site's data and Ask; cached pages within 10 minutes: V3), outcome (restored, corrected with a Source, or kept hidden).
  - [ ] 2.5 Terms covers: what LokTantra is (independent, not a government site, no party affiliation), Sources (every Fact cites one; may be incomplete or out of date; not legal advice), use (read, link, quote with attribution; no abusive automated access), accounts (one person, keep password private, may be closed on misuse), corrections (→ `/takedown`), changes (the date at the top).
- [ ] Task 3: Footer on every page (AC: 1)
  - [ ] 3.1 `components/shell/SiteFooter.tsx` (`<footer>` with `<nav aria-label>`: Terms, Privacy, Takedown), rendered by `AppShell` after `main`, so every page (including `/admin`, not-found and error pages under the root layout) has it.
  - [ ] 3.2 Move the mobile bottom padding (fixed `BottomNav` + `AskBar`) from `main` to the footer so the fixed bars never cover the links.
- [ ] Task 4: Cache headers for people and place pages (AC: 3, 2)
  - [ ] 4.1 `next.config.mjs`: `/(p|place|me)/:path*` and `/(p|place|me)` get `public, s-maxage=300, stale-while-revalidate=300` only when `COVERAGE_PUBLIC === "true"` at build; otherwise `private, no-store` (while the flag is off an ADMIN's page must never land in a shared cache).
  - [ ] 4.2 The existing Fact-page rule (`/(constitution|parties|elections|judiciary|power-explorer)`, `stale-while-revalidate=86400`) breaks the 10-minute promise on the Takedown page; set it to `s-maxage=300, stale-while-revalidate=300`.
  - [ ] 4.3 Test `frontend/src/lib/api/__tests__/cache-headers.test.ts`: imports `next.config.mjs`, asserts for `/p/x`, `/place/IN`, `/me` (flag on) `s-maxage + stale-while-revalidate ≤ 600` and `public`; flag off `private, no-store`; and every rule matching a Fact page keeps the sum ≤ 600.
- [ ] Task 5: noticeRef workflow (AC: 2)
  - [ ] 5.1 `/admin/suppressions` form label/hint: say a legal notice or court order reference goes in the notice field (the mechanism is 8.6; no API change).
  - [ ] 5.2 `docs/deployment.md` (or the ops doc that exists): short "Legal notice" runbook: acknowledge within 72 h, hide with `noticeRef`, cached pages clear within 10 minutes, review, unhide or correct.
- [ ] Task 6: Tests and checks
  - [ ] 6.1 Render tests (`renderToStaticMarkup`, node): each page renders its h1 and sections; Privacy and Takedown show the pending text without the env var and a `mailto:` with it; Takedown text says 10 minutes; no `@` address appears in any page without the env; footer has the three links; `grievanceEmail` rejects junk.
  - [ ] 6.2 `npm test -w frontend`, `typecheck`, `check:boundaries`, `next build --webpack` green.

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

### File List
