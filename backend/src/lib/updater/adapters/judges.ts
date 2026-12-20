import { prisma } from "@/lib/db";
import * as cheerio from "cheerio";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { cleanName } from "./state-rosters";
import { matchKey } from "./union-ministers";
import HC_DELHI from "./judges/hc-delhi.json";
import HC_MEGHALAYA from "./judges/hc-meghalaya.json";
import HC_TELANGANA from "./judges/hc-telangana.json";
import HC_BOMBAY from "./judges/hc-bombay.json";
import HC_CALCUTTA from "./judges/hc-calcutta.json";
import HC_CHHATTISGARH from "./judges/hc-chhattisgarh.json";
import HC_GAUHATI from "./judges/hc-gauhati.json";
import HC_GUJARAT from "./judges/hc-gujarat.json";
import HC_HIMACHAL from "./judges/hc-himachal-pradesh.json";
import HC_JHARKHAND from "./judges/hc-jharkhand.json";
import HC_KARNATAKA from "./judges/hc-karnataka.json";
import HC_KERALA from "./judges/hc-kerala.json";
import HC_MP from "./judges/hc-madhya-pradesh.json";
import HC_MADRAS from "./judges/hc-madras.json";
import HC_PATNA from "./judges/hc-patna.json";
import HC_SIKKIM from "./judges/hc-sikkim.json";

// High Court judges (Story 9.9): one adapter per court config in judges/. Every judge has a Tenure on `hc.<court>.judges`
// (multi-holder); the Chief Justice also on `hc.<court>.chief-justice`. An Acting Chief Justice is a judge only: the CJ
// Office is left as it is. Dates come from the court's own pages; a date of birth only from there, with its Source (D-3).

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "is not a calendar date")
  .refine((v) => new Date(`${v}T00:00:00Z`) <= new Date(), "is in the future");

export const configSchema = z.object({
  court: z.string().regex(/^[a-z-]+$/), courtName: z.string(), url: z.string().url(), publisher: z.string(),
  manual: z.literal(true).optional(),
  /** More list pages after `url` (a pager). */
  pages: z.array(z.string().url()).optional(),
  /** One element per judge (a comma list of selectors is fine). */
  row: z.string().optional(),
  /** The name inside a row; its text also tells the Chief Justice. */
  name: z.string().optional(),
  /** A link inside the row (or the row itself) to the judge's profile page: its text is read for the dates. */
  profile: z.string().optional(),
  /** Label/value tables instead (Meghalaya): row = the table; labels of the name, date of birth and start rows. */
  table: z.object({ name: z.string(), dob: z.string().optional(), start: z.string().optional() }).strict().optional(),
  /** How the court is named in "Judge of <court> ... <date>" (a regex source), for the start date in prose. */
  courtRe: z.string().optional(),
  expect: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
}).strict().superRefine((c, ctx) => {
  if (c.manual && (c.row || c.table)) ctx.addIssue({ code: "custom", message: "a manual court has no selectors" });
  if (!c.manual && !(c.row && (c.name || c.table))) ctx.addIssue({ code: "custom", message: "a scraped court needs row and name (or table)" });
});
export type CourtConfig = z.infer<typeof configSchema>;

