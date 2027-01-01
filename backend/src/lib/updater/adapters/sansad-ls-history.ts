import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { z } from "zod";
import { aliasSchema, proposalSchema } from "../contract";
import { corroborated, extKey, matchPerson, type PersonRow } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { CURRENT_LS, hindiNames, roster, stateKey, SYSTEM, text, type Raw } from "./sansad-ls";

// Which Lok Sabhas each person sat in, from the rosters of the 1st to the current one (Story 8.12). sansad.in repeats a
// member's latest seat and party in every earlier House, so neither is stored here: they come from the ECI reports (10.8).

const log = createLogger("UPDATER");

export interface Former { id: string; name: string; nameHi: string | null; dob: string | null; state: string; seat: string; terms: number[] }
/** `pending`: members of the current House that `sansad-ls` has not stored yet. It creates them, not this adapter. */
export interface History { members: Former[]; pending: string[] }

/** Every real roster has 524 to 590 members. */
const MIN_MEMBERS = 400;

const historyOf = (doc: RawDoc) => JSON.parse(doc.body) as History;
/** Review groups by the member's latest House, each small enough to approve and undo in one request. */
const groupOf = (terms: number[]) => { const last = terms[terms.length - 1]; return last <= 6 ? "Last sat in the 1st-6th Lok Sabha" : last <= 12 ? "Last sat in the 7th-12th Lok Sabha" : "Last sat in the 13th-17th Lok Sabha"; };
const mappedIds = async () => new Map((await prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } })).map((e) => [e.value, e.entityId]));

const fields = { dateOfBirth: z.string().optional(), aliases: z.array(aliasSchema).optional(), lokSabhaTerms: z.array(z.number()) };

export const sansadLsHistory: SourceAdapter = {
  id: "sansad-ls-history",
  scraperSource: "SANSAD",
  cadence: "15 3 * * 0",
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string(), ...fields }).strict(), true),
    proposalSchema("person", "update", z.object(fields).strict(), true),
  ]),
  expectsItems: true,

  async fetch(): Promise<RawDoc[]> {
    const mapped = await mappedIds();
    const house = async (ls: number) => {
      const rows = await roster("en", ls);
      // sansad.in answers an unknown or broken House with an empty list: it would erase that House from everyone.
      if (rows.length < MIN_MEMBERS) throw new Error(`sansad-ls-history: only ${rows.length} members for Lok Sabha ${ls}`);
      return rows;
    };
    const current = await house(CURRENT_LS);
    const pending = current.map((m) => String(m.mpsno)).filter((id) => !mapped.has(id)).sort();
    // Before the current members are approved, their stored namesakes would all be flagged as possible duplicates here.
    if (pending.length > current.length / 10) {
      log.info("waiting for the current members", { source: "sansad-ls-history", pending: pending.length });
      return [];
    }
    const members = new Map<string, Former>();
    for (let ls = 1; ls <= CURRENT_LS; ls++) {
      const en: Raw[] = ls === CURRENT_LS ? current : await house(ls);
      const hi = hindiNames(await roster("hi", ls));
      for (const m of en) {
        const id = String(m.mpsno);
        const terms = [...(members.get(id)?.terms ?? []), ls];
        members.set(id, { id, name: text(m.mpFirstLastName), nameHi: hi.get(id) ?? null, dob: text(m.dob) || null, state: text(m.stateName), seat: text(m.constName), terms });
      }
    }
    const body: History = { members: Array.from(members.values()).sort((a, b) => Number(a.id) - Number(b.id)), pending };
    return [{ key: `ls-1-${CURRENT_LS}`, url: "https://sansad.in/ls/members", body: JSON.stringify(body), contentType: "application/json" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const { members } = historyOf(doc);
    const [mapped, people, states] = await Promise.all([
      mappedIds(),
      prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, lokSabhaTerms: true } }),
      prisma.stateUT.findMany({ select: { name: true, code: true } }),
    ]);
    const rows = new Map(people.map((p) => [p.id, p]));
    const codes = new Map(states.map((s) => [stateKey(s.name), s.code]));
    const ids = new Map(Array.from(mapped, ([v, id]) => [extKey(SYSTEM, v), id]));
    // Two numbers of one person (a reviewer matched the second): their Houses together, proposed once.
    const housesOf = new Map<string, number[]>(), firstId = new Map<string, string>();
    for (const m of members) {
      const personId = mapped.get(m.id);
      if (!personId) continue;
      housesOf.set(personId, Array.from(new Set([...(housesOf.get(personId) ?? []), ...m.terms])).sort((a, b) => a - b));
      if (!firstId.has(personId)) firstId.set(personId, m.id);
    }
    return members.flatMap((member): Proposal[] => {
      const known = mapped.get(member.id);
      if (known && firstId.get(known) !== member.id) return [];
      const m = known ? { ...member, terms: housesOf.get(known)! } : member;
      // State and seat only help to find the person: a former State (Madras, Bombay) has no code.
      const stateCode = codes.get(stateKey(m.state));
      const hint: PersonHint = {
        system: SYSTEM, value: m.id, name: m.name, ...(m.dob ? { dateOfBirth: m.dob } : {}), ...(stateCode ? { stateCode } : {}), ...(m.seat ? { constituency: m.seat } : {}),
      };
      const base = { entityType: "person", matchKey: `${SYSTEM}:${m.id}`, person: hint, sourceUrl: `https://sansad.in/ls/members/biography/${m.id}` };
      const aliases = m.nameHi ? { aliases: [{ name: m.nameHi, lang: "hi", script: "Deva" }] } : {};
      const match = matchPerson(hint, people as PersonRow[], ids);
      // A match by name and State only is sent as a create: run.ts flags it for review.
      if (!("personId" in match) || (match.saveExternalId && !corroborated(hint, rows.get(match.personId) as PersonRow))) {
        if (m.terms.includes(CURRENT_LS)) return []; // pending: created by sansad-ls
        return [{ ...base, op: "create", group: groupOf(m.terms), after: { name: m.name, ...(m.dob ? { dateOfBirth: m.dob } : {}), ...aliases, lokSabhaTerms: m.terms } }];
      }
      const p = rows.get(match.personId);
      if (!match.saveExternalId && p?.lokSabhaTerms.join() === m.terms.join()) return [];
      if (match.saveExternalId && m.terms.includes(CURRENT_LS)) return [];
      return [{ ...base, op: "update", group: "Already on record", after: {
        ...(match.saveExternalId ? { ...(p && !p.dateOfBirth && m.dob ? { dateOfBirth: m.dob } : {}), ...aliases } : {}), lokSabhaTerms: m.terms,
      } }];
    });
  },

  countItems: (doc) => historyOf(doc).members.length,

  // 0 before the first import, so its updates of people already stored make the guard hold the run for the spot-check.
  async recordCounts() {
    return { active: 0, total: await prisma.person.count({ where: { lokSabhaTerms: { isEmpty: false } } }) };
  },
};
