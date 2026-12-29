import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { FACT_REVALIDATE } from "../server";

// CV-FR-20 (Story 8.6): a hidden Fact leaves cached pages within 10 minutes. Every app file that reads the backend through
// apiGet/apiGetOr is checked unless listed here as not showing Facts, so a new page is covered by default.
const NOT_FACT: Record<string, string> = {
  "learn/page.tsx": "editorial learning paths",
  "citizen-action/page.tsx": "editorial guides",
};
const APP = join(__dirname, "../../../app");
const norm = (f: string) => f.split(/[\\/]/).join("/");

// Pages, and server components that fetch for them ("../components/area/Area.tsx").
const files = ["", "../components/"].flatMap((dir) => (readdirSync(join(APP, dir), { recursive: true }) as string[]).map((f) => dir + norm(f)))
  .filter((f) => /\.(tsx?)$/.test(f) && !f.includes("__tests__"))
  .map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }))
  .filter(({ src }) => /\bapiGet(Or|Soon)?\s*[<(]/.test(src));
const factFiles = files.filter(({ f }) => !(f in NOT_FACT));

describe("Fact pages revalidate within 10 minutes", () => {
  it("covers the known Fact pages and lists only real exceptions", () => {
    expect(FACT_REVALIDATE).toBeLessThanOrEqual(600);
    expect(factFiles.map((x) => x.f.replace("../components/", "").split("/")[0])).toEqual(
      expect.arrayContaining(["bureaucracy", "constitution", "elections", "judiciary", "area", "power"]),
    );
    for (const f of Object.keys(NOT_FACT)) expect(files.some((x) => x.f === f), `stale NOT_FACT entry ${f}`).toBe(true);
  });

  it.each(factFiles.map((p) => [p.f, p.src]))("%s", (_f, src) => {
    // `revalidate: X` options and a route-segment `export const revalidate = X`; X must be FACT_REVALIDATE or a number not above
    // it (the CDN adds up to 120 s on top, Story 13.7).
    const values = Array.from(src.matchAll(/\brevalidate\s*[:=]\s*([^,}\n;]+)/g)).map((m) => m[1].trim());
    expect(values.length, "no revalidate found").toBeGreaterThan(0);
    for (const v of values) expect(v === "FACT_REVALIDATE" || (/^\d+$/.test(v) && Number(v) <= FACT_REVALIDATE), `revalidate: ${v}`).toBe(true);
  });
});
