---
baseline_commit: a4ded1c
---

# Story 6.3: Backend-Owned Auth

Status: review

<!-- Created by bmad-create-story 2026-12-14 from epics.md Epic 6 (Story 6.3) and architecture Decision 9. -->

## Story

As a user,
I want to sign in with email/password or Google against the backend,
so that auth works without NextAuth and the backend controls access.

**Implements:** AR-16 (Architecture Decision 9).

## Acceptance Criteria

1. Backend endpoints:
   - `POST /api/auth/register` (Zod, bcrypt, the existing rules and messages);
   - `POST /api/auth/login`;
   - `POST /api/auth/google` (body: a Google ID token, verified with `google-auth-library` against `GOOGLE_CLIENT_ID`; the user is linked or created by verified email);
   - `POST /api/auth/logout`;
   - `GET /api/auth/me`.
2. On success the backend sets `lt_session`: a JWT (HS256, `AUTH_JWT_SECRET`, 30-day expiry) with `sub`, `role` and `email`. The cookie is httpOnly, Secure in production, SameSite=Lax, Path=/. Logout clears it.
3. `requireRole("ADMIN")` / `requireRole("MODERATOR","ADMIN")` protect `/api/admin/*` and `/api/moderation/queue` (and the ADMIN media writes): 401 with no or an invalid token, 403 with the wrong role.
4. The frontend sign-in page calls these endpoints. Google uses Google Identity Services and sends the ID token. The frontend middleware verifies `lt_session` with `jose` to gate `/admin` pages (redirect to sign-in).
5. `next-auth` and `@next-auth/prisma-adapter` are removed from `frontend/` (and from `backend/`). Existing users and password hashes keep working.
6. Tests cover: a valid login, a wrong password, register with an existing email, expired and tampered JWTs, role 401 and 403, a Google token audience mismatch, and the cookie flags. Login, register and google use the `auth` rate-limit class (15/min).

## Tasks / Subtasks

- [x] Task 1: Backend session token (AC: 2, 3, 6)
  - [x] 1.1 `backend/src/lib/auth/token.ts`: `signSession(user)` and `verifySession(token)` with `jose` (HS256 pinned on verify, `AUTH_JWT_SECRET` of at least 32 bytes, 30-day `exp`, claims `sub`, `role`, `email`). `sessionCookie(token)` and `clearedSessionCookie()` serializers: `lt_session`, HttpOnly, SameSite=Lax, Path=/, Max-Age 30 days, Secure when `NODE_ENV=production`.
  - [x] 1.2 Rewrite `lib/auth/session.ts` `getSessionUser` to read `lt_session` (keep the 6.2 hardening: malformed %-encoding, duplicates, unknown role → USER, warn once on a missing secret). `guard.ts` is unchanged.
  - [x] 1.3 Test helper `sessionCookie(role, id)` issues an `lt_session` cookie; guard tests cover expired, tampered, wrong secret, `alg: none`, and unknown role.
- [x] Task 2: Auth routes `backend/src/routes/auth.ts` (AC: 1, 2, 6)
  - [x] 2.1 register: port of the Next route (same messages; a duplicate email gets the same 200 message and no cookie, to prevent enumeration); success is 201 with the user and the cookie.
  - [x] 2.2 login: bcrypt compare (a dummy compare for an unknown email, so timing does not reveal it); 401 "Invalid email or password."; OAuth-only users (no password) get the same 401.
  - [x] 2.3 google: `lib/auth/google.ts` verifies the ID token (audience `GOOGLE_CLIENT_ID`, `email_verified`), links by Account (`google`, `sub`), then by email, else creates the user; 503 when `GOOGLE_CLIENT_ID` is unset; 401 for an invalid token.
  - [x] 2.4 logout clears the cookie (200 `{ ok: true }`), me returns `{ user }` (fresh from the DB) or `{ user: null }`.
  - [x] 2.5 audit events: `auth.register`, `auth.register_duplicate`, `auth.signin`, `auth.signin_failed`, `auth.signout`.
  - [x] 2.6 Route classes: only login, register and google are `auth` (15/min); me and logout are `api`.
