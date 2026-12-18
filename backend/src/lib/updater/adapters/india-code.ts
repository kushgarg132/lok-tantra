import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { proposalSchema } from "../contract";
import { httpGet, RobotsDisallowedError } from "../fetch";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// New Central Acts from India Code (Story 5.9, FR-10). One listing page (newest first), then the item page of each row for
// its Long Title. fetch() reduces every item page to the fields below, so snapshots and parse() never see the page. parse()
// reads Prisma (never writes): an Act already mapped (ExternalId india-code) or stored under the same title and year is not
// proposed. A new Act links to the one unlinked Bill with the same normalized title. Its summary is AI, always reviewed.
// The parser was written from India Code's DSpace layout without fetching it: on 2026-12-18 indiacode.gov.in answered
// robots.txt with HTTP 500, which disallows the site. Check it against real pages before the first run (story 5.9).

export const ID = "india-code", SYSTEM = "india-code";
const BASE = "https://indiacode.gov.in";
/** Central Acts collection, by enactment date, newest first. */
export const LISTING_URL = `${BASE}/handle/123456789/1362/browse?type=actyear&sort_by=3&order=DESC&rpp=20`;
export const itemUrl = (handle: string) => `${BASE}/handle/${handle}?view_type=browse`;

export interface Row { handle: string; title: string; number: string; enactedOn: string | null }
export interface ActDoc extends Row { year: number | null; longTitle: string }

const log = createLogger("UPDATER:india-code");
const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "11-Aug-2023", "11-08-2023" or "2023-08-11" → "2023-08-11"; anything else null (the rules send it to review). */
export function isoDate(s: string): string | null {
  const t = clean(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ ](\d{4})$/.exec(t);
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  return mon >= 1 && mon <= 12 ? `${m[3]}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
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

const after = z.object({
  title: z.string(), year: z.number().int().nullable(), enactedOn: z.string().nullable(), billId: z.string().nullable(),
  summary: z.string().nullable().optional(), // filled by the runner (AI, Story 5.7); absent at parse
}).strict();

export const indiaCode: SourceAdapter = {
  id: ID,
  scraperSource: "INDIA_CODE_API",
  cadence: "15 5 * * 1", // Mondays
  schema: proposalSchema("act", "create", after, false, true),
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const rows = listingOf((await httpGet(LISTING_URL, "text/html")).body);
    const docs: RawDoc[] = [{ key: "listing", url: LISTING_URL, body: JSON.stringify({ rows }), contentType: "application/json" }];
    for (const r of rows) {
      const url = itemUrl(r.handle);
      let page: ReturnType<typeof actPageOf>;
      try {
        page = actPageOf((await httpGet(url, "text/html")).body);
      } catch (e) {
        // Throttling and robots refusals stop the run (the queue retries); one bad page is skipped and tried next week.
        const { httpStatus, retryAfterSec } = e as { httpStatus?: number; retryAfterSec?: number };
        if (e instanceof RobotsDisallowedError || ((httpStatus === 429 || httpStatus === 503) && retryAfterSec !== undefined)) throw e;
        log.warn("act page skipped", { handle: r.handle, error: e instanceof Error ? e.message : String(e) });
        continue;
      }
      const doc: ActDoc = { ...r, year: page.year ?? titleYear(r.title), longTitle: page.longTitle };
      docs.push({ key: `act:${r.handle}`, url, body: JSON.stringify(doc), contentType: "application/json" });
    }
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    if (doc.key === "listing") return []; // rows only, for the zero-items check; each Act is its own doc
    if (!doc.key.startsWith("act:")) throw new Error(`india-code: unknown document ${doc.key}`);
    const a = JSON.parse(doc.body) as ActDoc;
    if (await prisma.externalId.findFirst({ where: { entityType: "act", system: SYSTEM, value: a.handle }, select: { id: true } })) return [];
    const norm = normTitle(a.title);
    const stored = await prisma.act.findMany({ where: a.year == null ? {} : { year: a.year }, select: { title: true } });
    if (stored.some((s) => normTitle(s.title) === norm)) return []; // stored before this feed (no id): not proposed again
    // The one unlinked Bill of that title, not introduced after the Act's year (a Bill title's year is its introduction).
    const bills = (await prisma.bill.findMany({ where: { actId: null }, select: { id: true, title: true } }))
      .filter((b) => normTitle(b.title) === norm && (a.year == null || (titleYear(b.title) ?? 0) <= a.year));
    const text = [a.title, a.longTitle].filter(Boolean).join("\n");
    return [{
      entityType: "act", op: "create", matchKey: `${SYSTEM}:${a.handle}`, sourceUrl: doc.url,
      after: { title: a.title, year: a.year, enactedOn: a.enactedOn, billId: bills.length === 1 ? bills[0].id : null },
      ai: [{ kind: "act", field: "summary", text }],
    }];
  },

  /** Rows on the listing; 1 for an act doc with a title (a page without one is a changed layout). */
  countItems(doc) {
    if (doc.key === "listing") return (JSON.parse(doc.body) as { rows: Row[] }).rows.length;
    return (JSON.parse(doc.body) as ActDoc).title ? 1 : 0;
  },

  /** Acts this feed created. */
  async recordCounts() {
    const n = await prisma.externalId.count({ where: { entityType: "act", system: SYSTEM } });
    return { active: n, total: n };
  },
};
