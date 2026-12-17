import { prisma } from "@/lib/db";
import { z } from "zod";
import { aliasSchema, proposalSchema } from "../contract";
import { extKey, matchPerson, type PersonRow } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { getJson, stateKey, text, type Raw } from "./sansad-ls";

// Sitting members of the Rajya Sabha from sansad.in (Story 8.13). The API also returns phones, home addresses and emails:
// fetch() copies only the fields below into its document, so contact data never reaches parse(), a proposal or a log.
// A seat Position of a State is a slot (Story 8.3): the Source does not say which vacancy a member filled.

export const SYSTEM = "rajya-sabha", TERM_SYSTEM = "rajya-sabha-term";
const API = "https://sansad.in/api_rs/member";
const PAGE = "https://sansad.in/rs/members";
const GROUP = "Rajya Sabha";
const NOMINATED = "nominated";
/** Members who left before this date are not kept in the document. */
const LEFT_SINCE = "2024-01-01";

/** `previousEnd`: for a re-elected member whose earlier term is still open here, when that term ended. */
export interface Member { id: string; name: string; nameHi: string | null; party: string; state: string; start: string; previousEnd?: string | null }
export interface Left { id: string; state: string; reason: string; end: string }
export interface Roster { members: Member[]; left: Left[] }

/** "23/04/2027" -> "2027-04-23", or "" when it is not a date. */
export function isoDate(v: unknown): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text(v)), iso = m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  const d = new Date(`${iso}T00:00:00Z`);
  return iso && !isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : "";
}

/** "अग्रवाल, डा. राधा मोहन दास" -> "राधा मोहन दास अग्रवाल"; null when it is not in Hindi script only. */
export function hindiName(v: unknown): string | null {
  const [last, rest = ""] = text(v).replace(/[\u200b-\u200d]/g, "").split(",");
  const name = `${rest.trim().replace(/^(श्रीमती|श्री|सुश्री|डा\.|डॉ\.?|प्रो\.)(\s+|$)/, "")} ${last}`.replace(/\s+/g, " ").trim();
  return /[\u0900-\u097f]/.test(name) && !/[A-Za-z]/.test(name) ? name : null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const termKey = (id: string, start: string) => `${id}:${start}`;
const rosterOf = (doc: RawDoc) => JSON.parse(doc.body) as Roster;

interface Term { key: string; member: string; id: string; positionId: string; start: string; end: string | null; party: string | null }

/** The stored side: mapped members, their Tenures, seats per State and open vacancies. Read only. */
async function stored() {
  const [people, ids, seats] = await Promise.all([
    prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } }),
    prisma.externalId.findMany({ where: { system: TERM_SYSTEM, entityType: "tenure" }, select: { value: true, entityId: true } }),
    prisma.position.findMany({
      where: { institution: { slug: "rajya-sabha" }, seatNo: { not: null } },
      select: { id: true, seatNo: true, jurisdiction: { select: { kind: true, name: true, stateUT: { select: { code: true } } } } },
    }),
  ]);
  const positionIds = seats.map((s) => s.id);
  const [tenures, vacancies] = await Promise.all([
    prisma.tenure.findMany({ where: { id: { in: ids.map((t) => t.entityId) } }, select: { id: true, positionId: true, startDate: true, endDate: true, partyName: true } }),
    prisma.vacancy.findMany({ where: { endsOn: null, positionId: { in: positionIds } }, select: { id: true, positionId: true } }),
  ]);
  const byId = new Map(tenures.map((t) => [t.id, t]));
  const terms = ids.flatMap((e): Term[] => {
    const t = byId.get(e.entityId);
    return t ? [{ key: e.value, member: e.value.split(":")[0], id: t.id, positionId: t.positionId, start: ymd(t.startDate), end: t.endDate ? ymd(t.endDate) : null, party: t.partyName }] : [];
  });
  const states = new Map<string, { name: string; code: string | null; seats: string[] }>();
  for (const s of [...seats].sort((a, b) => a.seatNo! - b.seatNo!)) {
    const j = s.jurisdiction!, k = j.kind === "INDIA" ? NOMINATED : stateKey(j.name);
    const st = states.get(k) ?? { name: j.kind === "INDIA" ? "nominated" : j.name, code: j.kind === "INDIA" ? null : j.stateUT?.code ?? null, seats: [] };
    st.seats.push(s.id);
    states.set(k, st);
  }
  return { people: new Map(people.map((p) => [p.value, p.entityId])), terms, states, vacancies: new Map(vacancies.map((v) => [v.positionId, v.id])) };
}

