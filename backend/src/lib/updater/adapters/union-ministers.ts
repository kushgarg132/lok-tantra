import { prisma } from "@/lib/db";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { normalizeName } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";

// Union Council of Ministers with portfolios (Story 9.4) from the Cabinet Secretariat's list (pmindia.gov.in refuses this
// host). The list has no dates, only "As on <date>": a change is dated by that date when it is newer than anything written
// before, else by the run date (approximate). A minister has one Tenure on the Position of their rank; each portfolio line
// is a Portfolio row on it. The PM's portfolios go on the PM's Tenure, which wikidata-offices keeps.

export const SYSTEM = "cabsec";
export const PAGE = "https://cabsec.gov.in/about-us/council-of-ministers";
const GROUP = "Union Council of Ministers";
export const RANKS = {
  pm: "union.prime-minister",
  cabinet: "union.cabinet-minister",
  "mos-ic": "union.minister-of-state-ic",
  mos: "union.minister-of-state",
} as const;
type Rank = keyof typeof RANKS;
const SECTIONS: [RegExp, Rank][] = [[/INDEPENDENT CHARGE/i, "mos-ic"], [/MINISTERS OF STATE/i, "mos"], [/CABINET MINISTERS/i, "cabinet"]];

/**
 * The first load (nothing stored from this source): the Third Modi ministry took oath on 9 June 2024 and its portfolios were
 * allotted on 10 June 2024; nobody on the list of 30.11.2026 joined later (Wikipedia "Third Modi ministry", checked
 * 2026-12-18). Portfolios moved since then, by the line as the list writes it.
 */
export const FIRST_LOAD = { asOn: "2026-11-30", tenure: "2024-06-09", portfolio: "2024-06-10" };
export const FIRST_LOAD_PORTFOLIO_STARTS: Record<string, string> = { "Minister of Education": "2026-07-25" }; // Pralhad Joshi

export interface Minister { rank: Rank; name: string; alias?: string; portfolios: string[] }
/** `stored`: the mapped names and open rows here. In the document they make it parse again after a review changes them. */
export interface CouncilList { asOn: string; ministers: Minister[]; stored?: string[] }

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "'", lsquo: "'", ndash: "-", mdash: "-" };
const decode = (s: string) => s
  .replace(/&#(x?)([0-9a-f]+);/gi, (_, x: string, n: string) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
  .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, "-").replace(/\u00a0/g, " ");
// Lines end at <br>, or at a closing paragraph, list item or div (a page that lists portfolios as <p> or <li>).
const cell = (s: string) => decode(s.replace(/<br\s*\/?>|<\/(p|li|div)>/gi, "\n").replace(/<[^>]+>/g, ""));
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const HONORIFIC = /^(Shri|Smt\.?|Shrimati|Sushri|Kumari|Dr\.?|Prof\.?)\s+/i;

/** "Minister of Home Affairs; and" -> "Minister of Home Affairs". */
export const portfolioLine = (s: string) => flat(s).replace(/^and\s+/i, "").replace(/(;\s*and|;|\.|,)\s*$/i, "").trim();

