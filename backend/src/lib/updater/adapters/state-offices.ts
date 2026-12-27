import { prisma } from "@/lib/db";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { normalizeName } from "../match";
import type { RawDoc, SourceAdapter } from "../types";
import { bareName, dignitaries, nevaGet } from "./neva";
import { DAY } from "./state-rosters";
import { holderProposals, parseHolder, storedMarks, type Body, type Holder, type Office } from "./union-bodies";

// Speaker, Deputy Speaker, Chief Secretary, head of police and State Election Commissioner (Story 9.10): one adapter per
// State or UT. Speakers come from the House's NeVA home page, officers from official pages that show one; any Office of any
// State also from a typed import. An Office no source names stays "not available": a missing card is not a vacancy.

export const OFFICES = {
  speaker: "Speaker", "deputy-speaker": "Deputy Speaker", "chief-secretary": "Chief Secretary", "police-head": "Head of police", "state-election-commissioner": "State Election Commissioner",
} as const;
export type OfficeKey = keyof typeof OFFICES;

type Page = Omit<Body, "key" | "catalogueKey" | "title"> & { office: OfficeKey };
export interface StateConfig { state: string; stateName: string; neva?: { host: string; culture?: string }; pages?: Page[] }

const hi = "hi-IN";
const neva = (house: string, culture?: string) => ({ host: `${house}.neva.gov.in`, ...(culture ? { culture } : {}) });
// Pages read from the VM on 2026-12-27. Without `neva`: Goa, Kerala and Telangana show no Speaker there, Karnataka still
// shows the former Chief Minister. The other official sites refuse the VM (robots.txt), do not answer, or name nobody.
export const STATE_OFFICES: readonly StateConfig[] = [
  { state: "IN-AP", stateName: "Andhra Pradesh", neva: neva("apa") },
  { state: "IN-AR", stateName: "Arunachal Pradesh", neva: neva("arla"), pages: [
    { office: "chief-secretary", url: "https://arunachalpradesh.gov.in/", block: ".official-card", nameOf: ".official-name", titleOf: ".official-designation", titleIs: /^Chief Secretary of Arunachal Pradesh$/i }] },
  { state: "IN-AS", stateName: "Assam", neva: neva("asla", "as-IN") },
  { state: "IN-BR", stateName: "Bihar", neva: neva("bla", hi) },
  { state: "IN-CG", stateName: "Chhattisgarh", neva: neva("chg", hi) },
  { state: "IN-DL", stateName: "Delhi", neva: neva("dla", hi) },
  { state: "IN-GA", stateName: "Goa" },
  { state: "IN-GJ", stateName: "Gujarat", neva: neva("gujarat", "gu-IN"), pages: [
    { office: "state-election-commissioner", url: "https://sec.gujarat.gov.in/", block: "table.left-commis", nameOf: ".commis-name", titleOf: ".commissioner", titleIs: /^State Election Commissioner$/i }] },
  { state: "IN-HP", stateName: "Himachal Pradesh", neva: neva("hpvs", hi), pages: [
    { office: "chief-secretary", url: "https://himachal.nic.in/", block: "#v-pills-cs", nameOf: "p", titleOf: "h3", titleIs: /^Chief Secretary$/i }] },
  { state: "IN-HR", stateName: "Haryana", neva: neva("hrla", hi), pages: [
    { office: "chief-secretary", url: "https://csharyana.gov.in/", block: ".min-photo", nameOf: "p", titleOf: "span", titleIs: /^Chief Secretary, Haryana$/i },
    { office: "police-head", url: "https://haryanapolice.gov.in/", block: ".dg_div", nameOf: ".dp_p1", titleOf: ".dp_p2", titleIs: /^Director General of Police$/i }] },
  { state: "IN-JH", stateName: "Jharkhand", neva: neva("jhla", hi), pages: [
    { office: "chief-secretary", url: "https://www.jharkhand.gov.in/", block: ".item_list", nameOf: "h4", titleOf: "b", titleIs: /^Chief Secretary$/i },
    { office: "police-head", url: "https://jhpolice.gov.in/", block: ".dg-message", nameOf: "span span", titleOf: "a > span", titleIs: /^DGP Jharkhand\b/i }] },
  { state: "IN-JK", stateName: "Jammu & Kashmir", neva: neva("jkla") },
  { state: "IN-KA", stateName: "Karnataka" },
  { state: "IN-KL", stateName: "Kerala", pages: [
    { office: "state-election-commissioner", url: "https://sec.kerala.gov.in/public/know_more", block: "body", nameOf: "p.fs-4.text-light", titleOf: "p.fs-4.text-light + p.fs-4.text-light", titleIs: /^State Election Commissioner, Kerala$/i,
      since: /assumed office as the \w+ State Election Commissioner of Kerala on (\d{1,2})(?:st|nd|rd|th)? (\w+),? (\d{4})/i }] },
  { state: "IN-MH", stateName: "Maharashtra", neva: neva("mhla", "mr-IN") },
  { state: "IN-ML", stateName: "Meghalaya", neva: neva("mgla") },
  { state: "IN-MN", stateName: "Manipur", neva: neva("manipur"), pages: [
    { office: "chief-secretary", url: "https://manipur.gov.in/?page_id=19572", block: ".entry-content", nameOf: "strong", titleOf: "p:last-of-type", titleIs: /^Chief Secretary, Manipur$/i }] },
  { state: "IN-MP", stateName: "Madhya Pradesh", neva: neva("mpla", hi), pages: [
    { office: "police-head", url: "https://mppolice.gov.in/", block: ".dgp-body-modern", nameOf: ".dgp-name", titleOf: ".dgp-designation", titleIs: /^Director General of Police, MP$/i }] },
  { state: "IN-MZ", stateName: "Mizoram", neva: neva("mizo") },
  { state: "IN-NL", stateName: "Nagaland", neva: neva("nagaland"), pages: [
    { office: "chief-secretary", url: "https://nagaland.gov.in/", block: ".min-w-0", nameOf: "a", titleOf: "p", titleIs: /^Chief Secretary of Nagaland$/i }] },
  { state: "IN-OD", stateName: "Odisha", neva: neva("odisha", "or-IN"), pages: [
    { office: "state-election-commissioner", url: "https://sec.odisha.gov.in/Landing/AUPresentCommissionerProfile", block: ".card", nameOf: "h2:nth-of-type(1)", titleOf: "h2:nth-of-type(2)", titleIs: /^State Election Commissioner, Odisha$/i }] },
  { state: "IN-PB", stateName: "Punjab", neva: neva("pvs", "pa-IN"), pages: [
    { office: "state-election-commissioner", url: "https://sec.punjab.gov.in/", block: ".image-box .text", nameOf: "h5", titleOf: "h4", titleIs: /^State Election Commissioner, Punjab$/i }] },
  { state: "IN-PY", stateName: "Puducherry", neva: neva("puddu") },
  { state: "IN-RJ", stateName: "Rajasthan", neva: neva("raj", hi) },
  { state: "IN-SK", stateName: "Sikkim", neva: neva("sikkim"), pages: [
    { office: "chief-secretary", url: "https://sikkim.gov.in/", block: ".text-primary", nameOf: "h5", titleOf: "span", titleIs: /^Chief Secretary$/i }] },
  { state: "IN-TN", stateName: "Tamil Nadu", neva: neva("tnla") },
  { state: "IN-TR", stateName: "Tripura", neva: neva("tripura", "bn-IN"), pages: [
    { office: "chief-secretary", url: "https://tripura.gov.in/", block: ".member", nameOf: "h4", titleOf: "span", titleIs: /^Chief Secretary$/i },
    { office: "state-election-commissioner", url: "https://sec.tripura.gov.in/", block: ".about-img-t", nameOf: "h6", titleOf: "p", titleIs: /^State Election Commissioner$/i }] },
  { state: "IN-TS", stateName: "Telangana" },
  { state: "IN-UK", stateName: "Uttarakhand", neva: neva("utkh", hi), pages: [
    { office: "state-election-commissioner", url: "https://sec.uk.gov.in/", block: ".MinisterProfile", nameOf: "h3", titleOf: "h2", titleIs: /^State Election Commissioner, Uttarakhand$/i }] },
  { state: "IN-UP", stateName: "Uttar Pradesh", neva: neva("upvs", hi), pages: [
    { office: "police-head", url: "https://uppolice.gov.in/", block: ".dgp-photo", nameOf: "p", titleOf: "span:last-of-type", titleIs: /^D\.G\.P\. U\.P\.$/i }] },
  { state: "IN-WB", stateName: "West Bengal", neva: neva("wbla", "bn-IN") },
  { state: "IN-AN", stateName: "Andaman & Nicobar" },
  { state: "IN-CH", stateName: "Chandigarh" },
  { state: "IN-DH", stateName: "Dadra & Nagar Haveli and Daman & Diu" },
  { state: "IN-LA", stateName: "Ladakh" },
  { state: "IN-LD", stateName: "Lakshadweep" },
];

