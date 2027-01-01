import { prisma } from "@/lib/db";
import * as cheerio from "cheerio";
import { z } from "zod";
import { ImportInvalid, aliasSchema, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { normalizeName } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { matchKey, portfolioLine } from "./union-ministers";
import IN_AP from "./state-rosters/IN-AP.json";
import IN_AR from "./state-rosters/IN-AR.json";
import IN_AS from "./state-rosters/IN-AS.json";
import IN_BR from "./state-rosters/IN-BR.json";
import IN_CG from "./state-rosters/IN-CG.json";
import IN_DL from "./state-rosters/IN-DL.json";
import IN_GA from "./state-rosters/IN-GA.json";
import IN_GJ from "./state-rosters/IN-GJ.json";
import IN_HP from "./state-rosters/IN-HP.json";
import IN_HR from "./state-rosters/IN-HR.json";
import IN_JH from "./state-rosters/IN-JH.json";
import IN_JK from "./state-rosters/IN-JK.json";
import IN_KA from "./state-rosters/IN-KA.json";
import IN_KL from "./state-rosters/IN-KL.json";
import IN_MH from "./state-rosters/IN-MH.json";
import IN_ML from "./state-rosters/IN-ML.json";
import IN_MN from "./state-rosters/IN-MN.json";
import IN_MP from "./state-rosters/IN-MP.json";
import IN_MZ from "./state-rosters/IN-MZ.json";
import IN_NL from "./state-rosters/IN-NL.json";
import IN_OD from "./state-rosters/IN-OD.json";
import IN_PB from "./state-rosters/IN-PB.json";
import IN_PY from "./state-rosters/IN-PY.json";
import IN_RJ from "./state-rosters/IN-RJ.json";
import IN_SK from "./state-rosters/IN-SK.json";
import IN_TN from "./state-rosters/IN-TN.json";
import IN_TR from "./state-rosters/IN-TR.json";
import IN_TS from "./state-rosters/IN-TS.json";
import IN_UK from "./state-rosters/IN-UK.json";
import IN_UP from "./state-rosters/IN-UP.json";
import IN_WB from "./state-rosters/IN-WB.json";

// State councils of ministers (Story 9.5) from each State's official page, one adapter per config in state-rosters/. A
// minister has one Tenure on `state.<IN-xx>.minister` (multi-holder) and each portfolio is a Portfolio row on it, as the Union
// ministers (9.4). The CM's Tenure is wikidata-offices'; the CM row only adds Portfolio rows to it. The pages carry no dates.

/** One id system per State (review 2026-12-19): a person may be a minister in two States, one id each. */
export const systemOf = (state: string) => `state-roster-${state.toLowerCase()}`;

/** A real calendar day, not in the future (an impossible or future date would leave every row held: review 2026-12-19). */
export const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "is not a calendar date")
  .refine((v) => v <= new Date().toISOString().slice(0, 10), "is in the future");
