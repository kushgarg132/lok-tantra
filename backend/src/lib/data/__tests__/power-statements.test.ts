import { describe, it, expect, vi } from "vitest";
import { parseStatements } from "../power-statements";

const ok = { text: "Appoints the Prime Minister", articles: ["75"], basis: "constitution", source: null };
const statute = { text: "Heads the civil service", articles: [], basis: "statute", source: "Transaction of Business Rules, 1961" };

describe("parseStatements", () => {
  it("keeps valid statements in order", () => {
    expect(parseStatements([ok, statute], "x")).toEqual([ok, statute]);
  });
  it("drops invalid entries, keeps the rest, logs once", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = [
      { ...ok, articles: [] },                          // constitutional without an article
      { ...statute, source: null },                     // non-constitutional without a source
      { ...statute, articles: ["75"] },                 // articles on a statute
      { ...ok, articles: ["Art. 75"] },                 // not a bare number
      { ...ok, text: " " },
      "Appoints the PM",
    ];
    expect(parseStatements([ok, ...bad], "inst-1")).toEqual([ok]);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
  it("non-array JSON gives no statements", () => {
    expect(parseStatements(null, "x")).toEqual([]);
    expect(parseStatements({}, "x")).toEqual([]);
  });
});
