import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { proposalSchema } from "../contract";
import { createLogger } from "@/lib/observability/logger";
import { httpGet, RobotsDisallowedError } from "../fetch";
import { affidavitApplier } from "../apply/affidavit";
import type { Tx } from "../apply/types";
import { stableJson } from "../json";
import { permissionLock } from "../permission";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { stateKey } from "./sansad-ls";

// Declared assets and criminal cases from ADR's MyNeta (Story 5.6, FR-5). LOCKED: ADR has not granted permission for bulk
// use (CV-NFR-13), so the worker and fetch() refuse to run until the `myneta` Source row says "granted".
// Phase 1: the winners lists of the current Houses. A winner without a `myneta` id becomes a mapping-only proposal (a
// hint, empty `after`): run.ts matches it (exact rules), it always waits for review (`reviewNewIds`), and approving saves
// the id. A list row never writes a record. Phase 2, from the next run: the candidate page of every mapped winner gives
// the record. fetch() reduces each page to the fields below, so no free text (the "other details" column can name
// complainants, victims or co-accused), relative's name, age, address, education, PAN or ADR "serious" tag is kept,
// not even in a snapshot.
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

export interface Winner { id: string; name: string; seat: string }
/** Section numbers only ("420, 120B"), and "Yes"/"No"/"" for charges framed. */
export interface CaseRow { ipc: string; bns: string; charged: string; convicted: boolean }
export interface Page { name: string; assets: string | null; count: string | null; cases: CaseRow[] }

const log = createLogger("UPDATER:myneta");
const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
/** Section numbers such as 143, 120B, 3(5), 506(ii) out of a cell; any other text is dropped. */
const sections = (s: string) => (s.match(/\b\d{1,3}[A-Z]{0,2}(?:\([0-9a-z]{1,4}\))*/gi) ?? []).join(", ");
const yesNo = (s: string) => (/^yes\b/i.test(s) ? "Yes" : /^no\b/i.test(s) ? "No" : "");

