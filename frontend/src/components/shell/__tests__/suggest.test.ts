import { describe, expect, it } from "vitest";
import { matchSuggestions } from "../suggest";
import { isActive } from "../hubs";

const Q = ["Who appoints the Prime Minister?", "What does Article 21 protect?", "What is a Money Bill?"];

describe("matchSuggestions", () => {
  it("returns all for empty input, capped by limit", () => {
    expect(matchSuggestions(Q, "  ")).toEqual(Q);
    expect(matchSuggestions(Q, "", 2)).toHaveLength(2);
  });
  it("matches every word, case-insensitively", () => {
    expect(matchSuggestions(Q, "ARTICLE 21")).toEqual([Q[1]]);
    expect(matchSuggestions(Q, "money prime")).toEqual([]);
  });
});

describe("isActive", () => {
  it("matches home exactly and others by prefix", () => {
    expect(isActive("/", "/constitution")).toBe(false);
    expect(isActive("/constitution", "/constitution/article-21")).toBe(true);
    expect(isActive("/constitution", "/constitutional")).toBe(false);
  });
});
