import { describe, it, expect } from "vitest";
import { safeCallback } from "../callback";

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
    "https://evil.com/admin", "javascript:alert(1)", "http://loktantra.example/admin",
  ])("falls back to / for %j", (raw) => {
    expect(safeCallback(raw, ORIGIN)).toBe("/");
  });
});
