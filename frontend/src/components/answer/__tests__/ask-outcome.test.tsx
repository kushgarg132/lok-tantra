import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AskResult } from "@/types/answer-card";
import { AskOutcome } from "../AskOutcome";
import { GapTables } from "@/components/admin/GapReport";

const render = (r: Exclude<AskResult, { status: "answered" }>) => renderToStaticMarkup(<AskOutcome result={r} onAsk={() => {}} />);
const person = { name: "Asha Verma", slug: "p1-asha-verma" };

describe("AskOutcome (Story 12.6)", () => {
  it("names the missing Office, else the Layer, else gives the hint", () => {
    const none = { status: "no_sourced_answer" as const, question: "q", nearest: [] };
    expect(render({ ...none, missing: { office: "Mayor of Pune", layer: "LOCAL_BODY" } })).toMatch(/No sourced answer found.*Mayor of Pune/);
    expect(render({ ...none, missing: { office: null, layer: "DISTRICT" } })).toContain("about the District layer");
    expect(render(none)).toContain("Try rephrasing");
  });
  it("offers each choice as a button with what tells it apart", () => {
    const html = render({ status: "choices", question: "q", options: [{ label: "Asha Verma", detail: "MP, Bihar", question: "q", pick: "p1" }, { label: "Asha Verma", detail: "MLA, Goa", question: "q", pick: "p2" }] });
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain("MP, Bihar"); expect(html).toContain("MLA, Goa");
  });
  it("declines with questions it can answer", () => {
    const html = render({ status: "declined", question: "q", reason: "opinion", related: ["A?", "B?"] });
    expect(html).toContain("does not give opinions"); expect(html.match(/<button/g)).toHaveLength(2);
  });
  it("declared cases: count, year and link, or not available; never yes or no", () => {
    const r = { status: "declared_cases" as const, question: "Is Asha Verma corrupt?", person };
    const html = render({ ...r, cases: { count: 2, year: 2024, sourceUrl: "https://affidavit.example/1" } });
    expect(html).toContain("2 criminal cases declared in the 2024 election affidavit"); expect(html).toContain('href="https://affidavit.example/1"');
    expect(render({ ...r, cases: { count: 0, year: 2024, sourceUrl: "https://a.example" } })).toContain("No criminal cases declared in the 2024");
    const none = render({ ...r, cases: null });
    expect(none).toContain("Declared criminal cases: not available"); expect(none).not.toContain("See the affidavit");
    for (const h of [html, none]) expect(h).not.toMatch(/\b(yes|no),/i);
  });
});

it("GapTables counts by Layer and Office", () => {
  const html = renderToStaticMarkup(<GapTables data={{ total: 3, layers: [{ layer: "STATE", count: 2 }, { layer: null, count: 1 }], offices: [{ office: "Mayor of Pune", layer: "LOCAL_BODY", count: 2 }], recent: [] }} />);
  expect(html).toMatch(/State<.*2/); expect(html).toContain("Not known"); expect(html).toContain("Mayor of Pune"); expect(html).toContain("None.");
});