export const configSchema = z.object({
  state: z.string().regex(/^IN-[A-Z]{2}$/),
  stateName: z.string(),
  /** The page scraped, or for a manual State the official list the owner reads (provenance). */
  url: z.string().url(),
  publisher: z.string(),
  /** No page to scrape (Story 9.6 D-3): manual roster-JSON imports only, no schedule, no selectors. */
  manual: z.literal(true).optional(),
  /** CSS selector of one minister (a table row, a card). */
  row: z.string().optional(),
  /** Selectors inside a row: the name, the title ("Chief Minister", "Minister for ..."), the portfolios (none: Tenures only). */
  name: z.string().optional(),
  role: z.string().optional(),
  portfolio: z.string().optional(),
  /** "lines": one portfolio per element or line, commas kept ("Science, Technology and Environment" in one <li>); default also splits on commas and semicolons. */
  portfolioSplit: z.literal("lines").optional(),
  /** Which line of the name cell is the name (negative: from the end); without `role`, the other lines are the title (Tripura). */
  nameLine: z.number().int().optional(),
  /** Rows a sane page has, CM included. */
  expect: z.tuple([z.number().int().positive(), z.number().int().positive()]),
  /** The date the current council took oath: start of every Tenure and Portfolio of the first load (approximate). A manual import carries its own `oathDate`. */
  firstLoad: z.object({ date: DAY, note: z.string() }).strict().optional(),
}).strict().superRefine((c, ctx) => {
  const scrape = ["row", "name", "role", "portfolio", "nameLine", "portfolioSplit"].filter((k) => c[k as keyof typeof c] !== undefined);
  if (c.manual && scrape.length) ctx.addIssue({ code: "custom", message: `a manual config has no ${scrape.join(", ")}` });
  if (!c.manual && (!c.row || !c.name || !c.firstLoad)) ctx.addIssue({ code: "custom", message: "a scraped config needs row, name and firstLoad" });
});
export type RosterConfig = z.infer<typeof configSchema>;

