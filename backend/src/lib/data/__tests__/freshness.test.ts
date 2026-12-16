import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { FRESHNESS_DAYS, freshness } from "@shared/freshness";
import { COPY, copy } from "@shared/copy";

// CV-PRD §6.3. Age = whole UTC days since lastChecked; "after N days" means age > N (day N itself is still fresh).
const now = new Date("2026-12-16T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("freshness (P2)", () => {
  it.each([
    ["UNION", "A", 13, "fresh"], ["UNION", "A", 14, "fresh"], ["UNION", "A", 15, "flagged"],
    ["PARLIAMENT", "A", 15, "flagged"], ["STATE", "A", 14, "fresh"],
    ["UNION", "B", 29, "fresh"], ["UNION", "B", 30, "fresh"], ["STATE", "B", 31, "flagged"],
    ["DISTRICT", "A", 59, "fresh"], ["DISTRICT", "A", 60, "fresh"], ["DISTRICT", "A", 61, "flagged"],
    ["DISTRICT", "B", 179, "flagged"], ["DISTRICT", "B", 180, "flagged"], ["DISTRICT", "B", 181, "hidden"],
  ] as const)("%s Tier %s, %i days unconfirmed: %s (flag when age > threshold)", (layer, tier, days, want) => {
    expect(freshness(layer, tier, daysAgo(days), now)).toBe(want);
  });

  it("never hides Union, Parliament or State Facts, however old", () => {
    for (const layer of ["UNION", "PARLIAMENT", "STATE"] as const) {
      for (const tier of ["A", "B"] as const) expect(freshness(layer, tier, daysAgo(10_000), now)).toBe("flagged");
    }
  });

  it("flags a Fact that was never checked, and an unreadable date", () => {
    expect(freshness("UNION", "A", null, now)).toBe("flagged");
    expect(freshness("UNION", "A", "not a date", now)).toBe("flagged");
  });

  it("treats a future lastChecked as age 0, and accepts ISO strings", () => {
    expect(freshness("DISTRICT", "A", "2027-06-01T00:00:00Z", now)).toBe("fresh");
    expect(freshness("UNION", "A", daysAgo(15).toISOString(), now)).toBe("flagged");
  });

  it("keeps the §6.3 day counts", () => {
    expect(FRESHNESS_DAYS).toEqual({ UNION_A: { flag: 14, hide: null }, UNION_B: { flag: 30, hide: null }, DISTRICT: { flag: 60, hide: 180 } });
  });
});

describe("copy (P11)", () => {
  it("has the fixed strings, each non-empty and unique", () => {
    expect(copy).toMatchObject({
      notAvailable: "not available", notPublished: "not published by this legislature", noSourcedAnswer: "No sourced answer found",
      approximate: "approximate", beta: "beta", mayBeOutdated: "may be outdated",
    });
    const values = Object.values(COPY.en);
    expect(values.every((v) => v.length > 0)).toBe(true);
    expect(new Set(values).size).toBe(values.length);
  });

  it("is not hard-coded in new code: the P11 strings appear only in shared/src/copy.ts", () => {
    // Existing UI copy predates P11; this guards the new provenance/freshness code paths.
    const root = path.join(__dirname, "../../../../..");
    const dirs = ["backend/src/lib/data/provenance.ts", "shared/src/freshness.ts", "shared/src/types/provenance.ts"];
    for (const f of dirs) {
      const p = path.join(root, f);
      if (!statSync(p, { throwIfNoEntry: false })) continue;
      const src = readFileSync(p, "utf8");
      for (const s of ["may be outdated", "licence not stated", "not available"]) expect(src.includes(`"${s}"`), `${f} hard-codes "${s}"`).toBe(false);
    }
    expect(readdirSync(path.join(root, "shared/src"))).toContain("copy.ts");
  });
});
