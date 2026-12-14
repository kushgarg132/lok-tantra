// Route classes and per-minute limits for every /api route the backend serves.
// frontend/src/middleware.ts keeps only the auth (15) and global (500) rows for what Next
// still serves (pages, /api/auth until Story 6.3): change them together.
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
