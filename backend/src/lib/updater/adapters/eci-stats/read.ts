import { inflateRawSync } from "node:zlib";
import { load } from "cheerio";
import { inPdfWorker } from "../pdf-worker";

// Reads the "Detailed Results" table of an ECI statistical report (Stories 10.8 and 10.9), xlsx or PDF, into one shape. Only the
// seat, the candidate's name, party and votes are kept: sex, age, category, symbol and electors are never read into it.
// Columns are found by their headings, so the 2023 layout, the 2024 one, and a table typed from an older report all read.

export interface ReportRow { name: string; party: string | null; votes: number | null; nota: boolean; won: boolean }
/** `members`: seats of the constituency (2 or 3 in some of 1951 and 1957). `no` is null in a report without numbers. */
export interface ReportSeat { state: string | null; no: number | null; name: string; members: number; rows: ReportRow[] }

const squash = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const int = (s: string | undefined) => { const t = (s ?? "").replace(/,/g, "").trim(); return /^\d+$/.test(t) ? Number(t) : null; };
const fail = (m: string): never => { throw new Error(`eci-stats: ${m}`); };

const row = (name: string, party: string, votes: number | null, won = false): ReportRow => {
  const nota = /^(nota|none of the above)$/i.test(name) || party.toUpperCase() === "NOTA";
  return { name: nota ? "NOTA" : name, party: nota || !party ? null : party, votes, nota, won };
};
/** "3 Asha Devi" or "3. Asha Devi": the rank is not part of the name. */
const unrank = (s: string) => squash(s).replace(/^\d+\s*[.)]?\s+/, "");

// ---- xlsx ----

const MAX_XML = 64 * 1024 * 1024; // of one part, unpacked

/** The named parts of a zip file. Only what ECI's files use: stored or deflated entries, sizes in the central directory. */
function unzip(b: Buffer, wanted: RegExp): Map<string, string> {
  const end = b.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) fail("not a readable xlsx file");
  const out = new Map<string, string>();
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    if (b.readUInt32LE(at) !== 0x02014b50) fail("not a readable xlsx file");
    const method = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), nameLen = b.readUInt16LE(at + 28), local = b.readUInt32LE(at + 42);
    const name = b.toString("utf8", at + 46, at + 46 + nameLen);
    if (wanted.test(name)) {
      const from = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28), data = b.subarray(from, from + size);
      out.set(name, (method === 0 ? data : inflateRawSync(data, { maxOutputLength: MAX_XML })).toString("utf8"));
    }
    at += 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

type Cells = Record<string, string>;
/** Rows of every sheet, as text by column letter. */
export function xlsxRows(bytes: Uint8Array): Cells[] {
  const parts = unzip(Buffer.from(bytes), /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/);
  const texts = (xml: string, tag: string) => { const $ = load(xml, { xmlMode: true }); return $(tag).toArray().map((el) => squash($(el).find("t").not("rPh t").toArray().map((t) => $(t).text()).join(""))); };
  const shared = parts.has("xl/sharedStrings.xml") ? texts(parts.get("xl/sharedStrings.xml")!, "si") : [];
  return Array.from(parts.keys()).filter((k) => k.includes("worksheets")).sort().flatMap((k) => {
    const $ = load(parts.get(k)!, { xmlMode: true });
    return $("sheetData > row").toArray().map((r) => {
      const cells: Cells = {};
      $(r).children("c").each((_, c) => {
        const type = $(c).attr("t"), v = type === "inlineStr" ? $(c).find("t").text() : $(c).children("v").text();
        const text = type === "s" ? shared[Number(v)] ?? "" : squash(v);
        if (text) cells[($(c).attr("r") ?? "").replace(/\d+/g, "")] = text;
      });
      return cells;
    });
  });
}

