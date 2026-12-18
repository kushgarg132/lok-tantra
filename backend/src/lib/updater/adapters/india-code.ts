import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { proposalSchema } from "../contract";
import { httpGet, RobotsDisallowedError } from "../fetch";
import { day } from "../rules/tenure";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// New Central Acts from India Code (Story 5.9, FR-10). The listing (newest first, 20 a page) is paged back until a row this
// feed already knows (mapped or proposed), at most MAX_PAGES; then the item page of each new row gives its Long Title.
// fetch() reduces every item page to the fields below, so snapshots and parse() never see the page. parse() reads Prisma
// (never writes): an Act already mapped (ExternalId india-code) or stored under the same title and year is not proposed. A
// new Act links to the one unlinked live Bill with the same normalized title, introduced in the Act's year or the year
// before. Its summary is AI, always reviewed; a mapped Act still without one gets a summary-only update.
// MANUAL ONLY: the parser was written from India Code's DSpace layout without fetching it (on 2026-12-18 indiacode.gov.in
// answered robots.txt with HTTP 500, which disallows the site). Check it against real pages, then drop `manualOnly`
// (docs/etl-pipelines.md#india-code).

export const ID = "india-code", SYSTEM = "india-code";
const BASE = "https://indiacode.gov.in";
const PAGE_SIZE = 20;
/** Listing pages read per run at most (100 Acts): a first run, or a long gap, does not walk the whole collection. */
export const MAX_PAGES = 5;
/** Central Acts collection, by enactment date, newest first. */
export const LISTING_URL = `${BASE}/handle/123456789/1362/browse?type=actyear&sort_by=3&order=DESC&rpp=${PAGE_SIZE}`;
export const listingUrl = (page: number) => (page ? `${LISTING_URL}&offset=${page * PAGE_SIZE}` : LISTING_URL);
export const itemUrl = (handle: string) => `${BASE}/handle/${handle}?view_type=browse`;
const keyOf = (handle: string) => `${SYSTEM}:${handle}`;

export interface Row { handle: string; title: string; number: string; enactedOn: string | null }
/** `refresh`: the Act is stored without a summary; the doc then asks for one (a summary-only update). */
export interface ActDoc extends Row { year: number | null; longTitle: string; refresh?: boolean }

const log = createLogger("UPDATER:india-code");
const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A Bill that can no longer become an Act. */
const DEAD_BILL = /lapsed|withdrawn|negatived/i;

