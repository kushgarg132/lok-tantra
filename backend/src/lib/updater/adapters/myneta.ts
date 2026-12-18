import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { stableJson } from "../json";
import { permissionLock } from "../permission";
import { redactPII } from "../redact";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { stateKey } from "./sansad-ls";

// Declared assets and criminal cases from ADR's MyNeta (Story 5.6, FR-5). LOCKED: ADR has not granted permission for bulk
// use (CV-NFR-13), so the worker and fetch() refuse to run until the `myneta` Source row says "granted".
// Phase 1: the winners lists of the current Houses. A winner without a `myneta` id becomes a person update with a hint:
// run.ts matches it (exact rules) and the applier saves the id. Phase 2, from the next run: the candidate page of every
// mapped winner gives the case summaries. fetch() reduces each page to the fields below, so a relative's name, age,
// address, education, PAN or ADR's "serious" tag never reach a proposal.
// The parser was written from the known page layout without fetching myneta.info (no permission): check it against real
// pages before the first run (story 5.6, "When permission is granted").

export const ID = "myneta", SYSTEM = "myneta";
const BASE = "https://myneta.info";

export interface List { slug: string; house: "LS" | "RS"; year: number }
/**
 * The winners lists of the sitting members. A MyNeta candidate id belongs to one election site, so ids are `<slug>:<id>`.
 * shortcut: one Rajya Sabha site (members elected in 2024); add each biennial election still in office once the real
 * site names are checked, i.e. when permission is granted.
 */
export const LISTS: readonly List[] = [
  { slug: "LokSabha2024", house: "LS", year: 2024 },
  { slug: "RajyaSabha2024", house: "RS", year: 2024 },
];
export const listUrl = (l: List) => `${BASE}/${l.slug}/index.php?action=show_winners&sort=default`;
export const candidateUrl = (slug: string, id: string) => `${BASE}/${slug}/candidate.php?candidate_id=${id}`;

export interface Winner { id: string; name: string; seat: string; cases: string; assets: string }
export interface CaseRow { ipc: string; other: string; charged: string; convicted: boolean }
export interface Page { name: string; assets: string | null; count: string | null; cases: CaseRow[] }

const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

/** The winners table: the one whose header names "Candidate" and "Total Assets". Columns are found by their header. */
export function winnersOf(html: string): Winner[] {
  const $ = load(html);
  const table = $("table").filter((_, t) => { const h = clean($(t).find("tr").first().text()); return /candidate/i.test(h) && /total assets/i.test(h); }).first();
  if (!table.length) throw new Error("myneta: no winners table (the page layout changed?)");
  const head = table.find("tr").first().children().map((_, c) => clean($(c).text())).get();
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const at = { candidate: col(/^candidate/i), seat: col(/constituency|state/i), cases: col(/criminal/i), assets: col(/total assets/i) };
  if (Object.values(at).some((i) => i < 0)) throw new Error(`myneta: winners table lacks a column (${head.join(" | ")})`);
  return table.find("tr").slice(1).toArray().flatMap((tr) => {
    const td = $(tr).children("td");
    const a = td.eq(at.candidate).find("a[href*='candidate_id=']").first();
    const id = /candidate_id=(\d+)/.exec(a.attr("href") ?? "")?.[1];
    if (!id) return [];
    return [{ id, name: clean(a.text()), seat: clean(td.eq(at.seat).text()).replace(/\((?:SC|ST)\)/gi, "").trim(), cases: clean(td.eq(at.cases).text()), assets: clean(td.eq(at.assets).text()) }];
  });
}

/** A candidate page reduced to what parse() reads. Missing parts are null or empty: parse() and the rules decide. */
export function pageOf(html: string): Page {
  const $ = load(html);
  const name = clean($("h2").first().text()).replace(/\(winner\)/i, "").trim();
  const label = $("td").filter((_, c) => /^assets\s*:?$/i.test(clean($(c).text()))).first();
  const assets = label.length ? clean(label.next("td").text()) : null;
  const count = /Number of Criminal Cases\s*:\s*(\S+)/i.exec(clean($("body").text()))?.[1] ?? null;
  const cases: CaseRow[] = [];
  $("h3").each((_, h) => {
    const kind = /cases where (accused|convicted)/i.exec(clean($(h).text()))?.[1]?.toLowerCase();
    if (!kind) return;
    const table = $(h).nextUntil("h3").filter("table").first();
    const head = table.find("tr").first().children().map((_, c) => clean($(c).text())).get();
    const col = (re: RegExp) => head.findIndex((x) => re.test(x));
    const at = { ipc: col(/ipc sections/i), other: col(/other details|other acts/i), charged: col(/charges framed$/i) };
    table.find("tr").slice(1).each((_, tr) => {
      const td = $(tr).children("td"), cell = (i: number) => (i < 0 ? "" : clean(td.eq(i).text()));
      if (td.length) cases.push({ ipc: cell(at.ipc), other: cell(at.other), charged: cell(at.charged), convicted: kind === "convicted" });
    });
  });
  return { name, assets, count, cases };
}

/** "Rs 1,23,45,678 ~ 1 Crore+" → 12345678; "Nil" → 0; anything else null, which the rules send to review. */
export function rupees(text: string | null): number | null {
  const t = clean(text ?? "");
  if (/^nil\b/i.test(t)) return 0;
  const m = /^Rs\s*([\d,]+)(?:\s*~.*)?$/i.exec(t);
  return m && /^\d{1,3}(,\d{2})*(,\d{3})?$|^\d+$/.test(m[1]) ? Number(m[1].replace(/,/g, "")) : null;
}
const caseCount = (text: string | null) => (/^\d+$/.test(clean(text ?? "")) ? Number(clean(text!)) : null);

