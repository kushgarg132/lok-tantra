import { describe, expect, it } from "vitest";
import { foldName, skeleton } from "../name-search";

// Story 12.1: the JS twins of the SQL fold and skeleton (parity with Postgres: name-search.integration.test.ts).
describe("foldName", () => {
  it.each([
    ["Rāhul Gāndhī", "rahul gandhi"], ["J.P. Nadda", "jp nadda"], ["O'Brien, Derek", "obrien derek"],
    ["PC-IN-RJ-1", "pc in rj 1"], ["  100%_x  ", "100 x"], ["क़ानून", "कानून"], ["मंत्री", "मंत्री"],
  ])("%s → %s", (a, b) => expect(foldName(a)).toBe(b));
});

describe("skeleton: common transliteration variants meet", () => {
  it.each([
    ["Narendra", "Narender"], ["Chaudhary", "Chowdhury"], ["Choudhari", "Chaudhary"], ["Lakshmi", "Laxmi"],
    ["Mukherjee", "Mukherji"], ["Vijay", "Wijay"],
  ])("%s ~ %s", (a, b) => expect(skeleton(foldName(a))).toBe(skeleton(foldName(b))));
  it("keeps a leading vowel and Devanagari as is", () => {
    expect(skeleton("amit shah")).toBe("amt s");
    expect(skeleton("नरेन्द्र")).toBe("नरेन्द्र");
  });
});
