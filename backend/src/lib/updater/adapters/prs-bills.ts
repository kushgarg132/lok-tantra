import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { proposalSchema } from "../contract";
import { httpGet, RobotsDisallowedError } from "../fetch";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// New Parliament bills and their status from PRS Legislative Research's Bill Track (Story 5.8, FR-10; CC BY 4.0).
// One listing page holds every tracked bill (title, link, PRS status); a bill's own page gives its Ministry, the dated
// steps (introduced / passed, per House), PRS's description and the Bill Text link. fetch() reads a bill page only for a
// bill that is new to us or whose status can still move, and reduces it to the fields below. sansad.in's bill list is
// rendered in the browser from an undocumented API, so it is not read (story 5.8, D-1).

export const ID = "prs-bills", SYSTEM = "prs-bill";
const BASE = "https://prsindia.org";
export const LISTING = `${BASE}/billtrack`;
export const billUrl = (slug: string) => `${BASE}/billtrack/${slug}`;
/** The 18th Lok Sabha onward, as the bills page ("Recent Bills — 18th Lok Sabha"). */
export const FROM_YEAR = 2024;
/** Bill pages per run: PRS asks for 10 s between requests, so 10 minutes. The rest are read the next day. */
export const MAX_PAGES = 60;

/** The status order (D-4): each step may only move right; the last three are final. `enacted` is never set by this feed. */
export const BILL_STATUSES = ["introduced", "committee", "passed-ls", "passed-rs", "passed", "enacted", "lapsed", "withdrawn", "negatived"] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];
const RANK: Record<BillStatus, number> = { introduced: 0, committee: 1, "passed-ls": 2, "passed-rs": 2, passed: 3, enacted: 4, lapsed: 5, withdrawn: 5, negatived: 5 };
const FINAL = new Set<string>(["enacted", "lapsed", "withdrawn", "negatived"]);
const isStatus = (s: string): s is BillStatus => s in RANK;

/** True when a bill stored as `from` may not move to `to`: a lower step, the other House at the same step, or out of a final status. */
export function isBackward(from: string, to: string): boolean {
  if (from === to || !isStatus(from)) return false; // a status this feed does not know (hand-entered) is not ordered
  if (FINAL.has(from) || !isStatus(to)) return true;
  return RANK[to] <= RANK[from];
}

/** PRS statuses of Parliament bills; drafts, rules, model acts and ordinances are left out (D-2). */
const KEPT = new Set(["Pending", "Introduced", "In Committee", "Passed", "Lapsed", "Withdrawn", "Negatived", "Introduced-Negatived"]);
const LABEL_FINAL: Record<string, BillStatus> = { Lapsed: "lapsed", Withdrawn: "withdrawn", Negatived: "negatived", "Introduced-Negatived": "negatived", Passed: "passed" };
const HOUSES = ["Lok Sabha", "Rajya Sabha"] as const;
export const BILL_TYPES = ["constitutional", "money", "finance", "bill"] as const;

const log = createLogger("UPDATER:prs-bills");
const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

export interface ListRow { slug: string; title: string; label: string }
export interface BillEvent { action: string; house: string; date: string | null }
/** What fetch() keeps of a bill page (the document body, so snapshots and parse() see nothing else). */
export interface BillPage { slug: string; title: string; label: string; ministry: string | null; events: BillEvent[]; description: string; billTextUrl: string | null }

/** Every row of the Bill Track listing. Throws when there is none (the page layout changed). */
export function listingOf(html: string): ListRow[] {
  const $ = load(html);
  const rows = $("#parliament_view .views-row").toArray().flatMap((row) => {
    const a = $(row).find(".views-field-title-field a").first();
    const slug = /^\/billtrack\/([a-z0-9-]+)$/.exec(a.attr("href") ?? "")?.[1];
    return slug ? [{ slug, title: clean(a.text()), label: clean($(row).find(".views-field-field-bill-status span").text()) }] : [];
  });
  if (!rows.length) throw new Error("prs-bills: no rows on the Bill Track listing (the page layout changed?)");
  return rows;
}

