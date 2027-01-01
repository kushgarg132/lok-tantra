import { prisma } from "@/lib/db";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { memberList, nevaGet } from "./neva";
import { cleanName, DAY } from "./state-rosters";
import { matchKey } from "./union-ministers";

// Members of the six Legislative Councils (Story 10.12), one adapter per State. A seat is a numbered slot under the State, as
// in the Rajya Sabha: no source says which vacancy a member filled. The lists carry no dates of election.

export interface CouncilConfig { state: string; stateName: string; seats: number; url: string; /** The Council's site on NeVA; without it the State is loaded by import only. */ host?: string; culture?: string }
const LIST = "/ContactDirectory/FetchMembersList?MLT=16&MSLT=1&Assemblyid="; // "Members of the present Council"
export const COUNCILS: readonly CouncilConfig[] = [
  { state: "IN-AP", stateName: "Andhra Pradesh", seats: 58, host: "apc.neva.gov.in", url: "https://apc.neva.gov.in/ContactDirectory/MenuContactDirec" },
  { state: "IN-BR", stateName: "Bihar", seats: 75, host: "blc.neva.gov.in", culture: "hi-IN", url: "https://blc.neva.gov.in/ContactDirectory/MenuContactDirec" },
  { state: "IN-UP", stateName: "Uttar Pradesh", seats: 100, host: "uplc.neva.gov.in", culture: "hi-IN", url: "https://uplc.neva.gov.in/ContactDirectory/MenuContactDirec" },
  // Import only (2026-12-27): Karnataka's NeVA list has 76 rows for 75 seats, former members among them; Maharashtra's is
  // empty and Telangana's has one member; their own sites refuse the VM or publish no current list.
  // Typed from Wikipedia since 2027-01-01 (owner's decision), and the Source row says so.
  { state: "IN-KA", stateName: "Karnataka", seats: 75, url: "https://en.wikipedia.org/wiki/Karnataka_Legislative_Council" },
  { state: "IN-MH", stateName: "Maharashtra", seats: 78, url: "https://en.wikipedia.org/wiki/Maharashtra_Legislative_Council" },
  { state: "IN-TS", stateName: "Telangana", seats: 40, url: "https://en.wikipedia.org/wiki/Telangana_Legislative_Council" },
];

/** `id`: the member's number on NeVA (Bihar has two members of one name); a typed row is known by its name. `seat`: who elected them, for the reviewer. */
export interface CouncilRow { id?: string; seat?: string; name: string; party?: string; nominated?: true; since?: string }
export interface Council { state: string; rows: CouncilRow[]; stored?: string[] }

const PARTY: Record<string, string> = { "janta dal (united)": "Janata Dal (United)", "rashtriya janta dal": "Rashtriya Janata Dal", "jansuraj pary": "Jansuraj Party" };
/** "BHARATIYA JANATA PARTY" -> "Bharatiya Janata Party"; the spelling the other feeds use where the site's differs. */
const partyName = (s: string) => PARTY[s.toLowerCase()] ?? (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(-])[a-z]/g, (m) => m.toUpperCase()) : s);
const keyOf = (r: CouncilRow) => (r.id ? `neva-${r.id}` : matchKey(r.name));
const CONTACT = /@|\d{4,}/;

/** A list that no longer reads throws: more members than seats, under 80% of them, a name twice or one shaped like contact data. */
function check(c: CouncilConfig, rows: CouncilRow[]): Council {
  const tag = `council-members ${c.state}`, min = Math.ceil(c.seats * 0.8);
  if (rows.length < min || rows.length > c.seats) throw new Error(`${tag}: ${rows.length} members, expected ${min}-${c.seats}`);
  const keys = rows.map(keyOf), twice = keys.find((k, i) => !k || keys.indexOf(k) !== i);
  if (twice !== undefined) throw new Error(`${tag}: two members share the key "${twice}", or a name is empty`);
  if (rows.some((r) => CONTACT.test(r.name) || CONTACT.test(r.party ?? ""))) throw new Error(`${tag}: a name or party looks like contact data`);
  return { state: c.state, rows };
}

export const parseNeva = (c: CouncilConfig, html: string): Council => check(c, memberList(html).map((m) => ({
  id: m.id, name: m.name, ...(m.seat ? { seat: m.seat } : {}), ...(m.party ? { party: partyName(m.party) } : {}), ...(/^nominated/i.test(m.seat) ? { nominated: true as const } : {}) })));

const fileSchema = z.object({ state: z.string(), members: z.array(z.object({
  id: z.string().regex(/^\d{1,6}$/).optional(), seat: z.string().min(1).max(200).optional(), // as NeVA prints them, for a list taken from there
  name: z.string().min(1).max(200), party: z.string().min(1).max(200).optional(), nominated: z.literal(true).optional(), since: DAY.optional(),
}).strict()).min(1) }).strict();

