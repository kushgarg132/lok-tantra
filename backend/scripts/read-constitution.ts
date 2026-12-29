import { readFileSync, writeFileSync } from "node:fs";

// Reads the official English text of the Constitution (Ministry of Law and Justice, as on 10 September 2026) into prisma/data/constitution.json.
// The edition's own marks go: footnotes, their numbers in the text, the square brackets round amended words and the stars for omitted ones.
// Article 238 is not printed in the edition ("Part VII: Omitted"), so its title and text come from that page.
//   pdftohtml -xml -i -q constitution.pdf out     (poppler)
//   npx tsx scripts/read-constitution.ts out.xml prisma/data/constitution.json

const URL = "https://www.legislative.gov.in/static/uploads/2025/07/95ef471035ee0b5e4e5b1cac3d3584c1.pdf";
type Run = { top: number; left: number; right: number; text: string; styled: boolean; size: number };
type Line = { page: number; top: number; left: number; right: number; runs: Run[]; text: string };

const xml = readFileSync(process.argv[2], "utf8");
const fonts = new Map(Array.from(xml.matchAll(/<fontspec id="(\d+)" size="(\d+)"/g), (m) => [m[1], +m[2]]));
// The distances below were measured on the edition of 1 May 2024. This one prints the same pages larger and further to the left.
const SCALE = 36 / 56.5, x = (left: number) => 243 + (left - 120) * SCALE;
const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&#34;|&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/⎯/g, "—");

function join(runs: Run[]): string {
  let out = "", right = 0;
  for (const r of runs) { out += (out && r.left - right > 1 ? " " : "") + r.text; right = r.right; }
  return out.replace(/\uf02a/g, "*").replace(/\s+/g, " ").trim();
}

/** The lines of a page's body: no running head, footnotes or footnote numbers. */
function linesOf(page: string, number: number, footnotes = true): Line[] {
  const all = Array.from(page.matchAll(/<text top="(-?\d+)" left="(-?\d+)" width="(-?\d+)" height="(\d+)" font="(\d+)">([^\n]*?)<\/text>/g), (m): Run => {
    const left = x(+m[2]);
    return { top: 325 + (+m[1] - 171) * SCALE, left, right: left + +m[3] * SCALE, text: plain(m[6]), styled: /<[bi]>/.test(m[6]), size: Math.round(fonts.get(m[5])! * 0.667) };
  });
  // The line above the footnotes is a drawing; what is left of it in the XML is a blank of size 10 left of the margin. Some pages have none: there the first small "1." at the margin.
  const rule = !footnotes ? Infinity : Math.min(...all.filter((r) => r.top > 340 && (r.text.trim() ? r.size <= 13 && Math.abs(r.left - 243) < 5 && /^1\.(\s|$)/.test(r.text) : r.size === 10 && r.left < 222 && all.some((x) => x.text.trim().length > 8 && x.size <= 13 && x.top > r.top && x.top < r.top + 45))).map((r) => r.top - 3));
  const runs = all.filter((r) => r.text.trim() && r.top > 310 && r.top < rule && !(r.size <= 11 && /^[\d\s,\uf02a]+$/.test(r.text)));
  const lines: Run[][] = [];
  for (const r of runs.sort((a, b) => a.top - b.top || a.left - b.left)) {
    const line = lines.at(-1);
    if (line && r.top - line[0].top <= 6) line.push(r); else lines.push([r]);
  }
  return lines.map((l) => {
    l.sort((a, b) => a.left - b.left);
    return { page: number, top: Math.max(...l.map((r) => r.top)), left: l[0].left, right: l.at(-1)!.right, runs: l, text: join(l) };
  }).filter((l) => !/^\d+$/.test(l.text));
}

const pages = Array.from(xml.matchAll(/<page number="(\d+)"[^>]*>([^]*?)<\/page>/g), (m) => ({ number: +m[1], body: m[2] }));

