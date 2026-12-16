import { describe, it, expect } from "vitest";
import { guardRun } from "../guard";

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

  it("holds on invalid counts", () => {
    expect(guardRun(ops("update", 1), { active: NaN, total: 100 })).toMatch(/^counts_invalid/);
    expect(guardRun(ops("close", 1), { active: -1, total: 100 })).toMatch(/^counts_invalid/);
  });

  it("ignores creates", () => {
    expect(guardRun(ops("create", 500), { active: 0, total: 0 })).toBeNull();
  });
});
