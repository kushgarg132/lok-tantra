import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ARTICLES_DATA } from "@/data/constitution/articles-data";
import { HOME_ARTICLES } from "@/data/home-articles";
import { AskHome } from "@/components/answer/AskHome";
import { articleOfDay, excerpt, pinResult, pinState } from "../home-model";

vi.mock("next/dynamic", () => ({ default: () => () => null }));

describe("the Article of the day", () => {
  it("is the same all day and every listed one comes up", () => {
    const days = HOME_ARTICLES.map((_, i) => new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10));
    expect(new Set(days.map((d) => articleOfDay(d))).size).toBe(21);
    expect(articleOfDay("2026-12-29")).toBe(articleOfDay("2026-12-29"));
    expect(articleOfDay("1970-01-03", ["a", "b", "c", "d"])).toBe("c");
  });
  it("every listed Article exists in ARTICLES_DATA", () =>
    expect(HOME_ARTICLES.filter((n) => !ARTICLES_DATA.some((a) => a.number === n))).toEqual([]));
  it("the text is cut at a word, with an ellipsis only when cut", () => {
    expect(excerpt("one two three", 9)).toBe("one two…");
    expect(excerpt("one two", 9)).toBe("one two");
    expect(excerpt("one two, three", 10)).toBe("one two…");
  });
});

describe("PIN", () => {
  it("'30 7001' is complete, '30700' asks for six digits, '012345' is refused", () => {
    expect(pinState("30 7001")).toEqual({ digits: "307001", hint: null });
    expect(pinState("30700")).toEqual({ digits: "30700", hint: "six-digits" });
    expect(pinState("012345")).toEqual({ digits: "012345", hint: "first-digit" });
    expect(pinState("3070011").hint).toBe("six-digits");
    expect(pinState("30700a").hint).toBe("six-digits");
  });
  const mp = (id: string, chamber = "lok_sabha") => ({ id, name: `MP ${id}`, party: "BJP", constituency: `Seat ${id}`, state: "Delhi", chamber, designation: "", photoUrl: null });
  it("two constituencies give two MPs, and MLAs are left out", () => {
    const r = pinResult(200, { data: [mp("1"), mp("2"), mp("3", "state_assembly")] });
    expect(r).toEqual({ kind: "mps", mps: ["1", "2"].map((id) => ({ id, name: `MP ${id}`, party: "BJP", constituency: `Seat ${id}`, state: "Delhi" })) });
  });
  it("an empty list, no MP, and a State-wide list are 'none'", () => {
    for (const data of [[], [mp("1", "state_assembly")], Array.from({ length: 6 }, (_, i) => mp(String(i)))]) expect(pinResult(200, { data })).toEqual({ kind: "none" });
  });
  it("a 500, a 429 and a reply we cannot read are 'error'", () => {
    for (const [status, body] of [[500, { error: "x" }], [429, {}], [200, null], [200, { data: "x" }]] as const) expect(pinResult(status, body)).toEqual({ kind: "error" });
  });
});

describe("Home", () => {
  const holders = [{ id: "president" as const, name: "President", holder: "Droupadi Murmu" }];
  it("shows two questions, the PIN box, the holders and the Article", () => {
    const html = renderToStaticMarkup(<AskHome holders={holders} article={{ number: "21", title: "Protection of life", text: "No person shall" }} />);
    expect(html).toContain("Who represents you");
    expect(html).toContain('href="/power?office=president"');
    expect(html).toContain('href="/constitution?article=21"');
    expect(html).toContain("What does Article 21 protect?");
    expect(html).not.toContain("How does a Bill become law?");
  });
  it("without holders or Article it still shows the Ask box and PIN", () => {
    const html = renderToStaticMarkup(<AskHome holders={null} article={null} />);
    expect(html).toContain("Ask about Indian democracy");
    expect(html).toContain("PIN code");
    expect(html).not.toContain("In office today");
    expect(html).not.toContain("/constitution?article=");
  });
});