/** One factual line per case, as declared: sections, other acts, whether charges were framed. Never a "serious" tag. */
export function summary(c: CaseRow): string {
  const parts = [c.ipc && `IPC ${c.ipc}`, c.other, c.charged && `charges framed: ${c.charged}`].filter(Boolean);
  const line = `${c.convicted ? "Convicted: " : ""}${parts.join("; ") || "sections not stated"}`;
  return redactPII(line).slice(0, 300);
}

const affidavit = { affidavitYear: z.number().int(), sourceUrl: z.string().nullable(), fetchedAt: z.string() };
const after = z.object({
  assets: z.object({ total: z.number().nullable(), ...affidavit }).strict(),
  criminalCases: z.object({ count: z.number().nullable(), cases: z.array(z.object({ summary: z.string() }).strict()), ...affidavit }).strict(),
}).strict();

const listOf = (slug: string) => { const l = LISTS.find((x) => x.slug === slug); if (!l) throw new Error(`myneta: unknown list ${slug}`); return l; };
const today = () => new Date().toISOString().slice(0, 10);

function record(total: number | null, count: number | null, cases: string[], year: number, url: string) {
  const a = { affidavitYear: year, sourceUrl: url, fetchedAt: today() };
  return { assets: { total, ...a }, criminalCases: { count, cases: cases.map((s) => ({ summary: s })), ...a } };
}

/** The same record apart from the date LokTantra read it: not proposed again, so "Last updated" means the data changed. */
const sameRecord = (a: unknown, b: unknown) => {
  const strip = (v: unknown) => (v && typeof v === "object" ? { ...(v as object), fetchedAt: null } : v);
  return stableJson(strip(a)) === stableJson(strip(b));
};

async function mappedIds(): Promise<Map<string, string>> {
  const rows = await prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } });
  return new Map(rows.map((r) => [r.value, r.entityId]));
}

export const myneta: SourceAdapter = {
  id: ID,
  scraperSource: "ADR_MYNETA",
  cadence: "30 5 * * 3", // Wednesdays
  requiresPermission: true, // CV-NFR-13: ADR's permission first; the Source row starts "pending"
  schema: proposalSchema("person", "update", after, true),
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const locked = await permissionLock(ID); // the worker checks too; this keeps a direct runAdapter() off the network
    if (locked) throw new Error(locked);
    const mapped = await mappedIds();
    const docs: RawDoc[] = [];
    for (const l of LISTS) {
      const url = listUrl(l), rows = winnersOf((await httpGet(url, "text/html")).body);
      docs.push({ key: `winners:${l.slug}`, url, body: JSON.stringify({ rows }), contentType: "application/json" });
      for (const r of rows) {
        if (!mapped.has(`${l.slug}:${r.id}`)) continue;
        const page = candidateUrl(l.slug, r.id);
        docs.push({ key: `candidate:${l.slug}:${r.id}`, url: page, body: JSON.stringify(pageOf((await httpGet(page, "text/html")).body)), contentType: "application/json" });
      }
    }
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const [kind, slug, id] = doc.key.split(":");
    const list = listOf(slug);
    if (kind === "winners") {
      const { rows } = JSON.parse(doc.body) as { rows: Winner[] };
      const mapped = await mappedIds();
      const states = list.house === "RS" ? new Map((await prisma.stateUT.findMany({ select: { name: true, code: true } })).map((s) => [stateKey(s.name), s.code])) : null;
      // A mapped winner is read from its candidate page instead.
      return rows.filter((r) => !mapped.has(`${slug}:${r.id}`)).map((r) => {
        const value = `${slug}:${r.id}`, url = candidateUrl(slug, r.id), stateCode = states?.get(stateKey(r.seat));
        const person: PersonHint = { system: SYSTEM, value, name: r.name, ...(states ? (stateCode ? { stateCode } : {}) : { constituency: r.seat }) };
        return { entityType: "person", op: "update", matchKey: `${SYSTEM}:${value}`, person, sourceUrl: url, group: slug, after: record(rupees(r.assets), caseCount(r.cases), [], list.year, url) };
      });
    }
    if (kind !== "candidate" || !id) throw new Error(`myneta: unknown document ${doc.key}`);
    const value = `${slug}:${id}`;
    const personId = (await mappedIds()).get(value);
    if (!personId) return []; // unmapped after the page was read (an undo): no one to update
    const page = JSON.parse(doc.body) as Page;
    const next = record(rupees(page.assets), caseCount(page.count), page.cases.map(summary), list.year, doc.url);
    const stored = await prisma.person.findUnique({ where: { id: personId }, select: { assets: true, criminalCases: true } });
    if (stored && sameRecord(stored.assets, next.assets) && sameRecord(stored.criminalCases, next.criminalCases)) return [];
    return [{ entityType: "person", op: "update", matchKey: `${SYSTEM}:${value}`, entityId: personId, person: { system: SYSTEM, value, name: page.name }, sourceUrl: doc.url, group: slug, after: next }];
  },

  /** Winners on a list; 1 for a readable candidate page (a page with no figure is a changed layout). */
  countItems(doc) {
    if (doc.key.startsWith("winners:")) return (JSON.parse(doc.body) as { rows: Winner[] }).rows.length;
    const p = JSON.parse(doc.body) as Page;
    return p.name && (p.assets !== null || p.count !== null) ? 1 : 0;
  },

  /** People with a MyNeta id: 0 before the first run, so that run is held for the spot-check. */
  async recordCounts() {
    const n = await prisma.externalId.count({ where: { system: SYSTEM, entityType: "person" } });
    return { active: n, total: n };
  },
};