// The contents list says which Articles there are, their titles and which are omitted.
const contents: { number: string; title: string; repealed: boolean }[] = [];
/** The edition prints 243-I, 243Z-O and 371-I, and once "371B ." and "380.Provision". */
const number = (x: string) => x.replace(/^(\[?\d+[A-Z]*)-([A-Z]+)(?=\.)/, "$1$2").replace(/^(\[?\d+[A-Z]*) \./, "$1.").replace(/^(\[?\d+[A-Z]*\.)(?=[A-Z])/, "$1 ");
let column = 319;
const listed = pages.filter((p) => p.number < 32).flatMap((p) => linesOf(p.body, p.number, false));
for (const l of listed.slice(listed.findIndex((x) => /^PREAMBLE/.test(x.text)), listed.findIndex((x) => /^SCHEDULES$/.test(x.text)))) {
  const start = /^\[?(\d+[A-Z]*)\.\s*(.*)$/.exec(number(l.text));
  if (start && parseInt(start[1], 10) <= 395) { contents.push({ number: start[1], title: start[2], repealed: false }); column = l.runs.find((r) => r.left > 300)?.left ?? column; }
  else if (contents.length && Math.abs(l.left - column) < 12 && !/^[A-Z][A-Z ,&’'—.-]+$/.test(l.text)) contents.at(-1)!.title += ` ${l.text}`;
}
for (const c of contents) {
  c.repealed = /Omitted\.?\]?$/.test(c.title) || /substituted by articles/.test(c.title);
}
if (process.argv[4] === "contents") { for (const c of contents) console.log(c.number, c.repealed ? "R" : "", c.title); process.exit(); }

/** Without the edition's marks: square brackets, and stars for omitted words. */
const clean = (x: string) => x.replace(/[[\]]/g, "").replace(/(\. )?[.…]{4,}/g, "").replace(/\s*\*(\s*\*)+/g, "").replace(/\*/g, "").replace(/[ ]+/g, " ").replace(/ ([,;.:)])/g, "$1").replace(/\( /g, "(").trim();
const MARK = /^(\(\w{1,5}\)|Provided|Explanation|Note)/;

const articles: { number: string; part: string; title: string; text: string; repealed: boolean }[] = [];
const paragraphs: string[][] = [];
// Of the paragraph being read: where it starts, and whether its later lines stand further in than the margin.
let first = 0, deeper: boolean | null = null;
let part = "", last = "", lastRight = 0, ended = true, done = false;
for (const p of pages.filter((x) => x.number > 32)) {
  if (done) break;
  const lines = linesOf(p.body, p.number);
  const margin = Math.min(...lines.map((l) => l.left));
  const edge = Math.max(...lines.map((l) => l.right));
  for (const l of lines) {
    const bare = number(clean(l.text));
    
    if (articles.length === contents.length && /^THE SCHEDULES?$|^FIRST SCHEDULE/i.test(bare)) { done = true; break; }
    const heading = /^PART ([IVXL]+) ?([AB])?(\.|$)/.exec(bare);
    if (heading) { part = heading[1] + (heading[2] ?? ""); continue; }
    // An omitted Article the body does not print: 238.
    for (let i = articles.length; !bare.startsWith(`${contents[i]?.number}. `) && contents[i]?.repealed; i++) {
      const next = contents.slice(i).find((c) => !c.repealed)!;
      if (!bare.startsWith(`${next.number}. `)) break;
      articles.push({ ...contents[i], title: "The States in Part B of the First Schedule", part: "VII", text: "" }); paragraphs.push(["—Omitted by the Constitution (Seventh Amendment) Act, 1956, s. 29 and Sch. (w.e.f. 1-11-1956)."]);
    }
    const want = contents[articles.length];
    const starts = !!want && bare.startsWith(`${want.number}. `);
    // A heading stands in the middle of the page, in bold, italics or capitals, and is no sentence.
    const capitals = /^[^a-z"“(]{12,}$/.test(bare) && /[A-Z]{4}/.test(bare);
    const middle = Math.abs((l.left + l.right) / 2 - (margin + 218)) < 16 && l.left > margin + 30;
    if (!starts && (capitals || middle && !/[;:,]$|^\(\w+\)/.test(bare) && (/^[^a-z]+$/.test(bare) || l.runs.every((r) => r.styled || /^[\s[\].—-]*$/.test(r.text))))) { continue; }
    if (starts) { articles.push({ ...want, part, text: "" }); paragraphs.push([]); ended = true; first = 0; last = ""; }
    const list = paragraphs.at(-1);
    if (!list) continue;
    // The two forms of an oath stand one above the other.
    if (bare === "solemnly affirm") { list[list.length - 1] = list[list.length - 1].replace("swear in the name of God", "swear in the name of God / solemnly affirm"); continue; }
    if (/^(\(\w+\))? ?$/.test(bare) && /\*/.test(l.text)) { if (bare) list.push(`${bare} Omitted.`); ended = true; first = 0; last = "."; continue; }
    // A paragraph starts further in than the page's margin, with its mark ("(2)", "(a)", "Provided") or after a full stop. Words at
    // the margin go on, except those that close a list of items: "shall be a citizen of India."
    const inside = l.left > margin + 6, hangs = Math.abs(l.left - (first - 36)) <= 5;
    const marked = MARK.test(bare) && (ended || (l.left >= first - 5 && !hangs));
    const short = lastRight < edge - 40 && l.left < first - 10; // the line above stopped early, and this one stands further out
    const flush = (short || (!inside && first - 36 > margin + 20)) && ended && deeper !== false && !/^\d.*—$/.test(last);
    const fresh = starts || !list.length || (/[.:;]$/.test(last) && /^\(\d+[A-Z]?\) [A-Z]/.test(bare)) || (inside ? marked || short && flush || (/[.:—]["”]?$/.test(last) && /^["“A-Z]/.test(bare)) : flush);
    if (fresh) { first = l.left; deeper = null; list.push(l.text); }
    else { deeper ??= inside; list[list.length - 1] += (/[A-Za-z]-$/.test(list[list.length - 1]) ? "" : " ") + l.text; }
    last = bare;
    lastRight = l.right;
    ended = /[.;:—,]["”]?$|\b(and|or)$/.test(bare);
  }
}
/** How deep a paragraph stands, from its mark: (1) clause, (a) sub-clause, (i) item, (A) part of an item. "(i)" is a letter only after "(h)". */
function levels() {
  let letter = "", item = "";
  return (x: string): number => {
    const mark = /^\((\w+)\)/.exec(x)?.[1] ?? "";
    if (/^[A-Z]$/.test(mark)) return 3;
    if (!mark) return 0;
    if (!/^[a-z]+$/.test(mark)) { letter = item = ""; return 0; }
    if (/^[ivx]+$/.test(mark) && (item ? true : mark === "i" && letter !== "h")) { item = mark; return 2; }
    letter = mark; item = "";
    return 1;
  };
}

articles.forEach((a, i) => {
  const text = paragraphs[i].map((x) => clean(x).replace(/^(\(\w+\));?$/, "$1 Omitted.")).filter(Boolean);
  const dash = /––|—|–|\.-/g;
  dash.lastIndex = Math.max(0, a.title.length - 12); // a hyphen or dash inside the title does not end it
  const at = a.repealed ? { index: text[0].indexOf("—"), 0: "—" } : dash.exec(text[0]), cut = at ? at.index : -1;
  if (cut < 0) console.log("no dash:", a.number, text[0].slice(0, 90));
  text[0] = text[0].slice(cut + (at?.[0].length ?? 0)).trim().replace(/^(\(\w+\));?$/, "$1 Omitted.");
  a.title = clean(a.title).replace(/[\s.—]*Omitted\.?$/, "").replace(/[.\s—]+$/, "").replace(/ etc$/, " etc.");
  const level = levels();
  a.text = text.filter(Boolean).map((x) => "\t".repeat(level(x)) + x.replace(/^(\(\w+\))(?=\w)/, "$1 ")).join("\n");
});
writeFileSync(process.argv[3], JSON.stringify({ edition: "The Constitution of India, Ministry of Law and Justice, as on 10 September 2026", url: URL, articles }, null, 1) + "\n");
console.log(articles.length, "of", contents.length, "missing from", contents[articles.length]?.number);