export interface RosterRow { cm: boolean; name: string; alias?: string; portfolios: string[]; /** The day this minister took office, when the typed list gives it. */ since?: string }
/** `stored`: mapped ids and open rows here; in the document they make it parse again after a review changes them. `oathDate`: a manual import's first-load date. */
export interface Roster { state: string; rows: RosterRow[]; oathDate?: string; stored?: string[] }

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
// A title needs a dot or a space after it, longest first: "Shrikant" and "Shrimati X" keep their letters (review 2026-12-19).
const HONORIFIC = /^((Shrimati|Shri|Smti|Smt|Sushri|Sh|Kumari|Thirumathi|Thiru|Tmt|Selvi|Dr|Prof|Mrs|Mr|Ms|Hon['\u2019]?ble|Honourable)(\.\s*|\s+)|\((Dr|Prof)\.?\)\s*)+/i;
const CM = /^(hon['\u2019]?ble\s+|honourable\s+)?chief minister\b/i;
/** Lines that are not portfolios: a title, a catch-all, or anything shaped like contact data (never stored, D-7). */
const NOT_PORTFOLIO = /^(hon['\u2019]?ble\s+)?(deputy\s+)?chief minister$|^minister$|not (allotted|allocated)|any other (portfolio|department|minister)/i;
const CONTACT = /@|\d[\d\s()/+-]{5,}\d|\b(phone|tel|fax|e-?mail|mobile|address)\b/i;

/** Portfolios split on commas, semicolons and line ends outside parentheses ("Public Works (Buildings, Highways and Minor Ports), Sports"). */
export function splitPortfolios(text: string, linesOnly = false): string[] {
  if (linesOnly) return Array.from(new Set(text.split("\n").map(portfolioLine).filter(Boolean)));
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === "\n" || ch === ";") && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  if (depth > 0) return splitPortfolios(text.replace(/[()]/g, " ")); // an unclosed "(": split as if it were not there
  return Array.from(new Set(out.map(portfolioLine).filter(Boolean)));
}

/** "SHRI PREM SINGH TAMANG (GOLAY)" -> name "Prem Singh Tamang", alias "Golay". Only a one-word nickname is an alias. */
export function cleanName(raw: string): { name: string; alias?: string } {
  // A service after the name ("K. Sanjay Murthy, IAS", "(IAS)") is no part of it, nor a nickname (review 2026-12-20).
  let s = flat(raw).replace(HONORIFIC, "").replace(/\s*(,\s*|\()(IAS|IPS|IFS|IRS|IA&AS)\)?\.?\s*$/i, "");
  const nick = /\s*\(([^)]+)\)\s*$/.exec(s);
  if (nick) s = s.slice(0, nick.index);
  if (HONORIFIC.test(`${s} `)) s = ""; // the cell held a title only
  const title = (w: string) => (s === s.toUpperCase() ? w.toLowerCase().replace(/(^|[\s.-])[a-z]/g, (m) => m.toUpperCase()) : w);
  const alias = nick && /^[A-Za-z]+$/.test(nick[1].trim()) && !/^(retd|mla|mp|ex)$/i.test(nick[1].trim()) ? title(nick[1].trim()) : undefined;
  return { name: title(flat(s)), ...(alias ? { alias } : {}) };
}

/** The State's id key for a name: spaces dropped, initials kept ("P. Ramesh" is not "K. Ramesh"; review 2026-12-19). */
export const rosterKey = matchKey;

/** The roster from a page's HTML. Throws on a page without rows or portfolios, a count outside `expect`, no CM row or two rows with one key. */
export function parseRoster(c: RosterConfig, html: string): Roster {
  const $ = cheerio.load(html);
  /**
   * Text of the outermost matches, one line per element or <br>; whitespace inside a line is collapsed, so a soft wrap in the
   * source ("Prevention of\nCorruption") stays one line (review 2026-12-19).
   */
  const lines = (els: ReturnType<typeof $>) => {
    const all = els.toArray();
    const set = new Set(all);
    return all.filter((e) => !$(e).parents().toArray().some((a) => set.has(a))).map((e) => {
      $(e).find("br").replaceWith("\u0001");
      return $(e).text().split("\u0001").map(flat).filter(Boolean).join("\n");
    }).join("\n");
  };
  if (!c.row || !c.name) throw new Error(`state-rosters ${c.state}: a manual State has no page to parse`);
  const rows: RosterRow[] = [];
  for (const el of $(c.row).toArray()) {
    const r = $(el);
    const cell = lines(r.find(c.name).first()).split("\n");
    const at = c.nameLine === undefined ? -1 : c.nameLine < 0 ? cell.length + c.nameLine : c.nameLine;
    // A name cell without that line is a changed layout, not a missing minister (whose Tenure would close).
    if (c.nameLine !== undefined && (at < 0 || at >= cell.length) && cell.join("")) throw new Error(`state-rosters ${c.state}: a name cell has ${cell.length} line(s), nameLine ${c.nameLine} is outside it`);
    const { name, alias } = cleanName(c.nameLine === undefined ? cell.join(" ") : cell[at] ?? "");
    if (!name) continue; // a header row, or a title without a name
    const role = c.role ? flat(lines(r.find(c.role).first())) : cell.filter((_, i) => i !== at).join(" ");
    const portfolios = c.portfolio ? cleanPortfolios(splitPortfolios(lines(r.find(c.portfolio)), c.portfolioSplit === "lines")) : [];
    rows.push({ cm: CM.test(role) || CM.test(name), name, ...(alias ? { alias } : {}), portfolios });
  }
  return checkRoster(c, { state: c.state, rows });
}

const cleanPortfolios = (ps: string[]) => Array.from(new Set(ps.map(portfolioLine).filter((p) => p && !NOT_PORTFOLIO.test(p) && !CONTACT.test(p))));

/** The checks every roster passes, scraped or imported. Throws on a count outside `expect`, no single CM row, no portfolio where the page has them, or two rows with one key. */
function checkRoster(c: RosterConfig, roster: Roster): Roster {
  const { rows } = roster;
  const tag = `state-rosters ${c.state}`;
  if (rows.length < c.expect[0] || rows.length > c.expect[1]) throw new Error(`${tag}: ${rows.length} rows, expected ${c.expect[0]}-${c.expect[1]}`);
  if (rows.filter((r) => r.cm).length !== 1) throw new Error(`${tag}: ${rows.filter((r) => r.cm).length} Chief Minister rows`);
  // A portfolio selector that stopped matching would close every portfolio of the State (a typed roster has no selector: names only is fine).
  if (c.portfolio && !rows.some((r) => r.portfolios.length)) throw new Error(`${tag}: no row has a portfolio`);
  // D-7: a name or alias shaped like a phone number, an email or an address line is never stored.
  if (rows.some((r) => CONTACT.test(r.name) || (r.alias && CONTACT.test(r.alias)))) throw new Error(`${tag}: a name or alias looks like contact data`);
  const keys = rows.map((r) => rosterKey(r.name));
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice) throw new Error(`${tag}: two rows share the name key ${twice}`); // the key is the person's id
  return roster;
}

/** A manual roster (Story 9.6 D-3): the owner's JSON from the official list, same cleaning and checks as a page. */
const importSchema = z.object({
  state: z.string().regex(/^IN-[A-Z]{2}$/),
  oathDate: DAY.optional(),
  rows: z.array(z.object({ name: z.string().min(1), cm: z.boolean().optional(), alias: z.string().optional(), since: DAY.optional(), portfolios: z.array(z.string()) }).strict()).min(1),
}).strict();
export function parseRosterJson(c: RosterConfig, body: string): Roster {
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { throw new Error(`state-rosters ${c.state}: not JSON`); }
  const r = importSchema.safeParse(raw);
  if (!r.success) throw new Error(`state-rosters ${c.state}: ${r.error.issues.map((i) => `${i.path.join(".") || "body"} ${i.message}`).join("; ")}`);
  if (r.data.state !== c.state) throw new Error(`state-rosters ${c.state}: a roster of ${r.data.state}`);
  const rows = r.data.rows.map((x) => {
    const { name, alias } = cleanName(x.name);
    const a = x.alias ? cleanName(x.alias).name : alias; // an alias is cleaned like a name
    return { cm: !!x.cm, name, ...(a ? { alias: a } : {}), ...(x.since ? { since: x.since } : {}), portfolios: cleanPortfolios(x.portfolios.flatMap((p) => splitPortfolios(p, true))) };
  });
  if (rows.some((x) => !x.name)) throw new Error(`state-rosters ${c.state}: a row without a name`);
  return checkRoster(c, { state: c.state, rows, ...(r.data.oathDate ? { oathDate: r.data.oathDate } : {}) });
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side for one State, read only (flat queries). */
async function stored(c: RosterConfig, id: string) {
  const system = systemOf(c.state);
  const keys = { minister: `state.${c.state}.minister`, cm: `state.${c.state}.chief-minister` };
  const positions = await prisma.position.findMany({ where: { catalogueKey: { in: Object.values(keys) } }, select: { id: true, catalogueKey: true } });
  const pos = { minister: positions.find((p) => p.catalogueKey === keys.minister)?.id, cm: positions.find((p) => p.catalogueKey === keys.cm)?.id };
  if (!pos.minister || !pos.cm) throw new ImportInvalid(`${id}: Office ${keys.minister} or ${keys.cm} missing: run prisma/seed-offices.ts first`);
  const [source, waiting, rejected, mapped, open] = await Promise.all([
    prisma.source.findUnique({ where: { name: id }, select: { id: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "NEEDS_REVIEW", op: { in: ["create", "close"] } }, select: { matchKey: true, op: true, after: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: "REJECTED", entityType: "person" }, select: { matchKey: true } }),
    prisma.externalId.findMany({ where: { system, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({ where: { positionId: { in: [pos.minister, pos.cm] }, endDate: null }, select: { id: true, personId: true, positionId: true, startDate: true } }),
  ]);
  const [mine, ownTenures] = source
    ? await Promise.all([
      prisma.portfolio.findMany({ where: { sourceId: source.id }, select: { id: true, tenureId: true, ministry: true, endDate: true } }),
      prisma.tenure.findMany({ where: { sourceId: source.id, positionId: pos.minister }, select: { id: true } }),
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
    mapped: new Map(mapped.map((m) => [m.value, m.entityId])),
    /** Rows whose person a reviewer rejected: not loaded, and they no longer stop closes (review decision 2026-12-19). */
    rejected: new Set(rejected.map((r) => r.matchKey)),
    open: open.filter((t) => t.positionId === pos.minister).map((t) => ({ ...t, name: nameOf(t.personId) })),
    cm: cmTenure ? { tenureId: cmTenure.id, personId: cmTenure.personId, name: nameOf(cmTenure.personId), start: ymd(cmTenure.startDate) } : null,
    holders,
    portfolios: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t && !t.endDate ? [{ ...p, personId: t.personId, positionId: t.positionId }] : []; }),
    /** Open rows on a Tenure that has ended (the CM's, closed by wikidata-offices): they end with it. */
    orphans: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t?.endDate ? [{ ...p, tenureEnd: ymd(t.endDate) }] : []; }),
    // Minister Tenures only: the CM's portfolios land in run 1, before any minister is approved.
    first: ownTenures.length === 0,
    waiting: new Map(waiting.filter((w) => w.op === "create").map((w) => [w.matchKey, String((w.after as { startDate?: unknown }).startDate)] as const)),
    waitingEnd: new Map(waiting.filter((w) => w.op === "close").map((w) => [w.matchKey, String((w.after as { endDate?: unknown }).endDate)] as const)),
  };
}

const ref = z.object({ system: z.string().regex(/^state-roster-in-[a-z]{2}$/), value: z.string() }).strict();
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

  /** A new CM Tenure (wikidata-offices), an approval or a rejection changes the document, so it is parsed again. */
  async function withStored(roster: Roster): Promise<Roster> {
    const db = await stored(c, id);
    roster.stored = [...Array.from(db.mapped, ([v, p]) => `map:${v}:${p}`), ...db.open.map((t) => `tenure:${t.id}`), ...db.portfolios.map((p) => `portfolio:${p.id}`),
      ...(db.cm ? [`cm:${db.cm.tenureId}`] : []), ...Array.from(db.rejected, (k) => `rejected:${k}`)].sort();
    return roster;
  }

  async function parse(doc: RawDoc): Promise<Proposal[]> {
    const roster = JSON.parse(doc.body) as Roster;
    if (roster.state !== c.state) throw new ImportInvalid(`${id}: a roster of another State`);
    const db = await stored(c, id);
    // A typed roster's first load needs its oath date: today would date a council sworn in years ago, and held rows keep it.
    if (c.manual && db.first && !roster.oathDate) throw new ImportInvalid(`${id}: oathDate is required for the first ${c.stateName} roster`);
    const src = c.manual && doc.url ? doc.url : c.url; // a manual roster cites the official document it was typed from
    const today = ymd(new Date());
    const start = db.first ? roster.oathDate ?? c.firstLoad?.date ?? today : today;
    const approx = true; // no page gives a date: the oath date of the first load, the run date after it
    const out = { persons: [] as Proposal[], pfCloses: [] as Proposal[], tenureCloses: [] as Proposal[], tenureCreates: [] as Proposal[], pfCreates: [] as Proposal[] };

    // The CM's portfolios go on the stored CM Tenure; a different name on the page means one of the two sources is behind.
    const cmRow = roster.rows.find((r) => r.cm)!;
    // First and last full words agree ("Conrad Kongkal Sangma" = "Conrad Sangma"; not "Mukul Sangma"; review 2026-12-19).
    const ends = (n: string) => { const w = normalizeName(n).split(" ").filter((x) => x.length > 1); return `${w[0] ?? ""}|${w.at(-1) ?? ""}`; };
    if (db.cm && ends(db.cm.name) !== ends(cmRow.name)) {
      throw new ImportInvalid(`${id}: the roster's Chief Minister is ${cmRow.name}, the stored one ${db.cm.name}: update the CM first`); // ImportInvalid: shown to the importer as is
    }

    const resolve = (r: RosterRow): string | null => {
      const byId = db.mapped.get(rosterKey(r.name));
      if (byId) return byId;
      const hits = new Set([r.name, r.alias].filter((x): x is string => !!x).map(matchKey).flatMap((k) => Array.from(db.holders.get(k) ?? [])));
      return hits.size === 1 ? Array.from(hits)[0] : null;
    };
    type Want = { r: RosterRow; key: string; personId: string | null };
    const mk = (what: string, w: Want) => `${id}:${what}:${w.key}`; // keyed by the page's name: stable before and after a pick
    const wants: Want[] = roster.rows.filter((r) => !r.cm).map((r) => ({ r, key: rosterKey(r.name), personId: resolve(r) }))
      .filter((w) => w.personId || !db.rejected.has(mk("person", w))); // a rejected row loads again once it resolves (an alias added)
    // Two rows on one person (mapped ids included): a page or a pick is wrong; fail loudly rather than load either.
    const twice = wants.find((w) => w.personId && wants.some((x) => x !== w && x.personId === w.personId));
    if (twice) throw new ImportInvalid(`${id}: two rows (${wants.filter((w) => w.personId === twice.personId).map((w) => w.r.name).join(", ")}) resolve to one person: fix the mapping first`);
    const unresolved = wants.some((w) => !w.personId);
    const resolvedPeople = new Set([...wants.flatMap((w) => (w.personId ? [w.personId] : [])), ...(db.cm ? [db.cm.personId] : [])]);
    // While a listed minister is not resolved, they may hold an open row under another spelling: nobody else is closed.
    const keep = (personId: string) => unresolved && !resolvedPeople.has(personId);
    const whoOf = (w: Want) => (w.personId ? { personId: w.personId } : { personRef: { system: systemOf(c.state), value: w.key } });

    for (const w of wants) {
      if (db.mapped.has(w.key)) continue;
      const hint: PersonHint = { system: systemOf(c.state), value: w.key, name: w.r.name };
      // A holder found by name saves the id; anyone else is a new person (most State ministers are MLAs, not stored yet: D-4).
      // reviewNewIds sends both to review, so a human sees every new id once.
      out.persons.push(w.personId
        ? { entityType: "person", op: "update", matchKey: mk("person", w), entityId: w.personId, sourceUrl: src, person: hint, group, after: {} }
        : { entityType: "person", op: "create", matchKey: mk("person", w), sourceUrl: src, person: hint, group,
          after: { name: w.r.name, ...(w.r.alias ? { aliases: [{ name: w.r.alias, lang: "en", script: "Latn" }] } : {}) } });
    }

    const wanted = new Set(wants.flatMap((w) => (w.personId ? [w.personId] : [])));
    for (const t of db.open) {
      if (wanted.has(t.personId) || keep(t.personId)) continue;
      const matchKey = `${id}:end:${t.id}`;
      out.tenureCloses.push({ entityType: "tenure", op: "close", matchKey, entityId: t.id, sourceUrl: src, group,
        after: { label: `${t.name}: no longer listed`, endDate: db.waitingEnd.get(matchKey) ?? today } });
    }
    const holding = new Set(db.open.map((t) => t.personId));
    for (const w of wants) {
      if (w.personId && holding.has(w.personId)) continue;
      const matchKey = mk("tenure", w);
      out.tenureCreates.push({ entityType: "tenure", op: "create", matchKey, sourceUrl: src, group,
        after: { label: `${w.r.name}, Minister, ${c.stateName}`, ...whoOf(w), positionId: db.pos.minister, mechanism: "appointed",
          startDate: w.r.since ?? db.waiting.get(matchKey) ?? start, startDateApproximate: !w.r.since, endDate: null } });
    }

    // Portfolios: per person and Position, closed when not listed any more, opened when new; the CM's on the CM Tenure.
    const rowsOf = [
      ...wants.map((w) => ({ w, positionId: db.pos.minister })),
      ...(db.cm ? [{ w: { r: cmRow, key: `cm-${db.cm.personId}`, personId: db.cm.personId } as Want, positionId: db.pos.cm }] : []),
    ];
    const listed = new Set(rowsOf.flatMap(({ w, positionId }) => (w.personId ? w.r.portfolios.map((p) => `${w.personId}|${positionId}|${p}`) : [])));
    for (const p of db.portfolios) {
      if (listed.has(`${p.personId}|${p.positionId}|${p.ministry}`) || keep(p.personId)) continue;
      const matchKey = `${id}:pf-end:${p.id}`;
      out.pfCloses.push({ entityType: "portfolio", op: "close", matchKey, entityId: p.id, sourceUrl: src, group,
        after: { label: `${p.ministry}: no longer listed for this minister`, endDate: db.waitingEnd.get(matchKey) ?? today } });
    }
    for (const p of db.orphans) out.pfCloses.push({ entityType: "portfolio", op: "close", matchKey: `${id}:pf-end:${p.id}`, entityId: p.id, sourceUrl: src, group,
      after: { label: `${p.ministry}: the minister's term has ended`, endDate: p.tenureEnd } });
    const held = new Set(db.portfolios.map((p) => `${p.personId}|${p.positionId}|${p.ministry}`));
    // A Portfolio never starts before its open Tenure: the CM's (wikidata-offices), or a minister's from another source (review 2026-12-19).
    const tenureStart = (w: Want, positionId: string) => (positionId === db.pos.cm ? db.cm?.start : db.open.find((t) => t.personId === w.personId) && ymd(db.open.find((t) => t.personId === w.personId)!.startDate));
    for (const { w, positionId } of rowsOf) for (const ministry of w.r.portfolios) {
      if (w.personId && held.has(`${w.personId}|${positionId}|${ministry}`)) continue;
      const matchKey = `${id}:pf:${w.key}:${ministry}`; // the CM's key names the CM's person: a held create is not handed to the next CM
      out.pfCreates.push({ entityType: "portfolio", op: "create", matchKey, sourceUrl: src, group,
        after: { label: `${w.r.name}: ${ministry}`, ...whoOf(w), positionId, ministry, startDate: db.waiting.get(matchKey) ?? [w.r.since ?? start, tenureStart(w, positionId) ?? ""].sort().at(-1)!, startDateApproximate: approx } });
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
    importTypes: c.manual ? ["json"] : ["html"],
    ...(c.manual ? { importOnly: true } : {}), // no page: imports only, no schedule (D-3)
    async importBody(body: string) {
      let roster: Roster;
      try { roster = c.manual ? parseRosterJson(c, body) : parseRoster(c, body); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not the ${c.stateName} roster`); }
      // The stored state is part of the document: the same file uploaded again after the owner approves its new people is a new
      // document and applies the rows that waited for them (review decision 2026-12-19); before that it is refused as unchanged.
      return JSON.stringify(await withStored(roster));
    },
    async fetch(): Promise<RawDoc[]> {
      if (c.manual) throw new Error(`${id}: manual State, load it by import (/admin/imports)`);
      const res = await httpGet(c.url, "text/html");
      return [{ key: "roster", url: c.url, body: JSON.stringify(await withStored(parseRoster(c, res.body))), contentType: "application/json" }];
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

// Pilots (9.5), then batch 1 (scraped) and the manual States (9.6 D-1), each list alphabetical.
export const STATE_CONFIGS = [IN_TN, IN_SK, IN_ML, IN_AR, IN_NL, IN_PY, IN_TR,
  IN_AP, IN_AS, IN_BR, IN_CG, IN_DL, IN_GA, IN_GJ, IN_HP, IN_HR, IN_JH, IN_JK, IN_KA, IN_KL, IN_MH, IN_MN, IN_MP, IN_MZ, IN_OD, IN_PB, IN_RJ, IN_TS, IN_UK, IN_UP, IN_WB];
export const stateRosters: SourceAdapter[] = STATE_CONFIGS.map(rosterAdapter);
