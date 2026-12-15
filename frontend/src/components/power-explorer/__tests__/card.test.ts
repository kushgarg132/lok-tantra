import { describe, it, expect } from "vitest";
import { insetFor } from "@/components/power-explorer/nodes/card";

const decode = (uri: string | null) => decodeURIComponent((uri ?? "").replace("data:image/svg+xml;utf8,", ""));

describe("insetFor (occupant inset or state glyph, AC 7)", () => {
  it("occupied: the photo, or nothing without one", () => {
    expect(insetFor({ type: "office", state: "occupied", photoUrl: "https://x/p.jpg" }, "dark")).toBe("https://x/p.jpg");
    expect(insetFor({ type: "office", state: "occupied", photoUrl: null }, "dark")).toBeNull();
  });
  it("vacant office: a silhouette glyph in the vacant gray", () => {
    const g = decode(insetFor({ type: "office", state: "vacant", photoUrl: null }, "light"));
    expect(g).toContain("<circle");
    expect(g).toContain("#6b7280");
  });
  it("not-established and discontinued offices: a dashed glyph", () => {
    for (const state of ["not-established", "discontinued"] as const) {
      expect(decode(insetFor({ type: "office", state, photoUrl: null }, "dark"))).toContain("stroke-dasharray");
    }
  });
  it("institutions have no occupant inset", () => {
    expect(insetFor({ type: "institution", state: "not-established", photoUrl: null }, "dark")).toBeNull();
  });
});
