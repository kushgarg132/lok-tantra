import { prisma } from "@/lib/db";
import * as cheerio from "cheerio";
import { z } from "zod";
import { proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { cleanName } from "./state-rosters";
import { matchKey } from "./union-ministers";

// Heads of bodies from their own sites (Story 9.7): one doc per body, one holder per Office. Bodies whose sites refuse the
// VM (UPSC, Finance Commission, NHRC, CVC, RBI, ECI) come from wikidata-offices and hand entries instead (story file, D-4/D-6).

/** One id system per body (review 2026-12-20): a namesake on another body is not this person, and one person may head two. */
export const systemOf = (b: Pick<Body, "key">) => `union-body-${b.key}`;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** A single-holder Office and the page its holder comes from. */
export interface Office { key: string; catalogueKey: string; title: string; url: string; /** Default: appointed. */ mechanism?: "elected" }
export interface Body extends Office {
  /** The element holding one person; `titleOf` inside it must read `title` for exactly one of them. */
  block: string; nameOf: string; titleOf: string; titleIs: RegExp;
  /** The start date in the block's text: day, month name, year. */
  since?: RegExp;
}

export const BODIES: readonly Body[] = [
  { key: "cag", catalogueKey: "union.cag", title: "Comptroller and Auditor General of India", url: "https://cag.gov.in/en/page-cag-of-india",
    block: ".holderIndiaContent", nameOf: "h2", titleOf: "p strong", titleIs: /^Comptroller and Auditor General of India$/i,
    since: /sworn in as the Comptroller and Auditor General of India on (\d{1,2})(?:st|nd|rd|th)? (\w+),? (\d{4})/i },
  { key: "cabinet-secretary", catalogueKey: "union.cabinet-secretary", title: "Cabinet Secretary", url: "https://cabsec.gov.in/about-us/cabinet-secretary",
    block: ".profile-content", nameOf: "h2", titleOf: "h3", titleIs: /^Cabinet Secretary$/i,
    since: /Cabinet Secretary of India since (\d{1,2})(?:st|nd|rd|th)? (\w+),? (\d{4})/i },
  // The page gives no date: the first load starts on the run date, approximate (correct it by hand entry).
  { key: "cic", catalogueKey: "union.chief-information-commissioner", title: "Chief Information Commissioner", url: "https://cic.gov.in/cic-profile",
    block: ".view-cic-profile li", nameOf: ".views-field-title", titleOf: ".views-field-field-profile-designation", titleIs: /^Chief Information Commissioner$/i },
];

export interface Holder { body: string; name: string; startDate?: string; stored?: string[] }

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The one holder on the page. A changed page throws (never an empty Office): no block with the title, two, or no name. */
export function parseHolder(b: Body, html: string, clean = (raw: string) => cleanName(raw).name): Holder {
  const $ = cheerio.load(html);
  const hits = $(b.block).toArray().filter((el) => b.titleIs.test(flat($(el).find(b.titleOf).first().text())));
  if (hits.length !== 1) throw new Error(`union-bodies: ${hits.length} blocks titled ${b.title} on ${b.url}`);
  const el = $(hits[0]);
  const name = clean($(el).find(b.nameOf).first().text());
  if (!name) throw new Error(`union-bodies: no name for the ${b.title} on ${b.url}`);
  const m = b.since?.exec(flat(el.text()));
  let startDate: string | undefined;
  if (m) {
    const w = m[2].toLowerCase(); // "Nov", "Sept" and "November" alike
    const month = w.length >= 3 ? MONTHS.findIndex((x) => x.startsWith(w)) : -1;
    const d = new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
    if (month < 0 || d.getUTCDate() !== Number(m[1])) throw new Error(`union-bodies: "${m[0]}" is not a date`);
    startDate = ymd(d);
  }
  return { body: b.key, name, ...(startDate ? { startDate } : {}) };
}

/** The stored side for one Office, read only. */
async function stored(b: Office, id: string, system: string) {
  const pos = await prisma.position.findFirst({ where: { catalogueKey: b.catalogueKey }, select: { id: true } });
  if (!pos) throw new Error(`${id}: Office ${b.catalogueKey} missing: run prisma/seed-offices.ts first`);
  const [mapped, open, closed, waiting] = await Promise.all([
    prisma.externalId.findMany({ where: { system, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({ where: { positionId: pos.id, endDate: null }, select: { id: true, personId: true } }),
    prisma.tenure.findMany({ where: { positionId: pos.id, NOT: { endDate: null } }, select: { personId: true, endDate: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "NEEDS_REVIEW", entityType: "tenure", op: "create" }, select: { matchKey: true, after: true } }),
  ]);
  const people = open.map((t) => t.personId);
  const [persons, aliases] = people.length
    ? await Promise.all([
      prisma.person.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
      prisma.personAlias.findMany({ where: { personId: { in: people } }, select: { personId: true, name: true } }),
    ])
    : [[], []];
  return {
    positionId: pos.id,
    mapped: new Map(mapped.map((m) => [m.value, m.entityId])),
    open: open.map((t) => ({ ...t, name: persons.find((p) => p.id === t.personId)?.name ?? "",
      keys: [persons.find((p) => p.id === t.personId)?.name ?? "", ...aliases.filter((a) => a.personId === t.personId).map((a) => a.name)].map(matchKey) })),
    /** Latest end of each person's closed terms here: a page that lags must not reopen them (review 2026-12-20). */
    ended: new Map(closed.map((t) => [t.personId, ymd(t.endDate!)] as const).sort(([, a], [, b]) => a.localeCompare(b))),
    waiting: new Map(waiting.flatMap((w) => { const d = (w.after as { startDate?: unknown }).startDate; return typeof d === "string" ? [[w.matchKey, d] as const] : []; })),
  };
}

/** What of the stored side decides the proposals about `name`: part of the document, so that an approval makes the same page parse again (as state-rosters). */
export async function storedMarks(b: Office, name: string, id: string, system: string): Promise<string[]> {
  const db = await stored(b, id, system);
  return [...Array.from(db.mapped, ([v, p]) => `map:${v}:${p}`).filter((x) => x.startsWith(`map:${matchKey(name)}:`)), ...db.open.map((t) => `tenure:${t.id}`),
    ...Array.from(db.ended, ([p, e]) => `ended:${p}:${e}`)].sort();
}

/** The open term a page confirms by naming its holder, for checkedScope (Story 11.4). */
export async function confirmedTenure(b: Office, name: string, id: string, system: string): Promise<{ id: string; matchKey: string } | null> {
  const db = await stored(b, id, system), key = matchKey(name), personId = db.mapped.get(key);
  const t = db.open.find((x) => (personId ? x.personId === personId : x.keys.includes(key)));
  return t ? { id: t.id, matchKey: `${id}:tenure:${b.key}:${key}` } : null;
}

/** What to propose when `h` is named as the holder of `b`. Shared by every feed of single-holder Offices (state-offices, Story 9.10). */
export async function holderProposals(b: Office, h: Holder, id: string, system: string): Promise<Proposal[]> {
  const db = await stored(b, id, system);
  const key = matchKey(h.name);
  const holders = db.open.filter((t) => t.keys.includes(key));
  const personId = db.mapped.get(key) ?? (holders.length === 1 ? holders[0].personId : null);
  const group = b.title;
  const out: Proposal[] = [];
  if (!db.mapped.has(key)) {
    const hint: PersonHint = { system, value: key, name: h.name };
    out.push(personId
      ? { entityType: "person", op: "update", matchKey: `${id}:person:${b.key}:${key}`, entityId: personId, sourceUrl: b.url, person: hint, group, after: {} }
      : { entityType: "person", op: "create", matchKey: `${id}:person:${b.key}:${key}`, sourceUrl: b.url, person: hint, group, after: { name: h.name } });
  }
  const matchKeyT = `${id}:tenure:${b.key}:${key}`;
  // One date for the new term and the end of the old: the page's, else the first run that saw the name (review 2026-12-20).
  const since = h.startDate ?? db.waiting.get(matchKeyT) ?? ymd(new Date());
  const current = !!personId && db.open.some((t) => t.personId === personId);
  // Their term here was closed by another source (a hand entry, an import): a page that lags must not reopen it, nor close the successor's.
  const ended = personId ? db.ended.get(personId) : undefined;
  if (!current && ended && (!h.startDate || h.startDate <= ended)) return out;
  // Close the others only once the new holder is a known person: an unknown name may be the holder under another spelling.
  // A single-holder Office: any other open term ends when the page's holder took over, also when the holder is already stored.
  if (personId) {
    for (const t of db.open.filter((t) => t.personId !== personId)) out.push({ entityType: "tenure", op: "close", matchKey: `${id}:end:${t.id}`, entityId: t.id, sourceUrl: b.url, group,
      after: { label: `${t.name}: ${b.title} until ${h.name}`, endDate: since } });
  }
  if (current) return out; // the same holder
  out.push({ entityType: "tenure", op: "create", matchKey: matchKeyT, sourceUrl: b.url, group,
    after: { label: `${h.name}, ${b.title}`, ...(personId ? { personId } : { personRef: { system, value: key } }), positionId: db.positionId,
      mechanism: b.mechanism ?? "appointed", startDate: since, startDateApproximate: !h.startDate, endDate: null } });
  return out;
}

const ref = z.object({ system: z.string().regex(/^union-body-[a-z-]+$/), value: z.string() }).strict();
const who = { personId: z.string().optional(), personRef: ref.optional() };

export const unionBodies: SourceAdapter = {
  id: "union-bodies",
  scraperSource: "UNION_BODIES",
  cadence: "15 4 * * 1", // weekly (D34), Monday: not at union-ministers' 04:45 on cabsec.gov.in
  reviewNewIds: true, // every new person or id is seen once (creates are not held by the run guard)
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string() }).strict(), true),
    proposalSchema("person", "update", z.object({}).strict(), true),
    proposalSchema("tenure", "create", z.object({
      label: z.string(), ...who, positionId: z.string(), mechanism: z.literal("appointed"),
      startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
    }).strict()),
    proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
  ]),
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const docs: RawDoc[] = [];
    for (const b of BODIES) {
      const res = await httpGet(b.url, "text/html");
      const h = parseHolder(b, res.body);
      h.stored = await storedMarks(b, h.name, "union-bodies", systemOf(b));
      docs.push({ key: b.key, url: b.url, body: JSON.stringify(h), contentType: "application/json" });
    }
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const h = JSON.parse(doc.body) as Holder;
    const b = BODIES.find((x) => x.key === h.body);
    if (!b) return [];
    return holderProposals(b, h, "union-bodies", systemOf(b));
  },

  countItems: () => 1,

  async recordCounts() {
    const positions = await prisma.position.findMany({ where: { catalogueKey: { in: BODIES.map((b) => b.catalogueKey) } }, select: { id: true } });
    const active = await prisma.tenure.count({ where: { positionId: { in: positions.map((p) => p.id) }, endDate: null } });
    return { active, total: active };
  },
};