/** The list from the page's HTML (the whole page, or the table alone). Throws when it has no table or no date. */
export function parseList(page: string): CouncilList {
  const next = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(page);
  let html = page;
  if (next) {
    try { html = JSON.parse(next[1]).props.pageProps.page.content_json.html; } catch { throw new Error("union-ministers: the page data has no list"); }
    if (typeof html !== "string") throw new Error("union-ministers: the page data has no list");
  }
  const d = /As on\s+(\d{2})\.(\d{2})\.(\d{4})/i.exec(html);
  if (!d) throw new Error("union-ministers: the list has no 'As on' date");
  const asOn = `${d[3]}-${d[2]}-${d[1]}`;
  if (isNaN(new Date(`${asOn}T00:00:00Z`).getTime()) || !new Date(`${asOn}T00:00:00Z`).toISOString().startsWith(asOn)) throw new Error("union-ministers: the 'As on' date is not a date");

  const ministers: Minister[] = [];
  const seen = new Set<Rank>();
  let rank: Rank | null = null;
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (row.match(/<td[\s\S]*?<\/td>/gi) ?? []).map((c) => cell(c.replace(/^<td[^>]*>|<\/td>$/gi, "")));
    if (cells.length === 1) {
      const s = SECTIONS.find(([re]) => re.test(cells[0]));
      if (s) { rank = s[1]; seen.add(rank); }
      continue;
    }
    const [nameCell, duties] = cells.length === 2 ? cells : cells.slice(-2);
    if (!nameCell || duties === undefined) continue;
    let lines = duties.split("\n").map(portfolioLine).filter(Boolean);
    let r = rank;
    if (cells.length === 2 && /^Prime Minister\b/i.test(lines[0] ?? "")) { r = "pm"; lines = lines.slice(1); }
    if (!r) throw new Error("union-ministers: a minister row before any section heading");
    const [name, alias] = flat(nameCell).replace(HONORIFIC, "").split(/\s+alias\s+/i).map(flat);
    if (!name || !lines.length) throw new Error(`union-ministers: row without a name or a portfolio (${r})`);
    ministers.push({ rank: r, name, ...(alias ? { alias } : {}), portfolios: lines });
  }
  const count = (r: Rank) => ministers.filter((m) => m.rank === r).length;
  // A lost heading would file its ministers under the rank before it: every one of them would change rank.
  const missing = (["cabinet", "mos-ic", "mos"] as Rank[]).filter((r) => !seen.has(r));
  if (missing.length) throw new Error(`union-ministers: section heading missing (${missing.join(", ")})`);
  if (count("pm") !== 1 || count("cabinet") < 10 || count("mos-ic") < 1 || count("mos") < 10) {
    throw new Error(`union-ministers: unexpected list (PM ${count("pm")}, Cabinet ${count("cabinet")}, MoS (IC) ${count("mos-ic")}, MoS ${count("mos")})`);
  }
  const keys = ministers.map((m) => nameKey(m.name));
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice) throw new Error(`union-ministers: two ministers share the name key ${twice}`); // the key is the cabsec id
  return { asOn, ministers };
}

/** Name key: normalized, one-letter initials and spaces dropped ("Raj Nath Singh" = "Rajnath Singh", "Jyotiraditya M. Scindia" = "Jyotiraditya Scindia"). */
export const nameKey = (name: string) => normalizeName(name).split(" ").filter((w) => w.length > 1).join("");
/**
 * Match key against stored names: spaces dropped, initials kept ("Raj Nath Singh" = "Rajnath Singh"). A name that agrees only
 * once initials are dropped ("Jyotiraditya M. Scindia", "B." vs "G. Kishan Reddy") goes to review instead (review 2026-12-19).
 */
export const matchKey = (name: string) => normalizeName(name).replace(/ /g, "");

const ymd = (d: Date) => d.toISOString().slice(0, 10);

type Named = { personId: string; name: string; aliases: string[] };

