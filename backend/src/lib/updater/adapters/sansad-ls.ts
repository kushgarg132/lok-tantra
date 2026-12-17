import { prisma } from "@/lib/db";
import { z } from "zod";
import { aliasSchema, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { corroborated, extKey, matchPerson, normalizeName, type PersonRow } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";

// Members of the current Lok Sabha from sansad.in (Story 8.11). The API also returns phones, home addresses and emails:
// fetch() copies only the fields below into its document, so contact data never reaches parse(), a proposal or a log.

export const CURRENT_LS = 18;
export const SYSTEM = "sansad-ls", TERM_SYSTEM = "sansad-ls-term";
const API = "https://sansad.in/api_ls/member";
const GROUP = `${CURRENT_LS}th Lok Sabha`;

export interface Event { period: string; text: string }
export interface Member { id: string; name: string; nameHi: string | null; party: string; state: string; seat: string; status: string; dob: string | null; events?: Event[] }
export interface Roster { members: Member[]; vacant: { state: string; seat: string }[] }

export const text = (v: unknown) => (typeof v === "string" ? v.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim() : "");
const key = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/\((sc|st)\)/g, "").replace(/[^a-z0-9]/g, "");

/** Names sansad.in spells differently from the seeded States and seats (checked 2026-12-17). Keys and values are key()s. */
const STATE_ALIASES: Record<string, string> = {
  keralam: "kerala", nctofdelhi: "delhi", nationalcapitalterritoryofdelhi: "delhi", andamanandnicobarislands: "andamanandnicobar", dadraandnagarhavelianddamananddiu: "dadranagarhavelianddamandiu",
  dadraandnagarhaveli: "dadranagarhavelianddamandiu", // PRS MP Track names the UT by one of its two seats (Story 8.16)
};
const SEAT_ALIASES: Record<string, string> = {
  anakapalle: "anakapalli", narsapuram: "narasapuram", surguja: "sarguja", kodarma: "koderma", chikkballapur: "chikballapur", mavelikkara: "mavelikara",
  vadakara: "vatakara", mandsour: "mandsaur", tiruvallur: "thiruvallur", viluppuram: "villupuram", hardwar: "haridwar", arambag: "arambagh",
  barrackpur: "barrackpore", sreerampur: "srerampur",
  // PRS MP Track spellings (Story 8.16, checked 2026-12-17)
  narsaraopet: "narasaraopet", thirupati: "tirupati", palamau: "palamu", ananthapur: "anantapur", kurnoolu: "kurnool", darangudalguri: "darrangudalguri",
  davangere: "davanagere", baharaich: "bahraich", joynagar: "jaynagar", patliputra: "pataliputra",
};
export const stateKey = (state: string) => STATE_ALIASES[key(state)] ?? key(state);
export const seatKey = (state: string, seat: string) => {
  const c = key(seat);
  return `${stateKey(state)}|${SEAT_ALIASES[c] ?? c}`;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** The first date of a period or sentence: "23-Nov-2024 - ", "01 December, 2026", "03.11.2026", "June 2024" (approximate: the 1st). */
export function firstDate(s: string): { date: string; approximate: boolean } | null {
  const make = (y: string, m: number, d: string | null) => {
    if (m < 1 || m > 12) return null;
    const date = `${y}-${String(m).padStart(2, "0")}-${(d ?? "1").padStart(2, "0")}`;
    const t = new Date(`${date}T00:00:00Z`);
    return isNaN(t.getTime()) || !t.toISOString().startsWith(date) ? null : { date, approximate: d === null };
  };
  const month = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  const full = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[.,]*[\s-]+(\d{4})\b/.exec(s);
  if (full) return make(full[3], month(full[2]), full[1]);
  const num = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/.exec(s);
  if (num) return make(num[3], Number(num[2]), num[1]);
  const my = /\b([A-Za-z]{3,9})[.,]*[\s-]+(\d{4})\b/.exec(s);
  return my ? make(my[2], month(my[1]), null) : null;
}

/** When the member's term in this Lok Sabha began, from "Elected to 18th Lok Sabha" (month) or a bye-election (day); not "Elected Speaker, 18th Lok Sabha". */
export function termStart(events: Event[]) {
  const re = new RegExp(`elected\\b.*\\bto\\s+(?:the\\s+)?${CURRENT_LS}\\s*th Lok Sabha`, "i");
  return events.filter((e) => re.test(e.text)).map((e) => firstDate(e.period)).find(Boolean) ?? null;
}

/** When a term ended: the latest death, resignation or disqualification after `start`. Committee resignations do not count. */
export function termEnd(events: Event[], start: string): string | null {
  const ends = events
    .filter((e) => /passed away|\bdied\b|expired|resigned|disqualified|ceased to be|vacated/i.test(e.text) && !/committee|minister|council|party/i.test(e.text))
    .map((e) => firstDate(e.period) ?? firstDate(e.text))
    .flatMap((d) => (d && !d.approximate && d.date >= start ? [d.date] : []));
  return ends.sort().at(-1) ?? null;
}

/** Source id of a member's n-th term in this Lok Sabha: `<member>:18`, then `<member>:18:2` after a return to the House. */
const termId = (id: string, n = 1) => `${id}:${CURRENT_LS}${n > 1 ? `:${n}` : ""}`;
const matchKeyOf = (id: string, n = 1) => `${TERM_SYSTEM}:${termId(id, n)}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side: seats, mapped members and their Tenures, open vacancies. Read only. */
async function stored() {
  const [people, terms, seats, vacancies] = await Promise.all([
    prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.externalId.findMany({ where: { system: TERM_SYSTEM, entityType: "tenure" }, select: { value: true, entityId: true } }),
    prisma.position.findMany({
      where: { institution: { slug: "lok-sabha" }, seatNo: { not: null } },
      select: { id: true, jurisdiction: { select: { name: true, parent: { select: { name: true, stateUT: { select: { code: true } } } } } } },
    }),
    prisma.vacancy.findMany({ where: { endsOn: null }, select: { id: true, positionId: true } }),
  ]);
  const tenures = terms.length ? await prisma.tenure.findMany({
    where: { id: { in: terms.map((t) => t.entityId) } }, select: { id: true, positionId: true, startDate: true, endDate: true, partyName: true },
  }) : [];
  const byId = new Map(tenures.map((t) => [t.id, t]));
  const latest = new Map<string, (typeof tenures)[number] & { n: number }>();
  for (const t of terms) {
    const [id, no, n = "1"] = t.value.split(":"), row = byId.get(t.entityId);
    if (row && Number(no) === CURRENT_LS && Number(n) > (latest.get(id)?.n ?? 0)) latest.set(id, { ...row, n: Number(n) });
  }
  return {
    people: new Map(people.map((p) => [p.value, p.entityId])),
    /** Member id -> latest Tenure in the current Lok Sabha, with its number `n`. */
    tenures: latest,
    seats: new Map(seats.map((s) => [seatKey(s.jurisdiction!.parent!.name, s.jurisdiction!.name), {
      positionId: s.id, seat: s.jurisdiction!.name, state: s.jurisdiction!.parent!.name, stateCode: s.jurisdiction!.parent!.stateUT?.code ?? "",
    }])),
    vacancies: new Map(vacancies.map((v) => [v.positionId, v.id])),
  };
}

const rosterOf = (doc: RawDoc) => JSON.parse(doc.body) as Roster;

export async function getJson(url: string): Promise<unknown> {
  const { body } = await httpGet(url, "application/json");
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("sansad.in: response is not JSON"); // the parser's own message quotes the body, which holds phone numbers
  }
}

export type Raw = Record<string, unknown>;
/** The raw rows hold phones and home addresses: callers copy a fixed list of fields and never log or store a row. */
export async function roster(locale: "en" | "hi", ls = CURRENT_LS): Promise<Raw[]> {
  const r = await getJson(`${API}?loksabha=${ls}&page=1&size=1000&locale=${locale}`) as { metaDatasDto?: { totalElements?: number }; membersDtoList?: Raw[] };
  if (!Array.isArray(r?.membersDtoList)) throw new Error("sansad-ls: response has no membersDtoList");
  if (r.membersDtoList.length !== r.metaDatasDto?.totalElements) throw new Error(`sansad-ls: got ${r.membersDtoList.length} of ${r.metaDatasDto?.totalElements} members`);
  return r.membersDtoList;
}

/** Member id -> Hindi name, or null for a name that is not in Hindi script only. */
export const hindiNames = (rows: Raw[]) => new Map(rows.map((m) => {
  const name = text(m.mpFirstLastName).replace(/[\u200b-\u200d]/g, "");
  return [String(m.mpsno), /[\u0900-\u097f]/.test(name) && !/[A-Za-z]/.test(name) ? name : null] as const;
}));

async function events(id: string): Promise<Event[]> {
  const r = await getJson(`${API}/positionHeld?mpCode=${encodeURIComponent(id)}&locale=en`);
  if (!Array.isArray(r)) throw new Error(`sansad-ls: no position list for member ${id}`);
  // Only the lines termStart and termEnd read: the rest is committee work.
  return (r as Raw[]).map((e) => ({ period: text(e.period), text: text(e.positionHeld) }))
    .filter((e) => /lok sabha|passed away|died|expired|resigned|disqualified|ceased|vacated/i.test(e.text));
}

const person = z.object({
  name: z.string().optional(), dateOfBirth: z.string().optional(), stateCode: z.string().optional(), constituency: z.string().optional(), aliases: z.array(aliasSchema).optional(),
}).strict();
const ref = z.object({ system: z.string(), value: z.string() }).strict();

export const sansadLs: SourceAdapter = {
  id: "sansad-ls",
  scraperSource: "SANSAD",
  cadence: "45 2 * * *",
  schema: z.union([
    proposalSchema("person", "create", person.required({ name: true }), true),
    proposalSchema("person", "update", person, true),
    proposalSchema("tenure", "create", z.object({
      label: z.string(), personRef: ref, positionId: z.string(), partyName: z.string(), termNo: z.number(), mechanism: z.literal("elected"),
      startDate: z.string().nullable(), endDate: z.string().nullable(), startDateApproximate: z.boolean(), externalRef: ref,
    }).strict()),
    proposalSchema("tenure", "update", z.object({ label: z.string(), partyName: z.string() }).strict()),
    proposalSchema("tenure", "close", z.object({ endDate: z.string() }).strict()),
    proposalSchema("vacancy", "create", z.object({ label: z.string(), positionId: z.string(), startsOn: z.string().nullable() }).strict()),
    proposalSchema("vacancy", "close", z.object({ label: z.string(), endsOn: z.string().nullable() }).strict()),
  ]),
  expectsItems: true,

  /**
   * One document: the roster (English and Hindi), the vacant seats, and the dated events of members whose term is not
   * stored yet or has ended. The first run asks once per member (about 10 minutes at 1 request/s), later runs hardly any.
   */
  async fetch(): Promise<RawDoc[]> {
    const db = await stored();
    const en = await roster("en");
    const hi = hindiNames(await roster("hi"));
    const vacant = await getJson(`${API}/vacantConstituency?loksabha=${CURRENT_LS}&locale=en`);
    if (!Array.isArray(vacant)) throw new Error("sansad-ls: no list of vacant constituencies");
    // A term that waits in the queue with nothing wrong needs no second look at its dates.
    const waiting = new Set((await prisma.changeProposal.findMany({
      where: { source: "sansad-ls", entityType: "tenure", status: "NEEDS_REVIEW", failedChecks: { isEmpty: true } }, select: { matchKey: true },
    })).map((p) => p.matchKey));
    const members: Member[] = [];
    for (const m of en) {
      const id = String(m.mpsno), status = text(m.status), t = db.tenures.get(id);
      const row: Member = {
        id, name: text(m.mpFirstLastName), nameHi: hi.get(id) ?? null,
        party: text(m.partyFname), state: text(m.stateName), seat: text(m.constName), status, dob: text(m.dob) || null,
      };
      // An ended term is always read again until it is stored: its end dates the Vacancy.
      // So is a member who sits again after a term that ended.
      if (t ? !t.endDate !== (status === "Sitting") : status !== "Sitting" || !waiting.has(matchKeyOf(id))) row.events = await events(id);
      members.push(row);
    }
    members.sort((a, b) => Number(a.id) - Number(b.id));
    const body: Roster = { members, vacant: (vacant as Raw[]).map((v) => ({ state: text(v.state), seat: text(v.constituency) })) };
    return [{ key: `ls-${CURRENT_LS}`, url: "https://sansad.in/ls/members", body: JSON.stringify(body), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const { members, vacant } = rosterOf(doc);
    const db = await stored();
    const people = await prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true } }) as PersonRow[];
    const rows = new Map(people.map((p) => [p.id, p]));
    const aliases = new Set((await prisma.personAlias.findMany({ where: { lang: { in: ["en", "hi"] } }, select: { personId: true, name: true } })).map((a) => `${a.personId}|${a.name}`));
    const ids = new Map(Array.from(db.people, ([v, id]) => [extKey(SYSTEM, v), id]));
    // An unknown seat is a renamed or new Constituency: stop, rather than drop its member.
    const seatOf = (x: { state: string; seat: string }) => {
      const s = db.seats.get(seatKey(x.state, x.seat));
      if (!s) throw new Error(`sansad-ls: unknown constituency ${x.seat} (${x.state})`);
      return s;
    };
    const persons: Proposal[] = [], terms: Proposal[] = [], closes: Proposal[] = [], vacancies: Proposal[] = [];
    const sitting = new Map<string, string | null>(); // seat -> start of its stored open term, null while that is not stored
    const endedOn = new Map<string, string | null>(); // seat -> latest end of a term, null when one end is unknown

    for (const m of members) {
      const s = seatOf(m), sourceUrl = `https://sansad.in/ls/members/biography/${m.id}`, sits = m.status === "Sitting";
      const label = `${m.name}, ${s.seat} (${s.state})`;
      const hint: PersonHint = { system: SYSTEM, value: m.id, name: m.name, stateCode: s.stateCode, constituency: m.seat, ...(m.dob ? { dateOfBirth: m.dob } : {}) };
      const base = { matchKey: `${SYSTEM}:${m.id}`, sourceUrl, person: hint, group: GROUP };
      const hindi = m.nameHi ? [{ name: m.nameHi, lang: "hi", script: "Deva" }] : [];
      const match = matchPerson(hint, people, ids);
      // A match by name and State only is sent as a create: run.ts flags it for review.
      if (!("personId" in match) || (match.saveExternalId && !corroborated(hint, rows.get(match.personId)))) {
        persons.push({ ...base, entityType: "person", op: "create", after: {
          name: m.name, ...(m.dob ? { dateOfBirth: m.dob } : {}), stateCode: s.stateCode, constituency: m.seat, ...(hindi.length ? { aliases: hindi } : {}),
        } });
      } else {
        const p = rows.get(match.personId);
        const names = [...(p && normalizeName(p.name) !== normalizeName(m.name) ? [{ name: m.name, lang: "en", script: "Latn" }] : []), ...hindi]
          .filter((a) => !aliases.has(`${match.personId}|${a.name}`));
        const after = {
          ...(p && !p.dateOfBirth && m.dob ? { dateOfBirth: m.dob } : {}), // A member who left may sit in the Rajya Sabha for another State: only a sitting one says where they are now.
          ...(sits && p?.stateCode !== s.stateCode ? { stateCode: s.stateCode } : {}), ...(sits && p?.constituency !== m.seat ? { constituency: m.seat } : {}),
          ...(names.length ? { aliases: names } : {}),
        };
        // A name match with nothing new is still sent: applying it saves the member id. `aliases` keeps it from being a no-op.
        if (Object.keys(after).length || match.saveExternalId) persons.push({ ...base, entityType: "person", op: "update", after: match.saveExternalId ? { aliases: [], ...after } : after });
      }

      const t = db.tenures.get(m.id);
      const moved = !!t && !t.endDate && sits && t.positionId !== s.positionId, returned = !!t?.endDate && sits;
      const n = (t?.n ?? 0) + (returned ? 1 : 0) || 1, matchKey = matchKeyOf(m.id, n);
      const elected = termStart(m.events ?? []);
      // After a return only an election later than the ended term counts; without one a human sets the date (no_start).
      const start = returned ? (elected && elected.date > ymd(t.endDate!) ? elected.date : null) : t ? ymd(t.startDate) : elected?.date ?? null;
      const end = sits ? null : t?.endDate ? ymd(t.endDate) : termEnd(m.events ?? [], start ?? "0000");
      if (sits) sitting.set(s.positionId, t && !moved && !returned ? start : null);
      else endedOn.set(s.positionId, end && endedOn.get(s.positionId) !== null ? [end, endedOn.get(s.positionId) ?? ""].sort()[1] : null);
      if (!t || returned) {
        if (!m.events) continue; // its proposal already waits in the queue
        terms.push({ entityType: "tenure", op: "create", matchKey, sourceUrl, group: GROUP, after: {
          label, personRef: { system: SYSTEM, value: m.id }, positionId: s.positionId, partyName: m.party, termNo: CURRENT_LS, mechanism: "elected",
          // An ended term without a readable end is flagged (end_invalid), never taken as open.
          startDate: start, endDate: sits ? null : end ?? m.status, startDateApproximate: elected?.approximate ?? false,
          externalRef: { system: TERM_SYSTEM, value: termId(m.id, n) },
        } });
        continue;
      }
      // A move to another seat has no date at the Source: flagged (end_invalid). Once closed, the new seat is a return.
      if (moved || (!t.endDate && !sits)) closes.push({ entityType: "tenure", op: "close", matchKey, sourceUrl, group: GROUP, entityId: t.id, after: { endDate: moved ? `now sits for ${s.seat}` : end ?? m.status } });
      if (!moved && m.party && m.party !== t.partyName) terms.push({ entityType: "tenure", op: "update", matchKey, sourceUrl, group: GROUP, entityId: t.id, after: { label, partyName: m.party } });
    }

    const vacantNow = new Set<string>();
    for (const v of vacant) {
      const s = seatOf(v);
      vacantNow.add(s.positionId);
      if (db.vacancies.has(s.positionId)) continue;
      // A seat listed as vacant that also has a sitting member is a contradiction: no date, so it goes to review (no_start).
      vacancies.push({ entityType: "vacancy", op: "create", matchKey: `vacancy:${s.positionId}`, sourceUrl: doc.url, group: GROUP, after: {
        label: `${s.seat} (${s.state})`, positionId: s.positionId, startsOn: sitting.has(s.positionId) ? null : endedOn.get(s.positionId) ?? null,
      } });
    }
    db.seats.forEach((s) => {
      const id = db.vacancies.get(s.positionId);
      if (sitting.get(s.positionId) === null) return; // closes the run after the new member's Tenure is stored
      if (id && !vacantNow.has(s.positionId)) vacancies.push({ entityType: "vacancy", op: "close", matchKey: `vacancy:${s.positionId}`, sourceUrl: doc.url, group: GROUP, entityId: id,
        after: { label: `${s.seat} (${s.state})`, endsOn: sitting.get(s.positionId) ?? null } });
    });
    return [...persons, ...closes, ...terms, ...vacancies]; // people first: tenures need them
  },

  countItems: (doc) => rosterOf(doc).members.length,

  /** A sitting member confirms an open Tenure of the same seat, an ended one a closed Tenure. */
  async checkedScope(doc) {
    const { tenures, seats } = await stored();
    return { entityType: "tenure", rows: rosterOf(doc).members.flatMap((m) => {
      const t = tenures.get(m.id);
      const confirmed = t && (m.status === "Sitting" ? !t.endDate && seats.get(seatKey(m.state, m.seat))?.positionId === t.positionId : !!t.endDate);
      return confirmed ? [{ id: t.id, matchKey: matchKeyOf(m.id, t.n) }] : [];
    }) };
  },

  // Before the first import both are 0, so its updates of people already stored make the guard hold the run: it is
  // approved in bulk after a spot-check (Story 8.10).
  async recordCounts() {
    const rows = Array.from((await stored()).tenures.values());
    return { active: rows.filter((t) => !t.endDate).length, total: rows.length };
  },
};
