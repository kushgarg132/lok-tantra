import { prisma } from "@/lib/db";
import { z } from "zod";
import { proposalSchema } from "../contract";
import { csvRecords, toCsv } from "../csv";
import { httpGet } from "../fetch";
import { normalizeName } from "../match";
import type { PersonHint, Proposal, RawDoc, SourceAdapter } from "../types";
import { seatKey } from "./sansad-ls";

// MP activity from PRS Legislative Research's MP Track (Story 8.16, CV-FR-11; CC BY 4.0). One CSV, one request a week:
// attendance, questions, debates and private member bills of each member of the 18th Lok Sabha, as totals for the term
// to date. Ministers, the Speaker and the Leader of Opposition are not reported ("NA"); their figures stay null with a note.

export const SYSTEM = "prs-mptrack", LEGISLATURE = "LS-18", SESSION = "term";
const CSV_URL = "https://prsindia.org/mptrack/download?id=25";
const PAGE = "https://prsindia.org/mptrack/18th-lok-sabha";
/** The only columns fetch() keeps: no age, gender or education ever reaches parse() or a proposal. */
const COLUMNS = ["mp_election_index", "mp_name", "term_start_date", "pc_name", "state", "debates", "private_member_bills", "questions", "attendance", "mp_note", "mp_house"] as const;
const NOTES = ["MINISTER", "SPEAKER", "LEADER_OF_OPPOSITION", "NOT_REPORTED"] as const;
export type ActivityNote = (typeof NOTES)[number];

/** dd-mm-yyyy to yyyy-mm-dd; null unless it is a real date (31-02-2026 is not). */
const ymd = (dmy: string) => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dmy.trim());
  const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  return iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso ? iso : null;
};
const count = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : null);
/** PRS gives attendance as a fraction (0.753968254); stored as a percentage with one decimal. */
const percent = (v: string) => { const n = Number(v); return v.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 1000) / 10 : null; };
/** Why figures are missing, from PRS's note; the note's own words are never stored. */
const noteOf = (note: string): ActivityNote => /minister/i.test(note) ? "MINISTER" : /(?<!deputy )speaker/i.test(note) ? "SPEAKER" : /leader of opposition|\bLoP\b/i.test(note) ? "LEADER_OF_OPPOSITION" : "NOT_REPORTED";
/** "Data corresponds to the period from 24-06-2024 to 03-12-2026." */
const periodOf = (note: string) => { const m = /from (\d{2}-\d{2}-\d{4}) to (\d{2}-\d{2}-\d{4})/i.exec(note); return m ? { from: ymd(m[1]), to: ymd(m[2]) } : { from: null, to: null }; };

const FIGURES = ["attendancePct", "questions", "debates", "privateMemberBills"] as const;

export interface Row { id: string; name: string; state: string; pc: string; termStart: string | null; attendancePct: number | null; questions: number | null; debates: number | null; privateMemberBills: number | null; note: ActivityNote | null; periodFrom: string | null; periodTo: string | null }

/** The member rows of a document (fetched or imported). Throws when the file is not the MP Track CSV. */
export function rowsOf(doc: RawDoc): Row[] {
  const records = csvRecords(doc.body);
  if (records.length && !COLUMNS.every((c) => c in records[0])) throw new Error(`activity: not the MP Track CSV (needs ${COLUMNS.join(", ")})`);
  const rows = records.filter((r) => r.mp_house.trim() === "Lok Sabha" && r.mp_election_index.trim()).map((r) => {
    const figures = { attendancePct: percent(r.attendance), questions: count(r.questions), debates: count(r.debates), privateMemberBills: count(r.private_member_bills) };
    const missing = Object.values(figures).some((v) => v === null);
    return { id: r.mp_election_index.trim(), name: r.mp_name.trim(), state: r.state.trim(), pc: r.pc_name.trim(), termStart: ymd(r.term_start_date), ...figures, note: missing ? noteOf(r.mp_note) : null, ...((p) => ({ periodFrom: p.from, periodTo: p.to }))(periodOf(r.mp_note)) };
  });
  // A figure no member has is a changed format (attendance as 75.4, counts as 1,234), not 545 members not reported.
  const unread = FIGURES.filter((k) => rows.length && rows.every((r) => r[k] === null));
  if (unread.length) throw new Error(`activity: no member has a readable ${unread.join(", ")}: the MP Track format changed`);
  return rows;
}

/** The file with only `COLUMNS`, for fetch() and for a manual import before it is stored. Throws when a column is missing. */
function trimmed(body: string): string {
  const records = csvRecords(body);
  if (!records.length || !COLUMNS.every((c) => c in records[0])) throw new Error(`activity: not the MP Track CSV (needs ${COLUMNS.join(", ")})`);
  return toCsv(records, COLUMNS);
}

