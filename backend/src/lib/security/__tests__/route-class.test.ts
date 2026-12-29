import { describe, it, expect } from "vitest";
import { classifyRoute } from "@/lib/security/route-class";

describe("classifyRoute", () => {
  it.each([
    ["/api/auth/login",           "auth",   15],
    ["/api/auth/register",        "auth",   15],
    ["/api/auth/google",          "auth",   15],
    ["/api/auth/me",              "api",    200],
    ["/api/auth/logout",          "api",    200],
    ["/api/auth/login-x",         "api",    200],
    ["/api/reports",              "report", 5  ],
    ["/api/reports/",             "report", 5  ],
    ["/api/reports/:token",       "api",    200],
    ["/api/assistant",            "ai",     10],
    ["/api/search?q=x",           "search", 60],
    ["/api/places/lookup",        "search", 60], // Story 12.1
    ["/api/admin/queues",         "admin",  300],
    ["/api/moderation/flag",      "write",  20],
    ["/api/moderation/queue",     "api",    200],
    ["/api/media/photo/p1-128-0123abcd.webp", "photo", 3000],
    ["/api/media/entity/person/p1", "api", 200],
    ["/api/graph/temporal",       "api",    200],
    ["/power-structure",          "global", 500],
  ])("%s -> %s (%i/min)", (path, cls, limit) => {
    expect(classifyRoute(path)).toEqual({ cls, limit });
  });
});
