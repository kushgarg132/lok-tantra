import { prisma } from "@/lib/db";
import * as cheerio from "cheerio";
import { z } from "zod";
import { ImportInvalid, aliasSchema, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { matchKey, nameKey, portfolioLine } from "./union-ministers";
import IN_ML from "./state-rosters/IN-ML.json";
import IN_SK from "./state-rosters/IN-SK.json";
import IN_TN from "./state-rosters/IN-TN.json";

// State councils of ministers (Story 9.5) from each State's official page, one adapter per config in state-rosters/. A
// minister has one Tenure on `state.<IN-xx>.minister` (multi-holder) and each portfolio is a Portfolio row on it, as the Union
// ministers (9.4). The CM's Tenure is wikidata-offices'; the CM row only adds Portfolio rows to it. The pages carry no dates.

export const SYSTEM = "state-roster";

export const configSchema = z.object({
  state: z.string().regex(/^IN-[A-Z]{2}$/),
  stateName: z.string(),
  url: z.string().url(),
  publisher: z.string(),
  /** CSS selector of one minister (a table row, a card). */
  row: z.string(),
  /** Selectors inside a row: the name, the title ("Chief Minister", "Minister for ..."), the portfolios. */
  name: z.string(),
  role: z.string(),
  portfolio: z.string(),
  /** Rows a sane page has, CM included. */
  expect: z.tuple([z.number().int().positive(), z.number().int().positive()]),
  /** The date the current council took oath: start of every Tenure and Portfolio of the first load (approximate). */
  firstLoad: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string() }).strict(),
}).strict();
export type RosterConfig = z.infer<typeof configSchema>;