/** The stored side, read only: Positions, mapped names, open minister Tenures, this source's Portfolios, sitting MPs. */
async function stored() {
  const positions = await prisma.position.findMany({ where: { catalogueKey: { in: Object.values(RANKS) } }, select: { id: true, catalogueKey: true } });
  const pos = {} as Record<Rank, string>;
  for (const [r, key] of Object.entries(RANKS) as [Rank, string][]) {
    const p = positions.find((x) => x.catalogueKey === key);
    if (!p) throw new Error(`union-ministers: Office ${key} missing: run prisma/seed-offices.ts first`);
    pos[r] = p.id;
  }
  const ids = Object.values(pos);
  const [source, houses, snap, waiting] = await Promise.all([
    prisma.source.findUnique({ where: { name: "union-ministers" }, select: { id: true } }),
    prisma.institution.findMany({ where: { slug: { in: ["lok-sabha", "rajya-sabha"] } }, select: { id: true } }),
    prisma.sourceSnapshot.findFirst({ where: { source: "union-ministers", key: "council" }, select: { url: true } }),
    prisma.changeProposal.findMany({ where: { source: "union-ministers", status: "NEEDS_REVIEW", op: { in: ["create", "close"] } }, select: { matchKey: true, op: true, after: true } }),
  ]);
  const seats = houses.length ? await prisma.position.findMany({ where: { institutionId: { in: houses.map((h) => h.id) } }, select: { id: true } }) : [];
  const [mapped, open, mine, ownTenures, mps] = await Promise.all([
    prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({ where: { positionId: { in: ids }, endDate: null }, select: { id: true, personId: true, positionId: true } }),
    source ? prisma.portfolio.findMany({ where: { sourceId: source.id }, select: { id: true, tenureId: true, ministry: true, startDate: true, endDate: true } }) : [],
    source ? prisma.tenure.findMany({ where: { sourceId: source.id, positionId: { in: ids } }, select: { startDate: true, endDate: true } }) : [],
    seats.length ? prisma.tenure.findMany({ where: { positionId: { in: seats.map((x) => x.id) }, endDate: null }, select: { personId: true } }) : [],
  ]);
  const pfTenures = mine.length ? await prisma.tenure.findMany({ where: { id: { in: Array.from(new Set(mine.map((p) => p.tenureId))) } }, select: { id: true, personId: true, positionId: true, endDate: true } }) : [];
  const people = Array.from(new Set([...open, ...mps].map((t) => t.personId)));
  const [persons, aliases] = people.length
    ? await Promise.all([
      prisma.person.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
      prisma.personAlias.findMany({ where: { personId: { in: people } }, select: { personId: true, name: true } }),
    ])
    : [[], []];
  const named = (personId: string): Named => ({
    personId, name: persons.find((p) => p.id === personId)?.name ?? "", aliases: aliases.filter((a) => a.personId === personId).map((a) => a.name),
  });
  const index = (rows: { personId: string }[]) => {
    const m = new Map<string, Set<string>>();
    for (const { personId } of rows) {
      const n = named(personId);
      for (const k of [n.name, ...n.aliases].map(matchKey).filter(Boolean)) m.set(k, (m.get(k) ?? new Set()).add(personId));
    }
    return m;
  };
  const tenureOf = new Map(pfTenures.map((t) => [t.id, t]));
  const dates = [...ownTenures.flatMap((t) => [t.startDate, t.endDate]), ...mine.flatMap((p) => [p.startDate, p.endDate])].filter((x): x is Date => !!x).map(ymd);
  return {
    pos,
    mapped: new Map(mapped.map((m) => [m.value, m.entityId])),
    open: open.map((t) => ({ ...t, name: named(t.personId).name })),
    holders: index(open),
    mps: index(mps),
    portfolios: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t && !t.endDate ? [{ ...p, personId: t.personId, positionId: t.positionId }] : []; }),
    /** Open rows on a Tenure another source closed (the PM's, by wikidata-offices): they end with it. */
    orphans: mine.filter((p) => !p.endDate).flatMap((p) => { const t = tenureOf.get(p.tenureId); return t?.endDate ? [{ ...p, tenureEnd: ymd(t.endDate) }] : []; }),
    first: ownTenures.length === 0 && mine.length === 0,
    // The latest date written, or of the list loaded last (a fetched one; an import's URL has no date).
    lastSeen: [...dates, /#as-on=(\d{4}-\d{2}-\d{2})$/.exec(snap?.url ?? "")?.[1] ?? ""].sort().at(-1) ?? "",
    /** Dates of changes still in review, by matchKey: a change keeps the date it was first seen (a minister picked late, a held reshuffle). */
    waiting: new Map(waiting.filter((w) => w.op === "create").map((w) => {
      const a = w.after as { startDate?: unknown; startDateApproximate?: unknown };
      return [w.matchKey, { startDate: String(a.startDate), startDateApproximate: a.startDateApproximate === true }] as const;
    })),
    waitingEnd: new Map(waiting.filter((w) => w.op === "close").map((w) => [w.matchKey, String((w.after as { endDate?: unknown }).endDate)] as const)),
  };
}

const ref = z.object({ system: z.literal(SYSTEM), value: z.string() }).strict();
const who = { personId: z.string().optional(), personRef: ref.optional() };