- [x] Task 3: Frontend (AC: 4, 5)
  - [x] 3.1 `AuthProvider` + `useAuth()` (fetches `/api/auth/me`; `refresh`, `signOut`), replacing `SessionProvider`; `UserMenu` and `FlagContent` use it.
  - [x] 3.2 `SignInForm` posts to `/api/auth/login` and `/api/auth/register`; Google button via Google Identity Services when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set, posting the credential to `/api/auth/google`; `callbackUrl` only for same-site paths.
  - [x] 3.3 Middleware: verify `lt_session` with `jose` for `/admin` pages (redirect to sign-in, 403 for a non-ADMIN); CSP allows Google Identity Services; drop the `/api/auth` special case (rewrite now sends every `/api/*` to the backend).
  - [x] 3.4 Delete `frontend/src/app/api/` and `frontend/src/types/next-auth.d.ts`; `next.config.mjs` rewrites `/api/:path*`.
  - [x] 3.5 Remove `next-auth`, `@next-auth/prisma-adapter`, and `bcryptjs`/`ioredis` if no frontend import remains; add `jose`.
- [x] Task 4: Cleanup and docs (AC: 5)
  - [x] 4.1 Delete `backend/src/lib/auth/options.ts`; remove `next-auth` from the backend.
  - [x] 4.2 Env: `AUTH_JWT_SECRET` and `GOOGLE_CLIENT_ID` in `backend/.env.example`; `AUTH_JWT_SECRET` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in `frontend/.env.example`; drop `NEXTAUTH_*` and `GOOGLE_CLIENT_SECRET`. CI env.
  - [x] 4.3 CLAUDE.md, project-context.md, docs/api-reference.md, README/CONTRIBUTING/deployment env notes.
- [x] Task 5: Verify
  - [x] 5.1 Backend tests, tsc on three workspaces, frontend build (no `/api` route left in its output).
  - [x] 5.2 Boot check through `next dev`: register, login, me, an admin route (401/403/200), logout, `/admin` redirect.

## Dev Notes

### Current state (after 6.2)
- NextAuth v4 (`backend/src/lib/auth/options.ts`, used only by `frontend/src/app/api/auth/[...nextauth]/route.ts`): JWT strategy, Credentials (bcrypt against `User.password`) and Google OAuth with the Prisma adapter (`Account` rows, `provider` "google").
- `frontend/src/app/api/auth/register/route.ts`: `normalizeEmail`, `sanitizeName`, `checkPasswordStrength` (`lib/security/sanitizer`), bcrypt cost 12, duplicate email → 200 generic message (no enumeration), audit events.
- The backend reads the NextAuth cookie through `lib/auth/session.ts` (6.2 bridge). `requireRole` in `lib/auth/guard.ts` is the security boundary and stays as is.
- Client callers of NextAuth: `SignInForm.tsx` (`signIn`), `UserMenu.tsx` (`useSession`, `signOut`), `FlagContent.tsx` (`useSession` status), `AuthProvider.tsx` (`SessionProvider`, in `app/layout.tsx`).

### Design
- One JWT library on both sides: `jose` (already in the tree, 4.x through next-auth; pin it directly). HS256, `algorithms: ["HS256"]` on verify, so `alg: none` and RS/HS confusion fail.
- The token carries the role (AC 2), so a role change applies at the next sign-in. `/me` reads the user from the DB for the name and image.
- The Set-Cookie header passes through the Next rewrite unchanged; the cookie belongs to the frontend origin (no `Domain`).
- Google: the GIS button returns an ID token (`credential`); there is no OAuth redirect or client secret any more. `google-auth-library` `OAuth2Client.verifyIdToken({ idToken, audience })` checks the signature, `iss`, `exp` and `aud`.
- Existing sessions (NextAuth cookies) stop working at the switch: every user signs in once again. Not deployed anywhere yet, so no migration is needed. The `Session` and `VerificationToken` tables stay unused (schema unchanged).

