import { describe, it, expect } from "vitest";
import { guardRun, shrinkHold } from "../guard";

const ops = (op: string, n: number) => Array.from({ length: n }, () => ({ op }));

describe("guardRun", () => {
  it("allows up to 3 closes on a small source, holds the 4th", () => {
    expect(guardRun(ops("close", 3), { active: 20, total: 100 })).toBeNull();
    expect(guardRun(ops("close", 4), { active: 20, total: 100 })).toBe("close 4 > max(3, 10% of 20)");
  });

  it("allows 10% of active records once that is above 3", () => {
    expect(guardRun(ops("close", 10), { active: 100, total: 1000 })).toBeNull();
    expect(guardRun(ops("close", 11), { active: 100, total: 1000 })).toMatch(/^close 11/);
  });

  it("holds updates above 25% of the records", () => {
    expect(guardRun(ops("update", 25), { active: 0, total: 100 })).toBeNull();
    expect(guardRun(ops("update", 26), { active: 0, total: 100 })).toBe("update 26 > 25% of 100");
    expect(guardRun(ops("update", 1), { active: 0, total: 0 })).toMatch(/^update 1/);
  });

  it("an adapter may allow more updates (Story 8.16)", () => {
    expect(guardRun(ops("update", 110), { active: 100, total: 100 }, 1.1)).toBeNull();
    expect(guardRun(ops("update", 111), { active: 100, total: 100 }, 1.1)).toBe("update 111 > 110% of 100");
    expect(guardRun(ops("update", 1), { active: 0, total: 0 }, 1.1)).toMatch(/^update 1/);
  });

  it("holds on invalid counts", () => {
    expect(guardRun(ops("update", 1), { active: NaN, total: 100 })).toMatch(/^counts_invalid/);
    expect(guardRun(ops("close", 1), { active: -1, total: 100 })).toMatch(/^counts_invalid/);
  });

  it("ignores creates", () => {
    expect(guardRun(ops("create", 500), { active: 0, total: 0 })).toBeNull();
  });
});

describe("shrinkHold (Story 8.8, V5)", () => {
  const d = (items: number, prevItems: number | null, key = "doc") => ({ key, items, prevItems });

  it("holds below 80% of the previous count, not at 80%", () => {
    expect(shrinkHold([d(79, 100)])).toBe("rows 79 < 80% of 100 (doc)");
    expect(shrinkHold([d(80, 100)])).toBeNull();
    expect(shrinkHold([d(120, 100)])).toBeNull();
    for (let n = 5; n <= 500; n += 5) expect(shrinkHold([d(n * 4 / 5, n)])).toBeNull(); // exactly 80%, no float surprise
  });

  it("needs a previous count, and leaves zero items to the zero-items check", () => {
    expect(shrinkHold([d(1, null), d(1, 0), d(0, 100)])).toBeNull();
    expect(shrinkHold([])).toBeNull();
  });

  it("names the first document and counts the others", () => {
    expect(shrinkHold([d(10, 10, "ok"), d(1, 10, "a"), d(2, 10, "b"), d(3, 10, "c")])).toBe("rows 1 < 80% of 10 (a) +2 more");
  });
});