/** The whole Council typed from an official list. */
export function parseCouncilJson(c: CouncilConfig, body: string): Council {
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { throw new Error(`council-members ${c.state}: not JSON`); }
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error(`council-members ${c.state}: ${r.error.issues[0].path.join(".") || "body"}: ${r.error.issues[0].message}`);
  if (r.data.state !== c.state) throw new Error(`council-members ${c.state}: a list of ${r.data.state}`);
  return check(c, r.data.members.map((m) => ({ ...m, name: cleanName(m.name).name })));
}

export const systemOf = (state: string) => `council-member-${state.toLowerCase()}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side of one Council, read only. */
async function stored(c: CouncilConfig, id: string) {
  const [seats, mapped, proposals] = await Promise.all([
    prisma.position.findMany({ where: { institution: { slug: "state-legislative-council" }, seatNo: { not: null }, jurisdiction: { code: c.state } }, select: { id: true, seatNo: true } }),
    prisma.externalId.findMany({ where: { system: systemOf(c.state), entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.changeProposal.findMany({ where: { source: id, status: { in: ["NEEDS_REVIEW", "REJECTED"] } }, select: { matchKey: true, entityType: true, op: true, status: true, after: true } }),
  ]);
  if (seats.length !== c.seats) throw new ImportInvalid(`${id}: ${seats.length} of ${c.seats} seats stored: run prisma/seed-council-seats.ts first`);
  const open = await prisma.tenure.findMany({ where: { positionId: { in: seats.map((s) => s.id) }, endDate: null }, select: { id: true, personId: true, positionId: true, partyName: true } });
  const persons = open.length ? await prisma.person.findMany({ where: { id: { in: open.map((t) => t.personId) } }, select: { id: true, name: true } }) : [];
  const waiting = proposals.filter((p) => p.status === "NEEDS_REVIEW" && p.entityType === "tenure");
  return {
    seats: [...seats].sort((a, b) => a.seatNo! - b.seatNo!).map((s) => s.id),
    mapped: new Map(mapped.map((m) => [m.value, m.entityId])),
    numbered: new Set(mapped.filter((m) => m.value.startsWith("neva-")).map((m) => m.entityId)),
    open: open.map((t) => ({ ...t, name: persons.find((p) => p.id === t.personId)?.name ?? "" })),
    rejected: new Set(proposals.filter((p) => p.status === "REJECTED" && p.entityType === "person").map((p) => p.matchKey)),
    /** What the queue already says about a term, so a change still in review keeps its seat and dates. */
    waiting: new Map(waiting.map((w) => [w.matchKey, w.after as { positionId?: string; startDate?: string; endDate?: string }])),
  };
}

const ref = z.object({ system: z.string().regex(/^council-member-in-[a-z]{2}$/), value: z.string() }).strict();
const schema = z.union([
  proposalSchema("person", "create", z.object({ name: z.string(), stateCode: z.string() }).strict(), true),
  proposalSchema("person", "update", z.object({}).strict(), true),
  proposalSchema("tenure", "create", z.object({
    label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), partyName: z.string().optional(),
    mechanism: z.enum(["elected", "nominated"]), startDate: z.string(), startDateApproximate: z.boolean(), endDate: z.null(),
  }).strict()),
  proposalSchema("tenure", "update", z.object({ label: z.string(), partyName: z.string() }).strict()),
  proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
]);

export function councilAdapter(c: CouncilConfig): SourceAdapter {
  const id = `council-members-${c.state.toLowerCase()}`;
  const group = `${c.stateName} Legislative Council`;

  /** What is stored is part of the document: an approval changes it, so the same list is parsed again (as state-rosters). */
  async function withStored(council: Council): Promise<string> {
    const db = await stored(c, id);
    council.stored = [...Array.from(db.mapped, ([v, p]) => `map:${v}:${p}`), ...db.open.map((t) => `tenure:${t.id}:${t.partyName ?? ""}`), ...Array.from(db.rejected, (k) => `rejected:${k}`)].sort();
    return JSON.stringify(council);
  }

  async function parse(doc: RawDoc): Promise<Proposal[]> {
    const council = JSON.parse(doc.body) as Council;
    if (council.state !== c.state) throw new ImportInvalid(`${id}: a list of another State`);
    const db = await stored(c, id);
    const sourceUrl = doc.url || c.url, today = ymd(new Date());
    const persons: Proposal[] = [], closes: Proposal[] = [], terms: Proposal[] = [];
    const personKey = (key: string) => `${id}:person:${key}`, termKey = (key: string) => `${id}:tenure:${key}`;

    const all = council.rows.map((r) => {
      // By the id, else the one holder of that name (not one who already has another NeVA number: a namesake).
      const key = keyOf(r), holders = db.open.filter((t) => matchKey(t.name) === matchKey(r.name) && !(r.id && db.numbered.has(t.personId)));
      return { r, key, personId: db.mapped.get(key) ?? (holders.length === 1 ? holders[0].personId : null) };
    });
    const twice = all.find((w) => w.personId && all.some((x) => x !== w && x.personId === w.personId));
    if (twice) throw new ImportInvalid(`${id}: two members resolve to one person (${twice.r.name}): fix the mapping first`);
    const wants = all.filter((w) => w.personId || !db.rejected.has(personKey(w.key)));

    for (const w of wants) {
      if (db.mapped.has(w.key)) continue;
      const stateCode = c.state.slice(3); // StateUT.code
      const person: PersonHint = { system: systemOf(c.state), value: w.key, name: w.r.name, stateCode };
      persons.push(w.personId
        ? { entityType: "person", op: "update", matchKey: personKey(w.key), entityId: w.personId, sourceUrl, person, group, after: {} }
        : { entityType: "person", op: "create", matchKey: personKey(w.key), sourceUrl, person, group, after: { name: w.r.name, stateCode } });
    }

    // While a listed member has no person yet (also a rejected one), nobody is closed: they may be a stored member under another spelling.
    const listed = new Set(all.map((w) => w.personId)), leaving = listed.has(null) ? [] : db.open.filter((t) => !listed.has(t.personId));
    for (const t of leaving) {
      const matchKey = `${id}:end:${t.id}`;
      closes.push({ entityType: "tenure", op: "close", matchKey, entityId: t.id, sourceUrl, group, after: { label: `${t.name}: no longer listed`, endDate: db.waiting.get(matchKey)?.endDate ?? today } });
    }

    // Seats: a stored term keeps its seat, then one in review; the others take the first free one, never-held seats before those left now.
    const left = new Set(leaving.map((t) => t.positionId));
    const taken = new Set(db.open.filter((t) => !left.has(t.positionId)).map((t) => t.positionId));
    const seatOf = new Map<string, string>();
    const without = wants.filter((w) => !db.open.some((t) => t.personId === w.personId));
    for (const w of without) {
      const seat = db.waiting.get(termKey(w.key))?.positionId;
      if (seat && db.seats.includes(seat) && !taken.has(seat)) { seatOf.set(w.key, seat); taken.add(seat); }
    }
    for (const w of without) {
      if (seatOf.has(w.key)) continue;
      const free = db.seats.filter((s) => !taken.has(s)), seat = free.find((s) => !left.has(s)) ?? free[0];
      if (!seat) continue; // its predecessor is not closed yet (above): the next run finds the seat
      seatOf.set(w.key, seat); taken.add(seat);
    }

    for (const w of wants) {
      const label = `${w.r.name}, Member of the Legislative Council, ${c.stateName}${w.r.seat ? ` (${w.r.seat})` : ""}`, matchKey = termKey(w.key);
      const own = db.open.find((t) => t.personId === w.personId);
      if (own) {
        if (w.r.party && w.r.party !== own.partyName) terms.push({ entityType: "tenure", op: "update", matchKey, entityId: own.id, sourceUrl, group, after: { label, partyName: w.r.party } });
        continue;
      }
      const positionId = seatOf.get(w.key);
      if (!positionId) continue;
      // No list gives a date: the first run that saw the member, approximate, unless a typed list has one.
      terms.push({ entityType: "tenure", op: "create", matchKey, sourceUrl, group, after: {
        label, ...(w.personId ? { personId: w.personId } : { personRef: { system: systemOf(c.state), value: w.key } }), positionId, ...(w.r.party ? { partyName: w.r.party } : {}),
        mechanism: w.r.nominated ? "nominated" : "elected", startDate: w.r.since ?? db.waiting.get(matchKey)?.startDate ?? today, startDateApproximate: !w.r.since, endDate: null } });
    }
    return [...persons, ...closes, ...terms];
  }

  return {
    id, scraperSource: "STATE_PORTAL", schema, parse,
    cadence: "15 5 * * 4", // weekly (D34), Thursday
    expansion: true, reviewNewIds: true, expectsItems: true,
    importTypes: ["json"],
    ...(c.host ? {} : { importOnly: true }),
    async importBody(body: string) {
      let council: Council;
      try { council = parseCouncilJson(c, body); } catch (e) { throw new ImportInvalid(e instanceof Error ? e.message : `${id}: not a member list`); }
      return withStored(council);
    },
    async fetch(): Promise<RawDoc[]> {
      if (!c.host) throw new Error(`${id}: load it by import (/admin/imports)`);
      const council = parseNeva(c, await nevaGet({ host: c.host, culture: c.culture }, LIST));
      return [{ key: "members", url: c.url, body: await withStored(council), contentType: "application/json" }];
    },
    countItems: (doc) => (JSON.parse(doc.body) as Council).rows.length,
    async recordCounts() {
      const active = (await stored(c, id)).open.length;
      return { active, total: active };
    },
    /** A listed member confirms their open term. */
    async checkedScope(doc) {
      const db = await stored(c, id);
      return { entityType: "tenure", rows: (JSON.parse(doc.body) as Council).rows.flatMap((r) => {
        const key = keyOf(r), t = db.open.find((x) => x.personId === db.mapped.get(key));
        return t ? [{ id: t.id, matchKey: `${id}:tenure:${key}` }] : [];
      }) };
    },
  };
}

export const councilMembers: SourceAdapter[] = COUNCILS.map(councilAdapter);
