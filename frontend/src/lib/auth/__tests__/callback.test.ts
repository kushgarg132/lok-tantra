import { describe, it, expect } from "vitest";
import { afterSignIn, safeCallback } from "../callback";

const ORIGIN = "https://loktantra.example";

describe("safeCallback", () => {
  it.each([
    ["/admin", "/admin"],
    ["/admin/moderation?tab=open#x", "/admin/moderation?tab=open#x"],
    ["/elections", "/elections"],
  ])("keeps the same-origin path %s", (raw, expected) => {
    expect(safeCallback(raw, ORIGIN)).toBe(expected);
  });

  it.each([
    null, "", "//evil.com", "/\\evil.com", "\\\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\n/evil.com",
    "/.//evil.com", "/x/..//evil.com", "/%2e//evil.com",
    "https://evil.com/admin", "javascript:alert(1)", "http://loktantra.example/admin",
  ])("falls back to / for %j", (raw) => {
    expect(safeCallback(raw, ORIGIN)).toBe("/");
  });
});

describe("afterSignIn", () => {
  const origin = "https://x.test";
  it("explicit callbackUrl wins, for an admin too", () =>
    expect(afterSignIn({ role: "ADMIN", callbackUrl: "/admin/updates?p=2", from: "/", origin })).toBe("/admin/updates?p=2"));
  it("admin without callbackUrl goes to the console", () =>
    expect(afterSignIn({ role: "ADMIN", callbackUrl: null, from: "/elections", origin })).toBe("/admin"));
  it("anyone else returns to where they were", () =>
    expect(afterSignIn({ role: "USER", callbackUrl: null, from: "/elections", origin })).toBe("/elections"));
  it("never leaves the site", () =>
    expect(afterSignIn({ role: "USER", callbackUrl: null, from: "//evil.com", origin })).toBe("/"));
  it("never returns to the sign-in page", () =>
    expect(afterSignIn({ role: "USER", callbackUrl: null, from: "/auth/signin", origin })).toBe("/"));
});
