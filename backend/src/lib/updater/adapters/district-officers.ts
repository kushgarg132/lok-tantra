import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import * as cheerio from "cheerio";
import { z } from "zod";
import { DISTRICT_OFFICES } from "../apply/district";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { RawDoc, SourceAdapter } from "../types";
import SITES from "./district-officers/sites.json";
import { bareName } from "./neva";
import { sameName, STATE_OFFICES } from "./state-offices";
import { DAY } from "./state-rosters";
import { confirmedTenure, holderProposals, storedMarks, type Holder, type Office } from "./union-bodies";

// District officers (Stories 11.4, 11.5): the Collector and the head of police from each District's official site, the
// Principal District Judge from its court's site. One adapter per State, one entry per State in district-officers/sites.json.
// Nearly all of these sites run on NIC's S3WaaS, so one set of selectors reads them. A District is found by its name or alias
// in its State (LGD, Story 11.1); this feed never makes one. An Office no page names stays "not available".

const log = createLogger("UPDATER");

const host = z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.(nic|gov)\.in$/);
export const configSchema = z.object({
  state: z.string().regex(/^IN-[A-Z]{2}$/), stateName: z.string(),
  /** Weekly (D34): minute hour * * weekday, spread over the week. */
  cadence: z.string(),
  /** Page layout, S3WaaS when absent. */
  layout: z.literal("odisha").optional(),
  sites: z.array(z.object({ /** The District's name as the national directory (igod.gov.in) writes it, and other spellings. */ names: z.array(z.string()).min(1), site: host.optional(), court: host.optional() }).strict()),
}).strict();
export type DistrictConfig = z.infer<typeof configSchema>;
type Site = DistrictConfig["sites"][number];
export const DISTRICT_CONFIGS: readonly DistrictConfig[] = z.array(configSchema).parse(SITES);

/** `name` and `title` lie side by side in one card; some sites swap them, so both are tried. */
const LAYOUTS = {
  s3waas: { home: "/", name: ".Pname", title: ".Pdesg", list: ".whoswho table", date: "p:contains('Last Updated') strong" },
  odisha: { home: "/en", name: ".district-head-designation", title: ".district-head-name", list: "table.views-table", date: "div:contains('Last Updated') > time" },
};

type Role = (typeof DISTRICT_OFFICES)[number][0];
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

