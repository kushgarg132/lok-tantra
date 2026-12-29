import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ARTICLES_DATA } from "@/data/constitution/articles-data";
import { HOME_ARTICLES } from "@/data/home-articles";
import { AskHome } from "@/components/answer/AskHome";
import { articleOfDay, excerpt } from "../home-model";
import { PinLookup } from "../PinLookup";

vi.mock("next/form", () => ({ default: ({ children, ...rest }: React.ComponentProps<"form">) => <form {...rest}>{children}</form> }));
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
  it("sends the PIN code to Your area, which offers a choice when it cannot be sure", () => {
    const h = renderToStaticMarkup(<PinLookup />);
    expect(h).toMatch(/<form[^>]*action="\/representatives"[^>]*>.*name="pin"/);
    expect(h).not.toContain("onsubmit");
  });
});

describe("Home", () => {
  const holders = [{ id: "president" as const, name: "President", holder: "Droupadi Murmu" }];
  it("shows two questions, the PIN box, the holders and the Article", () => {
    const html = renderToStaticMarkup(<AskHome guides={[{ slug: "rti", title: "Ask the government for information" }]} holders={holders} article={{ number: "21", title: "Protection of life", text: "No person shall" }} />);
    expect(html).toContain("Who represents you");
    expect(html).toContain('href="/power?office=president"');
    expect(html).toContain('href="/constitution?article=21"');
    expect(html).toContain("What does Article 21 protect?");
    expect(html).not.toContain("How does a Bill become law?");
  });
  it("without holders or Article it still shows the Ask box and PIN", () => {
    const html = renderToStaticMarkup(<AskHome guides={[{ slug: "rti", title: "Ask the government for information" }]} holders={null} article={null} />);
    expect(html).toContain('href="/guides/rti"'); // the guides are ours, so they stay when the backend is down
    expect(html).toContain("Ask about Indian democracy");
    expect(html).toContain("PIN code");
    expect(html).not.toContain("In office today");
    expect(html).not.toContain("/constitution?article=");
  });
});
