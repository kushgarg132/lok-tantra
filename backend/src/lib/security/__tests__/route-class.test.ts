import { describe, it, expect } from "vitest";
import { classifyRoute } from "@/lib/security/route-class";

describe("classifyRoute (same table as frontend/src/middleware.ts)", () => {
  it.each([
    ["/api/auth/signin",          "auth",   15],
    ["/api/assistant",            "ai",     10],
    ["/api/search?q=x",           "search", 60],
    ["/api/admin/queues",         "admin",  300],
    ["/api/moderation/flag",      "write",  20],
    ["/api/moderation/queue",     "api",    200],
    ["/api/graph/temporal",       "api",    200],
    ["/power-structure",          "global", 500],
  ])("%s -> %s (%i/min)", (path, cls, limit) => {
    expect(classifyRoute(path)).toEqual({ cls, limit });
  });
});
