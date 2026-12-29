import { describe, expect, it } from "vitest";
import text from "../../../../prisma/data/constitution.json";
import { ARTICLES_DATA } from "@/data/constitution/articles-data";
import { TEXT_NOTES } from "@/data/constitution/source";
import * as office from "@/data/office-links";
import * as hierarchy from "@/data/hierarchy-links";

type Quote = { article: string | null; quote: string; label: string };
/** The words only: a quote may leave out the marks of a list, "—" and "(a)". */
const flat = (s: string) => s.replace(/\((\d+[A-Z]*|[a-z]{1,4})\)/g, " ").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();
const by = new Map(text.articles.map((a) => [a.number, a]));

/** Every { article, quote } anywhere in the two link files. */
function quotes(x: unknown, seen = new Set<unknown>()): Quote[] {
  if (!x || typeof x !== "object" || seen.has(x)) return [];
  seen.add(x);
  const own = "quote" in x && "article" in x ? [x as Quote] : [];
  return [...own, ...Object.values(x).flatMap((v) => quotes(v, seen))];
}

describe("the text of the Constitution, as on 10 September 2026", () => {
  it("has every Article from 1 to 395, in order, or says it is repealed", () => {
    expect(new Set(text.articles.map((a) => a.number)).size).toBe(text.articles.length);
    const numbers = text.articles.map((a) => parseInt(a.number, 10));
    for (let n = 1; n <= 395; n++) expect(numbers, `Article ${n}`).toContain(n);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    for (const n of ["21A", "51A", "239AA", "243ZT", "300A", "342A", "371J", "394A"]) expect(by.get(n)?.repealed, n).toBe(false);
    for (const n of ["2A", "31", "238", "242", "329A", "379", "386"]) expect(by.get(n)?.repealed, n).toBe(true);
  });

  it("has a title and the whole text of each, without the marks of the edition", () => {
    for (const a of text.articles) {
      expect(a.title, a.number).toMatch(/^[A-Z].*([^.—\s]|etc\.)$/);
      expect(a.text.length, a.number).toBeGreaterThan(20);
      expect(a.title + a.text, a.number).not.toMatch(/[[\]…*_]|\.\.\.|THE CONSTITUTION OF INDIA|w\.e\.f\..*w\.e\.f\.|\d(Subs|Ins)\./);
      if (!a.repealed) expect(a.text.trim(), a.number).toMatch(/[.:;—’”"]$/);
    }
    expect(text.articles.reduce((n, a) => n + a.text.length, 0)).toBeGreaterThan(400_000);
  });

  it("names the 26 Parts", () => {
    expect(new Set(text.articles.map((a) => a.part))).toEqual(new Set(["I", "II", "III", "IV", "IVA", "V", "VI", "VII", "VIII", "IX", "IXA", "IXB", "X", "XI", "XII", "XIII", "XIV", "XIVA", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII"]));
  });

  it("reads known Articles word for word", () => {
    expect(by.get("21")).toMatchObject({ part: "III", title: "Protection of life and personal liberty", text: "No person shall be deprived of his life or personal liberty except according to procedure established by law." });
    expect(by.get("52")?.text).toBe("There shall be a President of India.");
    expect(by.get("1")?.text).toBe("(1) India, that is Bharat, shall be a Union of States.\n(2) The States and the territories thereof shall be as specified in the First Schedule.\n(3) The territory of India shall comprise—\n\t(a) the territories of the States;\n\t(b) the Union territories specified in the First Schedule; and\n\t(c) such other territories as may be acquired.");
    expect(by.get("3")?.text).toContain("name of any of the States, the Bill has been referred");
  });

  it("nests lists by their marks, also across a page of the edition", () => {
    const levels = (n: string) => by.get(n)!.text.split("\n").map((p) => /^\t*/.exec(p)![0].length);
    expect(levels("371A").slice(0, 8)).toEqual([0, 1, 2, 2, 2, 2, 0, 1]); // "shall apply to the State of Nagaland…" closes the list
    expect(by.get("371A")!.text).toContain("\n\t(b) the Governor of Nagaland");
    expect(by.get("102")!.text).toContain("\n\t(d) if he is not a citizen of India");
    expect(by.get("51A")!.text).toMatch(/\n\t\(h\) .*\n\t\(i\) .*\n\t\(j\) .*\n\t\(k\) /);
  });

  it("holds every quote on the Power and hierarchy pages", () => {
    const all = [...quotes({ ...office }), ...quotes({ ...hierarchy })].map((q) => ({ ...q, article: /^Article (\d+[A-Z]*)/.exec(q.label)?.[1] })).filter((q) => q.article);
    expect(all.length).toBeGreaterThan(20);
    const missing = all.filter((q) => !flat(by.get(q.article ?? "")?.text ?? "").includes(flat(q.quote)));
    expect(missing.map((q) => `${q.label}: ${q.quote}`)).toEqual([]);
  });

  it("warns above every Article whose printed words are not the law today", () => {
    // From the edition's footnotes ("struck down", "declared invalid", "cease to be operative"), read on 2026-12-29, and the 107th Amendment Act.
    for (const n of ["31C", "124", "124A", "124B", "124C", "127", "128", "217", "222", "224", "224A", "231", "243ZH", "323A", "323B", "368", "370", "371D"]) expect(TEXT_NOTES[n], n).toBeDefined();
    expect(TEXT_NOTES["370"].kind).toBe("ended");
    for (const n of Object.keys(TEXT_NOTES)) expect(by.get(n)?.repealed, n).toBe(false);
    // The 107th's Articles still print the old words: a newer edition makes this fail, and then the notes go.
    const old = { "54": "National Capital Territory of Delhi", "55": "after the year 2026", "81": "five hundred and thirty members", "82": "after the year 2026", "170": "not more than five hundred", "330": "after the year 2026", "332": "after the year 2026", "334A": "first census taken after" };
    expect(Object.keys(TEXT_NOTES).filter((n) => TEXT_NOTES[n].kind === "changed").sort()).toEqual(Object.keys(old).sort());
    for (const [n, words] of Object.entries(old)) expect(by.get(n)!.text, n).toContain(words);
  });

  it("has all the Articles we explain", () => {
    for (const a of ARTICLES_DATA) expect(by.has(a.number), a.number).toBe(true);
  });
});