export interface JudgeRow { name: string; cj: boolean; dob?: string; start?: string }
export interface Bench { court: string; rows: JudgeRow[]; stored?: string[] }

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ORD = "(?:st|nd|rd|th)?";
/** "17/04/1965", "01.01.2026", "24-03-2022", "07th August 1969", "26th of August 2019", "April 30, 1967", "August 18th 1967". */
export const DATE = `(?:\\d{1,2}${ORD}(?:\\s+of)?[\\s./-]+(?:${MONTH}|\\d{1,2})[\\s.,/-]+\\d{4}|${MONTH}\\s+\\d{1,2}${ORD},?\\s+\\d{4})`;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A date in one of the forms above as YYYY-MM-DD; null when it is none or not a calendar day. */
export function parseDay(s: string): string | null {
  const t = s.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/\bof\b/g, " ");
  let d: number, m: number, y: number;
  const num = /^\s*(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4})\s*$/.exec(t);
  const dm = /^\s*(\d{1,2})[\s./-]+([a-z]+)[\s.,/-]+(\d{4})\s*$/.exec(t);
  const md = /^\s*([a-z]+)\s+(\d{1,2}),?\s+(\d{4})\s*$/.exec(t);
  if (num) [d, m, y] = [Number(num[1]), Number(num[2]), Number(num[3])];
  else if (dm) [d, m, y] = [Number(dm[1]), MONTHS.indexOf(dm[2].slice(0, 3)) + 1, Number(dm[3])];
  else if (md) [d, m, y] = [Number(md[2]), MONTHS.indexOf(md[1].slice(0, 3)) + 1, Number(md[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** "HONOURABLE SRI JUSTICE<br/>NATCHARAJU ...", "Hon’ble Mrs Justice Revati Mohite Dere, Chief Justice" -> the name. */
export function judgeName(raw: string): string {
  let s = flat(raw).replace(/,\s*(acting\s+)?chief justice\s*$/i, "");
  const TITLE = /^(hon(ou)?rable|hon['\u2019]?ble|the|acting|chief|justice|sri|shri|smt|mr|mrs|ms|dr|kumari)\b\.?\s*/i;
  while (TITLE.test(s)) s = s.replace(TITLE, "");
  return cleanName(s).name;
}
/** The Chief Justice, not an Acting one ("ACTING CHIEF JUSTICE NITIN WASUDEO SAMBRE" is a judge). */
const isCj = (raw: string) => /\bchief justice\b/i.test(raw) && !/\bacting\b/i.test(raw);

/** The date of birth and the start at this court in a profile's prose. Start: the earliest "Judge ... <court> ... <date>". */
export function proseDates(c: CourtConfig, text: string): { dob?: string; start?: string } {
  const t = flat(text);
  const born = new RegExp(`\\bborn\\b[^.]{0,40}?\\bon\\s+(?:the\\s+)?(${DATE})`, "i").exec(t);
  const starts = c.courtRe
    ? Array.from(t.matchAll(new RegExp(`\\bJudge\\b[^.]{0,60}?(?:${c.courtRe}).{0,120}?(${DATE})`, "gi"))).flatMap((m) => parseDay(m[1]) ?? [])
    : [];
  const dob = born ? parseDay(born[1]) ?? undefined : undefined;
  return { ...(dob ? { dob } : {}), ...(starts.length ? { start: starts.sort()[0] } : {}) };
}

/** The bench from the court's list (and the profiles `profileOf` returns). Throws on a page that no longer reads. */
export async function readBench(c: CourtConfig, pages: string[], profileOf: (href: string) => Promise<string>): Promise<Bench> {
  const rows: JudgeRow[] = [];
  for (const html of pages) {
    const $ = cheerio.load(html);
    for (const el of $(c.row!).toArray()) {
      const r = $(el);
      if (c.table) {
        const cell = (label: string) => flat(r.find("tr").toArray().map((tr) => $(tr).find("td")).find((tds) => flat(tds.first().text()).toLowerCase() === label.toLowerCase())?.eq(1).text() ?? "");
        const raw = cell(c.table.name);
        const name = judgeName(raw);
        if (!name) continue;
        const dob = c.table.dob ? parseDay(cell(c.table.dob)) : null, start = c.table.start ? parseDay(cell(c.table.start)) : null;
        rows.push({ name, cj: isCj(raw), ...(dob ? { dob } : {}), ...(start ? { start } : {}) });
        continue;
      }
      const raw = r.find(c.name!).first().html()?.replace(/<br\s*\/?>/gi, " ") ?? "";
      const name = judgeName(cheerio.load(raw).text());
      if (!name) continue;
      const href = c.profile ? (r.is("a") ? r.attr("href") : r.find(c.profile).first().attr("href")) : undefined;
      const text = href ? await profileOf(href) : r.text();
      rows.push({ name, cj: isCj(cheerio.load(raw).text()), ...proseDates(c, cheerio.load(text).text()) });
    }
  }
  return checkBench(c, rows);
}

function checkBench(c: CourtConfig, rows: JudgeRow[]): Bench {
  const [min, max] = c.expect;
  if (rows.length < min || rows.length > max) throw new Error(`judges-${c.court}: ${rows.length} judges, expected ${min}-${max}`);
  if (rows.filter((r) => r.cj).length > 1) throw new Error(`judges-${c.court}: more than one Chief Justice`);
  const keys = rows.map((r) => matchKey(r.name));
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) throw new Error(`judges-${c.court}: two judges share the name key ${dup}`);
  return { court: c.court, rows };
}

const importSchema = z.object({
  court: z.string(),
  judges: z.array(z.object({ name: z.string().min(1).max(200), cj: z.boolean().optional(), appointedOn: DAY.optional(), dateOfBirth: DAY.optional() }).strict()).min(1),
}).strict();

/** A typed bench (manual courts): `{ court, judges: [{ name, cj?, appointedOn?, dateOfBirth? }] }`. */
export function parseBenchJson(c: CourtConfig, body: string): Bench {
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { throw new Error(`judges-${c.court}: not JSON`); }
  const r = importSchema.safeParse(raw);
  if (!r.success) { const i = r.error.issues[0]; throw new Error(`judges-${c.court}: ${i.path.join(".")}: ${i.message}`); }
  if (r.data.court !== c.court) throw new Error(`judges-${c.court}: a bench of another court (${r.data.court})`);
  return checkBench(c, r.data.judges.map((j) => ({ name: judgeName(j.name), cj: !!j.cj, ...(j.dateOfBirth ? { dob: j.dateOfBirth } : {}), ...(j.appointedOn ? { start: j.appointedOn } : {}) })));
}

export const systemOf = (court: string) => `hc-${court}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side for one court, read only. */
async function stored(c: CourtConfig, id: string) {
  const keys = { judges: `hc.${c.court}.judges`, cj: `hc.${c.court}.chief-justice` };
  const positions = await prisma.position.findMany({ where: { catalogueKey: { in: Object.values(keys) } }, select: { id: true, catalogueKey: true } });
  const pos = { judges: positions.find((p) => p.catalogueKey === keys.judges)?.id, cj: positions.find((p) => p.catalogueKey === keys.cj)?.id };
  if (!pos.judges || !pos.cj) throw new ImportInvalid(`${id}: Office ${keys.judges} or ${keys.cj} missing: run prisma/seed-offices.ts first`);
  const [mapped, open, waiting, rejected, source] = await Promise.all([
    prisma.externalId.findMany({ where: { system: systemOf(c.court), entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({ where: { positionId: { in: [pos.judges, pos.cj] }, endDate: null }, select: { id: true, personId: true, positionId: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "NEEDS_REVIEW", entityType: "tenure", op: { in: ["create", "close"] } }, select: { matchKey: true, op: true, after: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "REJECTED", entityType: "person" }, select: { matchKey: true } }),
    prisma.source.findUnique({ where: { name: id }, select: { id: true } }),
  ]);
  const own = source ? await prisma.tenure.count({ where: { sourceId: source.id } }) : 0;
  const people = Array.from(new Set([...open.map((t) => t.personId), ...mapped.map((m) => m.entityId)]));
  const [persons, aliases] = people.length
    ? await Promise.all([
      prisma.person.findMany({ where: { id: { in: people } }, select: { id: true, name: true, dateOfBirth: true } }),
      prisma.personAlias.findMany({ where: { personId: { in: people } }, select: { personId: true, name: true } }),
    ])
    : [[], []];
  const holders = new Map<string, Set<string>>();
  for (const t of open.filter((t) => t.positionId === pos.judges)) {
    for (const n of [persons.find((p) => p.id === t.personId)?.name ?? "", ...aliases.filter((a) => a.personId === t.personId).map((a) => a.name)]) {
      const k = matchKey(n);
      if (k) holders.set(k, (holders.get(k) ?? new Set()).add(t.personId));
    }
  }
  const day = (v: unknown) => (typeof v === "string" ? v : undefined);
  return {
    pos: pos as { judges: string; cj: string },
    mapped: new Map(mapped.map((m) => [m.value, m.entityId])),
    open: open.map((t) => ({ ...t, name: persons.find((p) => p.id === t.personId)?.name ?? "" })),
    holders,
    dobOf: new Map(persons.map((p) => [p.id, p.dateOfBirth ? ymd(p.dateOfBirth) : null])),
    rejected: new Set(rejected.map((r) => r.matchKey)),
    first: own === 0,
    waiting: new Map(waiting.flatMap((w) => { const d = day((w.after as Record<string, unknown>)[w.op === "create" ? "startDate" : "endDate"]); return d ? [[w.matchKey, d] as const] : []; })),
  };
}

const ref = z.object({ system: z.string().regex(/^hc-[a-z-]+$/), value: z.string() }).strict();
const schema = z.union([
  proposalSchema("person", "create", z.object({ name: z.string(), dateOfBirth: z.string().optional() }).strict(), true),
  proposalSchema("person", "update", z.object({ dateOfBirth: z.string().optional() }).strict(), true),
  proposalSchema("tenure", "create", z.object({
    label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), mechanism: z.literal("appointed"),
    startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
  }).strict()),
  proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
]);

export function judgesAdapter(raw: unknown): SourceAdapter {
  const c = configSchema.parse(raw);
  const id = `judges-${c.court}`;
  const group = `${c.courtName} judges`;

  async function withStored(bench: Bench): Promise<string> {
    const db = await stored(c, id);
    bench.stored = [...Array.from(db.mapped, ([v, p]) => `map:${v}:${p}:${db.dobOf.get(p) ?? ""}`), ...db.open.map((t) => `tenure:${t.id}`),
      ...Array.from(db.rejected, (k) => `rejected:${k}`)].sort();
    return JSON.stringify(bench);
  }

  async function parse(doc: RawDoc): Promise<Proposal[]> {
    const bench = JSON.parse(doc.body) as Bench;
    if (bench.court !== c.court) throw new ImportInvalid(`${id}: a bench of another court`);
    const db = await stored(c, id);
    const src = c.manual && doc.url ? doc.url : c.url;
    const today = ymd(new Date());
    const out = { persons: [] as Proposal[], closes: [] as Proposal[], creates: [] as Proposal[] };

    type Want = { r: JudgeRow; key: string; personId: string | null };
    const mk = (what: string, w: Want) => `${id}:${what}:${w.key}`;
    const resolve = (r: JudgeRow) => {
      const k = matchKey(r.name);
      const byId = db.mapped.get(k);
      if (byId) return byId;
      const hits = db.holders.get(k);
      return hits && hits.size === 1 ? Array.from(hits)[0] : null;
    };
    const wants: Want[] = bench.rows.map((r) => ({ r, key: matchKey(r.name), personId: resolve(r) }))
      .filter((w) => w.personId || !db.rejected.has(mk("person", w)));
    const twice = wants.find((w) => w.personId && wants.some((x) => x !== w && x.personId === w.personId));
    if (twice) throw new ImportInvalid(`${id}: two judges resolve to one person (${twice.r.name}): fix the mapping first`);
    const unresolved = wants.some((w) => !w.personId);
    const resolved = new Set(wants.flatMap((w) => (w.personId ? [w.personId] : [])));
    const whoOf = (w: Want) => (w.personId ? { personId: w.personId } : { personRef: { system: systemOf(c.court), value: w.key } });

    for (const w of wants) {
      const hint: PersonHint = { system: systemOf(c.court), value: w.key, name: w.r.name, ...(w.r.dob ? { dateOfBirth: w.r.dob } : {}) };
      if (!w.personId) {
        out.persons.push({ entityType: "person", op: "create", matchKey: mk("person", w), sourceUrl: src, person: hint, group,
          after: { name: w.r.name, ...(w.r.dob ? { dateOfBirth: w.r.dob } : {}) } });
        continue;
      }
      // A date of birth from the court's page fills an empty one; a different stored one is left alone (D-3).
      const dob = w.r.dob && !db.dobOf.get(w.personId) ? { dateOfBirth: w.r.dob } : {};
      if (!db.mapped.has(w.key) || Object.keys(dob).length) {
        out.persons.push({ entityType: "person", op: "update", matchKey: mk("person", w), entityId: w.personId, sourceUrl: src, person: hint, group, after: dob });
      }
    }

    // Closes wait while a listed judge is unresolved: they may hold an open row under another spelling.
    const endOf = (matchKey: string) => db.waiting.get(matchKey) ?? today;
    for (const t of db.open.filter((t) => t.positionId === db.pos.judges)) {
      if (resolved.has(t.personId) || unresolved) continue;
      const matchKey = `${id}:end:${t.id}`;
      out.closes.push({ entityType: "tenure", op: "close", matchKey, entityId: t.id, sourceUrl: src, group, after: { label: `${t.name}: no longer listed`, endDate: endOf(matchKey) } });
    }
    const start = (w: Want, matchKey: string) => w.r.start ?? db.waiting.get(matchKey) ?? today;
    for (const w of wants) {
      if (w.personId && db.open.some((t) => t.positionId === db.pos.judges && t.personId === w.personId)) continue;
      const matchKey = mk("tenure", w);
      out.creates.push({ entityType: "tenure", op: "create", matchKey, sourceUrl: src, group, after: {
        label: `${w.r.name}, Judge, ${c.courtName}`, ...whoOf(w), positionId: db.pos.judges, mechanism: "appointed",
        startDate: start(w, matchKey), startDateApproximate: !w.r.start, endDate: null } });
    }

    // The Chief Justice Office: only from a Chief Justice row (an Acting one leaves it as it is).
    const cj = wants.find((w) => w.r.cj);
    const cjOpen = db.open.filter((t) => t.positionId === db.pos.cj);
    if (cj && !(cj.personId && cjOpen.some((t) => t.personId === cj.personId))) {
      const matchKey = mk("cj", cj);
      const since = start(cj, matchKey);
      if (cj.personId) for (const t of cjOpen) out.closes.push({ entityType: "tenure", op: "close", matchKey: `${id}:cj-end:${t.id}`, entityId: t.id, sourceUrl: src, group,
        after: { label: `${t.name}: Chief Justice until ${cj.r.name}`, endDate: since } });
      out.creates.push({ entityType: "tenure", op: "create", matchKey, sourceUrl: src, group, after: {
        label: `${cj.r.name}, Chief Justice, ${c.courtName}`, ...whoOf(cj), positionId: db.pos.cj, mechanism: "appointed",
        startDate: since, startDateApproximate: !cj.r.start, endDate: null } });
    }
    return [...out.persons, ...out.closes, ...out.creates];
  }

  return {
    id,
    scraperSource: "HIGH_COURTS",
    cadence: "45 5 * * 3", // weekly (D34), Wednesday
    reviewNewIds: true,
    schema,
    expectsItems: true,
    importTypes: c.manual ? ["json"] : ["html"],
    ...(c.manual ? { importOnly: true } : {}),
    async importBody(body: string) {
      let bench: Bench;
      try {
        // A saved list page of a scraped court: its prose dates come from the page itself (profiles are not followed).
        bench = c.manual ? parseBenchJson(c, body) : await readBench({ ...c, profile: undefined }, [body], async () => "");
      } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not the ${c.courtName} bench`); }
      return withStored(bench);
    },
    async fetch(): Promise<RawDoc[]> {
      if (c.manual) throw new Error(`${id}: manual court, load it by import (/admin/imports)`);
      const pages = [];
      for (const u of [c.url, ...(c.pages ?? [])]) pages.push((await httpGet(u, "text/html")).body);
      const bench = await readBench(c, pages, async (href) => (await httpGet(new URL(href, c.url).toString(), "text/html")).body);
      return [{ key: "bench", url: c.url, body: await withStored(bench), contentType: "application/json" }];
    },
    parse,
    countItems: (doc) => (JSON.parse(doc.body) as Bench).rows.length,
    async recordCounts() {
      const db = await stored(c, id);
      return { active: db.open.length, total: db.open.length };
    },
  };
}

// Pilots (9.9 T1), then the manual courts (T3: no answer from the VM, or robots.txt refuses), each list alphabetical.
export const COURT_CONFIGS = [HC_DELHI, HC_MEGHALAYA, HC_TELANGANA,
  HC_BOMBAY, HC_CALCUTTA, HC_CHHATTISGARH, HC_GAUHATI, HC_GUJARAT, HC_HIMACHAL, HC_JHARKHAND, HC_KARNATAKA, HC_KERALA, HC_MP, HC_MADRAS, HC_PATNA, HC_SIKKIM];
export const judges: SourceAdapter[] = COURT_CONFIGS.map(judgesAdapter);