export interface StateHolder extends Holder { body: OfficeKey; /** The page it was read from; an import's own document otherwise. */ url?: string }
export interface StateHolders { state: string; holders: StateHolder[]; stored?: string[] }

const words = (n: string) => new Set(normalizeName(n).split(" ").filter((w) => w.length > 1));
/** "Chandrababu Naidu Nara" is "Nara Chandrababu Naidu", "Joseph Vijay C." is "C. Joseph Vijay": two full words in common, or the only one. */
export function sameName(a: string, b: string): boolean {
  const A = words(a), B = words(b), common = Array.from(A).filter((w) => B.has(w)).length;
  return common >= Math.min(2, A.size, B.size) && common > 0;
}

/** Speaker and Deputy Speaker from the House's home page, refused while it shows another Chief Minister than the stored one: the page is behind. */
export function parseSpeakers(c: StateConfig, html: string, storedCm: string | null): StateHolder[] {
  const cards = dignitaries(html), of = (t: string) => cards.filter((x) => x.title === t);
  const tag = `state-offices ${c.state}`, url = `https://${c.neva!.host}/`;
  if (of("speaker").length !== 1 || of("deputy speaker").length > 1) throw new Error(`${tag}: ${of("speaker").length} Speakers and ${of("deputy speaker").length} Deputy Speakers on ${url}`);
  const cm = of("chief minister")[0]?.name;
  if (storedCm && (!cm || !sameName(cm, storedCm))) throw new Error(`${tag}: ${url} shows ${cm ?? "no one"} as Chief Minister, the stored one is ${storedCm}: the page is out of date`);
  return [{ body: "speaker", name: of("speaker")[0].name, url }, ...of("deputy speaker").map((d) => ({ body: "deputy-speaker" as const, name: d.name, url }))];
}