const HEADINGS = {
  name: /^(NAME OF (THE )?CANDIDATES?|CANDIDATE'?S?'? ?NAMES?)$/, party: /^PARTY( NAME| ABBREVIATION)?$/, votes: /^(TOTAL( VOTES)?|VOTES( POLLED| SECURED)?)$/,
  general: /^GENERAL$/, postal: /^POSTAL$/, no: /^(AC|PC|CONSTITUENCY) ?(NO|NUMBER|CODE)\.?$/, seat: /^(AC|PC|CONSTITUENCY)( NAME)?$/,
  state: /^STATE(\/UT)?( NAME)?$/, members: /^((NO\.?|NUMBER) OF )?SEATS$/, result: /^RESULT$/,
} as const;
type Heading = keyof typeof HEADINGS;

function xlsxSeats(rows: Cells[]): ReportSeat[] {
  let col: Partial<Record<Heading, string>> | null = null;
  const seats: ReportSeat[] = [];
  rows.forEach((r, i) => {
    const found: Partial<Record<Heading, string>> = {};
    for (const [c, v] of Object.entries(r)) for (const h of Object.keys(HEADINGS) as Heading[]) if (!found[h] && HEADINGS[h].test(v.toUpperCase())) found[h] = c;
    if (found.name && found.party && found.votes && found.seat) { col = found; return; }
    if (!col) return;
    const at = (h: Heading) => (col![h] ? r[col![h]!] ?? "" : ""), name = unrank(at("name")), seat = at("seat");
    const votes = int(at("votes")), last = seats[seats.length - 1];
    if (!name || !seat) {
      // "TURN OUT ... TOTAL:" closes a seat and checks it.
      if (last && /^TURN ?OUT/i.test(r.A ?? "") && votes !== null) check(last, votes);
      return;
    }
    const no = col.no ? int(at("no")) : null, state = at("state") || null;
    if (votes === null && at("votes") && !/^(-|uncontested)$/i.test(at("votes"))) fail(`row ${i + 1} has a vote count that is not a number`);
    split(votes, int(at("general")), int(at("postal")), seat);
    const s = last && last.no === no && last.name === seat && last.state === state ? last : { state, no, name: seat, members: int(at("members")) ?? 1, rows: [] };
    if (s !== last) seats.push(s);
    s.rows.push(row(name, at("party"), votes, /^won$/i.test(at("result"))));
  });
  if (!col) fail("no table with candidate, party, votes and constituency columns (use report 33 or 10, Detailed Results)");
  return seats;
}

// ---- checks the reports allow on themselves ----

function check(s: ReportSeat, total: number) {
  const sum = s.rows.reduce((n, r) => n + (r.votes ?? 0), 0);
  if (sum !== total) fail(`${s.name}: the candidates' votes add up to ${sum}, the report says ${total}`);
}
function split(total: number | null, general: number | null, postal: number | null, seat: string) {
  if (total !== null && general !== null && postal !== null && general + postal !== total) fail(`${seat}: general and postal votes do not add up to the total of a candidate`);
}

// ---- PDF ----

const PDF_ITEMS = `
const { parentPort, workerData } = require("node:worker_threads");
const pdf = require("pdf-parse/lib/pdf-parse.js");
const items = [];
pdf(workerData.bytes, { max: 0, pagerender: async (page) => {
  const text = await page.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: true });
  for (const i of text.items) if (i.str.trim()) items.push([page.pageIndex, i.transform[5], i.transform[4], i.width, Math.abs(i.transform[3]) || i.height, i.str]);
  return "";
} }).then(() => parentPort.postMessage({ value: items }), (e) => parentPort.postMessage({ error: String((e && e.message) || e) }));
`;
/** page, y (up), x, width, font size, text */
export type Item = [page: number, y: number, x: number, width: number, size: number, text: string];

interface Line { y: number; x0: number; x1: number; size: number; text: string }
type Columns = { at: number; name: string }[];
const mid = (l: { x0: number; x1: number }) => (l.x0 + l.x1) / 2;

