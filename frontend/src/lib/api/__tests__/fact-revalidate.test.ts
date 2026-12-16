import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { FACT_REVALIDATE } from "../server";

// CV-FR-20 (Story 8.6): a hidden Fact leaves cached pages within 10 minutes, so no page that reads a view caches longer.
// Editorial pages carry no Facts and may cache longer; a new view page is covered until it is listed here.
const EDITORIAL = new Set(["learn", "citizen-action"]);
const APP = join(__dirname, "../../../app");

const pages = (readdirSync(APP, { recursive: true }) as string[]).filter((f) => f.endsWith("page.tsx"));
const viewPages = pages
  .map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }))
  .filter(({ f, src }) => src.includes("/api/views/") && !EDITORIAL.has(f.split(/[\\/]/)[0]));

describe("Fact pages revalidate within 10 minutes", () => {
  it("covers the known Fact pages", () => {
    expect(FACT_REVALIDATE).toBeLessThanOrEqual(600);
    expect(viewPages.map((p) => p.f.split(/[\\/]/)[0]).sort()).toEqual(
      expect.arrayContaining(["bureaucracy", "constitution", "elections", "judiciary", "parties", "representatives", "timeline"]),
    );
  });

  it.each(viewPages.map((p) => [p.f, p.src]))("%s", (_f, src) => {
    for (const m of Array.from(src.matchAll(/revalidate:\s*([^\s,}]+)/g))) {
      const v = m[1];
      expect(v === "FACT_REVALIDATE" || (/^\d+$/.test(v) && Number(v) <= 600), `revalidate: ${v}`).toBe(true);
    }
    expect(src).toMatch(/revalidate:/);
  });
});