export const unionMinisters: SourceAdapter = {
  id: "union-ministers",
  scraperSource: "CABSEC",
  cadence: "45 4 * * *",
  // Until the owner settles the held Lok Sabha and Rajya Sabha rosters (Story 9.4 T5): most ministers would find no MP to match.
  manualOnly: true,
  schema: z.union([
    proposalSchema("person", "update", z.object({}).strict(), true),
    proposalSchema("tenure", "create", z.object({
      label: z.string(), ...who, positionId: z.string(), mechanism: z.literal("appointed"),
      startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
    }).strict()),
    proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
    proposalSchema("portfolio", "create", z.object({
      label: z.string(), ...who, positionId: z.string(), ministry: z.string(), startDate: z.string(), startDateApproximate: z.boolean(),
    }).strict()),
    proposalSchema("portfolio", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
  ]),
  expectsItems: true,
  importTypes: ["html"],
  /** A saved copy of the page: the same parse as a fetch, so an import and a run make the same document. */
  importBody(body: string) {
    try { return JSON.stringify(parseList(body)); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : "union-ministers: not the Council of Ministers page"); }
  },

  async fetch(): Promise<RawDoc[]> {
    const res = await httpGet(PAGE, "text/html");
    const list = parseList(res.body);
    const db = await stored();
    list.stored = [
      ...Array.from(db.mapped, ([v, id]) => `map:${v}:${id}`), ...db.open.map((t) => `tenure:${t.id}`), ...db.portfolios.map((p) => `portfolio:${p.id}`),
    ].sort();
    // The fragment keeps the list's date in the SourceSnapshot: the next run reads it to tell a new list from an edit (D-5).
    return [{ key: "council", url: `${PAGE}#as-on=${list.asOn}`, body: JSON.stringify(list), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const list = JSON.parse(doc.body) as CouncilList;
    const db = await stored();
    // The first-load dates were checked against one list only: a later first list needs them checked again (review 2026-12-19).
    if (db.first && list.asOn !== FIRST_LOAD.asOn) throw new Error(`union-ministers: first load of the list of ${list.asOn}; FIRST_LOAD was checked for ${FIRST_LOAD.asOn}: check the dates first`);
    const today = ymd(new Date());
    // A change is dated by the list's date when that is new, else by today (approximate): the list was edited without a new date.
    const dated = list.asOn > db.lastSeen && list.asOn <= today;
    const when = dated ? list.asOn : today;
    const persons: Proposal[] = [], tenureCloses: Proposal[] = [], tenureCreates: Proposal[] = [], pfCloses: Proposal[] = [], pfCreates: Proposal[] = [];

    /** The person of a listed minister: mapped id, then the holder of a minister Tenure, then a sitting MP; one only. */
    const resolve = (m: Minister): string | null => {
      const byId = db.mapped.get(nameKey(m.name));
      if (byId) return byId;
      const keys = [m.name, m.alias].filter((x): x is string => !!x).map(matchKey);
      for (const index of [db.holders, db.mps]) {
        const hits = new Set(keys.flatMap((k) => Array.from(index.get(k) ?? [])));
        if (hits.size === 1) return Array.from(hits)[0];
        if (hits.size > 1) return null; // namesakes: a human picks
      }
      return null;
    };

    type Want = { m: Minister; key: string; personId: string | null; positionId: string };
    const wants: Want[] = list.ministers.map((m) => ({ m, key: nameKey(m.name), personId: resolve(m), positionId: db.pos[m.rank] }));
    // Two listed ministers on one person: neither is trusted, a human picks for both.
    const shared = new Set(wants.filter((w) => w.personId && wants.some((x) => x !== w && x.personId === w.personId)).map((w) => w.personId));
    for (const w of wants) if (w.personId && shared.has(w.personId)) w.personId = null;
    // While a listed minister is not resolved, they may be the holder of an open row: nobody outside the resolved list is closed.
    const unresolved = wants.some((w) => !w.personId);
    const resolvedPeople = new Set(wants.flatMap((w) => (w.personId ? [w.personId] : [])));
    const keep = (personId: string) => unresolved && !resolvedPeople.has(personId);
    const label = (w: Want, what?: string) => `${w.m.name}, ${w.m.rank === "pm" ? "Prime Minister" : w.m.rank === "cabinet" ? "Cabinet Minister" : w.m.rank === "mos-ic" ? "Minister of State (IC)" : "Minister of State"}${what ? `: ${what}` : ""}`;
    const whoOf = (w: Want) => (w.personId ? { personId: w.personId } : { personRef: { system: SYSTEM, value: w.key } });
    // Keyed by the minister's cabsec key, not the person: a change held before the person is known is superseded once it is.
    const tag = (w: Want) => `${SYSTEM}:${w.key}`;

    for (const w of wants) {
      if (db.mapped.has(w.key)) continue;
      const hint: PersonHint = { system: SYSTEM, value: w.key, name: w.m.name };
      // D-4: a name match saves the cabsec id (an update with no fields). No match is never a new person: every minister
      // sits in a House, under a name the list may write differently ("Krishan Pal" for "Krishan Pal Gurjar"), so an update
      // without an id goes to review with candidates and a human picks the person once (rehearsal, 2026-12-19).
      persons.push({ entityType: "person", op: "update", matchKey: `${SYSTEM}:${w.key}`, ...(w.personId ? { entityId: w.personId } : {}),
        sourceUrl: PAGE, person: hint, group: GROUP, after: {} });
    }

    // Tenures: the PM's is wikidata-offices'; for the three minister ranks the list is the whole Council.
    const ministerPositions = new Set([db.pos.cabinet, db.pos["mos-ic"], db.pos.mos]);
    const wanted = new Set(wants.filter((w) => w.personId && w.m.rank !== "pm").map((w) => `${w.personId}|${w.positionId}`));
    for (const t of db.open) {
      if (!ministerPositions.has(t.positionId) || wanted.has(`${t.personId}|${t.positionId}`) || keep(t.personId)) continue;
      const matchKey = `union-ministers:end:${t.id}`;
      tenureCloses.push({ entityType: "tenure", op: "close", matchKey, entityId: t.id, sourceUrl: PAGE, group: GROUP,
        after: { label: `${t.name}: no longer listed`, endDate: db.waitingEnd.get(matchKey) ?? when } });
    }
    const openKeys = new Set(db.open.map((t) => `${t.personId}|${t.positionId}`));
    for (const w of wants) {
      if (w.m.rank === "pm" || (w.personId && openKeys.has(`${w.personId}|${w.positionId}`))) continue;
      const matchKey = `union-ministers:${w.m.rank}:${tag(w)}`;
      const start = db.waiting.get(matchKey) ?? { startDate: db.first ? FIRST_LOAD.tenure : when, startDateApproximate: !db.first && !dated };
      tenureCreates.push({ entityType: "tenure", op: "create", matchKey, sourceUrl: PAGE, group: GROUP,
        after: { label: label(w), ...whoOf(w), positionId: w.positionId, mechanism: "appointed", ...start, endDate: null } });
    }

    // Portfolios: closed when not listed any more for that person and rank, opened when new. Never rewritten.
    const listed = new Set(wants.flatMap((w) => (w.personId ? w.m.portfolios.map((p) => `${w.personId}|${w.positionId}|${p}`) : [])));
    for (const p of db.portfolios) {
      if (listed.has(`${p.personId}|${p.positionId}|${p.ministry}`) || keep(p.personId)) continue;
      const matchKey = `union-ministers:pf-end:${p.id}`;
      pfCloses.push({ entityType: "portfolio", op: "close", matchKey, entityId: p.id, sourceUrl: PAGE, group: GROUP,
        after: { label: `${p.ministry}: no longer listed for this minister`, endDate: db.waitingEnd.get(matchKey) ?? when } });
    }
    for (const p of db.orphans) pfCloses.push({ entityType: "portfolio", op: "close", matchKey: `union-ministers:pf-end:${p.id}`, entityId: p.id, sourceUrl: PAGE, group: GROUP,
      after: { label: `${p.ministry}: the minister's term has ended`, endDate: p.tenureEnd } });
    const held = new Set(db.portfolios.map((p) => `${p.personId}|${p.positionId}|${p.ministry}`));
    for (const w of wants) for (const ministry of w.m.portfolios) {
      if (w.personId && held.has(`${w.personId}|${w.positionId}|${ministry}`)) continue;
      const matchKey = `union-ministers:pf:${w.m.rank}:${tag(w)}:${ministry}`;
      const start = db.waiting.get(matchKey) ?? { startDate: db.first ? FIRST_LOAD_PORTFOLIO_STARTS[ministry] ?? FIRST_LOAD.portfolio : when, startDateApproximate: !db.first && !dated };
      pfCreates.push({ entityType: "portfolio", op: "create", matchKey, sourceUrl: PAGE, group: GROUP,
        after: { label: label(w, ministry), ...whoOf(w), positionId: w.positionId, ministry, ...start } });
    }
    // Order: a Portfolio closes before its Tenure, and a Tenure exists before its Portfolios.
    return [...persons, ...pfCloses, ...tenureCloses, ...tenureCreates, ...pfCreates];
  },

  countItems: (doc) => (JSON.parse(doc.body) as CouncilList).ministers.length,

  async recordCounts() {
    const db = await stored();
    const minister = new Set([db.pos.cabinet, db.pos["mos-ic"], db.pos.mos]);
    const active = db.open.filter((t) => minister.has(t.positionId)).length + db.portfolios.length;
    return { active, total: active };
  },
};

