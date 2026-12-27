# Story 13.10: Launch Gate: Go Public

Status: in-progress

## Story

As Kush,
I want people pages public only when the launch gates pass,
so that LokTantra launches safely.

Implements: CV-PRD §8.1 launch gates; M18. Acceptance criteria: `epics.md`, Story 13.10.

**Not launched.** `COVERAGE_PUBLIC` is off. The code prerequisites are built; the gates below are not met.

## AC 1: launch gates (checked 2026-12-27)

| Gate | Met? | Evidence |
|---|---|---|
| Tier A Union Coverage ≥ 99% (CV-SM-1) | **No** | 9 of 13 = 69.2% |
| Tier A Parliament Coverage ≥ 99% (CV-SM-1) | Yes | 787 of 787 = 100% (793 Offices, 6 vacant) |
| Tier A State Coverage ≥ 98% per State (CV-SM-1) | **No** | All States together 71 of 4,672 = 1.5%: the Assembly and Council seats have no holders yet. Without those seats it was 71 of 123 = 57.7% (26 Dec snapshot), with only AN, DH, LA and LD at 98% or more |
| Written legal sign-off (13.7) | **Open (owner)** | None recorded. The legal text is still a draft; its takedown sentence changed on 27 Dec (below). Record here: who, date, which text version |
| Legal pages live with a grievance contact (CV-FR-20) | **No** | `/privacy` and `/takedown` are live but say the contact is "being set up" (`NEXT_PUBLIC_GRIEVANCE_EMAIL` unset) |
| District shown only for States that passed their sample audit (11.3) | **Open** | The gate is built (11.3, merged to main at `45079a9` while this story was in progress; not checked whether it is deployed). No State has passed: no District holder is on record and the live `District` table has 0 rows, so nothing District is shown today. Re-check on `/admin/audit-samples` after the District import |

How Coverage was measured: read-only SQL on the live database on 2026-12-27, following `getCoverage()` in `lib/data/coverage.ts` (no Suppression rows existed, so none were applied). The public `/api/coverage` snapshot of 26 Dec 22:00 UTC is older than the Assembly constituencies and shows State Tier A as 71 of 123. Re-measure at `/admin` or `/coverage` after the next daily snapshot, before deciding.

Not a written gate, but worth knowing: the December accuracy audit (13.2) has 90 drawn rows and no verdicts.

## AC 2: what turning the flag on does (tested, not done)

| Effect | Where tested |
|---|---|
| `noindex` header and metadata gone from `/p`, `/o`, `/place`, `/me`, `/groups` | `lib/api/__tests__/launch-flag.test.ts`, the page tests of `p`, `o`, `place` |
| Navigation "Me" link goes to `/me` | `app/place/[code]/__tests__/page.test.ts` |
| `/representatives` redirects to `/me` | `launch-flag.test.ts` |
| Public cache rule on coverage pages | `cache-headers.test.ts` |
| Sitemap / robots.txt | The site has neither (both 404 live), so nothing can disagree |

Steps to flip and to go back: `docs/deployment.md`, "Going public".

## Decisions

- **D-1 One cache tag.** A hide drops every cached `apiGet` read (tag `api`), not only the pages of that Fact: one Fact shows on many paths, hides are rare, and a missed path would keep the hidden text.
- **D-2 Route outside `/api`.** `/api/*` is rewritten to the backend, so the route is `POST /internal/revalidate`. Secret in `x-revalidate-secret`, compared in constant time; unset = refuses all; a body is refused (it takes no input).
- **D-3 Fire and forget.** The backend does not await the call (3 s timeout, no retry, error logged). The TTLs remain the fallback.
- **D-4 Middleware sets `private, no-store` while the flag is off.** Checked on `next dev` 16.5.1 with a config rule forced to the public value: the response was `private, no-store`; without the middleware line it was the public value. On Vercel not checked with the flag on. Coverage addresses containing "." no longer skip the middleware.
- **D-5 Takedown text** now says a shared Ask answer is rebuilt without the hidden field when next opened, in some cases only after up to a day. Story 12.7 marks a card stale at once only for the Offices, terms and people it refers to; other hides are caught by its one-day limit. Still a draft for the owner.
- **D-6 `/coverage` stays unlinked** (13.1 D-5 left this to here): AC 2 asks only for the coverage-page navigation. Owner's choice.

## Seen on the way

- Live on Vercel, dynamic pages answer `private, no-cache, no-store` whatever `next.config.mjs` says (`/coverage`, `/parties`), so there the data cache is the only layer a hide has to clear. The `/api/*` rewrite does carry the public rule.

## Not covered

- Not deployed. The revalidation call has not run against Vercel (checked end to end on `next dev` with a stand-in backend: cached, 401 with a wrong secret, fresh after the right one).
- Backend writes other than Suppressions (imports, hand entries, updater) do not revalidate; the TTLs apply.

## File List

New: `backend/src/lib/frontend-revalidate.ts`, `backend/src/lib/__tests__/frontend-revalidate.test.ts`, `frontend/src/app/internal/revalidate/route.ts` (+ test), `frontend/src/lib/api/__tests__/launch-flag.test.ts`

Modified: `backend/src/lib/data/suppression-admin.ts` (+ test), `frontend/src/lib/api/server.ts`, `frontend/src/middleware.ts`, `frontend/messages/en.json`, `frontend/src/components/legal/grievance.ts`, `backend/.env.example`, `frontend/.env.example`, `docs/deployment.md`, `CLAUDE.md`
