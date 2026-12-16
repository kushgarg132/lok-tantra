import { describe, it, expect, vi, afterEach } from "vitest";
import { parseAssets, parseCases } from "../accountability";

const assets = { total: 12345678, affidavitYear: 2024, sourceUrl: "https://myneta.info/LokSabha2024/candidate.php?candidate_id=1", fetchedAt: "2026-12-01" };
const cases = { count: 2, cases: [{ summary: "IPC 147, 148 (rioting)" }], affidavitYear: 2024, sourceUrl: null, fetchedAt: "2026-12-01" };

afterEach(() => { vi.restoreAllMocks(); });

describe("accountability read side", () => {
  it("keeps valid values, and a declared 0 is data", () => {
    expect(parseAssets(assets, "p")).toEqual(assets);
    expect(parseCases(cases, "p")).toEqual(cases);
    const zero = { ...cases, count: 0, cases: [] };
    expect(parseCases(zero, "p")).toEqual(zero);
  });

  it("null column is missing without a log", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseAssets(null, "p")).toBeNull();
    expect(parseCases(undefined, "p")).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("legacy ADR shapes read as missing, logged once each", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseAssets({ totalAssets: 5000000 }, "p")).toBeNull();
    expect(parseCases([{ count: 3, source: "https://myneta.info" }], "p")).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("rejects bad figures and dates", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseAssets({ ...assets, total: -1 }, "p")).toBeNull();
    expect(parseAssets({ ...assets, total: 1.5 }, "p")).toBeNull();
    expect(parseAssets({ ...assets, fetchedAt: "1 Dec 2026" }, "p")).toBeNull();
    expect(parseAssets({ ...assets, fetchedAt: "2026-13-45" }, "p")).toBeNull();
    expect(parseAssets({ ...assets, fetchedAt: "2026-02-30" }, "p")).toBeNull();
    expect(parseAssets({ ...assets, sourceUrl: "javascript:alert(1)" }, "p")).toBeNull();
    expect(parseAssets({ ...assets, affidavitYear: new Date().getFullYear() + 1 }, "p")).toBeNull();
    expect(parseCases({ ...cases, count: 1.5 }, "p")).toBeNull();
    expect(parseCases({ ...cases, count: 0 }, "p")).toBeNull(); // more summaries than cases
    expect(parseCases({ ...cases, cases: [{ summary: " " }] }, "p")).toBeNull();
  });
});