/** Members of the 18th Lok Sabha by seat, from their Tenures (open or ended) on Lok Sabha seats since its first sitting. */
async function holders() {
  const rows = await prisma.tenure.findMany({
    where: { startDate: { gte: new Date("2024-06-01") }, position: { seatNo: { not: null }, institution: { slug: "lok-sabha" } } },
    select: { personId: true, person: { select: { name: true } }, position: { select: { jurisdiction: { select: { name: true, parent: { select: { name: true, stateUT: { select: { code: true } } } } } } } } },
  });
  const bySeat = new Map<string, { personId: string; name: string }[]>(), stateCode = new Map<string, string>();
  for (const t of rows) {
    const pc = t.position.jurisdiction, state = pc?.parent;
    if (!pc || !state) continue;
    const k = seatKey(state.name, pc.name);
    bySeat.set(k, [...(bySeat.get(k) ?? []), { personId: t.personId, name: t.person.name }]);
    if (state.stateUT?.code) stateCode.set(k, state.stateUT.code);
  }
  return { bySeat, stateCode };
}

/**
 * The person of each row: the saved PRS id first, else the one member of that seat in the 18th Lok Sabha with the same name
 * (name + Constituency + Lok Sabha number, AC 2). Rows left unresolved go to review with candidates: run.ts does not try
 * its name match on them, which has no Lok Sabha number (a namesake of an earlier House on the same seat).
 */
async function resolve(rows: Row[]) {
  const [{ bySeat, stateCode }, ext] = await Promise.all([
    holders(), prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person" }, select: { value: true, entityId: true } }),
  ]);
  const ids = new Map(ext.map((e) => [e.value, e.entityId]));
  return rows.map((r) => {
    const k = seatKey(r.state, r.pc);
    const same = (bySeat.get(k) ?? []).filter((h) => normalizeName(h.name) === normalizeName(r.name));
    const personId = ids.get(r.id) ?? (new Set(same.map((h) => h.personId)).size === 1 ? same[0].personId : undefined);
    return { r, personId, stateCode: stateCode.get(k) };
  });
}

const figure = z.number().nonnegative().nullable();
export const activity: SourceAdapter = {
  id: "activity",
  scraperSource: "PRS_INDIA",
  cadence: "45 4 * * 2", // Tuesdays; PRS updates after each sitting week
  schema: proposalSchema("activity", "update", z.object({
    label: z.string(), legislature: z.literal(LEGISLATURE), session: z.literal(SESSION),
    periodFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), periodTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    attendancePct: z.number().min(0).max(100).nullable(), questions: figure, debates: figure, privateMemberBills: figure,
    note: z.enum(NOTES).nullable(),
  }).strict(), true),
  expectsItems: true,
  importTypes: ["csv"], // the "Download Data" file of the MP Track page, if PRS ever blocks the VM
  importBody: trimmed, // no age, gender or education is stored or parsed from an upload either
  latestWins: true, // figures to date: this week's file replaces last week's held proposal
  // Figures grow after every sitting week, so every member changes at once; a wrong file is caught by the 80% row hold,
  // the zero-items check and the figure_decrease rule instead. 10% headroom: members matched since the last run (a
  // by-election, a review pick) have no figures stored yet. The first import (nothing stored) is always held.
  maxUpdateRatio: 1.1,

  async fetch(): Promise<RawDoc[]> {
    const res = await httpGet(CSV_URL, "text/csv");
    return [{ key: "ls-18", url: PAGE, body: trimmed(res.body), contentType: "text/csv" }];
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    return (await resolve(rowsOf(doc))).map(({ r, personId, stateCode }) => {
      const person: PersonHint = { system: SYSTEM, value: r.id, name: r.name, constituency: r.pc, ...(stateCode ? { stateCode } : {}) };
      return {
        entityType: "activity", op: "update", matchKey: `${SYSTEM}:${r.id}`, ...(personId ? { entityId: personId } : {}), person, sourceUrl: PAGE, group: r.state,
        after: {
          label: `${r.name}, ${r.pc} (${r.state})`, legislature: LEGISLATURE, session: SESSION, periodFrom: r.periodFrom, periodTo: r.periodTo,
          attendancePct: r.attendancePct, questions: r.questions, debates: r.debates, privateMemberBills: r.privateMemberBills, note: r.note,
        },
      };
    });
  },

  countItems: (doc) => rowsOf(doc).length,

  /** Members whose figures this file confirms, changed or not: their records get the check date. */
  async checkedScope(doc) {
    const rows = (await resolve(rowsOf(doc))).flatMap(({ r, personId }) => (personId ? [{ id: personId, matchKey: `${SYSTEM}:${r.id}` }] : []));
    return { entityType: "activity", rows };
  },

  /** Members with stored figures: 0 before the first import, so that run is held for the spot-check. */
  async recordCounts() {
    const n = (await prisma.activityRecord.groupBy({ by: ["personId"], where: { legislature: LEGISLATURE, session: SESSION } })).length;
    return { active: n, total: n };
  },
};
