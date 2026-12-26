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
  accuracy: [],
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
    expect(html.match(/Not covered/g)).toHaveLength(4); // the Layer card, both Tier cards and the accuracy card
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
    const html = renderToStaticMarkup(<CoverageReport view={{ generatedAt: null, layers: [], tiers: [], states: [], accuracy: [] }} />);
    expect(html).toContain("The first daily count has not run yet.");
    expect(cards(html, "layers")).toHaveLength(5);
  });
});

describe("accuracy audit (Story 13.2)", () => {
  const section = (accuracy: CoverageView["accuracy"]) =>
    renderToStaticMarkup(<CoverageReport view={{ ...view, accuracy }} />).split('id="coverage-accuracy"')[1].split("</section>")[0];

  it("every Layer has a card; one without a completed month says so and shows no figure", () => {
    for (const html of [section([]), section(undefined as never)]) { // undefined: a backend from before the story
      expect(Array.from(html.matchAll(/<h3/g))).toHaveLength(5);
      expect(html.match(/No completed check yet/g)).toHaveLength(4);
      expect(html).toContain("at least 98% correct");
      expect(html.split("</p>").slice(1).join("")).not.toMatch(/\d+(\.\d+)?%/); // after the lead text
    }
  });

  it("shows the share, its interval rounded outward, the number checked, Tier A and the month", () => {
    const html = section([{ layer: "STATE", month: "2026-12", correct: 28, checked: 29, unverified: 1, interval: [0.82821, 0.99386], tierA: { correct: 8, checked: 8 } }]);
    for (const s of ["96.5%", "95% interval: 82.8% to 99.4%", "28 of 29 checked holders correct", "Tier A: 8 of 8 correct (target: at least 98%)", "Could not be verified, not counted: 1", "Sample of December 2026"]) expect(html).toContain(s);
  });

  it("nothing verified: no share and no interval", () => {
    const html = section([{ layer: "UNION", month: "2026-12", correct: 0, checked: 0, unverified: 2, interval: null, tierA: { correct: 0, checked: 0 } }]);
    expect(html).toContain("None could be verified");
    expect(html).not.toContain("95% interval");
    expect(html).not.toContain("Tier A: ");
  });
});

it("/coverage reads GET /api/coverage with the Fact revalidate", async () => {
  api.get.mockResolvedValue(view);
  const html = renderToStaticMarkup(await CoveragePage());
  expect(api.get).toHaveBeenCalledWith("/api/coverage", { generatedAt: null, layers: [], tiers: [], states: [], accuracy: [] }, { revalidate: 360 });
  expect(html).toContain("Kerala");
});
