import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CoverageView } from "@/types/views/coverage";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/server", () => ({ apiGetOr: api.get, FACT_REVALIDATE: 360 }));

import { CoverageReport, share } from "../CoverageReport";
import CoveragePage from "@/app/coverage/page";

const f = (positions: number, vacant: number, covered: number) => ({ positions, vacant, covered, coverage: positions > vacant ? covered / (positions - vacant) : null });
const view: CoverageView = {
  generatedAt: "2026-12-20T22:00:00.000Z",
  layers: [
    { layer: "UNION", ...f(7, 0, 3), oldestLastChecked: "2026-12-18T00:00:00.000Z" },
    { layer: "PARLIAMENT", ...f(790, 2, 1), oldestLastChecked: null },
  ],
  tiers: [{ layer: "UNION", tier: "A", ...f(7, 0, 3) }, { layer: "PARLIAMENT", tier: "A", ...f(790, 2, 1) }],
  states: [
    { layer: "UNION", tier: "A", state: null, ...f(7, 0, 3) },
    { layer: "PARLIAMENT", tier: "A", state: { code: "IN-KL", name: "Kerala" }, ...f(29, 0, 0) },
  ],
};
const cards = (html: string, section: string) => {
  const part = html.split(`id="coverage-${section}"`)[1].split("</section>")[0];
  return Array.from(part.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)).map((m) => m[1]);
};

describe("CoverageReport (Story 13.1)", () => {
  it("every Layer and every Layer + Tier has a card, with or without Offices", () => {
    const html = renderToStaticMarkup(<CoverageReport view={view} />);
    expect(cards(html, "layers")).toEqual(["Union", "Parliament", "State", "District", "Local body"]);
    expect(cards(html, "tiers")).toHaveLength(10);
    expect(cards(html, "tiers")).toContain("District · Tier B");
    expect(html).toContain("No offices recorded yet"); // State and District have none yet: shown, not left out
  });

  it("Local body is not covered; shares round down; vacancies and the oldest check show", () => {
    const html = renderToStaticMarkup(<CoverageReport view={view} />);
    expect(html.match(/Not covered/g)).toHaveLength(3); // the Layer card and both Tier cards
    expect(html).toContain("42.8%"); // 3 of 7 = 42.857...: never shown above what it is
    expect(html).toContain("3 of 7 offices");
    expect(html).toContain("1 of 788 offices · 2 vacant");
    expect(html).toContain("Oldest check: 18 Dec 2026");
    expect([share(null), share(1), share(0.9999)]).toEqual(["–", "100%", "99.9%"]);
  });

  it("shows the refresh time in IST, and the States table with All India", () => {
    const html = renderToStaticMarkup(<CoverageReport view={view} />);
    expect(html).toMatch(/Figures as of 21 Dec 2026, 03:30 (am|AM) IST/);
    expect(html).toContain(">All India</th>");
    expect(html).toContain(">Kerala</th>");
  });

  it("before the first snapshot: says so, still lists every Layer", () => {
    const html = renderToStaticMarkup(<CoverageReport view={{ generatedAt: null, layers: [], tiers: [], states: [] }} />);
    expect(html).toContain("The first daily count has not run yet.");
    expect(cards(html, "layers")).toHaveLength(5);
  });
});

it("/coverage reads GET /api/coverage with the Fact revalidate", async () => {
  api.get.mockResolvedValue(view);
  const html = renderToStaticMarkup(await CoveragePage());
  expect(api.get).toHaveBeenCalledWith("/api/coverage", { generatedAt: null, layers: [], tiers: [], states: [] }, { revalidate: 360 });
  expect(html).toContain("Kerala");
});
