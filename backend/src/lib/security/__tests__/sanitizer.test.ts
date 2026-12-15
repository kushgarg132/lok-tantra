import { describe, it, expect } from "vitest";
import { sanitizeQuery } from "../sanitizer";

describe("sanitizeQuery", () => {
  it("keeps letters of any script and basic punctuation", () => {
    for (const q of ["பிரதமரை யார்?", "ప్రధాని ఎవరు", "ಪ್ರಧಾನಿ ಯಾರು", "പ്രധാനമന്ത്രി", "વડાપ્રધાન કોણ", "وزیر اعظم کون ہے", "प्रधानमंत्री कौन?", "Who is PM?"]) {
      expect(sanitizeQuery(q)).toBe(q);
    }
  });
  it("strips emoji and tags", () => {
    expect(sanitizeQuery("🙂🙂")).toBe("");
    expect(sanitizeQuery("<b>hi</b> 🙂 there")).toBe("hi there");
  });
});