/** The winners table: the one whose header names "Candidate" and "Total Assets". Columns are found by their header. */
export function winnersOf(html: string): Winner[] {
  const $ = load(html);
  const table = $("table").filter((_, t) => { const h = clean($(t).find("tr").first().text()); return /candidate/i.test(h) && /total assets/i.test(h); }).first();
  if (!table.length) throw new Error("myneta: no winners table (the page layout changed?)");
  const head = table.find("tr").first().children().map((_, c) => clean($(c).text())).get();
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const at = { candidate: col(/^candidate/i), seat: col(/constituency|state/i) };
  if (Object.values(at).some((i) => i < 0)) throw new Error(`myneta: winners table lacks a column (${head.join(" | ")})`);
  return table.find("tr").slice(1).toArray().flatMap((tr) => {
    const td = $(tr).children("td");
    const a = td.eq(at.candidate).find("a[href*='candidate_id=']").first();
    const id = /candidate_id=(\d+)/.exec(a.attr("href") ?? "")?.[1];
    if (!id) return [];
    return [{ id, name: clean(a.text()), seat: clean(td.eq(at.seat).text()).replace(/\((?:SC|ST)\)/gi, "").trim() }];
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
    const at = { ipc: col(/^ipc sections/i), bns: col(/^bns sections/i), charged: col(/charges framed$/i) };
    table.find("tr").slice(1).each((_, tr) => {
      const td = $(tr).children("td"), cell = (i: number) => (i < 0 ? "" : clean(td.eq(i).text()));
      if (td.length) cases.push({ ipc: sections(cell(at.ipc)), bns: sections(cell(at.bns)), charged: yesNo(cell(at.charged)), convicted: kind === "convicted" });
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

/** One line per case from structured fields only: sections and status as declared. Never free text or a "serious" tag. */
export function summary(c: CaseRow): string {
  const parts = [c.ipc && `IPC ${c.ipc}`, c.bns && `BNS ${c.bns}`, c.charged && `charges framed: ${c.charged}`].filter(Boolean);
  return `${c.convicted ? "Convicted: " : ""}${parts.join("; ") || "sections not stated"}`.slice(0, 300);
}

const record = z.object({
  totalAssets: z.number().nullable(), caseCount: z.number().nullable(), cases: z.array(z.object({ text: z.string() }).strict()), filingUrl: z.string(),
}).strict();

const listOf = (slug: string) => { const l = LISTS.find((x) => x.slug === slug); if (!l) throw new Error(`myneta: unknown list ${slug}`); return l; };

async function mappedIds(): Promise<Map<string, string>> {
  const rows = await prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } });
  return new Map(rows.map((r) => [r.value, r.entityId]));
}

/**
 * The candidacy an affidavit of this list belongs to (Story 10.4): the person's win in that election. Null without exactly
 * one on record: the page is not read then, so no snapshot hides it from the run after the results are loaded.
 */
async function candidacyOf(personId: string, l: List): Promise<string | null> {
  const won = await prisma.candidateRecord.findMany({
    where: { personId, result: "won", election: { type: l.house === "LS" ? "lok_sabha" : "rajya_sabha", year: l.year, kind: "general" } }, select: { id: true },
  });
  return won.length === 1 ? won[0].id : null;
}

export const myneta: SourceAdapter = {
  id: ID,
  scraperSource: "ADR_MYNETA",
  cadence: "30 5 * * 3", // Wednesdays
  requiresPermission: true, // CV-NFR-13: ADR's permission first; the Source row starts "pending"
  // A list row maps only (empty after); a candidate page carries the record.
  schema: z.union([proposalSchema("person", "update", z.object({}).strict(), true), proposalSchema("affidavit", "update", record, true)]),
  reviewNewIds: true,
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const locked = await permissionLock(ID); // the worker checks too; this keeps a direct runAdapter() off the network
    if (locked) throw new Error(locked);
    // Permission can be withdrawn mid-run: checked again between lists and every 50 pages; then nothing read is used.
    const revoked = async () => { const r = await permissionLock(ID); if (r) log.warn("permission withdrawn: run stopped, nothing used", { reason: r }); return !!r; };
    const mapped = await mappedIds();
    const docs: RawDoc[] = [];
    let pages = 0;
    for (const l of LISTS) {
      if (l !== LISTS[0] && await revoked()) return [];
      const url = listUrl(l), rows = winnersOf((await httpGet(url, "text/html")).body);
      docs.push({ key: `winners:${l.slug}`, url, body: JSON.stringify({ rows }), contentType: "application/json" });
      for (const r of rows) {
        const personId = mapped.get(`${l.slug}:${r.id}`);
        if (!personId) continue;
        if (!(await candidacyOf(personId, l))) { log.warn("affidavit skipped: no single candidacy on record", { list: l.slug, id: r.id }); continue; }
        if (++pages % 50 === 0 && await revoked()) return [];
        const key = `candidate:${l.slug}:${r.id}`, page = candidateUrl(l.slug, r.id);
        let body: string;
        try {
          body = (await httpGet(page, "text/html")).body;
        } catch (e) {
          // Throttling and robots refusals stop the run (the queue retries); one bad page (404, 5xx, too large) is skipped.
          const { httpStatus, retryAfterSec } = e as { httpStatus?: number; retryAfterSec?: number };
          if (e instanceof RobotsDisallowedError || ((httpStatus === 429 || httpStatus === 503) && retryAfterSec !== undefined)) throw e;
          log.warn("candidate page skipped", { key, error: e instanceof Error ? e.message : String(e) });
          continue;
        }
        docs.push({ key, url: page, body: JSON.stringify(pageOf(body)), contentType: "application/json" });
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
        // An RS State that does not resolve gives a name-only hint: matchPerson needs an agreeing field, so it goes to review unmatched.
        const person: PersonHint = { system: SYSTEM, value, name: r.name, ...(states ? (stateCode ? { stateCode } : {}) : { constituency: r.seat }) };
        return { entityType: "person", op: "update", matchKey: `${SYSTEM}:${value}`, person, sourceUrl: url, group: slug, after: {} };
      });
    }
    if (kind !== "candidate" || !id) throw new Error(`myneta: unknown document ${doc.key}`);
    const value = `${slug}:${id}`;
    const personId = (await mappedIds()).get(value);
    if (!personId) return []; // unmapped after the page was read (an undo): no one to update
    const page = JSON.parse(doc.body) as Page;
    const entityId = await candidacyOf(personId, list);
    if (!entityId) return [];
    const after = { totalAssets: rupees(page.assets), caseCount: caseCount(page.count), cases: page.cases.map((c) => ({ text: summary(c) })), filingUrl: doc.url };
    return [{ entityType: "affidavit", op: "update", matchKey: `${SYSTEM}:${value}`, entityId, person: { system: SYSTEM, value, name: page.name }, sourceUrl: doc.url, group: slug, after }];
  },

  /** Story 10.5: a page equal to the stored affidavit confirms it. */
  async checkedScope(doc) {
    const [p] = doc.key.startsWith("candidate:") ? await myneta.parse(doc) : [];
    const now = p && await affidavitApplier.load(prisma as unknown as Tx, p.entityId!);
    const same = !!now && Object.keys(p.after).every((k) => stableJson(now[k]) === stableJson(p.after[k]));
    return { entityType: "affidavit", rows: same ? [{ id: p.entityId!, matchKey: p.matchKey }] : [] };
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
