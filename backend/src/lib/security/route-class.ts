// Route classes and per-minute limits for every /api route the backend serves.
// Since Story 6.3 the frontend middleware rate-limits pages only (its global row).
export type RouteClass = { cls: string; limit: number };

const AUTH_CREDENTIAL_ROUTES = /^\/api\/auth\/(login|register|google)\/?$/;
// Filing an error report only (D19); GET /api/reports/:token, the status page, stays "api".
const REPORT_ROUTE = /^\/api\/reports\/?$/;

export function classifyRoute(pathname: string): RouteClass {
  // Credential endpoints only: /api/auth/me runs on every page load and is "api".
  if (AUTH_CREDENTIAL_ROUTES.test(pathname))     return { cls: "auth",   limit: 15  };
  if (REPORT_ROUTE.test(pathname))                return { cls: "report", limit: 5   };
  if (pathname.startsWith("/api/assistant"))       return { cls: "ai",     limit: 10  };
  if (pathname.startsWith("/api/search") || pathname.startsWith("/api/places/lookup")) return { cls: "search", limit: 60 };
  // Small files, many on one page, and every visitor behind Vercel shares its address: their own, high limit.
  if (pathname.startsWith("/api/media/photo/"))    return { cls: "photo",  limit: 3000 };
  if (pathname.startsWith("/api/admin"))           return { cls: "admin",  limit: 300 };
  if (pathname.startsWith("/api/moderation/flag")) return { cls: "write",  limit: 20  };
  if (pathname.startsWith("/api"))                 return { cls: "api",    limit: 200 };
  return                                                  { cls: "global", limit: 500 };
}