/** Items of one page that stand on one line, left to right. */
function linesOf(items: Item[]): Line[][] {
  const out: Line[][] = [];
  for (const [, y, x, w, size, text] of [...items].sort((a, b) => b[1] - a[1] || a[2] - b[2])) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0].y - y) < 1) last.push({ y, x0: x, x1: x + w, size, text }); else out.push([{ y, x0: x, x1: x + w, size, text }]);
  }
  for (const l of out) l.sort((a, b) => a.x0 - b.x0);
  return out;
}

const COLUMN = /^(CANDIDATE.*|NAME|SEX|GENDER|AGE|CATEGORY|PARTY|SYMBOL|GENERAL|POSTAL|TOTAL|VOTES|%|SL)$/;
/** The columns a heading sets, or null. The heading is around the line with POSTAL (or VOTES, in reports before postal votes were split). */
function columnsOf(lines: Line[][], i: number): Columns | null {
  const upper = (l: Line) => squash(l.text).toUpperCase(), here = lines[i].map(upper);
  const split = here.includes("GENERAL") && here.includes("POSTAL") && here.includes("TOTAL");
  if (!split && !(here.includes("VOTES") && here.includes("PARTY"))) return null;
  const y = lines[i][0].y, near = lines.flat().filter((l) => Math.abs(l.y - y) < 40 && COLUMN.test(upper(l)));
  const find = (re: RegExp) => near.filter((l) => re.test(upper(l))).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
  const cols: Columns = [];
  const add = (name: string, l?: Line) => { if (l) cols.push({ name, at: mid(l) }); };
  add("sl", find(/^SL$/)); add("name", find(/^CANDIDATE/)); add("sex", find(/^(SEX|GENDER)$/)); add("age", find(/^AGE$/)); add("category", find(/^CATEGORY$/)); add("party", find(/^PARTY$/)); add("symbol", find(/^SYMBOL$/));
  if (split) for (const n of ["GENERAL", "POSTAL", "TOTAL"]) add(n === "TOTAL" ? "votes" : n.toLowerCase(), lines[i].find((l) => upper(l) === n));
  else { add("votes", lines[i].find((l) => upper(l) === "VOTES")); add("%", find(/^%$/)); }
  // Everything right of TOTAL (shares, electors) is not read.
  const votes = cols.find((c) => c.name === "votes")!;
  if (split) cols.push({ name: "%", at: votes.at + Math.max(30, (votes.at - cols.find((c) => c.name === "postal")!.at) * 0.9) });
  return cols.some((c) => c.name === "name") && cols.some((c) => c.name === "party") ? cols.sort((a, b) => a.at - b.at) : null;
}
const columnAt = (cols: Columns, l: Line) => {
  const col = cols.reduce((best, c) => (Math.abs(c.at - mid(l)) < Math.abs(best.at - mid(l)) ? c : best)).name;
  return col === "sl" && !/^\d+$/.test(l.text.trim()) ? "name" : col; // a short word of a name is nearer to the serial number's heading
};