const NOT_HEAD = /\b(additional|add|addl|addi|adl|upper|asst|asstt|assistant|deputy collector|joint|sub|sdm|sdo|adm|dy|divisional|in ?charge|i c|fac|former|ex|acting|pa to|collectorate|chief judicial)\b/;
/** The Office a printed title names, or null. "SP, <another place>" is the head of a police district, not of this District. */
export function roleOf(title: string, names: readonly string[]): Role | null {
  const t = flat(title.toLowerCase().replace(/hon[^a-z\s]*ble|\bhon\b\.?/g, " ").replace(/&/g, " and ").replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1").replace(/[^a-z]+/g, " "));
  if (!t || NOT_HEAD.test(t)) return null;
  if (/^(the )?((principal|prl|pr) )?(district|dist|distt) (and )?(sessions? )?judge\b/.test(t)) return "principal-judge";
  const police = /^((senior|sr|district) )?(super\w*tend\w* of police|s ?s? ?p)\b|^commissioner of police\b/;
  if (police.test(t)) {
    let rest = letters(t.replace(police, " ").replace(/\b(district|distt|dist|ssp|sp)\b/g, " "));
    for (const n of names) rest = rest.replace(letters(n), "");
    return rest ? null : "police-head";
  }
  if (/\bpolice\b/.test(t)) return null;
  return /\b(district magistrate|collector|deputy commiss?ioner|dm|dc)\b/.test(t) ? "collector" : null;
}

const PREFIX = /^(the|ips|ias|tr|kum(?!\s+kum)|pi|pu|hon[^a-z\s]*ble|hon|honou?rable|judge|shri|sri|smt|smti|shrimati|sushri|sh|km|ku|kumari|thiru|thirumathi|tmt|selvi|selvan|dr|prof|mr|mrs|ms|miss|er)\b\.?[\s.,]*/i;
/** The person's name in a card or cell, or null: a vacant post, a title in its place, a name not in English. */
export function officerName(raw: string): string | null {
  let s = flat(raw.replace(/[‘’`]/g, "'")).replace(/\b[swdc]\/o\b.*$/i, "")
    .replace(/[\s.,]+([MB]\.\s?(A|L|Sc|Com)|LL\.?\s?[BM])\.?\s*,.*$/i, "") // degrees
    .replace(/\s*[,(–].*$/, "").replace(/\s+-\s+.*$/, "")
    .replace(/[\s.-]+[Il]\.?\s?[APFR]\.?\s?S\b\.?.*$/, "") // the service
    .replace(/[\s.,-]+(?:[A-Z]{1,2}[CP]S|JKAS)\.?$/, "") // a State service: APCS, NPS
    .replace(/\s*(-|\bno\.?\s*)\s*(I{1,3}|IV|VI{0,3})$/i, ""); // "Garg-II": the court's own number for namesakes
  while (PREFIX.test(s)) s = s.replace(PREFIX, "");
  s = s.replace(/([A-Za-z]{2})[\s.]+$/, "$1").trim();
  if (letters(s).length < 3 || /\b(justice|magistrate|judge|collector|police|commissioner|superintendent|vacant|officer|office|district|post)\b/i.test(s) || /^(sp|ssp|dm|dc)\b/i.test(s)) return null;
  try { return bareName(s); } catch { return null; }
}

/** The page's own "Last Updated" day (dd.mm.yyyy, or a <time>), when it is a real one and not in the future. */
function updatedOn($: cheerio.CheerioAPI, sel: string): string | undefined {
  const el = $(sel).last(), m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(flat(el.text()));
  const day = m ? `${m[3]}-${m[2]}-${m[1]}` : (el.attr("datetime") ?? "").slice(0, 10);
  return DAY.safeParse(day).success ? day : undefined;
}

export interface Officer { office: Role; name: string; url?: string; updated?: string; startDate?: string }
interface Found { role: Role; name: string }

/** The one person named for `role`; null when there is none or the page names several. */
const only = (found: Found[], role: Role): string | null => {
  const names = found.filter((f) => f.role === role).map((f) => f.name);
  return names.length && names.every((n) => sameName(n, names[0])) ? names[0] : null;
};

/** The cards of a home page. */
export function readCards($: cheerio.CheerioAPI, c: Pick<DistrictConfig, "layout">, names: readonly string[]): Found[] {
  const l = LAYOUTS[c.layout ?? "s3waas"];
  return $(l.name).toArray().flatMap((el) => {
    const a = flat($(el).text()), b = flat($(el).parent().find(l.title).first().text());
    const [role, who] = roleOf(b, names) ? [roleOf(b, names), a] : [roleOf(a, names), b];
    const name = role && officerName(who);
    return role && name ? [{ role, name }] : [];
  });
}

/** The rows of a "Who's Who" page. Its phone, email and address columns are never read. */
export function readList($: cheerio.CheerioAPI, c: Pick<DistrictConfig, "layout">, names: readonly string[]): Found[] {
  return $(LAYOUTS[c.layout ?? "s3waas"].list).toArray().flatMap((table) => {
    const head = $(table).find("thead th").toArray().map((th) => flat($(th).text()).toLowerCase());
    const n = head.indexOf("name"), t = head.indexOf("designation");
    if (n < 0 || t < 0) return [];
    return $(table).find("tbody tr").toArray().flatMap((tr) => {
      const td = $(tr).find("td"), role = roleOf($(td.get(t)).text(), names), name = role && officerName($(td.get(n)).text());
      return role && name ? [{ role, name }] : [];
    });
  });
}

/** The page's title must not name another State: some Districts share a name (Bilaspur, Hamirpur, Pratapgarh). */
function checkState($: cheerio.CheerioAPI, c: DistrictConfig, url: string) {
  const title = flat($("title").first().text());
  const other = STATE_OFFICES.find((s) => s.state !== c.state && new RegExp(`\\b${s.stateName}\\b`, "i").test(title));
  if (other && !new RegExp(`\\b${c.stateName}\\b`, "i").test(title)) throw new Error(`district-officers ${c.state}: ${url} is a site of ${other.stateName}`);
}

async function page(url: string) { return cheerio.load((await httpGet(url, "text/html")).body); }

async function readOffice(c: DistrictConfig, s: Site): Promise<Officer[]> {
  const l = LAYOUTS[c.layout ?? "s3waas"];
  let url = `https://${s.site}${l.home}`, $ = await page(url);
  const en = $("link[rel=alternate][hreflang^=en]").attr("href");
  if (en && !c.layout && en !== url && /^https:\/\/[a-z0-9.-]+\.(nic|gov)\.in\//.test(en)) { url = en; $ = await page(url); }
  checkState($, c, url);
  const cards = readCards($, c, s.names), collector = only(cards, "collector"), police = only(cards, "police-head");
  const updated = updatedOn($, l.date);
  const out: Officer[] = collector ? [{ office: "collector", name: collector, url, ...(updated ? { updated } : {}) }] : [];
  if (police) return [...out, { office: "police-head", name: police, url, ...(updated ? { updated } : {}) }];
  // The list is often years older than the home page: used only while it names the same Collector.
  const link = $("a[href]").toArray().map((a) => $(a).attr("href")!).find((h) => /who.{0,6}who/i.test(h));
  const list = link && new URL(link, url);
  if (!collector || !list || list.host !== new URL(url).host) return out;
  list.protocol = "https:";
  const who = await page(list.href), rows = readList(who, c, s.names), head = only(rows, "police-head");
  // Its "Last Updated" is not stored: lists that name today's Collector still print 2018.
  if (head && rows.some((r) => r.role === "collector" && sameName(r.name, collector))) out.push({ office: "police-head", name: head, url: list.href });
  return out;
}

async function readCourt(c: DistrictConfig, s: Site): Promise<Officer[]> {
  const url = `https://${s.court}/`, $ = await page(url);
  checkState($, c, url);
  const name = only(readCards($, {}, s.names), "principal-judge"), updated = updatedOn($, LAYOUTS.s3waas.date);
  return name ? [{ office: "principal-judge", name, url, ...(updated ? { updated } : {}) }] : [];
}

/** What the two sites of a District say. A page that cannot be read leaves its Offices out; its error goes to `errors`. */
export async function readDistrict(c: DistrictConfig, s: Site, errors: Error[]): Promise<Officer[]> {
  const out: Officer[] = [];
  for (const read of [...(s.site ? [readOffice] : []), ...(s.court ? [readCourt] : [])]) {
    try { out.push(...await read(c, s)); } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))); }
  }
  return out;
}

interface District { code: string; name: string; names: Set<string> }
/** The State's current Districts with every name they are known by. */
async function districtsOf(state: string): Promise<District[]> {
  const rows = await prisma.jurisdiction.findMany({ where: { kind: "DISTRICT", validTo: null, parent: { code: state } }, select: { code: true, name: true, aliases: { select: { name: true } } } });
  return rows.map((d) => ({ code: d.code, name: d.name, names: new Set([d.name, ...d.aliases.map((a) => a.name)].map(letters)) }));
}

/** Each District's site, by name: a District two sites name, or a site two Districts name, is left out. */
export function matchSites(sites: readonly Site[], districts: readonly District[]) {
  const hits = (s: Site) => districts.filter((d) => s.names.some((n) => d.names.has(letters(n))));
  const all = sites.flatMap((s) => { const h = hits(s); return h.length === 1 ? [{ site: s, district: h[0] }] : []; });
  return all.filter((m) => all.filter((x) => x.district === m.district).length === 1);
}

export interface DistrictOfficers { state: string; holders: (Officer & { district: string })[]; stored?: string[] }

const fileSchema = z.object({ state: z.string(), holders: z.array(z.object({
  district: z.string().min(1).max(100), office: z.enum(["collector", "police-head", "principal-judge"]), name: z.string().min(1).max(200), since: DAY.optional(),
}).strict()).min(1) }).strict();

/** Typed holders from one official document; `district` is an LGD code or a name on record. */
export function parseOfficersJson(c: DistrictConfig, body: string, districts: readonly District[]): DistrictOfficers {
  const bad = (why: string) => new Error(`district-officers ${c.state}: ${why}`);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { throw bad("not JSON"); }
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw bad(`${r.error.issues[0].path.join(".") || "body"}: ${r.error.issues[0].message}`);
  if (r.data.state !== c.state) throw bad(`a file of ${r.data.state}`);
  const holders = r.data.holders.map((h, i) => {
    const hit = districts.filter((d) => d.code === h.district || d.names.has(letters(h.district)));
    if (hit.length !== 1) throw bad(`holders.${i}: ${hit.length ? "two Districts have" : "no District on record has"} this name or code`);
    const name = officerName(h.name);
    if (!name) throw bad(`holders.${i}: no name in English`);
    return { district: hit[0].code, office: h.office, name, ...(h.since ? { startDate: h.since } : {}) };
  });
  if (new Set(holders.map((h) => `${h.district} ${h.office}`)).size !== holders.length) throw bad("an Office is named twice");
  return { state: c.state, holders };
}

/** One id system per Office of a District: a namesake in another Office is not this person. */
export const systemOf = (district: string, office: Role) => `district-office-${district.toLowerCase()}-${office}`;
const officeOf = (h: { district: string; office: Role }, url: string): Office => ({
  key: `${h.district}:${h.office}`, catalogueKey: `district.${h.district}.${h.office}`, title: DISTRICT_OFFICES.find((o) => o[0] === h.office)![2], url });
const holderOf = (h: Officer & { district: string }): Holder => ({ body: h.office, name: h.name, ...(h.startDate ? { startDate: h.startDate } : {}) });

const ref = z.object({ system: z.string().regex(/^district-office-lgd-\d+-[a-z-]+$/), value: z.string() }).strict();
const schema = z.union([
  proposalSchema("person", "create", z.object({ name: z.string() }).strict(), true),
  proposalSchema("person", "update", z.object({}).strict(), true),
  proposalSchema("tenure", "create", z.object({
    label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), mechanism: z.literal("appointed"),
    startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
  }).strict()),
  proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
]);