const fileSchema = z.object({ state: z.string(), holders: z.array(z.object({
  office: z.enum(Object.keys(OFFICES) as [OfficeKey, ...OfficeKey[]]), name: z.string().min(1).max(200), since: DAY.optional(),
}).strict()).min(1) }).strict();

/** Typed holders from one official document: only the Offices named are touched. */
export function parseHoldersJson(c: StateConfig, body: string): StateHolders {
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { throw new Error(`state-offices ${c.state}: not JSON`); }
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error(`state-offices ${c.state}: ${r.error.issues[0].path.join(".") || "body"}: ${r.error.issues[0].message}`);
  if (r.data.state !== c.state) throw new Error(`state-offices ${c.state}: a file of ${r.data.state}`);
  const offices = r.data.holders.map((h) => h.office);
  if (new Set(offices).size !== offices.length) throw new Error(`state-offices ${c.state}: an Office is named twice`);
  return { state: c.state, holders: r.data.holders.map((h) => ({ body: h.office, name: bareName(h.name), ...(h.since ? { startDate: h.since } : {}) })) };
}

const idOf = (c: StateConfig) => `state-offices-${c.state.toLowerCase()}`;
/** One id system per Office of a State: a namesake in another Office is not this person. */
export const systemOf = (state: string, office: OfficeKey) => `state-office-${state.toLowerCase()}-${office}`;
const officeOf = (c: StateConfig, o: OfficeKey, url: string): Office => ({
  key: o, catalogueKey: `state.${c.state}.${o}`, title: `${OFFICES[o]}, ${c.stateName}`, url, ...(o === "speaker" || o === "deputy-speaker" ? { mechanism: "elected" as const } : {}) });

