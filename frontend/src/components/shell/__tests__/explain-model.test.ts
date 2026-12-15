import { describe, expect, it } from "vitest";
import { explainQuestion } from "../explain-model";

const free = { inEditable: false };

describe("explainQuestion", () => {
  it("trims and collapses whitespace", () => {
    expect(explainQuestion("  Money \n  Bill ", free)).toBe('What does "Money Bill" mean?');
  });
  it("rejects under 3 and over 300 characters", () => {
    expect(explainQuestion("ab", free)).toBeNull();
    expect(explainQuestion("a".repeat(300), free)).not.toBeNull();
    expect(explainQuestion("a".repeat(301), free)).toBeNull();
  });
  it("rejects selections inside an editable field", () => {
    expect(explainQuestion("Article 21", { inEditable: true })).toBeNull();
  });
});