/** A Parliament bill titled FROM_YEAR or later ("…, 2026"; "The Securities Markets Code, 2025" counts too). */
export function inScope(r: ListRow): boolean {
  const year = Number(/,\s*(\d{4})\b/.exec(r.title)?.[1] ?? 0);
  return KEPT.has(r.label) && year >= FROM_YEAR && !/\bordinance\b/i.test(r.title);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Aug 10, 2026" (or "August 10, 2026") to 2026-08-10; null unless a real date. */
export function ymdOf(s: string): string | null {
  const m = /^([a-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/i.exec(clean(s));
  const mon = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (!m || mon < 0) return null;
  const iso = `${m[3]}-${String(mon + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

/** A bill page reduced to the fields used. Throws when it has no title (the layout changed). */
export function pageOf(html: string, row: ListRow, url: string): BillPage {
  const $ = load(html);
  const title = clean($(".node-bill .field-name-title-field h2").first().text());
  if (!title) throw new Error(`prs-bills: no title on ${url} (the page layout changed?)`);
  const ministry = clean($(".node-bill .field-name-field-ministry .field-item").first().text()) || null;
  const events = $(".node-bill .field-collection-item-field-own-status-details").toArray().map((e) => ({
    action: clean($(e).find(".field-name-field-own-status .field-item").text()),
    house: clean($(e).find(".field-name-field-own-status-title .field-item").text()),
    date: ymdOf($(e).find(".date-display-single").text()),
  }));
  // PRS's description of the bill; the disclaimer table under it is not.
  const description = $(".node-bill .field-name-body .field-item p").toArray()
    .filter((p) => !$(p).closest("table").length).map((p) => clean($(p).text())).filter(Boolean).join("\n");
  const original = $(".node-bill .relevant_links_s").filter((_, s) => /original text/i.test($(s).find("h4").text())).find("a").first().attr("href");
  return { slug: row.slug, title, label: row.label, ministry, events, description, billTextUrl: original ? new URL(original, url).toString() : null };
}

/** The status a bill page shows (D-4): a final PRS label, else what the dated steps say. */
export function statusOf(p: BillPage): BillStatus {
  if (LABEL_FINAL[p.label]) return LABEL_FINAL[p.label];
  const passed = new Set(p.events.filter((e) => /^passed/i.test(e.action)).map((e) => e.house));
  const ls = passed.has("Lok Sabha"), rs = passed.has("Rajya Sabha");
  if (ls && rs) return "passed";
  if (ls || rs) return ls ? "passed-ls" : "passed-rs";
  return p.label === "In Committee" || p.events.some((e) => /refer/i.test(e.action)) ? "committee" : "introduced";
}

/** Bill.type from the title only (D-9): a Money Bill certificate is not read, so anything else is "bill". */
export function typeOf(title: string): (typeof BILL_TYPES)[number] {
  if (/\bConstitution\b.*\bAmendment\b/i.test(title)) return "constitutional";
  if (/\bAppropriation\b/i.test(title)) return "money";
  if (/^(The )?Finance (\(No\. ?\d+\) )?Bill\b/i.test(title)) return "finance";
  return "bill";
}

/** Stored bills of this feed: slug → { id, status }. A PRS id whose Bill is gone counts as not stored. */
async function stored(slugs?: string[]) {
  const ext = await prisma.externalId.findMany({
    where: { entityType: "bill", system: SYSTEM, ...(slugs ? { value: { in: slugs } } : {}) }, select: { value: true, entityId: true },
  });
  const bills = ext.length ? await prisma.bill.findMany({ where: { id: { in: ext.map((e) => e.entityId) } }, select: { id: true, status: true } }) : [];
  const status = new Map(bills.map((b) => [b.id, b.status]));
  return new Map(ext.filter((e) => status.has(e.entityId)).map((e) => [e.value, { id: e.entityId, status: status.get(e.entityId)! }]));
}

/** Slugs with a proposal still waiting (PENDING or NEEDS_REVIEW): their pages are not read until it is decided. */
async function openSlugs(slugs: string[]): Promise<Set<string>> {
  if (!slugs.length) return new Set();
  const open = await prisma.changeProposal.findMany({
    where: { source: ID, matchKey: { in: slugs.map((s) => `${SYSTEM}:${s}`) }, status: { in: ["PENDING", "NEEDS_REVIEW"] } }, select: { matchKey: true },
  });
  return new Set(open.map((o) => o.matchKey.slice(SYSTEM.length + 1)));
}

/** A bill page is read for a new bill, a status that can still move, or a settled one the listing now labels otherwise. */
export function needsPage(r: ListRow, storedStatus: string | undefined): boolean {
  if (storedStatus === undefined) return true;
  if (storedStatus !== "passed" && !FINAL.has(storedStatus)) return true;
  const label = LABEL_FINAL[r.label];
  return label !== storedStatus && !(storedStatus === "enacted" && label === "passed");
}

/**
 * The pages to read this run (review patch 2): never-read slugs first, then the rest in a daily rotation, so a listing
 * longer than MAX_PAGES is read in full over a few days. A snapshot's fetchedAt only moves when the page changes, so
 * "oldest snapshot first" would read the same unchanged pages every day.
 */
export function pickPages<T extends { slug: string }>(due: T[], read: Set<string>, now = new Date()): T[] {
  const fresh = due.filter((r) => !read.has(r.slug)), rest = due.filter((r) => read.has(r.slug));
  const left = Math.max(0, MAX_PAGES - fresh.length);
  if (!rest.length || !left) return fresh.slice(0, MAX_PAGES);
  const start = (Math.floor(now.getTime() / 86_400_000) * left) % rest.length;
  return [...fresh, ...[...rest.slice(start), ...rest.slice(0, start)].slice(0, left)];
}

/** Title for duplicate checks: case, punctuation and a leading "The" ignored; the year is kept. */
export const billKey = (title: string) => clean(title).toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();

/** What a bill document is: the reduced page plus what we store for it, so a decision (approve, reject) re-reads the page. */
interface BillDoc extends BillPage { stored: string | null }

const REFUSED = new Set([401, 403, 451]); // the worker's fetch-refused path alerts once and stops retries

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const status = z.enum(BILL_STATUSES);
const facts = { title: z.string(), status, ministry: z.string().nullable(), fullTextUrl: z.string().url().nullable() };

export const prsBills: SourceAdapter = {
  id: ID,
  scraperSource: "PRS_INDIA",
  cadence: "15 5 * * *", // daily 05:15
  schema: z.union([
    // `summary` is not in `after`: the runner writes it (Story 5.7).
    proposalSchema("bill", "create", z.object({ ...facts, type: z.enum(BILL_TYPES), introducedIn: z.enum(HOUSES), introducedOn: ymd.nullable() }).strict(), false, true),
    proposalSchema("bill", "update", z.object(facts).strict()),
  ]),
  expectsItems: true,
  // Status changes come in bursts (the last day of a session) and are few while few bills are stored; the forward-only
  // rule and the applier's order check stop regressions, so the guard allows one update per stored bill.
  maxUpdateRatio: 1,

  async fetch(): Promise<RawDoc[]> {
    const listed = listingOf((await httpGet(LISTING, "text/html")).body);
    const rows = listed.filter(inScope);
    if (!rows.length) throw new Error(`prs-bills: no Parliament bill from ${FROM_YEAR} on the listing (the page layout changed?)`);
    const known = await stored();
    const onList = new Set(listed.map((r) => r.slug));
    const missing = Array.from(known.keys()).filter((s) => !onList.has(s)).length;
    if (missing) log.warn("stored bills missing from the PRS listing", { missing });
    const open = await openSlugs(rows.map((r) => r.slug));
    const due = rows.filter((r) => !open.has(r.slug) && needsPage(r, known.get(r.slug)?.status));
    const snaps = due.length ? await prisma.sourceSnapshot.findMany({ where: { source: ID, key: { in: due.map((r) => `bill:${r.slug}`) } }, select: { key: true } }) : [];
    const read = new Set(snaps.map((s) => s.key.slice("bill:".length)));
    const pick = pickPages(due, read);
    if (due.length > pick.length) log.info("more bill pages due than one run reads", { due: due.length, read: pick.length });
    const docs: RawDoc[] = [];
    let failed = 0;
    for (const r of pick) {
      const url = billUrl(r.slug);
      try {
        const page = pageOf((await httpGet(url, "text/html")).body, r, url);
        const doc: BillDoc = { ...page, stored: known.get(r.slug)?.status ?? null };
        docs.push({ key: `bill:${r.slug}`, url, body: JSON.stringify(doc), contentType: "application/json" });
      } catch (e) {
        const code = (e as { httpStatus?: number }).httpStatus;
        if (e instanceof RobotsDisallowedError || REFUSED.has(code as number)) throw e;
        // Slowed down: stop asking and use what was read; the rest wait for the next run.
        if (code === 429 || code === 503) {
          if (!docs.length) throw e;
          log.warn("PRS asked us to slow down; stopping this run's page reads", { read: docs.length, status: code });
          break;
        }
        failed++;
        log.warn("bill page skipped", { key: r.slug, error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (failed && !docs.length) throw new Error(`prs-bills: none of ${failed} bill pages could be read`);
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const p = JSON.parse(doc.body) as BillDoc;
    const matchKey = `${SYSTEM}:${p.slug}`, sourceUrl = billUrl(p.slug);
    const now = { title: p.title, status: statusOf(p), ministry: p.ministry, fullTextUrl: p.billTextUrl };
    const known = (await stored([p.slug])).get(p.slug);
    if (known) return [{ entityType: "bill", op: "update", matchKey, entityId: known.id, after: now, sourceUrl }];
    // A Bill stored before this feed (seeded or hand-made) with the same title: propose attaching it (review, possible_duplicate).
    const key = billKey(p.title);
    const same = (await prisma.bill.findMany({ select: { id: true, title: true }, take: 5000 })).filter((b) => billKey(b.title) === key);
    if (same.length === 1) {
      const mapped = await prisma.externalId.findFirst({ where: { entityType: "bill", system: SYSTEM, entityId: same[0].id }, select: { value: true } });
      if (!mapped) return [{ entityType: "bill", op: "update", matchKey, entityId: same[0].id, after: now, sourceUrl }];
    }
    const intro = p.events.find((e) => /^introduced/i.test(e.action) && (HOUSES as readonly string[]).includes(e.house));
    if (!intro) { log.warn("bill without an Introduced step skipped", { key: p.slug }); return []; }
    return [{
      entityType: "bill", op: "create", matchKey, sourceUrl,
      after: { ...now, type: typeOf(p.title), introducedIn: intro.house, introducedOn: intro.date },
      // The model reads PRS's description (D-8); without one, the title alone: a new bill is always reviewed (review patch 5).
      ai: [{ kind: "bill" as const, field: "summary" as const, text: p.description ? `${p.title}\n\n${p.description}` : p.title }],
    }];
  },

  countItems: () => 1, // one bill per document; a page without a title already failed in fetch()

  async recordCounts() {
    const n = await prisma.externalId.count({ where: { entityType: "bill", system: SYSTEM } });
    return { active: n, total: n };
  },
};