async function list(query: string): Promise<{ records: Raw[]; pages: number }> {
  const r = await getJson(`${API}/sitting-members?${query}`) as { _metadata?: { totalElements?: number; totalPages?: number }; records?: Raw[] };
  if (!Array.isArray(r?.records) || typeof r._metadata?.totalElements !== "number") throw new Error("rajya-sabha: response has no member list");
  return { records: r.records, pages: r._metadata.totalPages ?? 1 };
}

const person = { stateCode: z.string().optional(), aliases: z.array(aliasSchema).optional() };
const ref = z.object({ system: z.string(), value: z.string() }).strict();

export const rajyaSabha: SourceAdapter = {
  id: "rajya-sabha",
  scraperSource: "SANSAD",
  cadence: "30 3 * * 1",
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string(), ...person }).strict(), true),
    proposalSchema("person", "update", z.object(person).strict(), true),
    proposalSchema("tenure", "create", z.object({
      label: z.string(), personRef: ref, positionId: z.string(), partyName: z.string(), mechanism: z.enum(["elected", "nominated"]),
      startDate: z.string().nullable(), endDate: z.null(), externalRef: ref,
    }).strict()),
    proposalSchema("tenure", "update", z.object({ label: z.string(), partyName: z.string() }).strict()),
    proposalSchema("tenure", "close", z.object({ endDate: z.string() }).strict()),
    proposalSchema("vacancy", "create", z.object({ label: z.string(), positionId: z.string(), startsOn: z.string().nullable() }).strict()),
    proposalSchema("vacancy", "close", z.object({ label: z.string(), endsOn: z.string() }).strict()),
  ]),
  expectsItems: true,

  /** One document: the sitting members and those who left recently. About 5 requests. */
  async fetch(): Promise<RawDoc[]> {
    const { terms } = await stored();
    const { records: sitting, pages } = await list("locale=en&page=1&size=500&mpFlag=1");
    if (pages !== 1) throw new Error("rajya-sabha: the sitting members do not fit one page");
    const members: Member[] = [];
    for (const m of sitting) {
      const id = String(m.mpsno), start = isoDate(m.notificationDate);
      const row: Member = {
        id, name: [text(m.firstName), text(m.lastName)].filter(Boolean).join(" "), nameHi: hindiName(m.hname), party: text(m.party), state: text(m.state), start,
      };
      const old = terms.find((t) => t.member === id && !t.end && !t.key.startsWith(termKey(id, start)));
      if (old) row.previousEnd = await endOf(id, old.start);
      members.push(row);
    }
    const left: Left[] = [];
    for (let page = 1, last = 1; page <= last; page++) {
      const r = await list(`locale=en&page=${page}&size=1000`);
      last = r.pages;
      for (const m of r.records) {
        const end = isoDate(m.expirationDate);
        if (m.mpFlag !== 1 && end >= LEFT_SINCE) left.push({ id: String(m.mpsno), state: text(m.state), reason: text(m.status), end });
      }
    }
    const byId = (a: { id: string }, b: { id: string }) => Number(a.id) - Number(b.id);
    const body: Roster = { members: members.sort(byId), left: left.sort(byId) };
    return [{ key: "rs-sitting", url: PAGE, body: JSON.stringify(body), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const { members, left } = rosterOf(doc);
    const db = await stored();
    const [people, queued] = await Promise.all([
      prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, chamber: true } }),
      prisma.changeProposal.findMany({ where: { source: "rajya-sabha", entityType: "tenure", op: "create", status: "NEEDS_REVIEW" }, select: { matchKey: true, after: true } }),
    ]);
    const rows = new Map(people.map((p) => [p.id, p]));
    const ids = new Map(Array.from(db.people, ([v, id]) => [extKey(SYSTEM, v), id]));
    const queuedSeat = new Map(queued.map((q) => [q.matchKey, String((q.after as Record<string, unknown>).positionId)]));
    const stateOf = (name: string) => {
      const k = stateKey(name), s = db.states.get(k);
      if (!s) throw new Error(`rajya-sabha: unknown State ${name}`);
      return s;
    };
    const persons: Proposal[] = [], closes: Proposal[] = [], terms: Proposal[] = [], vacancies: Proposal[] = [];

    // Which stored term each sitting member is in. A term that ended here but sits again has no date at the Source: `:2`.
    const termOf = (m: Member) => {
      const key = termKey(m.id, m.start), again = `${key}:2`;
      const t = db.terms.find((x) => x.key === again) ?? db.terms.find((x) => x.key === key);
      return t?.end && t.key === key ? { key: again, t: undefined } : { key: t?.key ?? key, t };
    };
    const sitting = members.map((m) => ({ m, state: stateOf(m.state), ...termOf(m) }));
    const current = new Set(sitting.flatMap((x) => (x.t && !x.t.end ? [x.t.id] : [])));
    const closing = new Map<string, string | null>(); // seat -> end of the term this run closes
    for (const t of db.terms) {
      if (t.end || current.has(t.id)) continue;
      const m = members.find((x) => x.id === t.member), gone = left.find((x) => x.id === t.member && x.end >= t.start);
      const end = (m ? m.previousEnd : gone?.end) ?? null;
      closing.set(t.positionId, end);
      closes.push({ entityType: "tenure", op: "close", matchKey: `${TERM_SYSTEM}:${t.key}`, sourceUrl: PAGE, group: GROUP, entityId: t.id,
        after: { endDate: end ?? "not given by the Source" } }); // unreadable: a human sets it (end_invalid)
    }

    // Seats: stored and queued ones stand, then the member's own after a re-election, a vacant one, a free one, and last one whose holder leaves in this run.
    const taken = new Map<string, string>(); // seat -> member
    for (const x of sitting) if (x.t) taken.set(x.t.positionId, x.m.id);
    const seatFor = new Map<string, string>();
    for (const x of sitting) {
      const q = queuedSeat.get(`${TERM_SYSTEM}:${x.key}`);
      if (!x.t && q && x.state.seats.includes(q) && !taken.has(q)) { seatFor.set(x.m.id, q); taken.set(q, x.m.id); }
    }
    const own = new Map(db.terms.filter((t) => closing.has(t.positionId) && !t.end).map((t) => [t.positionId, t.member]));
    const rank = (seat: string, id: string) => (own.get(seat) === id ? 0 : db.vacancies.has(seat) ? 1 : closing.has(seat) ? 3 : 2);
    for (const x of sitting) {
      if (x.t || seatFor.has(x.m.id)) continue;
      const seat = x.state.seats.filter((s) => !taken.has(s)).sort((a, b) => rank(a, x.m.id) - rank(b, x.m.id))[0];
      if (!seat) throw new Error(`rajya-sabha: more members than seats for ${x.state.name}`);
      seatFor.set(x.m.id, seat);
      taken.set(seat, x.m.id);
    }

    for (const { m, state, key, t } of sitting) {
      const label = `${m.name}, ${state.name}`, matchKey = `${TERM_SYSTEM}:${key}`, sourceUrl = `${PAGE}/biography/${m.id}`;
      const hint: PersonHint = { system: SYSTEM, value: m.id, name: m.name, ...(state.code ? { stateCode: state.code } : {}) };
      const base = { entityType: "person", matchKey: `${SYSTEM}:${m.id}`, sourceUrl, person: hint, group: GROUP };
      const fields = { ...(state.code ? { stateCode: state.code } : {}), ...(m.nameHi ? { aliases: [{ name: m.nameHi, lang: "hi", script: "Deva" }] } : {}) };
      const match = matchPerson(hint, people as PersonRow[], ids);
      if (!("personId" in match) || (match.saveExternalId && rows.get(match.personId)?.chamber !== "rajya_sabha")) {
        // A match by name and State only, with someone not known from this House, is sent as a create: run.ts flags it for review.
        persons.push({ ...base, op: "create", after: { name: m.name, ...fields } });
      } else if (match.saveExternalId) {
        persons.push({ ...base, op: "update", after: { aliases: [], ...fields } });
      } else if (state.code && rows.get(match.personId)?.stateCode !== state.code) {
        persons.push({ ...base, op: "update", after: { stateCode: state.code } });
      }
      if (!t) {
        terms.push({ entityType: "tenure", op: "create", matchKey, sourceUrl, group: GROUP, after: {
          label, personRef: { system: SYSTEM, value: m.id }, positionId: seatFor.get(m.id)!, partyName: m.party, mechanism: state.name === NOMINATED ? "nominated" : "elected",
          startDate: key.endsWith(":2") ? null : m.start || null, endDate: null, externalRef: { system: TERM_SYSTEM, value: key },
        } });
      } else if (m.party && m.party !== t.party) {
        terms.push({ entityType: "tenure", op: "update", matchKey, sourceUrl, group: GROUP, entityId: t.id, after: { label, partyName: m.party } });
      }
    }

    db.states.forEach((state) => state.seats.forEach((seat, i) => {
      const onlyEmpty = state.seats.filter((x) => !taken.has(x)).length === 1;
      const label = `${state.name} (seat ${i + 1})`, matchKey = `vacancy:${seat}`, open = db.vacancies.get(seat);
      const base = { entityType: "vacancy", matchKey, sourceUrl: PAGE, group: GROUP };
      if (open) {
        // Closes the run after the new member's Tenure is stored: it could still wait for review.
        const t = db.terms.find((x) => x.positionId === seat && !x.end && current.has(x.id));
        if (t) vacancies.push({ ...base, op: "close", entityId: open, after: { label, endsOn: t.start } });
      } else if (!taken.has(seat)) {
        const before = db.terms.filter((x) => x.positionId === seat && x.end).map((x) => x.end!).sort();
        vacancies.push({ ...base, op: "create", after: { label, positionId: seat, startsOn: closing.has(seat) ? closing.get(seat)! : before[before.length - 1] ?? (onlyEmpty ? lastCasualEnd(left.filter((x) => stateOf(x.state) === state)) : null) } });
      }
    }));
    return [...persons, ...closes, ...terms, ...vacancies]; // people first: tenures need them
  },

  countItems: (doc) => rosterOf(doc).members.length,

  /** A sitting member confirms the open Tenure of the same term. */
  async checkedScope(doc) {
    const open = new Map((await stored()).terms.filter((t) => !t.end).map((t) => [t.key, t.id]));
    return { entityType: "tenure", rows: rosterOf(doc).members.flatMap((m) => {
      const key = [`${termKey(m.id, m.start)}:2`, termKey(m.id, m.start)].find((k) => open.has(k));
      return key ? [{ id: open.get(key)!, matchKey: `${TERM_SYSTEM}:${key}` }] : [];
    }) };
  },

  // 0 before the first import, so its updates of people already stored make the guard hold the run for the spot-check.
  async recordCounts() {
    const { terms } = await stored();
    return { active: terms.filter((t) => !t.end).length, total: terms.length };
  },
};

/** When a term that began on `start` ended, from the member's list of terms; null when it is not listed. */
async function endOf(id: string, start: string): Promise<string | null> {
  const r = await getJson(`${API}/term-years?mpCode=${encodeURIComponent(id)}`);
  const records = (Array.isArray(r) ? r : [r]).flatMap((x: { records?: Raw[] } | null) => x?.records ?? []);
  const hit = records.map((x) => ({ x, period: text(x.termPeriod).split("-") })).find(({ period }) => isoDate(period[0]) === start);
  return hit ? isoDate(hit.x.vacationDate) || isoDate(hit.period[1]) || null : null;
}

/**
 * First import only: the one empty seat of a State, none of whose holders was stored. Retirements are refilled together, so
 * the State's last death, resignation or other casual end opened it.
 */
function lastCasualEnd(left: Left[]): string | null {
  const ends = left.filter((x) => x.reason && x.reason !== "Retirement").map((x) => x.end).sort();
  return ends[ends.length - 1] ?? null;
}
