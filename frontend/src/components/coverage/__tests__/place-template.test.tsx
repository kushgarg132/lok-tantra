import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { JurisdictionView, Seat } from "@/types/views/jurisdiction";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PlacePicker } from "../PlacePicker";
import { PlaceTemplate } from "../PlaceTemplate";

const provenance = { source: { id: "s", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
const pc = (no: number, name: string, reservation = "GEN") => ({ code: `PC-IN-KL-${no}`, name, reservation });
const held: Seat = { id: "a", constituency: pc(4, "Wayanad"), state: "held", holder: { tenureId: "t1", person: { id: "p1", name: "Asha Verma", slug: "p1-asha-verma" }, party: "Party A", since: "2024-06-04", stale: true, provenance } };
const vacant: Seat = { id: "b", constituency: pc(9, "Alathur", "SC"), state: "vacant", since: "2026-11-22", stale: false, provenance };
const unknown: Seat = { id: "c", constituency: pc(2, "Kannur"), state: "unknown" };
const rs: Seat = { id: "r", constituency: null, state: "held", holder: { ...(held as Extract<Seat, { state: "held" }>).holder, person: { id: "p2", name: "Bina Rao", slug: "p2-bina-rao" }, stale: false } };
const state: JurisdictionView = { code: "IN-KL", name: "Kerala", kind: "STATE", reservation: null, parent: { code: "IN", name: "India" }, children: [], lokSabha: [vacant, held, unknown], rajyaSabha: [rs] };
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
    expect(html).toContain("Party A · since 4 Jun 2024");
    expect(html.match(/we checked: 16 Dec 2026/g)).toHaveLength(3); // two members and the Vacancy
    expect(html).toContain("may be outdated");
    expect(html).toContain('href="/place/IN"');
    expect(html.replace(/<button[^>]*aria-label="Report an error: [^"]*"[^>]*>Report an error<\/button>/g, "")).not.toMatch(/seat \d|<button|<details/); // Story 13.5: report triggers only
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

  it("one layout for every party", () => {
    const of = (party: string) => renderToStaticMarkup(<PlaceTemplate place={{ ...state, lokSabha: [{ ...held, holder: { ...(held as Extract<Seat, { state: "held" }>).holder, party } } as Seat] }} />).replace(/Party [AB]/g, "X");
    expect(of("Party A")).toBe(of("Party B"));
  });
});

it("PlacePicker: two labelled selects, the second waits for a State", () => {
  const html = renderToStaticMarkup(<PlacePicker states={[{ code: "IN-KL", name: "Kerala" }]} />);
  const labels = Array.from(html.matchAll(/<label for="([^"]+)"[^>]*>([^<]+)/g)).map((m) => [m[2], html.includes(`<select id="${m[1]}"`)]);
  expect(labels).toEqual([["State or Union Territory", true], ["Lok Sabha constituency", true]]);
  expect(html).toContain('<option value="IN-KL">Kerala</option>');
  expect(html).toMatch(/<select[^>]*disabled=""/);
  expect(html).toMatch(/role="status" aria-live="polite"/);
  expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/);
});
