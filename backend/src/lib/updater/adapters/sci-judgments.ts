import { load } from "cheerio";
import pdf from "pdf-parse/lib/pdf-parse.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { AI_TEXT_LIMIT } from "../ai";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { AiRequest, Proposal, RawDoc, SourceAdapter } from "../types";

// Constitution Bench judgments from the Supreme Court's judgments listing (Story 5.11). Only benches of 5 or more become
// LandmarkCase proposals, always reviewed (every one carries an AI summary request). The doc is the listing reduced to the
// columns parse reads, plus the first pages of each candidate's PDF text from a scheduled fetch.

const log = createLogger("UPDATER");
export const LISTING_URL = "https://www.sci.gov.in/judgements-judgement-date/";
export const SYSTEM = "sci";
export const MIN_BENCH = 5;
const MAX_PDFS = 10; // per run
const PDF_PAGES = 10; // the bench, date and holding are on the first pages

const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
const rowSchema = z.object({
  diaryNo: z.string().nullable(), caseNo: z.string().nullable(), parties: z.string(), judges: z.number().int().nullable(),
  dateDecided: z.string().regex(ymdRe).nullable(), citation: z.string().nullable(), pdfUrl: z.string().nullable(), text: z.string().optional(),
}).strict();
export type Row = z.infer<typeof rowSchema>;
const docSchema = z.object({ rows: z.array(rowSchema) }).strict();

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** dd-mm-yyyy (or dd/mm/yyyy, dd.mm.yyyy) to YYYY-MM-DD when it is a real date. */
function isoDate(s: string): string | null {
  const m = s.match(/\b(\d{2})[-/.](\d{2})[-/.](\d{4})\b/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** The results table of the judgments-by-date search as rows, or null when the page has none (a form, a CAPTCHA). */
export function rowsOfHtml(html: string): Row[] | null {
  const $ = load(html);
  for (const t of $("table").toArray()) {
    const heads = $(t).find("tr").first().find("th,td").toArray().map((c) => clean($(c).text()).toLowerCase());
    const col = (re: RegExp) => heads.findIndex((h) => re.test(h));
    const c = { diary: col(/^diary/), caseNo: col(/^case n/), parties: col(/^petitioner\s*\/\s*respondent$/), bench: col(/^bench$/), judgment: col(/^judg(e)?ment$/) };
    if (c.parties < 0 || c.bench < 0 || c.judgment < 0) continue;
    return $(t).find("tr").slice(1).toArray().flatMap((tr) => {
      $(tr).find("br").replaceWith("\n"); // line breaks separate judges, and the date from the citation
      const cells = $(tr).children("td").toArray();
      if (cells.length < heads.length) return [];
      const cell = (i: number) => (i < 0 ? null : $(cells[i]));
      const text = (i: number) => { const v = cell(i); const s = v ? clean(v.text()) : ""; return s || null; };
      // Parties: one block per side, "VS" between them.
      const p = cell(c.parties)!;
      const pieces = (p.find("div,p").length ? p.find("div,p").toArray().map((x) => clean($(x).text())) : [clean(p.text())]).filter(Boolean);
      const parties = clean(pieces.join(" ").replace(/\s(?:vs?\.?|versus)\s/gi, " vs "));
      if (!parties) return [];
      // Bench: one judge per line (or comma); a cell naming no judge is an unknown bench.
      const b = cell(c.bench)!;
      const judges = b.text().split(/[\n,;]/).filter((j) => /justice/i.test(j)).length || null;
      const j = cell(c.judgment)!;
      const a = j.find("a").toArray().find((x) => /\.pdf(\?|$)/i.test($(x).attr("href") ?? ""));
      let pdfUrl: string | null = null;
      if (a) { try { const u = new URL($(a).attr("href")!, LISTING_URL); if (u.protocol === "https:" || u.protocol === "http:") pdfUrl = u.href; } catch { /* no link */ } }
      return [{
        diaryNo: text(c.diary), caseNo: text(c.caseNo), parties, judges,
        dateDecided: a ? isoDate($(a).text()) : isoDate(j.text()), citation: j.text().match(/\b\d{4} INSC \d+\b/)?.[0] ?? null, pdfUrl,
      }];
    });
  }
  return null;
}

/** An import (the saved results page): only the columns parse reads are stored; advocates and "Judgment By" are dropped. */
function importBody(html: string): string {
  const rows = rowsOfHtml(html);
  if (!rows) throw new ImportInvalid("sci-judgments: no judgments table in the file (save the results page of the judgments-by-date search)");
  return JSON.stringify({ rows });
}

const rowsOf = (doc: RawDoc): Row[] => docSchema.parse(JSON.parse(doc.body)).rows;
/** A Constitution Bench candidate: a PDF, and a bench of 5 or more, or a bench the listing does not give. */
const candidate = (r: Row) => !!r.pdfUrl && (r.judges === null || r.judges >= MIN_BENCH);
/** One judgment = one PDF: its file name. */
export const keyOf = (r: Row) => ((new URL(r.pdfUrl!).pathname.split("/").pop() ?? "").replace(/\.pdf$/i, "") || r.pdfUrl!).slice(0, 200);

async function known(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const rows = await prisma.externalId.findMany({ where: { system: SYSTEM, value: { in: keys } }, select: { value: true } });
  return new Set(rows.map((r) => r.value));
}

/** Text of a judgment PDF's first pages, whitespace collapsed, at the summary input limit. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  // A fresh copy: pdf.js reads the whole underlying ArrayBuffer, and Node's small Buffers share a pool.
  const r = await pdf(new Uint8Array(bytes), { max: PDF_PAGES });
  return clean(r.text).slice(0, AI_TEXT_LIMIT.summary);
}

const yearOf = (r: Row) => (r.dateDecided ? Number(r.dateDecided.slice(0, 4)) : r.citation ? Number(r.citation.slice(0, 4)) : null);

function proposal(r: Row): Proposal {
  const line = [r.parties, r.caseNo, r.diaryNo && `Diary No. ${r.diaryNo}`, r.citation, r.judges && `${r.judges}-judge bench`, r.dateDecided && `decided ${r.dateDecided}`]
    .filter(Boolean).join("; ");
  const text = r.text || line; // without PDF text (an import, a failed download) the model reads the listing line
  const ai: AiRequest[] = [{ kind: "case", field: "summary", text }];
  if (r.judges === null || r.dateDecided === null) ai.push({ kind: "judgment", text });
  return {
    entityType: "case", op: "create", matchKey: `${SYSTEM}:${keyOf(r)}`, sourceUrl: r.pdfUrl!,
    after: { name: r.parties.slice(0, 500), citation: (r.citation ?? r.caseNo)?.slice(0, 200) ?? null, year: yearOf(r), dateDecided: r.dateDecided, benchSize: r.judges, pdfUrl: r.pdfUrl! },
    ai,
  };
}

export const sciJudgments: SourceAdapter = {
  id: "sci-judgments",
  scraperSource: "SUPREME_COURT",
  cadence: "20 6 * * *", // daily
  schema: proposalSchema("case", "create", z.object({
    name: z.string().min(1).max(500), citation: z.string().max(200).nullable(), year: z.number().int().min(1950).nullable(),
    // AI fields (Story 5.7): null here when the listing lacks them; the runner fills them, never required.
    dateDecided: z.string().regex(ymdRe).nullable().optional(), benchSize: z.number().int().min(1).max(15).nullable().optional(),
    pdfUrl: z.string().url(),
  }).strict(), false, true),
  expectsItems: true,
  importTypes: ["html"], // the saved results page, while sci.gov.in refuses the VM (Story 5.11 D-1)
  importBody,

  async fetch(): Promise<RawDoc[]> {
    const rows = rowsOfHtml((await httpGet(LISTING_URL, "text/html")).body) ?? [];
    const todo = rows.filter(candidate);
    const done = await known(todo.map(keyOf));
    for (const r of todo.filter((x) => !done.has(keyOf(x))).slice(0, MAX_PDFS)) {
      try {
        r.text = await pdfText((await httpGet(r.pdfUrl!, "application/pdf", true)).bytes!);
      } catch (e) { // the listing line stands in; the reviewer reads the PDF
        log.warn("judgment PDF not read", { source: "sci-judgments", url: r.pdfUrl, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return [{ key: "judgments", url: LISTING_URL, body: JSON.stringify({ rows }), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const todo = rowsOf(doc).filter(candidate);
    const done = await known(todo.map(keyOf));
    return todo.filter((r) => !done.has(keyOf(r))).map(proposal);
  },

  countItems: (doc) => rowsOf(doc).length,

  async recordCounts() {
    const n = await prisma.externalId.count({ where: { system: SYSTEM, entityType: "case" } });
    return { active: n, total: n };
  },
};
