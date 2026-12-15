import { describe, it, expect } from "vitest";
import { normalizeQuestion, answerKey, answerSlug } from "../key";

describe("answer key", () => {
  it("normalizes", () => expect(normalizeQuestion("  Who appoints the PM?? ")).toBe("who appoints the pm"));
  it("keys equal across phrasing, differ across dates", () => {
    expect(answerKey("Who appoints the PM?", "2026-12-15")).toBe(answerKey("who appoints  the pm", "2026-12-15"));
    expect(answerKey("who appoints the pm", "2026-12-15")).not.toBe(answerKey("who appoints the pm", "2026-12-16"));
  });
  it("slugs", () => {
    expect(answerSlug("Who appoints the PM?", "abcdef1234567890")).toBe("who-appoints-the-pm-abcdef123456");
    expect(answerSlug("प्रधानमंत्री कौन", "abcdef1234567890")).toBe("q-abcdef123456");
  });
});
