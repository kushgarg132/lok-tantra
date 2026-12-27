import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { JurisdictionView, Seat } from "@/types/views/jurisdiction";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PlacePicker } from "../PlacePicker";
import { PlaceTemplate } from "../PlaceTemplate";

const provenance = { source: { id: "s", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
const pc = (no: number, name: string, reservation = "GEN") => ({ code: `PC-IN-KL-${no}`, name, reservation });
const held: Seat = { id: "a", constituency: pc(4, "Wayanad"), state: "held", holder: { tenureId: "t1", person: { id: "p1", name: "Asha Verma", slug: "p1-asha-verma" }, party: "Party A", since: "2024-06-04", sinceApproximate: true, stale: true, provenance } };
const vacant: Seat = { id: "b", constituency: pc(9, "Alathur", "SC"), state: "vacant", since: "2026-11-22", stale: false, provenance };
const unknown: Seat = { id: "c", constituency: pc(2, "Kannur"), state: "unknown" };
const rs: Seat = { id: "r", constituency: null, state: "held", holder: { ...(held as Extract<Seat, { state: "held" }>).holder, person: { id: "p2", name: "Bina Rao", slug: "p2-bina-rao" }, stale: false } };
const state: JurisdictionView = { code: "IN-KL", name: "Kerala", kind: "STATE", reservation: null, parent: { code: "IN", name: "India" }, children: [], leadership: [], government: [], constituenciesProvenance: null, lokSabha: [vacant, held, unknown], rajyaSabha: [rs], assembly: [], candidates: null };
const headings = (html: string) => Array.from(html.matchAll(/<h2[^>]*>([^<]+)/g)).map((m) => m[1]);

describe("PlaceTemplate", () => {
  it("a State: every seat held, vacant or not available, linked to its PC; members with Source and check date", () => {
    const html = renderToStaticMarkup(<PlaceTemplate place={state} />);
    expect(headings(html)).toEqual(["Lok Sabha", "Rajya Sabha"]);
    expect(html).toContain('href="/place/PC-IN-KL-4"');
    expect(html).toContain("Alathur</a> · Reserved for SC");
    expect(html).toContain("Vacant since 22 Nov 2026");
    expect(html).toContain("not available");
    expect(html).toContain('href="/p/p1-asha-verma"');
    expect(html).toContain("Party A · since 4 Jun 2024 (approximate)");
    expect(html.match(/we checked: 16 Dec 2026/g)).toHaveLength(3); // two members and the Vacancy
    expect(html).toContain("may be outdated");
    expect(html).toContain('href="/place/IN"');
    expect(html.replace(/<button[^>]*aria-label="Report an error: [^"]*"[^>]*>Report an error<\/button>|<form[\s\S]*?<\/form>/g, "")).not.toMatch(/seat \d|<button|<details/); // Story 13.5: report triggers only
  });

  it("a PC: its seat only, without linking to itself; India: its States and the nominated members", () => {
    const pcPage = renderToStaticMarkup(<PlaceTemplate place={{ ...state, code: "PC-IN-KL-9", name: "Alathur", kind: "PC", reservation: "SC", parent: { code: "IN-KL", name: "Kerala" }, lokSabha: [vacant], rajyaSabha: [] }} />);
    expect(headings(pcPage)).toEqual(["Lok Sabha"]);
    expect(pcPage).not.toContain('href="/place/PC-IN-KL-9"');
    expect(pcPage).toContain("Reserved for SC");
    const india = renderToStaticMarkup(<PlaceTemplate place={{ ...state, code: "IN", name: "India", kind: "INDIA", parent: null, children: [{ code: "IN-KL", name: "Kerala", kind: "STATE" }], lokSabha: [], rajyaSabha: [] }} />);
    expect(headings(india)).toEqual(["States and Union Territories", "Rajya Sabha: nominated members"]);
    expect(india).toContain('href="/place/IN-KL"');
    expect(india).toContain("No seats"); // seats are seeded: none listed means none exist
  });

  it("an Assembly Constituency (Story 10.2): its own seat, nothing of Parliament and no tables", () => {
    const seat: Seat = { id: "m", constituency: { code: "AC-IN-SK-32", name: "Sangha", reservation: "SANGHA" }, state: "unknown" };
    const html = renderToStaticMarkup(<PlaceTemplate place={{ ...state, code: "AC-IN-SK-32", name: "Sangha", kind: "AC", reservation: "SANGHA", parent: { code: "IN-SK", name: "Sikkim" }, lokSabha: [], rajyaSabha: [], assembly: [seat] }} />);
    expect(headings(html)).toEqual(["Legislative Assembly", "Candidates"]);
    expect(html).toContain("Candidates and votes are not available yet.");
    expect(html).toContain("Reserved for the Sangha (monasteries)");
    expect(html).toContain("not available"); // no MLA on record is not a Vacancy
    expect(html).not.toMatch(/Vacant|\/groups\//);
  });

  it("leadership (Story 9.12): holders with Sources and portfolios, a Vacancy, else not available; Office links", () => {
    const h = (id: string, name: string, o = {}) => ({ tenureId: id, person: { id, name, slug: `${id}-x` }, party: null, startDate: "2014-10-31", startDateApproximate: false, endDate: "2019-11-12", portfolios: [], stale: false, provenance, ...o });
    const html = renderToStaticMarkup(<PlaceTemplate place={{ ...state, leadership: [
      { id: "o1", title: "Chief Minister of Kerala", role: "chief-minister", holders: [h("p8", "Dev Nair", { startDateApproximate: true })], vacancy: null },
      { id: "o2", title: "Minister, Government of Kerala", role: "minister", holders: [h("p9", "Esha Pillai", { portfolios: ["Finance", "Law"] })], vacancy: null },
      { id: "o3", title: "Speaker", role: "speaker", holders: [], vacancy: { since: "2019-05-01", stale: false, provenance } },
      { id: "o4", title: "Chief Secretary of Kerala", role: "chief-secretary", holders: [], vacancy: null },
    ] }} on="2019-06-01" />);
    expect(headings(html)[0]).toBe("Leadership");
    expect(html).toContain('href="/o/o1"');
    expect(html).toContain("31 Oct 2014 (approximate) – 12 Nov 2019");
    expect(html).toContain("Portfolios: Finance, Law");
    expect(html).toContain("Vacant since 1 May 2019");
    expect(html).toMatch(/Chief Secretary of Kerala<\/a><\/h3><p[^>]*>not available</);
  });

  it("the date picker: a labelled GET form up to today; on a past date it says so, links back, and place links keep it", () => {
    const now = renderToStaticMarkup(<PlaceTemplate place={state} />);
    expect(now).toMatch(/<form [^>]*action="\/place\/IN-KL" method="get"/);
    expect(now).toMatch(/<label for="([^"]+)"[^>]*>Date to show<\/label><input id="\1"/);
    expect(now).not.toMatch(/Return to today|Showing|\?on=/);
    const past = renderToStaticMarkup(<PlaceTemplate place={state} on="2019-06-01" />);
    expect(past).toContain("Showing 1 Jun 2019, not today.");
    expect(past).toMatch(/<a href="\/place\/IN-KL"[^>]*>Return to today/);
    expect(past).toContain('href="/place/PC-IN-KL-4?on=2019-06-01"');
    expect(past).toContain('href="/place/IN?on=2019-06-01"');
    expect(renderToStaticMarkup(<PlaceTemplate place={state} badDate />)).toMatch(/role="alert"[^>]*>That date is in the future or does not exist/);
  });

  it("a District (Story 11.6): officers with the beta label, its MLAs and MPs with their constituencies, the State government; no tables, no Rajya Sabha", () => {
    const h = (id: string, name: string, o = {}) => ({ tenureId: id, person: { id, name, slug: `${id}-x` }, party: null, startDate: "2025-04-12", startDateApproximate: false, endDate: null, portfolios: [], stale: false, provenance, ...o });
    const mla: Seat = { ...held, id: "m", constituency: { code: "AC-IN-KL-7", name: "Vidhanpur", reservation: "ST" } } as Seat;
    const district: JurisdictionView = { ...state, code: "LGD-9001", name: "Examplepur", kind: "DISTRICT", parent: { code: "IN-KL", name: "Kerala" }, lokSabha: [held, vacant], rajyaSabha: [], assembly: [mla], constituenciesProvenance: provenance,
      leadership: [
        { id: "o1", title: "District Magistrate / Collector, Examplepur (Kerala)", role: "collector", holders: [h("p1", "Asha Rao", { stale: true })], vacancy: null },
        { id: "o2", title: "Superintendent / Commissioner of Police, Examplepur (Kerala)", role: "district-police", holders: [], vacancy: null },
      ],
      government: [{ id: "o3", title: "Chief Minister of Kerala", role: "chief-minister", holders: [h("p3", "Dev Nair")], vacancy: null }] };
    const html = renderToStaticMarkup(<PlaceTemplate place={district} on="2026-06-01" />);
    expect(headings(html)).toEqual(["District officers", "Legislative Assembly", "Lok Sabha", "State government"]);
    expect(html).toMatch(/href="\/place\/IN-KL\?on=2026-06-01"[^>]*>Kerala<\/a> · District/);
    expect(html.match(/>beta</g)).toHaveLength(2); // the two District Offices, not the Chief Minister
    expect(html).toMatch(/Asha Rao<\/a><[^>]*>may be outdated/);
    expect(html).toMatch(/Commissioner of Police, Examplepur \(Kerala\)<\/a><[^>]*>beta<\/[^>]*><\/h3><p[^>]*>not available</);
    expect(html).toContain('href="/place/AC-IN-KL-7?on=2026-06-01"');
    expect(html).toContain("Constituencies that cover all or part of this District.");
    expect(html).toContain("Ministers and other offices of Kerala");
    const empty = renderToStaticMarkup(<PlaceTemplate place={{ ...district, assembly: [], lokSabha: [], constituenciesProvenance: null }} />);
    expect(empty).not.toMatch(/No seats|\/groups\/|Constituencies that/); // no mapping on record is not "no seats"
    const st = renderToStaticMarkup(<PlaceTemplate place={{ ...state, children: [{ code: "LGD-9001", name: "Examplepur", kind: "DISTRICT" }, { code: "PC-IN-KL-4", name: "Wayanad", kind: "PC" }] }} />);
    expect(headings(st)).toEqual(["Lok Sabha", "Rajya Sabha", "Districts"]);
    expect(st).toContain('href="/place/LGD-9001"');
  });

  it("one layout for every party", () => {
    const of = (party: string) => renderToStaticMarkup(<PlaceTemplate place={{ ...state, lokSabha: [{ ...held, holder: { ...(held as Extract<Seat, { state: "held" }>).holder, party } } as Seat] }} />).replace(/Party [AB]/g, "X");
    expect(of("Party A")).toBe(of("Party B"));
  });
});

it("PlacePicker: three labelled selects, both constituencies wait for a State", () => {
  const html = renderToStaticMarkup(<PlacePicker states={[{ code: "IN-KL", name: "Kerala" }]} />);
  const labels = Array.from(html.matchAll(/<label for="([^"]+)"[^>]*>([^<]+)/g)).map((m) => [m[2], html.includes(`<select id="${m[1]}"`)]);
  expect(labels).toEqual([["State or Union Territory", true], ["Lok Sabha constituency", true], ["Assembly constituency", true]]);
  expect(html).toContain('<option value="IN-KL">Kerala</option>');
  expect(html).toMatch(/<select[^>]*disabled=""/);
  expect(html).toMatch(/role="status" aria-live="polite"/);
  expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/);
});
