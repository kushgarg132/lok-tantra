import { describe, it, expect } from "vitest";
import { SNAP_HEIGHT, nextSnap, snapAfterDrag, pushSheet, popSheet } from "@/components/ui/sheet-model";

describe("sheet snap points (peek 120px / half 50vh / full 92vh)", () => {
  it("heights", () => {
    expect(SNAP_HEIGHT).toEqual({ peek: "120px", half: "50vh", full: "92vh" });
  });
  it("down steps full -> half -> peek -> closed; up steps peek -> half -> full and stays", () => {
    expect(nextSnap("full", "down")).toBe("half");
    expect(nextSnap("half", "down")).toBe("peek");
    expect(nextSnap("peek", "down")).toBe("closed");
    expect(nextSnap("peek", "up")).toBe("half");
    expect(nextSnap("full", "up")).toBe("full");
  });
  it("a drag moves one step past 60px or a fast flick, else stays", () => {
    expect(snapAfterDrag("half", 80, 0)).toBe("peek");
    expect(snapAfterDrag("half", -80, 0)).toBe("full");
    expect(snapAfterDrag("half", 20, 0)).toBe("half");
    expect(snapAfterDrag("half", 10, 900)).toBe("peek");
    expect(snapAfterDrag("peek", 10, 900)).toBe("closed");
    expect(snapAfterDrag("half", -10, -900)).toBe("full");
  });
});

describe("sheet stack (one level of stacking max)", () => {
  it("pushes up to two; a third replaces the top and reports it", () => {
    let r = pushSheet([], "profile");
    expect(r).toEqual({ stack: ["profile"], replaced: null });
    r = pushSheet(r.stack, "citation");
    expect(r).toEqual({ stack: ["profile", "citation"], replaced: null });
    r = pushSheet(r.stack, "citation-2");
    expect(r).toEqual({ stack: ["profile", "citation-2"], replaced: "citation" });
  });
  it("pushing an id already open is a no-op; pop removes only that id", () => {
    expect(pushSheet(["a"], "a")).toEqual({ stack: ["a"], replaced: null });
    expect(popSheet(["a", "b"], "a")).toEqual(["b"]);
    expect(popSheet(["a"], "x")).toEqual(["a"]);
  });
});