/** Districts read at the same time: they are different hosts, and httpGet keeps each host to one request a second. */
const AT_ONCE = 5;

export function districtOfficersAdapter(c: DistrictConfig): SourceAdapter {
  const id = `district-officers-${c.state.toLowerCase()}`;
  const where = { layer: "DISTRICT" as const, jurisdiction: { validTo: null, parent: { code: c.state } } };
  async function withStored(x: DistrictOfficers): Promise<string> {
    x.stored = (await Promise.all(x.holders.map(async (h) => (await storedMarks(officeOf(h, ""), h.name, id, systemOf(h.district, h.office))).map((m) => `${h.district}:${h.office}:${m}`)))).flat();
    return JSON.stringify(x);
  }
  return {
    id, scraperSource: "STATE_PORTAL", schema, cadence: c.cadence,
    expansion: true,
    reviewNewPeople: true, // hundreds of names a State: held without a failed check, for the spot-check of the State's group
    expectsItems: true,
    importTypes: ["json"],
    // No District on record (LGD's file is not loaded yet): nothing to do, no run and no alert (Story 10.7).
    due: async () => (await prisma.jurisdiction.count({ where: { kind: "DISTRICT", validTo: null, parent: { code: c.state } } })) > 0,
    async importBody(body: string) {
      try { return await withStored(parseOfficersJson(c, body, await districtsOf(c.state))); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not a holders file`); }
    },

    async fetch(): Promise<RawDoc[]> {
      const districts = await districtsOf(c.state), matched = matchSites(c.sites, districts), errors: Error[] = [], docs: RawDoc[] = [];
      if (!districts.length) return [];
      for (let i = 0; i < matched.length; i += AT_ONCE) {
        docs.push(...(await Promise.all(matched.slice(i, i + AT_ONCE).map(async ({ site, district }): Promise<RawDoc[]> => {
          const holders = (await readDistrict(c, site, errors)).map((h) => ({ ...h, district: district.code }));
          return holders.length ? [{ key: district.code, url: `https://${site.site ?? site.court}/`, body: await withStored({ state: c.state, holders }), contentType: "application/json" }] : [];
        }))).flat());
      }
      const read = new Set(docs.map((d) => d.key)), unread = districts.filter((d) => !read.has(d.code)).map((d) => d.name);
      if (unread.length || errors.length) log.warn("districts not read", { adapterId: id, districts: districts.length, unread, errors: errors.map((e) => e.message) });
      // One District's site down is normal; none readable is a broken feed.
      if (!docs.length) throw errors[0] ?? new Error(`${id}: no officer found on the sites of ${matched.length} of ${districts.length} Districts`);
      return docs;
    },

    async parse(doc: RawDoc) {
      const x = JSON.parse(doc.body) as DistrictOfficers;
      if (x.state !== c.state) throw new ImportInvalid(`${id}: a file of another State`);
      const all = await Promise.all(x.holders.map((h) => holderProposals(officeOf(h, h.url ?? doc.url), holderOf(h), id, systemOf(h.district, h.office))));
      return all.flat().map((p) => ({ ...p, group: c.stateName }));
    },
    // One District read, whatever its page names: a card that goes missing must not hold the State's run.
    countItems: () => 1,

    async checkedScope(doc: RawDoc) {
      const rows = await Promise.all((JSON.parse(doc.body) as DistrictOfficers).holders.map(async (h) => {
        const t = await confirmedTenure(officeOf(h, ""), h.name, id, systemOf(h.district, h.office));
        return t ? [{ ...t, ...(h.updated ? { sourceUpdatedAt: h.updated } : {}) }] : [];
      }));
      return { entityType: "tenure" as const, rows: rows.flat() };
    },
    async recordCounts() {
      const active = await prisma.tenure.count({ where: { position: where, endDate: null } });
      return { active, total: active };
    },
  };
}

export const districtOfficers: SourceAdapter[] = DISTRICT_CONFIGS.map(districtOfficersAdapter);
