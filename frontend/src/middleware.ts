import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { coveragePublic, isCoveragePage } from "@shared/flags";

// ── Security headers added to every response ─────────────────────────────────
function applySecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set("X-Content-Type-Options",    "nosniff");
  res.headers.set("X-Frame-Options",           "DENY");
  res.headers.set("X-XSS-Protection",          "1; mode=block");
  res.headers.set("Referrer-Policy",           "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy",        "camera=(), microphone=(), geolocation=()");
  const isDev = process.env.NODE_ENV !== "production";
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      // unsafe-eval is only required by Next.js HMR in development; never ship it to production
      isDev
        ? "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://accounts.google.com/gsi/client"
        : "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client",
      "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
      "img-src 'self' data: blob: https:",
      "font-src 'self' https://fonts.gstatic.com",
      "connect-src 'self' https://api.voyageai.com https://accounts.google.com/gsi/",
      // Google Identity Services (sign-in button and its popup)
      "frame-src https://accounts.google.com/gsi/",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  return res;
}

// ── In-memory rate limiting for what Next serves itself: pages ───────────────
// Every other /api/* route is rewritten to the Fastify backend, which rate-limits
// it on Redis (backend/src/lib/security/route-class.ts).
const rateLimitCache = new Map<string, { count: number; resetAt: number }>();

function checkRateLimitMemory(key: string, limit: number, windowMs: number): { allowed: boolean; remaining: number } {
  const now   = Date.now();
  const entry = rateLimitCache.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimitCache.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  entry.count++;
  const allowed   = entry.count <= limit;
  const remaining = Math.max(0, limit - entry.count);
  return { allowed, remaining };
}

// Periodically clean up expired entries (every 500 requests)
let _cleanupCounter = 0;
function maybeCleanup() {
  if (++_cleanupCounter % 500 !== 0) return;
  const now = Date.now();
  rateLimitCache.forEach((v, k) => {
    if (now > v.resetAt) rateLimitCache.delete(k);
  });
}

// ── Rate limit for pages (every /api/* route is the backend's) ────────────────
// One Home visit is about 46 requests with its preloads, and Next hides from us which ones are preloads. 2,000 is about 40
// such visits a minute from one address (a mobile network, a school).
const PAGE_LIMIT = { cls: "global", limit: 2_000, windowMs: 60_000 };

// ── Protected route patterns ──────────────────────────────────────────────────
// /admin pages only: the backend enforces roles on /api/admin/* and /api/moderation/queue.
function isAdminPage(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

// The session cookie the backend sets at sign-in (backend/src/lib/auth/token.ts).
const SESSION_COOKIE = "lt_session";

// The backend as the Next server reaches it: same resolution as lib/api/server.ts.
const API_BASE_URL = (process.env.API_BASE_URL ?? process.env.BACKEND_URL ?? "http://localhost:4000").replace(/\/+$/, "");

/** True when one of the lt_session cookies is a valid HS256 token (same AUTH_JWT_SECRET as the backend). */
async function hasValidSession(req: NextRequest): Promise<boolean> {
  const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET ?? "");
  if (secret.length < 32) return false;
  // Every copy, like the backend: a stale first cookie must not hide a valid one.
  for (const { value } of req.cookies.getAll(SESSION_COOKIE)) {
    try {
      await jwtVerify(value, secret, { algorithms: ["HS256"], clockTolerance: 15, requiredClaims: ["exp", "sub"] });
      return true;
    } catch {
      // try the next one
    }
  }
  return false;
}

/**
 * The user's current role from the backend (/api/auth/me reads the DB), so a demoted admin
 * loses the admin pages at once, as on the backend's own routes. null when signed out;
 * "unavailable" when the backend cannot be asked.
 */
async function currentRole(req: NextRequest): Promise<string | null | "unavailable"> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: { cookie: req.headers.get("cookie") ?? "" },
      cache: "no-store",
    });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { user: { role?: string } | null };
    return data.user ? data.user.role ?? "USER" : null;
  } catch {
    return "unavailable";
  }
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

// ── Main middleware ───────────────────────────────────────────────────────────
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Skip static assets and Next.js internals
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    // A coverage address with a "." is still a coverage page: it needs the headers below.
    (pathname.includes(".") && !isCoveragePage(pathname))
  ) {
    return NextResponse.next();
  }

  maybeCleanup();

  // Backend API routes: Next only proxies them (next.config rewrites); the backend
  // rate-limits and role-checks them. Security headers still apply below.
  if (isApiPath(pathname)) {
    return applySecurityHeaders(NextResponse.next());
  }

  // ── 1. Rate limiting ──────────────────────────────────────────
  const ip = (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );

  const { cls, limit, windowMs } = PAGE_LIMIT;
  const rlKey = `${cls}:${ip}`;
  const rl    = checkRateLimitMemory(rlKey, limit, windowMs);

  if (!rl.allowed) {
    return new NextResponse(
      JSON.stringify({ error: "Rate limit exceeded. Please slow down." }),
      {
        status:  429,
        headers: {
          "Content-Type":          "application/json",
          "X-RateLimit-Remaining": "0",
          "Retry-After":           "60",
        },
      },
    );
  }

  // ── 2. /admin pages: signed-in ADMIN only. The backend guards the admin data routes itself;
  //       this gate keeps non-admins from seeing the admin UI at all.
  if (isAdminPage(pathname)) {
    const role = (await hasValidSession(req)) ? await currentRole(req) : null;
    if (role === "unavailable") {
      return new NextResponse(
        JSON.stringify({ error: "Could not check your access. Please try again." }),
        { status: 503, headers: { "Content-Type": "application/json", "Retry-After": "5" } },
      );
    }
    if (!role) {
      const signInUrl = new URL("/auth/signin", req.url);
      signInUrl.searchParams.set("callbackUrl", `${pathname}${req.nextUrl.search}`);
      return NextResponse.redirect(signInUrl);
    }
    if (role !== "ADMIN") {
      return new NextResponse(
        JSON.stringify({ error: "Admin access required." }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    }
  }

  // ── 3. Continue with security headers ────────────────────────
  const res = NextResponse.next();
  res.headers.set("X-RateLimit-Remaining", String(rl.remaining));
  applySecurityHeaders(res);
  // The page itself answers 404 to non-admins (lib/api/coverage.ts).
  if (!coveragePublic() && isCoveragePage(pathname)) {
    res.headers.set("X-Robots-Tag", "noindex");
    // next.config's rule is chosen at build; this follows the running flag and overrides it (Story 13.10).
    res.headers.set("Cache-Control", "private, no-store");
  }
  return res;
}

export const config = {
  // Not on file uploads: Vercel refuses a request body over about 4 MB when middleware runs on it, and the API takes 20 MB (Story 8.8).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/admin/imports).*)",
  ],
};
