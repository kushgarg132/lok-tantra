import { afterEach, describe, expect, it, vi } from "vitest";

// Story 13.7 AC 3 (CV-FR-20, V3): the CDN may keep a Fact page (people, places, the Fact hubs) at most s-maxage +
// stale-while-revalidate <= 600 s, so the Takedown page's "cached pages clear within 10 minutes" holds.
type Rule = { source: string; headers: { key: string; value: string }[] };

async function rules(coveragePublic: string): Promise<Rule[]> {
  vi.resetModules();
  vi.stubEnv("COVERAGE_PUBLIC", coveragePublic);
  vi.stubEnv("VERCEL", "");
  const { default: config } = await import("../../../../next.config.mjs");
  return (await config.headers!()) as Rule[];
}

/** The Cache-Control a path gets: Next applies every matching rule in order, so the last match wins. */
function cacheControl(all: Rule[], path: string): string | undefined {
  let value: string | undefined;
  for (const r of all) {
    // path-to-regexp subset used in next.config: "(a|b)" groups and a trailing "/:path*".
    const re = new RegExp(`^${r.source.replace("/:path*", "(/.*)?").replace(/:\w+/g, "[^/]+")}$`);
    const h = r.headers.find((x) => x.key.toLowerCase() === "cache-control");
    if (h && re.test(path)) value = h.value;
  }
  return value;
}

const seconds = (v: string, d: string) => Number(new RegExp(`${d}=(\\d+)`).exec(v)?.[1] ?? 0);
const PEOPLE_AND_PLACES = ["/p/some-person", "/place/IN", "/place/PC-IN-KL-4", "/me"];
const FACT_HUBS = ["/constitution", "/parties", "/elections", "/judiciary", "/power-explorer"];

afterEach(() => { vi.unstubAllEnvs(); });

describe("Fact page Cache-Control", () => {
  it("people and place pages: public, s-maxage + stale-while-revalidate <= 600 s once public", async () => {
    const all = await rules("true");
    for (const path of [...PEOPLE_AND_PLACES, ...FACT_HUBS]) {
      const v = cacheControl(all, path);
      expect(v, path).toMatch(/\bpublic\b/);
      expect(seconds(v!, "s-maxage"), path).toBeGreaterThan(0);
      expect(seconds(v!, "s-maxage") + seconds(v!, "stale-while-revalidate"), path).toBeLessThanOrEqual(600);
    }
  });

  it("while COVERAGE_PUBLIC is off, people and place pages are never in a shared cache", async () => {
    const all = await rules("false");
    for (const path of PEOPLE_AND_PLACES) expect(cacheControl(all, path), path).toBe("private, no-store");
  });

  it("other pages are untouched", async () => {
    const all = await rules("true");
    for (const path of ["/", "/pa", "/terms", "/takedown", "/places"]) expect(cacheControl(all, path), path).toBeUndefined();
  });
});
