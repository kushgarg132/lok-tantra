import { Worker } from "node:worker_threads";
import { load, type CheerioAPI } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { AI_TEXT_LIMIT } from "../ai";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { redactPII } from "../redact";
import type { AiRequest, Proposal, RawDoc, SourceAdapter } from "../types";

// Constitution Bench judgments from the Supreme Court's judgments-by-date results (Story 5.11). Only benches of 5 or more
// become LandmarkCase proposals, always reviewed (every one carries an AI summary request). sci.gov.in refuses this VM and
// its search needs a CAPTCHA, so the adapter is import-only: an admin uploads a saved results page. The stored doc keeps
// only the candidate rows and the count of all rows.

const log = createLogger("UPDATER");
export const ID = "sci-judgments";
export const LISTING_URL = "https://www.sci.gov.in/judgements-judgement-date/";
export const SYSTEM = "sci";
export const MIN_BENCH = 5;
const MAX_PDFS = 10; // per fetch
const PDF_PAGES = 10; // the bench, date and holding are on the first pages
const MAX_PDF_BYTES = 10 * 1024 * 1024; // compressed size pdf.js is given
const PDF_TIMEOUT_MS = 20_000;

const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
const rowSchema = z.object({
  diaryNo: z.string().nullable(), caseNo: z.string().nullable(), parties: z.string(), judges: z.number().int().nullable(),
  dateDecided: z.string().regex(ymdRe).nullable(), citation: z.string().nullable(), pdfUrl: z.string().nullable(), text: z.string().optional(),
}).strict();
export type Row = z.infer<typeof rowSchema>;
const docSchema = z.object({ total: z.number().int().min(0), rows: z.array(rowSchema) }).strict();

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A real date from dd-mm-yyyy (or / .) or dd-Mon-yyyy, as YYYY-MM-DD; null otherwise. */
export function isoDate(s: string): string | null {
  const m = s.match(/\b(\d{2})[-/.](\d{2})[-/.](\d{4})\b/) ?? s.match(/(?<!\d)(\d{2})[-_ ]([A-Za-z]{3})[a-z]*[-_ ](\d{4})(?!\d)/);
  if (!m) return null;
  const mm = /^\d+$/.test(m[2]) ? m[2] : String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0");
  const iso = `${m[3]}-${mm}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return mm !== "00" && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** sci.gov.in or one of its subdomains, over http(s): the only hosts a judgment link may point at. */
export const onSci = (url: string) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) && /(^|\.)sci\.gov\.in$/i.test(u.hostname); } catch { return false; } };

/** Judges named in a bench cell: one per line, `<div>`, comma, semicolon or "and"; a segment counts when it names a Justice or ends in "J.". */
export function countJudges($: CheerioAPI, cell: ReturnType<CheerioAPI>): number | null {
  const c = cell.clone();
  c.find("br").replaceWith("\n");
  c.find("div,p,li").each((_, el) => { $(el).append("\n"); });
  return c.text().split(/\n|,|;|\band\b|&/i).filter((s) => /\bjustice\b|\bJ\.?\s*$/i.test(s.trim())).length || null;
}

/** The results table of the judgments-by-date search as rows, or null when the page has none (the search form, a CAPTCHA). */
export function rowsOfHtml(html: string): Row[] | null {
  const $ = load(html);
  for (const t of $("table").toArray()) {
    const heads = $(t).find("tr").first().find("th,td").toArray().map((c) => clean($(c).text()).toLowerCase());
    const col = (re: RegExp) => heads.findIndex((h) => re.test(h));
    const c = { diary: col(/^diary/), caseNo: col(/^case n/), parties: col(/^petitioner\s*\/\s*respondent$/), bench: col(/^bench$/), judgment: col(/^judg(e)?ment$/) };
    if (c.parties < 0 || c.bench < 0 || c.judgment < 0) continue;
    return $(t).find("tr").slice(1).toArray().flatMap((tr) => {
      const cells = $(tr).children("td").toArray();
      if (cells.length < heads.length) return [];
      const text = (i: number) => (i < 0 ? null : clean($(cells[i]).text()) || null);
      // Parties: one block per side, "VS" between them.
      const p = $(cells[c.parties]);
      const pieces = (p.find("div,p").length ? p.find("div,p").toArray().map((x) => clean($(x).text())) : [clean(p.text())]).filter(Boolean);
      const parties = clean(pieces.join(" ").replace(/\s(?:vs?\.?|versus)\s/gi, " vs "));
      if (!parties) return [];
      const j = $(cells[c.judgment]).clone();
      j.find("br").replaceWith("\n");
      const a = j.find("a").toArray().find((x) => /\.pdf(\?|$)/i.test($(x).attr("href") ?? ""));
      let pdfUrl: string | null = null;
      if (a) { try { pdfUrl = new URL($(a).attr("href")!, LISTING_URL).href; } catch { /* no link */ } }
      if (pdfUrl && !onSci(pdfUrl)) pdfUrl = null; // a link off sci.gov.in is not this Source's judgment
      const cellText = j.text();
      return [{
        diaryNo: text(c.diary), caseNo: text(c.caseNo), parties, judges: countJudges($, $(cells[c.bench])),
        dateDecided: (a && isoDate($(a).text())) || isoDate(cellText) || (pdfUrl && isoDate(decodeURIComponentSafe(pdfUrl.split("/").pop() ?? ""))) || null,
        citation: cellText.match(/\b\d{4} INSC \d+\b/)?.[0] ?? null, pdfUrl,
      }];
    });
  }
  return null;
}

const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** A Constitution Bench candidate: a PDF on sci.gov.in, and a bench of 5 or more, or a bench the listing does not give. */
const candidate = (r: Row) => !!r.pdfUrl && (r.judges === null || r.judges >= MIN_BENCH);

/** The doc as stored: candidate rows only (no other litigants' names), and the count of every listed judgment. */
function reduce(rows: Row[]) {
  return { total: rows.length, rows: rows.filter(candidate) };
}

/** An import (the saved results page): only what parse reads is stored; advocates, "Judgment By" and other rows are dropped. */
function importBody(html: string): string {
  const rows = rowsOfHtml(html);
  if (!rows) throw new ImportInvalid("sci-judgments: no judgments table in the file (save the results page of the judgments-by-date search)");
  return JSON.stringify(reduce(rows));
}

const docOf = (doc: RawDoc) => docSchema.parse(JSON.parse(doc.body));

/**
 * One judgment = diary number + judgment date (several PDFs of one judgment, re-uploads and concurring opinions, share it).
 * Without a diary number or date, the PDF file name stands in.
 */
export const keyOf = (r: Row) => {
  const file = (r.pdfUrl!.split("/").pop() ?? "").replace(/\.pdf(\?.*)?$/i, "");
  const diary = r.diaryNo?.replace(/\s+/g, "");
  return (diary && r.dateDecided ? `${diary}:${r.dateDecided}` : diary ? `${diary}:${file}` : file || r.pdfUrl!).slice(0, 200);
};

/** Turned-down: rejected in review, or closed because AI read a bench under 5 (run.ts). Never proposed again. */
const BENCH_CLOSED = "bench < 5";

/** Keys not to propose: stored (ExternalId), still open, or turned down (Story 5.11 review). A hidden case keeps its ExternalId. */
async function skipped(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const [ext, props] = await Promise.all([
    prisma.externalId.findMany({ where: { system: SYSTEM, value: { in: keys } }, select: { value: true } }),
    prisma.changeProposal.findMany({
      where: { source: ID, matchKey: { in: keys.map((k) => `${SYSTEM}:${k}`) }, OR: [{ status: { in: ["PENDING", "NEEDS_REVIEW", "REJECTED"] } }, { status: "FAILED", reviewNote: BENCH_CLOSED }] },
      select: { matchKey: true },
    }),
  ]);
  return new Set([...ext.map((e) => e.value), ...props.map((p) => p.matchKey.slice(SYSTEM.length + 1))]);
}

/** New candidate rows, one per key (extra PDFs of a known or repeated key are ignored). */
async function fresh(rows: Row[]): Promise<Row[]> {
  const todo = rows.filter(candidate);
  const skip = await skipped(Array.from(new Set(todo.map(keyOf))));
  const seen = new Set<string>();
  return todo.filter((r) => { const k = keyOf(r); if (skip.has(k) || seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * The counsel block of a judgment ("For the Petitioner(s)" … up to the judgment or order) and any line naming an
 * advocate: names of lawyers are not needed to summarize a ruling. The rest goes through redactPII().
 */
export function stripCounsel(text: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*for\s+(the\s+)?(petitioner|appellant|respondent|applicant|intervener|state|union)/i.test(line)) { inBlock = true; continue; }
    if (inBlock && /J\s*U\s*D\s*G\s*M\s*E\s*N\s*T|O\s*R\s*D\s*E\s*R|^\s*UPON\s+hearing/i.test(line)) inBlock = false;
    if (inBlock || /\b(advocates?|adv\.|sr\.?\s*adv|a\.?o\.?r\.?|counsel|amicus)\b/i.test(line)) continue;
    out.push(line);
  }
  return redactPII(clean(out.join("\n"))).slice(0, AI_TEXT_LIMIT.summary);
}

// Run in a Worker: pdf-parse 1.1.1 bundles pdf.js 1.10 (2017), which has no size or time limit of its own. The Worker has a
// heap cap and is terminated on timeout, so a hostile or huge PDF cannot stall or exhaust the worker process.
const PDF_WORKER = `
const { parentPort, workerData } = require("node:worker_threads");
const pdf = require("pdf-parse/lib/pdf-parse.js");
pdf(workerData.bytes, { max: workerData.max }).then(
  (r) => parentPort.postMessage({ text: r.text }),
  (e) => parentPort.postMessage({ error: String((e && e.message) || e) }));
`;

/** Text of a judgment PDF's first pages, counsel stripped and PII redacted. Throws on a PDF over 10 MB, a timeout or a parse error. */
export async function pdfText(bytes: Uint8Array, timeoutMs = PDF_TIMEOUT_MS): Promise<string> {
  if (bytes.length > MAX_PDF_BYTES) throw new Error(`PDF over ${MAX_PDF_BYTES} bytes`);
  const raw = await new Promise<string>((resolve, reject) => {
    // A fresh copy: pdf.js reads the whole underlying ArrayBuffer, and Node's small Buffers share a pool.
    const w = new Worker(PDF_WORKER, { eval: true, workerData: { bytes: new Uint8Array(bytes), max: PDF_PAGES }, stdout: true, stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } });
    const done = (f: () => void) => { clearTimeout(timer); void w.terminate(); f(); };
    const timer = setTimeout(() => done(() => reject(new Error("PDF text timed out"))), timeoutMs);
    w.once("message", (m: { text?: string; error?: string }) => done(() => (m.error !== undefined ? reject(new Error(m.error)) : resolve(m.text ?? ""))));
    w.once("error", (e) => done(() => reject(e)));
    w.once("exit", (code) => done(() => reject(new Error(`PDF worker exited ${code}`)))); // no-op once settled
  });
  return stripCounsel(raw);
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
    after: { name: r.parties.slice(0, 500), citation: r.citation, year: yearOf(r), dateDecided: r.dateDecided, benchSize: r.judges, pdfUrl: r.pdfUrl! },
    ai,
  };
}

export const sciJudgments: SourceAdapter = {
  id: ID,
  scraperSource: "SUPREME_COURT",
  cadence: "20 6 * * *", // never registered: importOnly
  // Owner decision 2026-12-18: sci.gov.in answers 403 to the VM and its search needs a CAPTCHA, so no schedule; the live
  // route is a manual import of a saved results page (docs/etl-pipelines.md#sci-judgments).
  importOnly: true,
  schema: proposalSchema("case", "create", z.object({
    name: z.string().min(1).max(500), citation: z.string().max(200).nullable(), year: z.number().int().min(1950).nullable(),
    // AI fields (Story 5.7): null here when the listing lacks them; the runner fills them, never required.
    dateDecided: z.string().regex(ymdRe).nullable().optional(), benchSize: z.number().int().min(1).max(15).nullable().optional(),
    pdfUrl: z.string().url(),
  }).strict(), false, true),
  expectsItems: false, // a day without a Constitution Bench judgment is normal
  importTypes: ["html"],
  importKey: "the search's date range, e.g. 2026-12-01..2026-12-15", // each page is its own doc: no shrink hold across ranges
  importBody,

  async fetch(): Promise<RawDoc[]> {
    const all = rowsOfHtml((await httpGet(LISTING_URL, "text/html")).body);
    if (!all) throw new Error("sci-judgments: no judgments table in the listing (the search form or a CAPTCHA was served)");
    const doc = reduce(all);
    for (const r of (await fresh(doc.rows)).slice(0, MAX_PDFS)) {
      try {
        r.text = await pdfText((await httpGet(r.pdfUrl!, "application/pdf", true)).bytes!);
      } catch (e) { // the listing line stands in; the reviewer reads the PDF
        log.warn("judgment PDF not read", { source: ID, url: r.pdfUrl, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return [{ key: "judgments", url: LISTING_URL, body: JSON.stringify(doc), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    return (await fresh(docOf(doc).rows)).map(proposal);
  },

  countItems: (doc) => docOf(doc).total,

  async recordCounts() {
    const n = await prisma.externalId.count({ where: { system: SYSTEM, entityType: "case" } });
    return { active: n, total: n };
  },
};