/** "11-Aug-2023", "11-08-2023" or "2023-08-11" → "2023-08-11"; anything else null (the rules send it to review). */
export function isoDate(s: string): string | null {
  const t = clean(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return day(t) ? t : null;
  const m = /^(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ ](\d{4})$/.exec(t);
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  const iso = `${m[3]}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return mon >= 1 && mon <= 12 && day(iso) ? iso : null; // 31-Feb is not a date
}

/** The trailing year of a short title ("The X Act, 2023" → 2023), or null. */
export const titleYear = (title: string): number | null => { const m = /,?\s*(\d{4})\s*$/.exec(clean(title)); return m ? Number(m[1]) : null; };

/** Title for the Bill ↔ Act match: lower case, no leading "the", no trailing year, "bill" read as "act", no punctuation. */
export const normTitle = (title: string) => clean(title).toLowerCase()
  .replace(/^the\s+/, "").replace(/,?\s*\d{4}\s*$/, "").replace(/\bbill\b/g, "act").replace(/[^a-z0-9]+/g, " ").trim();

/** The browse table: the one whose header names "Enactment Date" and "Short Title". Columns are found by their header. */
export function listingOf(html: string): Row[] {
  const $ = load(html);
  const table = $("table").filter((_, t) => { const h = clean($(t).find("tr").first().text()); return /enactment date/i.test(h) && /short title/i.test(h); }).first();
  if (!table.length) throw new Error("india-code: no listing table (the page layout changed?)");
  const head = table.find("tr").first().children().map((_, c) => clean($(c).text())).get();
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const at = { date: col(/enactment date/i), number: col(/act number/i), title: col(/short title/i) };
  if (at.date < 0 || at.title < 0) throw new Error(`india-code: listing lacks a column (${head.join(" | ")})`);
  return table.find("tr").slice(1).toArray().flatMap((tr) => {
    const td = $(tr).children("td");
    const handle = /\/handle\/(\d+\/\d+)/.exec($(tr).find("a[href*='/handle/']").first().attr("href") ?? "")?.[1];
    if (!handle || !td.length) return [];
    return [{ handle, title: clean(td.eq(at.title).text()), number: at.number < 0 ? "" : clean(td.eq(at.number).text()), enactedOn: isoDate(td.eq(at.date).text()) }];
  });
}

/** An item page's Long Title and Act Year (label/value metadata rows); missing ones are "" / null. */
export function actPageOf(html: string): { longTitle: string; year: number | null } {
  const $ = load(html);
  const value = (re: RegExp) => {
    const label = $("td, th").filter((_, c) => re.test(clean($(c).text()))).first();
    return label.length ? clean(label.next().text()) : "";
  };
  const y = value(/^act year\s*:?$/i);
  return { longTitle: value(/^long title\s*:?$/i).slice(0, 2_000), year: /^\d{4}$/.test(y) ? Number(y) : null };
}

/** Act year: the item page's, else the short title's, else the year of the enactment date. */
export const actYear = (r: Row, pageYear: number | null) => pageYear ?? titleYear(r.title) ?? (r.enactedOn ? Number(r.enactedOn.slice(0, 4)) : null);

const createAfter = z.object({
  title: z.string(), year: z.number().int().nullable(), enactedOn: z.string().nullable(),
  billId: z.string().nullable(), billTitle: z.string().nullable(), // billTitle: what the reviewer reads, not stored
  summary: z.string().nullable().optional(), // filled by the runner (AI, Story 5.7); absent at parse
}).strict();
/** A stored Act without a summary: `label` is its title (what the reviewer reads), `summary` the only field written. */
const updateAfter = z.object({ label: z.string(), summary: z.string().nullable().optional() }).strict();

export const indiaCode: SourceAdapter = {
  id: ID,
  scraperSource: "INDIA_CODE_API",
  cadence: "15 5 * * 1", // Mondays, once `manualOnly` is dropped
  manualOnly: true, // parser not yet checked against live pages (story 5.9 review decision)
  schema: z.union([proposalSchema("act", "create", createAfter, false, true), proposalSchema("act", "update", updateAfter, false, true)]),
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const docs: RawDoc[] = [];
    let attempted = 0, skipped = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = listingUrl(page), rows = listingOf((await httpGet(url, "text/html")).body);
      docs.push({ key: `listing:${page}`, url, body: JSON.stringify({ rows }), contentType: "application/json" });
      const keys = rows.map((r) => keyOf(r.handle));
      const [ext, proposed] = await Promise.all([
        prisma.externalId.findMany({ where: { entityType: "act", system: SYSTEM, value: { in: rows.map((r) => r.handle) } }, select: { value: true, entityId: true } }),
        prisma.changeProposal.findMany({ where: { source: ID, op: "create", matchKey: { in: keys }, status: { in: ["PENDING", "NEEDS_REVIEW", "APPROVED", "AUTO_APPLIED", "REJECTED"] } }, select: { matchKey: true } }),
      ]);
      const mapped = new Map(ext.map((e) => [e.value, e.entityId]));
      const unsummarized = new Set((mapped.size ? await prisma.act.findMany({ where: { id: { in: Array.from(mapped.values()) }, summary: null }, select: { id: true } }) : []).map((a) => a.id));
      const seen = new Set(proposed.map((p) => p.matchKey));
      let reachedKnown = false;
      for (const r of rows) {
        const actId = mapped.get(r.handle), known = !!actId || seen.has(keyOf(r.handle));
        reachedKnown ||= known;
        const refresh = !!actId && unsummarized.has(actId);
        if (known && !refresh) continue;
        attempted++;
        const item = itemUrl(r.handle);
        let pageData: ReturnType<typeof actPageOf>;
        try {
          pageData = actPageOf((await httpGet(item, "text/html")).body);
        } catch (e) {
          // Throttling and robots refusals stop the run (the queue handles them); one bad page is skipped and tried next run.
          const { httpStatus, retryAfterSec } = e as { httpStatus?: number; retryAfterSec?: number };
          if (e instanceof RobotsDisallowedError || ((httpStatus === 429 || httpStatus === 503) && retryAfterSec !== undefined)) throw e;
          log.warn("act page skipped", { handle: r.handle, error: e instanceof Error ? e.message : String(e) });
          skipped++;
          continue;
        }
        const doc: ActDoc = { ...r, year: actYear(r, pageData.year), longTitle: pageData.longTitle, ...(refresh ? { refresh } : {}) };
        docs.push({ key: `act:${r.handle}`, url: item, body: JSON.stringify(doc), contentType: "application/json" });
      }
      if (reachedKnown || rows.length < PAGE_SIZE) break;
    }
    // Most item pages failing is a broken source or layout, not a quiet week: fail the run (the queue retries, then alerts).
    if (skipped && skipped * 2 > attempted) throw new Error(`india-code: ${skipped} of ${attempted} act pages failed`);
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    if (doc.key.startsWith("listing:")) return []; // rows only, for the zero-items check; each Act is its own doc
    if (!doc.key.startsWith("act:")) throw new Error(`india-code: unknown document ${doc.key}`);
    const a = JSON.parse(doc.body) as ActDoc;
    const matchKey = keyOf(a.handle);
    // Official text only; without the Long Title there is nothing worth summarizing (the short title alone is not).
    const ai = a.longTitle ? [{ kind: "act" as const, field: "summary" as const, text: `${a.title}\n${a.longTitle}` }] : null;
    const mapped = await prisma.externalId.findFirst({ where: { entityType: "act", system: SYSTEM, value: a.handle }, select: { entityId: true } });
    if (mapped) {
      if (!a.refresh || !ai) return [];
      const act = await prisma.act.findUnique({ where: { id: mapped.entityId }, select: { title: true, summary: true } });
      if (!act || act.summary != null) return [];
      return [{ entityType: "act", op: "update", matchKey, entityId: mapped.entityId, sourceUrl: doc.url, after: { label: act.title }, ai }];
    }
    const norm = normTitle(a.title);
    let bill: { id: string; title: string } | null = null;
    if (a.year != null) {
      // Same title and year already stored (before this feed, no id): not proposed again. Unknown year: review decides.
      const stored = await prisma.act.findMany({ where: { year: a.year }, select: { title: true }, take: 500 });
      if (stored.some((s) => normTitle(s.title) === norm)) return [];
      // A Bill's title year is its introduction: the Act's year or the year before. A Bill title without a year is ambiguous.
      const years = [a.year, a.year - 1];
      const bills = (await prisma.bill.findMany({
        where: { actId: null, OR: years.map((y) => ({ title: { endsWith: String(y) } })) }, select: { id: true, title: true, status: true }, take: 200,
      })).filter((b) => normTitle(b.title) === norm && years.includes(titleYear(b.title) ?? NaN) && !DEAD_BILL.test(b.status ?? ""));
      if (bills.length === 1) bill = bills[0];
    }
    return [{
      entityType: "act", op: "create", matchKey, sourceUrl: doc.url,
      after: { title: a.title, year: a.year, enactedOn: a.enactedOn, billId: bill?.id ?? null, billTitle: bill?.title ?? null },
      ...(ai ? { ai } : {}), // none: the no_long_title check sends it to review without an AI request
    }];
  },

  /** Rows on a listing page; 1 for an act doc with a title (a page without one is a changed layout). */
  countItems(doc) {
    if (doc.key.startsWith("listing:")) return (JSON.parse(doc.body) as { rows: Row[] }).rows.length;
    return (JSON.parse(doc.body) as ActDoc).title ? 1 : 0;
  },

  /** Acts this feed created. */
  async recordCounts() {
    const n = await prisma.externalId.count({ where: { entityType: "act", system: SYSTEM } });
    return { active: n, total: n };
  },
};
