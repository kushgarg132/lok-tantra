import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LOK_SABHA_RESULTS } from "@shared/data/lok-sabha-results";
import { ParliamentSeats, StateResultsGrid } from "../ParliamentSeats";
import { ElectionDashboard } from "../ElectionDashboard";
import type { PartyResult, StateResult } from "@/types/views/elections";

// Story 13.8 (D32, AC 2): no official outline in the repo, so the Elections hub draws no map.
const parties = [
  { party: "BJP", seats: 240, color: "#FF9933" },
  { party: "INC", seats: 99, color: "#1565C0" },
] as PartyResult[];
const states = [
  { state: "Goa", code: "GA", seats: 2, ndaSeats: 1, indiaSeats: 1, otherSeats: 0, turnout: 76.5 },
  { state: "Uttar Pradesh", code: "UP", seats: 80, ndaSeats: 36, indiaSeats: 43, otherSeats: 1, turnout: 57.4 },
] as StateResult[];

describe("ParliamentSeats", () => {
  it("labels the seat diagram with every party's seats", () => {
    const html = renderToStaticMarkup(<ParliamentSeats parties={parties} stateResults={states} />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Lok Sabha seats by party: BJP 240, INC 99"');
    expect(html).toContain("18th Lok Sabha — 339 Seats");
  });

  it("totals a full table to 543, with no alliance totals above the diagram", () => {
    const full = LOK_SABHA_RESULTS.filter((r) => r.year === 2024) as PartyResult[];
    const html = renderToStaticMarkup(<ParliamentSeats parties={full} stateResults={states} />);
    expect(html).toContain("543 Seats");
    expect(html).not.toContain("NDA");
    expect(html).toContain("BJP 240");
  });

  it("gives State results as a table, largest State first, with every count as text", () => {
    const html = renderToStaticMarkup(<StateResultsGrid stateResults={states} />);
    expect(html).toContain("<table");
    expect(html).toContain("<caption");
    expect(html.indexOf("Uttar Pradesh")).toBeLessThan(html.indexOf("Goa"));
    expect(html).toMatch(/<th scope="row"[^>]*>Uttar Pradesh<\/th>(<td[^>]*>.*?<\/td>){6}/);
    for (const cell of [">36<", ">43<", ">1<", ">80<", ">57.4%<"]) expect(html).toContain(cell);
  });
});

describe("ElectionDashboard", () => {
  it("renders the hub with no geographic map", () => {
    const html = renderToStaticMarkup(
      <ElectionDashboard currentResults={parties} electionHistory={[]} partyHistory={{}}
        stateElectionResults={states} assemblyElections={[]} latestYear={2024} />,
    );
    expect(html).toContain("18th Lok Sabha");
    expect(html).not.toMatch(/maplibre|mapboxgl|<canvas/i);
  });
});
