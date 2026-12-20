import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NameSearchResults, searchUrls, type NameSearchState } from "../PeoplePlaceSearch";

vi.mock("@/lib/api/client", () => ({ apiFetch: vi.fn() }));

const page = <T,>(results: T[], total = results.length) => ({ query: "modi", results, total, limit: 10, offset: 0 });
const view = (state: NameSearchState) => renderToStaticMarkup(<NameSearchResults state={state} onRetry={() => {}} />);

describe("people and place search (Story 12.1)", () => {
  it("asks both endpoints with the trimmed, encoded query", () => {
    expect(searchUrls(" राज ")).toEqual({
      people: `/api/search?type=people&q=${encodeURIComponent("राज")}&limit=10`,
      places: `/api/places/lookup?q=${encodeURIComponent("राज")}&limit=10`,
    });
  });

  it("results link to /p/<slug> and /place/<code>, with the matched spelling, kind and parent", () => {
    const html = view({
      status: "done", query: "modi",
      people: page([{ id: "p1", slug: "p1-narendra-modi", name: "Narendra Modi", matched: "नरेन्द्र मोदी", designation: "Prime Minister", state: null }], 12),
      places: page([{ code: "PC-IN-UP-77", name: "Varanasi", kind: "PC" as const, matched: null, parent: { code: "IN-UP", name: "Uttar Pradesh" } }]),
    });
    expect(html).toContain('href="/p/p1-narendra-modi"');
    expect(html).toContain("Matched: नरेन्द्र मोदी · Prime Minister");
    expect(html).toContain("1 of 12 shown");
    expect(html).toContain('href="/place/PC-IN-UP-77"');
    expect(html).toContain("Lok Sabha constituency · in Uttar Pradesh");
  });

  it("empty, loading and error states", () => {
    expect(view({ status: "done", query: "zzqq", people: page([]), places: page([]) })).toContain("No matches for &#x27;zzqq&#x27;.");
    expect(view({ status: "loading", query: "mo" })).toContain("Searching");
    const err = view({ status: "error", query: "mo" });
    expect(err).toContain("Search is unavailable. Try again.");
    expect(err).toContain("Try again</button>");
    expect(view({ status: "idle" })).not.toContain("<ul");
  });
});
