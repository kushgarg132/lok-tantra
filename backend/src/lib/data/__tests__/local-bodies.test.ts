import { expect, it } from "vitest";
import { LOCAL_BODIES } from "@shared/data/local-bodies";

it("every town has its own code and name, a District and well-formed PIN codes", () => {
  expect(new Set(LOCAL_BODIES.map((b) => b.code)).size).toBe(LOCAL_BODIES.length);
  expect(new Set(LOCAL_BODIES.map((b) => b.name)).size).toBe(LOCAL_BODIES.length);
  for (const b of LOCAL_BODIES) {
    expect(b.code).toMatch(/^ULB-[A-Z]{2}-[A-Z]{2}-[A-Z0-9-]+$/);
    expect(b.code.length, b.code).toBeLessThanOrEqual(32);
    expect(b.district).toMatch(/^LGD-\d+$/);
    for (const p of b.pins) expect(p, b.code).toMatch(/^[1-9]\d{5}$/);
  }
});