### Rate limiting
- Backend route class `auth` (15/min) now covers only `/api/auth/login`, `/api/auth/register`, `/api/auth/google`; `/api/auth/me` runs on every page load and is `api` (200/min).
- The frontend middleware keeps its in-memory limit for pages only.

### References
- epics.md Epic 6, Story 6.3; architecture.md Decision 9.
- Story 6.2 file (auth bridge, guard, test helpers, review hardening of the session reader).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), inline (no subagents).

### Debug Log References

- `npm test -w backend`: 431 passed, 7 skipped (Neo4j integration). New: `routes/__tests__/auth.test.ts` (28), guard tests rewritten for `lt_session` (11).
- `tsc --noEmit` backend, frontend, shared: clean. `npm run build -w frontend`: succeeds, and no `/api` route is left in its output.
- End to end against a throwaway Postgres 16 + Redis 7 (`prisma db push`), backend on :4777:
  - register 201 + `lt_session`; the same email again 200 generic message, no cookie; wrong password 401; `/me` returns the user;
  - `/api/admin/audit` 403 as USER; after `role = 'ADMIN'` in the DB the old token still gets 403 (the role is in the token), a fresh login gets 200;
  - logout answers `lt_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`.
- Through `next dev` (`BACKEND_URL` = the backend): login sets the cookie through the rewrite; `/me` works; `/admin` 307 to `/auth/signin?callbackUrl=%2Fadmin` without a session or with a bogus cookie, 200 for the ADMIN; the sign-in page renders; the CSP allows `accounts.google.com/gsi/{client,style,}`; `/api/auth/providers` (old NextAuth) 404.
- `docker build -f backend/Dockerfile .`: built. The container answered `/api/health` 200, `/api/auth/me` `{user:null}`, and `/api/auth/google` 503 without `GOOGLE_CLIENT_ID`. Image removed, `docker builder prune -f` freed 2.7 GB.

### Completion Notes List

- **Backend:**
  - `lib/auth/token.ts` signs and verifies `lt_session` with `jose` 5 (HS256 pinned on verify, 15 s clock tolerance). `AUTH_JWT_SECRET` must be at least 32 bytes; a shorter or missing one makes sign-in answer 503 "Sign-in is not configured." and every session count as signed out (one warning in the log).
  - `getSessionUser` keeps the 6.2 hardening (malformed %-encoding, duplicate cookies, unknown role → USER), so `requireRole` and every guarded route are unchanged.
- **Routes** (`routes/auth.ts`, prefix `/api/auth`, lenient JSON like the other ported POST routes):
  - **register:** the old messages and the duplicate-email answer are unchanged. Success is now 201 with the user, and it signs the user in.
  - **login:** a dummy bcrypt compare for unknown emails keeps the timing the same. OAuth-only users get the same 401.
  - **google:** `google-auth-library` `verifyIdToken` with audience `GOOGLE_CLIENT_ID`, and `email_verified` required. It uses the linked `Account` (`google`, `sub`) first, then links the user with that email, else creates one (`emailVerified` set). New Account rows use `type: "oauth"`, as the Prisma adapter did.
  - **me** and **logout** as specified. `me` reads the user from the DB and clears the cookie of a deleted user.
  - **audit events:** `auth.register`, `auth.register_duplicate`, `auth.signin`, `auth.signin_failed`, `auth.signout`.