// "Constituency  1 - Sadulshahar  TOTAL ELECTORS 239711", "Constituency: 1 . Araku ( Total Electors 1557153)", "Constituency : 12. NANDYAL NUMBER OF SEATS : 2"
const SEAT_LINE = /^CONSTITUENCY\s*:?\s*(\d+)\s*[.-]\s*(.+?)\s*(?:\(?\s*TOTAL ELECTORS\b.*|(?:NUMBER|NO\.?) OF SEATS\s*:?\s*(\d+).*)?$/i;

export function pdfSeats(items: Item[], isState: (name: string) => boolean): ReportSeat[] {
  const pages = new Map<number, Item[]>();
  // The page foot can touch the last line of the table.
  for (const it of items) if (!/^(Page \d+|ST\d+)$/.test(it[5].trim())) pages.set(it[0], [...(pages.get(it[0]) ?? []), it]);
  const seats: ReportSeat[] = [];
  // A State's name stands where the constituency lines begin; the same word inside the table is part of a name ("Kalpa Mohan Tripura").
  const margin = Math.min(...items.filter((it) => /^CONSTITUENCY/i.test(it[5].trim())).map((it) => it[2])) + 1;
  let state: string | null = null, cols: Columns | null = null;
  for (const [, page] of Array.from(pages).sort((a, b) => a[0] - b[0])) {
    const all = linesOf(page), sum = all.find((l) => l.some((x) => /^(GRAND|INDIA) TOTAL\b/i.test(x.text.trim())));
    const lines = sum ? all.filter((l) => l[0].y > sum[0].y + 12) : all; // the closing sum of all seats, whose figures can wrap
    // Cells: text of one column on lines close together. A wrapped cell is centred on its row.
    const events: { y: number; run: () => void }[] = [];
    const heads: { y: number; cols: Columns }[] = [];
    lines.forEach((_, i) => { const c = columnsOf(lines, i); if (c) heads.push({ y: lines[i][0].y, cols: c }); });
    const colsAt = (y: number): Columns | null => heads.filter((h) => h.y > y).sort((a, b) => a.y - b.y)[0]?.cols ?? cols;
    const cells: { col: string; ys: number[]; size: number; text: string }[] = [], open = new Map<string, (typeof cells)[number]>();
    const anchors: { y: number; votes: number }[] = [];
    for (const l of lines) {
      const text = squash(l.map((x) => x.text).join(" ")), y = l[0].y, seat = SEAT_LINE.exec(text);
      if (seat) { open.clear(); events.push({ y, run: () => seats.push({ state, no: Number(seat[1]), name: seat[2], members: Number(seat[3] ?? 1), rows: [] }) }); continue; }
      if (l.length === 1 && l[0].x0 <= margin && isState(text)) { events.push({ y, run: () => { state = text; } }); continue; }
      const here = colsAt(y);
      if (!here) continue;
      if (/^(TURN ?OUT\b.*)?TOTAL\b/i.test(text)) {
        const v = l.filter((x) => columnAt(here, x) === "votes").map((x) => int(x.text)).find((x) => x !== null);
        if (v != null) events.push({ y, run: () => { if (seats.length) check(seats[seats.length - 1], v); } });
        continue;
      }
      for (const x of l) {
        const col = columnAt(here, x), t = squash(x.text), last = open.get(col);
        if (last && last.ys[last.ys.length - 1] - y < x.size * 1.45) { last.ys.push(y); last.text += last.text.endsWith("-") ? t : ` ${t}`; } // a name can wrap at its hyphen
        else { const c = { col, ys: [y], size: x.size, text: t }; cells.push(c); open.set(col, c); }
        if (col === "votes" && int(t) !== null) anchors.push({ y, votes: int(t)! });
      }
    }
    for (const a of anchors) {
      const cell = (col: string) => cells.find((c) => c.col === col && Math.abs((c.ys[0] + c.ys[c.ys.length - 1]) / 2 - a.y) < 1.5)?.text ?? "";
      events.push({ y: a.y, run: () => {
        const s = seats[seats.length - 1], name = unrank(cell("name"));
        if (!s) fail("a candidate stands before the first constituency");
        if (!name || !cell("party")) fail(`${s.name}: a row with ${a.votes} votes has no readable name or party`);
        split(a.votes, int(cell("general")), int(cell("postal")), s.name);
        s.rows.push(row(name, cell("party"), a.votes));
      } });
    }
    for (const e of events.sort((a, b) => b.y - a.y)) e.run();
    if (heads.length) cols = heads.sort((a, b) => a.y - b.y)[0].cols;
  }
  if (!seats.some((s) => s.rows.length)) fail("no constituency tables found in this PDF (use report 33 or 10, Detailed Results; a scan cannot be read)");
  return seats;
}

/** The report's constituencies. Throws on a file that is not a detailed results table, or whose votes do not add up. */
export async function readReport(bytes: Uint8Array, isState: (name: string) => boolean): Promise<ReportSeat[]> {
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-") return pdfSeats(await inPdfWorker<Item[]>(PDF_ITEMS, bytes, {}, 180_000, 768), isState);
  return xlsxSeats(xlsxRows(bytes));
}