export interface RosterRow { cm: boolean; name: string; alias?: string; portfolios: string[] }
/** `stored`: mapped ids and open rows here; in the document they make it parse again after a review changes them. */
export interface Roster { state: string; rows: RosterRow[]; stored?: string[] }

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const HONORIFIC = /^((Shri|Smt|Shrimati|Sushri|Kumari|Thiru|Thirumathi|Tmt|Selvi|Dr|Prof|Mr|Mrs|Ms|Hon'?ble)\.?\s*|\((Dr|Prof)\.?\)\s*)+/i;
const CM = /^(hon'?ble\s+|honourable\s+)?chief minister\b/i;

/** Portfolios split on commas and line ends outside parentheses ("Public Works (Buildings, Highways and Minor Ports), Sports"). */
export function splitPortfolios(text: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === "\n" || ch === ";") && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map(portfolioLine).filter(Boolean);
}

/** "SHRI PREM SINGH TAMANG (GOLAY)" -> name "Prem Singh Tamang", alias "Golay". */
function cleanName(raw: string): { name: string; alias?: string } {
  let s = flat(raw).replace(HONORIFIC, "");
  const nick = /\s*\(([^)]+)\)\s*$/.exec(s);
  if (nick) s = s.slice(0, nick.index);
  const title = (w: string) => (s === s.toUpperCase() ? w.toLowerCase().replace(/(^|[\s.-])[a-z]/g, (m) => m.toUpperCase()) : w);
  return { name: title(flat(s)), ...(nick ? { alias: title(flat(nick[1])) } : {}) };
}

/** The roster from a page's HTML. Throws on a page without rows, a count outside `expect`, no CM row or two rows with one key. */
export function parseRoster(c: RosterConfig, html: string): Roster {
  const $ = cheerio.load(html);
  const text = (el: cheerio.Cheerio<never>) => el.toArray().map((e) => $(e).text()).join("\n");
  const rows: RosterRow[] = [];
  for (const el of $(c.row).toArray()) {
    const r = $(el) as cheerio.Cheerio<never>;
    const rawName = flat(text(r.find(c.name).first() as cheerio.Cheerio<never>));
    if (!rawName) continue; // a header row
    const role = flat(text(r.find(c.role).first() as cheerio.Cheerio<never>));
    // A title line such as "Deputy Chief Minister" or "Minister for ..." is not a portfolio.
    const portfolios = splitPortfolios(text(r.find(c.portfolio) as cheerio.Cheerio<never>))
      .filter((p) => !/^(hon'?ble\s+)?(deputy\s+)?chief minister$|^minister$/i.test(p));
    const { name, alias } = cleanName(rawName);
    rows.push({ cm: CM.test(role) || CM.test(portfolioLine(rawName)), name, ...(alias ? { alias } : {}), portfolios });
  }
  const tag = `state-rosters ${c.state}`;
  if (rows.length < c.expect[0] || rows.length > c.expect[1]) throw new Error(`${tag}: ${rows.length} rows, expected ${c.expect[0]}-${c.expect[1]}`);
  if (rows.filter((r) => r.cm).length !== 1) throw new Error(`${tag}: ${rows.filter((r) => r.cm).length} Chief Minister rows`);
  const keys = rows.map((r) => nameKey(r.name));
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice) throw new Error(`${tag}: two rows share the name key ${twice}`); // the key is the person's id
  return { state: c.state, rows };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side for one State, read only (flat queries). */
async function stored(c: RosterConfig, id: string) {
  const keys = { minister: `state.${c.state}.minister`, cm: `state.${c.state}.chief-minister` };
  const positions = await prisma.position.findMany({ where: { catalogueKey: { in: Object.values(keys) } }, select: { id: true, catalogueKey: true } });
  const pos = { minister: positions.find((p) => p.catalogueKey === keys.minister)?.id, cm: positions.find((p) => p.catalogueKey === keys.cm)?.id };
  if (!pos.minister || !pos.cm) throw new Error(`${id}: Office ${keys.minister} or ${keys.cm} missing: run prisma/seed-offices.ts first`);
  const [source, waiting, mapped, open] = await Promise.all([
    prisma.source.findUnique({ where: { name: id }, select: { id: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "NEEDS_REVIEW", op: { in: ["create", "close"] } }, select: { matchKey: true, op: true, after: true } }),
    prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({ where: { positionId: { in: [pos.minister, pos.cm] }, endDate: null }, select: { id: true, personId: true, positionId: true } }),
  ]);
  const [mine, ownTenures] = source
    ? await Promise.all([
      prisma.portfolio.findMany({ where: { sourceId: source.id }, select: { id: true, tenureId: true, ministry: true, endDate: true } }),
      prisma.tenure.findMany({ where: { sourceId: source.id }, select: { id: true } }),
    ])
    : [[], []];
  const pfTenures = mine.length ? await prisma.tenure.findMany({ where: { id: { in: Array.from(new Set(mine.map((p) => p.tenureId))) } }, select: { id: true, personId: true, positionId: true, endDate: true } }) : [];
  const people = Array.from(new Set(open.map((t) => t.personId)));
  const [persons, aliases] = people.length
    ? await Promise.all([
      prisma.person.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
      prisma.personAlias.findMany({ where: { personId: { in: people } }, select: { personId: true, name: true } }),
    ])
    : [[], []];
  const nameOf = (personId: string) => persons.find((p) => p.id === personId)?.name ?? "";
  const holders = new Map<string, Set<string>>();
  for (const t of open.filter((t) => t.positionId === pos.minister)) {
    for (const n of [nameOf(t.personId), ...aliases.filter((a) => a.personId === t.personId).map((a) => a.name)]) {
      const k = matchKey(n);
      if (k) holders.set(k, (holders.get(k) ?? new Set()).add(t.personId));
    }
  }
  const tenureOf = new Map(pfTenures.map((t) => [t.id, t]));
  const cmTenure = open.find((t) => t.positionId === pos.cm);
  return {
    pos: pos as { minister: string; cm: string },
    mapped: new Map(mapped.filter((m) => m.value.startsWith(`${c.state}:`)).map((m) => [m.value.slice(c.state.length + 1), m.entityId])),
    open: open.filter((t) => t.positionId === pos.minister).map((t) => ({ ...t, name: nameOf(t.personId) })),
    cm: cmTenure ? { personId: cmTenure.personId, name: nameOf(cmTenure.personId) } : null,
    holders,
    portfolios: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t && !t.endDate ? [{ ...p, personId: t.personId, positionId: t.positionId }] : []; }),
    /** Open rows on a Tenure that has ended (the CM's, closed by wikidata-offices): they end with it. */
    orphans: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t?.endDate ? [{ ...p, tenureEnd: ymd(t.endDate) }] : []; }),
    first: ownTenures.length === 0 && mine.length === 0,
    waiting: new Map(waiting.filter((w) => w.op === "create").map((w) => [w.matchKey, String((w.after as { startDate?: unknown }).startDate)] as const)),
    waitingEnd: new Map(waiting.filter((w) => w.op === "close").map((w) => [w.matchKey, String((w.after as { endDate?: unknown }).endDate)] as const)),
  };
}