const ref = z.object({ system: z.string().regex(/^state-office-in-[a-z-]+$/), value: z.string() }).strict();
const schema = z.union([
  proposalSchema("person", "create", z.object({ name: z.string() }).strict(), true),
  proposalSchema("person", "update", z.object({}).strict(), true),
  proposalSchema("tenure", "create", z.object({
    label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), mechanism: z.enum(["elected", "appointed"]),
    startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
  }).strict()),
  proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
]);

export function stateOfficesAdapter(c: StateConfig): SourceAdapter {
  const id = idOf(c), home = c.neva ? `https://${c.neva.host}/` : c.pages?.[0].url ?? "";

  async function withStored(x: StateHolders): Promise<string> {
    x.stored = (await Promise.all(x.holders.map(async (h) => (await storedMarks(officeOf(c, h.body, ""), h.name, id, systemOf(c.state, h.body))).map((m) => `${h.body}:${m}`)))).flat();
    return JSON.stringify(x);
  }
  async function storedCm(): Promise<string | null> {
    const office = await prisma.position.findFirst({ where: { catalogueKey: `state.${c.state}.chief-minister` }, select: { id: true } });
    const t = office && await prisma.tenure.findFirst({ where: { positionId: office.id, endDate: null }, select: { personId: true } });
    return t ? (await prisma.person.findUnique({ where: { id: t.personId }, select: { name: true } }))?.name ?? null : null;
  }

  return {
    id, scraperSource: "STATE_PORTAL", schema,
    cadence: "45 5 * * 5", // weekly (D34), Friday
    expansion: true, reviewNewIds: true, expectsItems: true,
    importTypes: ["json"],
    ...(home ? {} : { importOnly: true }),
    async importBody(body: string) {
      try { return await withStored(parseHoldersJson(c, body)); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not a holders file`); }
    },
    // shortcut: one page that fails, fails the State's run (its other Offices wait); a document per page when that happens often.
    async fetch(): Promise<RawDoc[]> {
      if (!home) throw new Error(`${id}: load it by import (/admin/imports)`);
      const holders: StateHolder[] = c.neva ? parseSpeakers(c, await nevaGet(c.neva), await storedCm()) : [];
      for (const p of c.pages ?? []) {
        const html = (await httpGet(p.url, "text/html")).body;
        holders.push({ ...parseHolder({ ...p, ...officeOf(c, p.office, p.url) }, html, bareName), body: p.office, url: p.url });
      }
      return [{ key: "holders", url: home, body: await withStored({ state: c.state, holders }), contentType: "application/json" }];
    },
    async parse(doc: RawDoc) {
      const x = JSON.parse(doc.body) as StateHolders;
      if (x.state !== c.state) throw new ImportInvalid(`${id}: a file of another State`);
      const all = await Promise.all(x.holders.map((h) => holderProposals(officeOf(c, h.body, h.url ?? doc.url), h, id, systemOf(c.state, h.body))));
      return all.flat();
    },
    countItems: (doc) => (JSON.parse(doc.body) as StateHolders).holders.length,
    async recordCounts() {
      const positions = await prisma.position.findMany({ where: { catalogueKey: { in: Object.keys(OFFICES).map((o) => `state.${c.state}.${o}`) } }, select: { id: true } });
      const active = await prisma.tenure.count({ where: { positionId: { in: positions.map((p) => p.id) }, endDate: null } });
      return { active, total: active };
    },
  };
}

export const stateOffices: SourceAdapter[] = STATE_OFFICES.map(stateOfficesAdapter);