- **Rate limits:** the backend `auth` class now matches only `/api/auth/(login|register|google)`; `me`/`logout` are `api` (`me` runs on every page load). The limiter tests that used an `/api/auth/probe` route now probe the `ai` class.
- **Frontend:**
  - `AuthProvider` is now a small context (`useAuth()`: `user`, `status`, `refresh`, `signOut`) over `/api/auth/me`. `UserMenu` and `FlagContent` use it.
  - `SignInForm` posts to the backend. For a duplicate-email register answer it tries the same credentials, as the old flow did. `callbackUrl` is limited to same-site paths.
  - Google uses the GIS button (popup mode), shown only when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set.
  - The middleware verifies `lt_session` with `jose` for `/admin` pages (307 to sign-in, 403 JSON for a non-ADMIN, as before), and the CSP allows GIS. API paths only get headers; the in-memory limit covers pages only.
  - `next.config` rewrites `/api/:path*`. `frontend/src/app/api/` and `types/next-auth.d.ts` are deleted.
- **Dependencies:**
  - Removed `next-auth`, `@next-auth/prisma-adapter`, `bcryptjs` (frontend) and `next-auth` (backend).
  - Added `jose` (both) and `google-auth-library` (backend).
  - `ioredis` and `@prisma/client` stay in the frontend until 6.4, because admin/civic pages import `lib/observability/*` and `lib/db` through the bridge.
- **Not changed:**
  - The `Session` and `VerificationToken` tables are now unused but stay in the schema (no migration).
  - Existing NextAuth cookies are ignored: everyone signs in once more. Nothing is deployed, so no migration path is needed.
- **Env:**
  - `AUTH_JWT_SECRET` in both apps (the same value).
  - `GOOGLE_CLIENT_ID` in the backend and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in the frontend.
  - `NEXTAUTH_*` and `GOOGLE_CLIENT_SECRET` are gone. CI env updated.
- **Shared contract:** `shared/src/types/auth.ts` (`AuthUser`, `AuthUserResponse`).

### File List

- .github/workflows/ci.yml (modified)
- ARCHITECTURE.md (modified)
- CLAUDE.md (modified)
- CONTRIBUTING.md (modified)
- README.md (modified)
- backend/.env.example (modified)
- backend/package.json (modified)
- backend/src/app.ts (modified)
- backend/src/lib/auth/__tests__/guard.test.ts (modified)
- backend/src/lib/auth/google.ts (new)
- backend/src/lib/auth/options.ts (deleted)
- backend/src/lib/auth/session.ts (modified)
- backend/src/lib/auth/token.ts (new)
- backend/src/lib/config.ts (modified)
- backend/src/lib/security/__tests__/route-class.test.ts (modified)
- backend/src/lib/security/route-class.ts (modified)
- backend/src/routes/__tests__/app.test.ts (modified)
- backend/src/routes/__tests__/auth.test.ts (new)
- backend/src/routes/__tests__/helpers.ts (modified)
- backend/src/routes/auth.ts (new)
- backend/tsconfig.json (modified)
- docs/api-reference.md (modified)
- docs/database-schema.md (modified)
- docs/deployment.md (modified)
- frontend/.env.example (modified)
- frontend/next.config.mjs (modified)
- frontend/package.json (modified)
- frontend/src/app/api/auth/[...nextauth]/route.ts (deleted)
- frontend/src/app/api/auth/register/route.ts (deleted)
- frontend/src/app/auth/signin/SignInForm.tsx (modified)
- frontend/src/components/auth/AuthProvider.tsx (modified)
- frontend/src/components/auth/UserMenu.tsx (modified)
- frontend/src/components/moderation/FlagContent.tsx (modified)
- frontend/src/middleware.ts (modified)
- frontend/src/types/next-auth.d.ts (deleted)
- shared/src/types/auth.ts (new)
- package-lock.json (modified)
- _bmad-output/project-context.md (modified)
- _bmad-output/implementation-artifacts/6-3-backend-owned-auth.md (new)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

## Change Log

- 2026-12-14: Story 6.3 implemented: backend-owned auth (`lt_session`), NextAuth removed, sign-in UI on the backend routes. Status → review.
