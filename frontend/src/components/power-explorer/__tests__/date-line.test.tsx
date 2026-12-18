import { describe, it, expect, vi } from "vitest";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
import { dateLine } from "../PowerExplorer";

describe("date bar (Story 3.5)", () => {
  it("shows the canvas date, marked unverified when the server has not confirmed it", () => {
    expect(dateLine("2026-12-15", false)).toBe("Graph for 2026-12-15");
    expect(dateLine("1990-01-01", true)).toBe("Graph for 1990-01-01 (unverified)");
  });
});
