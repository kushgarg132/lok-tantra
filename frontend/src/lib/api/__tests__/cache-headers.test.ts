import { afterEach, describe, expect, it, vi } from "vitest";
import { COVERAGE_PAGES } from "@shared/flags";
import { FACT_REVALIDATE } from "../server";

// Story 13.7 AC 3 (CV-FR-20, V3): the CDN may keep a Fact page (people, places, the Fact hubs) at most s-maxage +
// stale-while-revalidate <= 600 s, so the Takedown page's "cached pages clear within 10 minutes" holds.
type Rule = { source: string; missing?: { type: string; key: string }[]; headers: { key: string; value: string }[] };

async function rules(coveragePublic: string): Promise<Rule[]> {
  vi.resetModules();
  vi.stubEnv("COVERAGE_PUBLIC", coveragePublic);
  vi.stubEnv("VERCEL", "");
  const { default: config } = await import("../../../../next.config.mjs");
  return (await config.headers!()) as Rule[];
}

/** The Cache-Control (or `header`) a path gets: Next applies every matching rule in order, so the last match wins. */
function cacheControl(all: Rule[], path: string, header = "cache-control"): string | undefined {
  let value: string | undefined;
  for (const r of all) {
    // path-to-regexp subset used in next.config: "(a|b)" groups and a trailing "/:path*".
    const re = new RegExp(`^${r.source.replace("/:path*", "(/.*)?").replace(/:\w+/g, "[^/]+")}$`);
    const h = r.headers.find((x) => x.key.toLowerCase() === header);
    if (h && re.test(path)) value = h.value;
  }
  return value;
}

const seconds = (v: string, d: string) => Number(new RegExp(`${d}=(\\d+)`).exec(v)?.[1] ?? 0);
const PEOPLE_AND_PLACES = ["/p/some-person", "/place/IN", "/place/PC-IN-KL-4", "/me", "/o/some-office", "/groups/x"];
const FACT_APIS = ["/api/parties", "/api/parties/bjp", "/api/timeline", "/api/institutions/x", "/api/judiciary", "/api/coverage"];
const FACT_HUBS = ["/constitution", "/parties", "/elections", "/judiciary", "/power", "/coverage", "/"];

afterEach(() => { vi.unstubAllEnvs(); });

describe("Fact page Cache-Control", () => {
  it("people and place pages: public, s-maxage + stale-while-revalidate <= 600 s once public", async () => {
    const all = await rules("true");
    for (const path of [...PEOPLE_AND_PLACES, ...FACT_HUBS, ...FACT_APIS]) {
      const v = cacheControl(all, path);
      expect(v, path).toMatch(/\bpublic\b/);
      expect(seconds(v!, "s-maxage"), path).toBeGreaterThan(0);
      // An expired data entry is served once more, so the CDN can hold one stale render twice over (review).
      expect(FACT_REVALIDATE + 2 * (seconds(v!, "s-maxage") + seconds(v!, "stale-while-revalidate")), path).toBeLessThanOrEqual(600);
    }
  });

  it("while COVERAGE_PUBLIC is off, people and place pages are never in a shared cache", async () => {
    const all = await rules("false");
    for (const path of PEOPLE_AND_PLACES) expect(cacheControl(all, path), path).toBe("private, no-store");
  });

  it("Story 10.10: answers with affidavit data for admins get no shared-cache header here; the backend sends no-store", async () => {
    const all = await rules("false");
    for (const path of ["/api/graph/person/p1", "/api/representatives/p1", "/api/ask", "/api/answers/fact-x", "/api/views/person/p1", "/api/groups/council/IN-BR.csv"]) expect(cacheControl(all, path), path).toBeUndefined();
  });

  it("other pages are untouched", async () => {
    const all = await rules("true");
    for (const path of ["/pa", "/terms", "/takedown", "/places"]) expect(cacheControl(all, path), path).toBeUndefined();
  });

  it("an error report's status page (Story 13.5): never shared, whatever the flag", async () => {
    for (const flag of ["true", "false"]) expect(cacheControl(await rules(flag), "/report/abc"), flag).toBe("private, no-store");
  });

  it("the hierarchy: the Union chart is shared; the other charts differ for an admin, so only once public", async () => {
    const rule = async (flag: string) => (await rules(flag)).filter((r) => r.source === "/power/hierarchy");
    const headers = [{ key: "Vercel-CDN-Cache-Control", value: expect.stringMatching(/^public, s-maxage=60/) }];
    expect(await rule("false")).toEqual([{ source: "/power/hierarchy", missing: [{ type: "query", key: "chart" }], headers }]);
    expect(await rule("true")).toEqual([{ source: "/power/hierarchy", headers }]);
  });

  it("covers every coverage page (COVERAGE_PAGES)", async () => {
    const all = await rules("false");
    for (const page of COVERAGE_PAGES) expect(cacheControl(all, `/${page}/x`), page).toBe("private, no-store");
  });
});

// Dynamic pages answer `private, no-store` themselves, which beats the rule above; Vercel reads this header first.
describe("Vercel-CDN-Cache-Control", () => {
  const cdn = (all: Rule[], path: string) => cacheControl(all, path, "vercel-cdn-cache-control");
  const HUBS = ["/constitution", "/parties", "/elections", "/judiciary", "/coverage", "/representatives", "/bureaucracy", "/power", "/acts", "/learn", "/"];

  it("the public hub pages: the same short cache as the Fact pages", async () => {
    const all = await rules("false");
    for (const path of HUBS) {
      const v = cdn(all, path);
      expect(v, path).toBe(cacheControl(all, "/elections"));
      expect(FACT_REVALIDATE + 2 * (seconds(v!, "s-maxage") + seconds(v!, "stale-while-revalidate")), path).toBeLessThanOrEqual(600);
    }
  });

  it("nothing personal or private, whatever the flag", async () => {
    for (const flag of ["true", "false"]) {
      const all = await rules(flag);
      for (const path of ["/admin", "/admin/updates", "/auth/signin", "/report/abc", ...COVERAGE_PAGES.flatMap((p) => [`/${p}`, `/${p}/x`])]) {
        expect(cdn(all, path), `${flag} ${path}`).toBeUndefined();
      }
    }
  });
});
