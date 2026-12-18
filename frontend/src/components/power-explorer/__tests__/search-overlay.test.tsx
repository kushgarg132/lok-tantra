import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchResults } from "../SearchOverlay";
import type { SearchState } from "../search-model";
import type { GraphSearchResult } from "@/types/power-explorer";

vi.mock("@/lib/api/client", () => ({ apiFetch: vi.fn() }));

const pm: GraphSearchResult = {
  nodeId: "pm", type: "office", label: "Prime Minister of India", state: "occupied", occupantName: "Narendra Modi", partyAbbreviation: "BJP",
  matchField: "person", tenureStartDate: "2014-05-26", tenureEndDate: null, startDateApproximate: false,
};
const pmo: GraphSearchResult = { ...pm, nodeId: "pmo", type: "institution", label: "Prime Minister's Office", occupantName: null, partyAbbreviation: null, matchField: "name" };
const noop = () => {};
const view = (state: SearchState, active = -1) => renderToStaticMarkup(
  <SearchResults state={state} date="2020-01-01" active={active} listId="s" onChoose={noop} onMore={noop} onRetry={noop} onHover={noop} />,
);

describe("search overlay (Story 4.2)", () => {
  it("idle: the prompt, no list", () => {
    const html = view({ status: "idle" });
    expect(html).toContain("Search by person, office, or party.");
    expect(html).not.toContain("listbox");
  });

  it("empty: the EXPERIENCE copy and the provenance line", () => {
    const html = view({ status: "empty", query: "zzqq", results: [], total: 0 });
    expect(html).toContain("No matches for &#x27;zzqq&#x27;.");
    expect(html).toContain("Power Graph · 2020-01-01 · Search");
  });

  it("results: one option per row with label, data line and provenance; the highlighted one is selected; Show more while more remain", () => {
    const html = view({ status: "results", query: "prime", results: [pm, pmo], total: 3 }, 0);
    expect(html.match(/role="option"/g)).toHaveLength(2);
    expect(html).toContain('id="s-0" role="option" aria-selected="true"');
    expect(html).toContain('id="s-1" role="option" aria-selected="false"');
    expect(html).toContain("Prime Minister of India");
    expect(html).toContain("Narendra Modi · BJP · Matched holder");
    expect(html.match(/Power Graph · 2020-01-01 · Search/g)).toHaveLength(2);
    expect(html).toContain("2 of 3 shown");
    expect(html).toContain("Show more");
    expect(view({ status: "results", query: "prime", results: [pm, pmo], total: 2 })).not.toContain("Show more");
  });

  it("pending shows skeleton rows; an error offers Retry", () => {
    expect(view({ status: "pending", query: "pr", results: [], total: 0 })).toContain("animate-pulse");
    const err = view({ status: "error", query: "pr", results: [], total: 0 });
    expect(err).toContain("Search is unavailable. Try again.");
    expect(err).toContain(">Retry<");
  });
});
