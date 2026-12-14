import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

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
        ? "script-src 'self' 'unsafe-eval' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' https://fonts.gstatic.com",
      "connect-src 'self' https://api.anthropic.com https://api.voyageai.com",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  return res;
}

// ── In-memory rate limiting for what Next still serves: pages and /api/auth/* ─
// Every other /api/* route is rewritten to the Fastify backend, which rate-limits
// it on Redis (backend/src/lib/security/route-class.ts). Story 6.3 moves /api/auth.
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

// ── Route classification (pages and /api/auth only; the backend has the full table) ──
function classifyRoute(pathname: string): { cls: string; limit: number; windowMs: number } {
  if (isNextApiRoute(pathname))         return { cls: "auth",   limit: 15,  windowMs: 60_000 };
  return                                       { cls: "global", limit: 500, windowMs: 60_000 };
}

// ── Protected route patterns ──────────────────────────────────────────────────
// /admin pages only: the backend enforces roles on /api/admin/* and /api/moderation/queue.
function isAdminPage(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

// API routes Next still serves itself (NextAuth, register) until Story 6.3: the same
// `auth` or `auth/...` test as the rewrite in next.config.mjs.
function isNextApiRoute(pathname: string): boolean {
  return pathname === "/api/auth" || pathname.startsWith("/api/auth/");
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
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  maybeCleanup();

  // Backend API routes: Next only proxies them (next.config rewrites); the backend
  // rate-limits and role-checks them. Security headers still apply below.
  if (isApiPath(pathname) && !isNextApiRoute(pathname)) {
    return applySecurityHeaders(NextResponse.next());
  }

  // ── 1. Rate limiting ──────────────────────────────────────────
  const ip = (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );

  const { cls, limit, windowMs } = classifyRoute(pathname);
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

  // ── 2. /admin pages: signed-in ADMIN only (UX gate; the backend is the boundary) ──
  if (isAdminPage(pathname)) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (!token) {
      const signInUrl = new URL("/auth/signin", req.url);
      signInUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(signInUrl);
    }
    const role = (token.role as string) ?? "USER";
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
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
