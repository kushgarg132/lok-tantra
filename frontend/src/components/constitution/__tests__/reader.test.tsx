import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConstitutionArticleView, ConstitutionView } from "@/types/views/constitution";
import { readerAt } from "@/lib/constitution/reader-model";

let search = "";
const api = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/server", () => ({ FACT_REVALIDATE: 360, apiGetSoon: async (path: string) => api.answers[path] ?? null }));

import { PartsNav } from "../PartsNav";
import { Reader } from "../Reader";
import ConstitutionPage, { generateMetadata } from "@/app/constitution/(reader)/page";

const a = (number: string, title: string, repealed = false) => ({ number, title, repealed });
const view: ConstitutionView = {
  parts: [
    { number: "III", name: "Fundamental Rights", articles: [a("21", "Protection of life and personal liberty"), a("21A", "Right to education"), a("31", "Compulsory acquisition of property", true)] },
    { number: "IV", name: "Directive Principles", articles: [a("36", "Definition")] },
    { number: "IVA", name: "Fundamental Duties", articles: [a("51A", "Fundamental duties")] },
    { number: "V", name: "The Union", articles: [a("124", "Supreme Court")] },
  ],
  amendments: Array.from({ length: 20 }, (_, i) => ({ number: i + 1, year: 1951, description: `Note ${i + 1}`, articles: ["21"] })),
  cases: [{ id: "k", name: "Maneka Gandhi v. Union of India", year: 1978, citation: "AIR 1978 SC 597", summary: "Fair procedure.", articles: ["21"] }],
};
const article = (over: Partial<ConstitutionArticleView> = {}): ConstitutionArticleView => ({
  number: "21", title: "Protection of life and personal liberty", text: "(1) No person\n\t(a) shall be deprived", explanation: null, repealed: false, amendments: [], cases: [], related: [], ...over,
});
const draw = (params: { article?: string; show?: string }, art: ConstitutionArticleView | null = null) => renderToStaticMarkup(<Reader view={view} at={readerAt(view.parts, params)} article={art} />);
beforeEach(() => { search = ""; api.answers = { "/api/views/constitution/parts": view }; });

describe("Reader", () => {
  it("opens at the Preamble, with a notice for an Article there is not", () => {
    expect(draw({})).toContain("WE, THE PEOPLE OF INDIA");
    expect(draw({})).not.toContain('role="alert"');
    expect(draw({ article: "999" })).toMatch(/role="alert"[^]*There is no Article with that number[^]*WE, THE PEOPLE/);
  });
  it("shows the Article with its marks, its neighbours and the official text", () => {
    const html = draw({ article: "21" }, article());
    expect(html).toContain("Part III · Fundamental Rights");
    expect(html).toMatch(/\(1\)<\/span><span[^>]*>No person/);
    expect(html).toMatch(/padding-inline-start:1.5rem"><span[^>]*>\(a\)/);
    expect(/<a[^>]*rel="prev"[^>]*>/.exec(html)![0]).toContain('href="/constitution"');
    expect(/<a[^>]*rel="next"[^>]*>/.exec(html)![0]).toContain('href="/constitution?article=21A"');
    expect(html).toContain("as on 10 September 2026");
    expect(html).not.toContain("<aside");
  });
  it("shows what we hold beside it, marked as ours", () => {
    const html = draw({ article: "21" }, article({ explanation: "Plainly.", cases: view.cases, amendments: [{ number: 42, year: 1976, description: "x" }], related: [{ number: "36", title: "Definition" }] }));
    for (const s of ["Plainly.", "Not part of the Constitution", "AIR 1978 SC 597", "42nd Amendment, 1976", 'href="/constitution?article=36"']) expect(html).toContain(s);
  });
  it("says when an Article is repealed or not all in force", () => {
    expect(draw({ article: "31" }, article({ number: "31", text: "Omitted by the Constitution (Forty-fourth Amendment) Act, 1978.", repealed: true }))).toContain("Repealed: no longer part of the Constitution");
    expect(draw({ article: "124" }, article({ number: "124" }))).toContain("struck down the 99th Amendment");
    expect(draw({ article: "21" }, article())).not.toContain("Not all of this is law");
    for (const n of ["370", "81"]) view.parts[3].articles.push(a(n, "T"));
    expect(draw({ article: "370" }, article({ number: "370" }))).toMatch(/Not in force since 6 August 2019[^]*C\.O\. 273[^]*No person/); // above the text
    expect(draw({ article: "81" }, article({ number: "81" }))).toMatch(/107th Amendment changed this Article[^]*815 members[^]*278682\.pdf/);
    view.parts[3].articles.splice(1);
  });
  it("says when the text did not load, and keeps the official text in reach", () => {
    const html = draw({ article: "21" }, null);
    expect(html).toContain("We could not load the text of this Article");
    expect(html).toContain("Official text (PDF)");
  });
  it("shows how many each list holds; repealed Articles are not counted", () => {
    const html = draw({});
    for (const [name, n] of [["Rights", 2], ["Duties and principles", 2], ["Amendments", 20], ["Cases", 1]] as const) expect(html).toMatch(new RegExp(`>${name} <span[^>]*>${n}</span>`));
  });
  it("lists", () => {
    expect(draw({ show: "amendments" })).toContain("20 of the 107 amendments made up to December 2026");
    expect(draw({ show: "amendments" })).toContain("11th Amendment, 1951");
    expect(draw({ show: "rights" })).toMatch(/31<\/span><span>Compulsory acquisition of property.*\(repealed\)/);
    expect(draw({ show: "rights" })).not.toContain(">36<");
    expect(draw({ show: "cases" })).toContain("Maneka Gandhi");
    expect(draw({ show: "doctrines" })).toContain("Basic Structure");
  });
});

describe("PartsNav", () => {
  it("opens the Part of the current Article only", () => {
    search = "article=21a";
    const html = renderToStaticMarkup(<PartsNav parts={view.parts} />);
    expect(/<a[^>]*aria-current[^>]*>/.exec(html)![0]).toContain("article=21A");
    expect(html).toContain("(repealed)");
    expect(html).not.toContain("article=124");
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
  });
});

describe("the page", () => {
  const page = async (params: Record<string, string>) => renderToStaticMarkup(await ConstitutionPage({ searchParams: Promise.resolve(params) }));
  const title = async (params: Record<string, string>) => (await generateMetadata({ searchParams: Promise.resolve(params) })).title;
  it("asks for the text of the Article in the address, and its title follows", async () => {
    api.answers["/api/views/constitution/article/21"] = article();
    expect(await page({ article: "21" })).toContain("No person");
    expect(await title({ article: "21" })).toBe("Article 21: Protection of life and personal liberty");
    expect(await title({ show: "cases" })).toBe("Cases");
    expect(await title({ article: "999" })).toBe("The Constitution of India, Article by Article");
  });
  it("says so when the backend is down", async () => {
    api.answers = {};
    const down = await page({ article: "21" });
    expect(down).toMatch(/We could not load the Articles[^]*WE, THE PEOPLE OF INDIA[^]*Official text \(PDF\)/);
    expect(await title({})).toContain("The Constitution of India");
  });
});