const ref = z.object({ system: z.literal(SYSTEM), value: z.string() }).strict();
const who = { personId: z.string().optional(), personRef: ref.optional() };
const schema = z.union([
  proposalSchema("person", "create", z.object({ name: z.string(), aliases: z.array(aliasSchema).optional() }).strict(), true),
  proposalSchema("person", "update", z.object({}).strict(), true),
  proposalSchema("tenure", "create", z.object({
    label: z.string(), ...who, positionId: z.string(), mechanism: z.literal("appointed"), startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
  }).strict()),
  proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
  proposalSchema("portfolio", "create", z.object({ label: z.string(), ...who, positionId: z.string(), ministry: z.string(), startDate: z.string(), startDateApproximate: z.boolean() }).strict()),
  proposalSchema("portfolio", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
]);

/** One adapter per State config (D-1): the run guard, snapshots and review then work per State. */
export function rosterAdapter(raw: unknown): SourceAdapter {
  const c = configSchema.parse(raw);
  const id = `state-rosters-${c.state.toLowerCase()}`;
  const group = `${c.stateName} Council of Ministers`;

  async function parse(doc: RawDoc): Promise<Proposal[]> {
    const roster = JSON.parse(doc.body) as Roster;
    if (roster.state !== c.state) throw new Error(`${id}: a roster of ${roster.state}`);
    const db = await stored(c, id);
    const today = ymd(new Date());
    const start = db.first ? c.firstLoad.date : today;
    const approx = true; // no page gives a date: the oath date of the first load, the run date after it
    const out = { persons: [] as Proposal[], pfCloses: [] as Proposal[], tenureCloses: [] as Proposal[], tenureCreates: [] as Proposal[], pfCreates: [] as Proposal[] };

    // The CM's portfolios go on the stored CM Tenure; a different name on the page means one of the two sources is behind.
    const cmRow = roster.rows.find((r) => r.cm)!;
    const surname = (n: string) => matchKey(n.split(/\s+/).at(-1) ?? "");
    if (db.cm && surname(db.cm.name) !== surname(cmRow.name) && (!cmRow.alias || surname(db.cm.name) !== surname(cmRow.alias))) {
      throw new Error(`${id}: the page's Chief Minister is ${cmRow.name}, the stored one ${db.cm.name}: update the CM first`);
    }

    const resolve = (r: RosterRow): string | null => {
      const byId = db.mapped.get(nameKey(r.name));
      if (byId) return byId;
      const hits = new Set([r.name, r.alias].filter((x): x is string => !!x).map(matchKey).flatMap((k) => Array.from(db.holders.get(k) ?? [])));
      return hits.size === 1 ? Array.from(hits)[0] : null;
    };
    type Want = { r: RosterRow; key: string; personId: string | null };
    const wants: Want[] = roster.rows.filter((r) => !r.cm).map((r) => ({ r, key: nameKey(r.name), personId: resolve(r) }));
    const shared = new Set(wants.filter((w) => w.personId && wants.some((x) => x !== w && x.personId === w.personId)).map((w) => w.personId));
    for (const w of wants) if (w.personId && shared.has(w.personId)) w.personId = null;
    const unresolved = wants.some((w) => !w.personId);
    const resolvedPeople = new Set(wants.flatMap((w) => (w.personId ? [w.personId] : [])));
    // While a listed minister is not resolved, they may hold an open row under another spelling: nobody else is closed.
    const keep = (personId: string) => unresolved && !resolvedPeople.has(personId);
    const whoOf = (w: Want) => (w.personId ? { personId: w.personId } : { personRef: { system: SYSTEM, value: `${c.state}:${w.key}` } });
    const mk = (what: string, w: Want) => `${id}:${what}:${w.key}`; // keyed by the page's name: stable before and after a pick

    for (const w of wants) {
      if (db.mapped.has(w.key)) continue;
      const hint: PersonHint = { system: SYSTEM, value: `${c.state}:${w.key}`, name: w.r.name };
      // A holder found by name saves the id; anyone else is a new person (most State ministers are MLAs, not stored yet: D-4).
      // reviewNewIds sends both to review, so a human sees every new id once.
      out.persons.push(w.personId
        ? { entityType: "person", op: "update", matchKey: mk("person", w), entityId: w.personId, sourceUrl: c.url, person: hint, group, after: {} }
        : { entityType: "person", op: "create", matchKey: mk("person", w), sourceUrl: c.url, person: hint, group,
          after: { name: w.r.name, ...(w.r.alias ? { aliases: [{ name: w.r.alias, lang: "en", script: "Latn" }] } : {}) } });
    }

    const wanted = new Set(wants.flatMap((w) => (w.personId ? [w.personId] : [])));
    for (const t of db.open) {
      if (wanted.has(t.personId) || keep(t.personId)) continue;
      const matchKey = `${id}:end:${t.id}`;
      out.tenureCloses.push({ entityType: "tenure", op: "close", matchKey, entityId: t.id, sourceUrl: c.url, group,
        after: { label: `${t.name}: no longer listed`, endDate: db.waitingEnd.get(matchKey) ?? today } });
    }
    const holding = new Set(db.open.map((t) => t.personId));
    for (const w of wants) {
      if (w.personId && holding.has(w.personId)) continue;
      const matchKey = mk("tenure", w);
      out.tenureCreates.push({ entityType: "tenure", op: "create", matchKey, sourceUrl: c.url, group,
        after: { label: `${w.r.name}, Minister, ${c.stateName}`, ...whoOf(w), positionId: db.pos.minister, mechanism: "appointed",
          startDate: db.waiting.get(matchKey) ?? start, startDateApproximate: approx, endDate: null } });
    }

    // Portfolios: per person and Position, closed when not listed any more, opened when new; the CM's on the CM Tenure.
    const rowsOf = [
      ...wants.map((w) => ({ w, positionId: db.pos.minister })),
      ...(db.cm ? [{ w: { r: cmRow, key: nameKey(cmRow.name), personId: db.cm.personId } as Want, positionId: db.pos.cm }] : []),
    ];
    const listed = new Set(rowsOf.flatMap(({ w, positionId }) => (w.personId ? w.r.portfolios.map((p) => `${w.personId}|${positionId}|${p}`) : [])));
    for (const p of db.portfolios) {
      if (listed.has(`${p.personId}|${p.positionId}|${p.ministry}`) || keep(p.personId)) continue;
      const matchKey = `${id}:pf-end:${p.id}`;
      out.pfCloses.push({ entityType: "portfolio", op: "close", matchKey, entityId: p.id, sourceUrl: c.url, group,
        after: { label: `${p.ministry}: no longer listed for this minister`, endDate: db.waitingEnd.get(matchKey) ?? today } });
    }
    for (const p of db.orphans) out.pfCloses.push({ entityType: "portfolio", op: "close", matchKey: `${id}:pf-end:${p.id}`, entityId: p.id, sourceUrl: c.url, group,
      after: { label: `${p.ministry}: the minister's term has ended`, endDate: p.tenureEnd } });
    const held = new Set(db.portfolios.map((p) => `${p.personId}|${p.positionId}|${p.ministry}`));
    for (const { w, positionId } of rowsOf) for (const ministry of w.r.portfolios) {
      if (w.personId && held.has(`${w.personId}|${positionId}|${ministry}`)) continue;
      const matchKey = `${id}:pf:${positionId === db.pos.cm ? "cm" : w.key}:${ministry}`;
      out.pfCreates.push({ entityType: "portfolio", op: "create", matchKey, sourceUrl: c.url, group,
        after: { label: `${w.r.name}: ${ministry}`, ...whoOf(w), positionId, ministry, startDate: db.waiting.get(matchKey) ?? start, startDateApproximate: approx } });
    }
    // A Portfolio closes before its Tenure, and a Tenure exists before its Portfolios.
    return [...out.persons, ...out.pfCloses, ...out.tenureCloses, ...out.tenureCreates, ...out.pfCreates];
  }

  return {
    id,
    scraperSource: "STATE_PORTAL",
    cadence: "30 5 * * 2", // weekly (D34)
    expansion: true, // AC 3: paused while the Review Queue is full
    reviewNewIds: true, // every new person or id is seen once (creates are not held by the run guard)
    schema,
    expectsItems: true,
    importTypes: ["html"],
    importBody(body: string) {
      try { return JSON.stringify(parseRoster(c, body)); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not the ${c.stateName} roster page`); }
    },
    async fetch(): Promise<RawDoc[]> {
      const res = await httpGet(c.url, "text/html");
      const roster = parseRoster(c, res.body);
      const db = await stored(c, id);
      roster.stored = [...Array.from(db.mapped, ([v, p]) => `map:${v}:${p}`), ...db.open.map((t) => `tenure:${t.id}`), ...db.portfolios.map((p) => `portfolio:${p.id}`)].sort();
      return [{ key: "roster", url: c.url, body: JSON.stringify(roster), contentType: "application/json" }];
    },
    parse,
    countItems: (doc) => (JSON.parse(doc.body) as Roster).rows.length,
    async recordCounts() {
      const db = await stored(c, id);
      const active = db.open.length + db.portfolios.length;
      return { active, total: active };
    },
  };
}

export const STATE_CONFIGS = [IN_TN, IN_SK, IN_ML];
export const stateRosters: SourceAdapter[] = STATE_CONFIGS.map(rosterAdapter);
