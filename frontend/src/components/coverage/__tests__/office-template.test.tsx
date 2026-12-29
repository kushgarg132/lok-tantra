import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OfficeHolder, OfficeView } from "@/types/views/office";
import { OfficeTemplate } from "../OfficeTemplate";

// Story 9.11: the Office page.
const provenance = { source: { id: "s", publisher: "Wikidata", url: "https://www.wikidata.org", licence: "CC0" }, sourceUpdated: null, lastChecked: "2026-12-19T00:00:00.000Z" };
const holder = (o: Partial<OfficeHolder> = {}): OfficeHolder => ({
  tenureId: "t2", person: { id: "p2", name: "Asha Verma", slug: "p2-asha-verma" }, party: null, startDate: "2022-07-25", startDateApproximate: false,
  endDate: null, portfolios: [], stale: false, provenance, ...o,
});
const base: OfficeView = {
  id: "pos", title: "President of India", institution: { name: "President of India", slug: "president" }, jurisdiction: { code: "IN", name: "India" },
  layer: "UNION", tier: "A", multiHolder: false, citation: "Art. 52-62", powersOf: "institution",
  powers: [
    { text: "Grants pardons", articles: ["72"], basis: "constitution", source: null },
    { text: "Registers political parties", articles: [], basis: "statute", source: "RP Act 1951, s. 29A" },
  ],
  appointedBy: null, removableBy: "Parliament", current: [holder()], vacancy: null,
  past: [holder({ tenureId: "t1", person: { id: "p1", name: "Bina Rao", slug: "p1-bina-rao" }, startDate: "2017-07-25", endDate: "2022-07-24" })],
  pastTruncated: false, historyFrom: 1950,
};
const render = (o: Partial<OfficeView> = {}) => renderToStaticMarkup(<OfficeTemplate office={{ ...base, ...o }} />);
const headings = (html: string) => Array.from(html.matchAll(/<h2[^>]*>([^<]+)/g)).map((m) => m[1]);

describe("OfficeTemplate", () => {
  it("powers with Article links, citation, holder and past holders with their Sources", () => {
    const html = render();
    expect(headings(html)).toEqual(["Holder", "Powers of the President of India", "Past holders"]);
    expect(html).toContain("Constitutional basis: Art. 52-62");
    expect(html).toContain('href="/constitution?article=72"');
    expect(html).toContain("Statutory, not in the Constitution · Source: RP Act 1951, s. 29A");
    expect(html).toContain('href="/p/p2-asha-verma"');
    expect(html).toContain("25 Jul 2022 – present");
    expect(html).toContain("25 Jul 2017 – 24 Jul 2022");
    expect(html.match(/we checked: 19 Dec 2026/g)).toHaveLength(2);
    expect(html).toContain("No record before 1950.");
    expect(html).toContain('href="/place/IN"');
  });

  it("vacant since an open Vacancy, else not available; never a guess", () => {
    const vacant = render({ current: [], vacancy: { since: "2026-11-22", stale: true, provenance } });
    expect(vacant).toContain("Vacant since 22 Nov 2026");
    expect(vacant).toContain("may be outdated");
    const unknown = render({ current: [], vacancy: null });
    expect(unknown).not.toContain("Vacant");
    expect(unknown).toMatch(/Holder<\/h2><p[^>]*>not available</);
  });

  it("lists every current holder of a multi-holder Office, with portfolios", () => {
    const html = render({ multiHolder: true, current: [holder({ portfolios: ["Finance", "Corporate Affairs"] }), holder({ tenureId: "t3", person: { id: "p3", name: "Chandra Das", slug: "p3-chandra-das" } })] });
    expect(headings(html)[0]).toBe("Current holders");
    expect(html).toContain("Portfolios: Finance, Corporate Affairs");
    expect(html).toContain('href="/p/p3-chandra-das"');
  });

  it("says what is missing: no citation, no powers, no past holders, no history start, a capped list", () => {
    const html = render({ citation: null, powers: [], powersOf: "office", past: [], historyFrom: null });
    expect(headings(html)[1]).toBe("Powers");
    expect(html).toContain("Constitutional basis: Not in the Constitution");
    expect(html).toContain("No powers recorded.");
    expect(html).toContain("No earlier holders recorded.");
    expect(html).toContain("Our records of earlier holders have no start year yet.");
    expect(render({ pastTruncated: true })).toContain("Only the latest 1 terms are listed.");
  });

  it("lists earlier holders by date: the period first, then the name", () => {
    const html = render(), past = html.slice(html.indexOf("Past holders"));
    expect(past.indexOf("25 Jul 2017 – 24 Jul 2022")).toBeLessThan(past.indexOf("Bina Rao"));
    expect(past.indexOf("25 Jul 2017")).toBeGreaterThan(0);
  });

  it("names a Source once for a run of earlier holders that share it, and says how many it covers", () => {
    const past = (tenureId: string, url: string) => holder({ tenureId, endDate: "2022-07-24", provenance: { ...provenance, source: { ...provenance.source, url } } });
    const html = render({ past: [past("a", "https://x.org/1"), past("b", "https://x.org/1"), past("c", "https://x.org/1"), past("d", "https://x.org/2")] });
    expect(html.split("https://x.org/1")).toHaveLength(2);
    expect(html).toContain("For these 3 terms.");
    expect(html.split("https://x.org/2")).toHaveLength(2);
    expect(html).not.toContain("For these 1");
  });

  it("marks District data beta", () => {
    expect(render({ layer: "DISTRICT" })).toContain(">beta<");
    expect(render()).not.toContain(">beta<");
  });
});
