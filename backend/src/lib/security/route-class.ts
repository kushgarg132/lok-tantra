// Route classes and per-minute limits. Same table as frontend/src/middleware.ts
// (kept there until Story 6.2 moves the last Next API route).
export type RouteClass = { cls: string; limit: number };

export function classifyRoute(pathname: string): RouteClass {
  if (pathname.startsWith("/api/auth"))            return { cls: "auth",   limit: 15  };
  if (pathname.startsWith("/api/assistant"))       return { cls: "ai",     limit: 10  };
  if (pathname.startsWith("/api/search"))          return { cls: "search", limit: 60  };
  if (pathname.startsWith("/api/admin"))           return { cls: "admin",  limit: 300 };
  if (pathname.startsWith("/api/moderation/flag")) return { cls: "write",  limit: 20  };
  if (pathname.startsWith("/api"))                 return { cls: "api",    limit: 200 };
  return                                                  { cls: "global", limit: 500 };
}
