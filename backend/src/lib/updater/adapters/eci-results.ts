import { load } from "cheerio";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import { ImportInvalid, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { extKey, normalizeName } from "../match";
import type { ElectionRef, Proposal, RawDoc, SourceAdapter } from "../types";
import { stateKey } from "./sansad-ls";

// Election results from results.eci.gov.in (Story 10.7). One page per seat; only seats with a declared result are used, so a
// count in progress is never on record. pageOf() reads the live page, everything after it works on `Seat`, which an admin can
// also type as JSON (docs/etl-pipelines.md). ECI gives a candidate no id: ours is the seat, the Election and the name.
// Checked against the bye-election pages of October 2026. Not seen yet: a general election's site, a seat still counting, an
// uncontested seat.

export const ID = "eci-results";
const SITE = "https://results.eci.gov.in";
const log = createLogger("UPDATER:eci-results");

/** ECI's State codes, with the name its pages print: pageOf() refuses a page whose name does not fit the code. */
const STATES: Record<string, [code: string, name: string]> = {
  S01: ["AP", "Andhra Pradesh"], S02: ["AR", "Arunachal Pradesh"], S03: ["AS", "Assam"], S04: ["BR", "Bihar"], S05: ["GA", "Goa"], S06: ["GJ", "Gujarat"],
  S07: ["HR", "Haryana"], S08: ["HP", "Himachal Pradesh"], S10: ["KA", "Karnataka"], S11: ["KL", "Kerala"], S12: ["MP", "Madhya Pradesh"], S13: ["MH", "Maharashtra"],
  S14: ["MN", "Manipur"], S15: ["ML", "Meghalaya"], S16: ["MZ", "Mizoram"], S17: ["NL", "Nagaland"], S18: ["OD", "Odisha"], S19: ["PB", "Punjab"],
  S20: ["RJ", "Rajasthan"], S21: ["SK", "Sikkim"], S22: ["TN", "Tamil Nadu"], S23: ["TR", "Tripura"], S24: ["UP", "Uttar Pradesh"], S25: ["WB", "West Bengal"],
  S26: ["CG", "Chhattisgarh"], S27: ["JH", "Jharkhand"], S28: ["UK", "Uttarakhand"], S29: ["TS", "Telangana"],
  U01: ["AN", "Andaman & Nicobar Islands"], U02: ["CH", "Chandigarh"], U03: ["DH", "Dadra & Nagar Haveli and Daman & Diu"], U05: ["DL", "Delhi"],
  U06: ["LD", "Lakshadweep"], U07: ["PY", "Puducherry"], U08: ["JK", "Jammu and Kashmir"], U09: ["LA", "Ladakh"],
};

const SEAT = /^(AC|PC)-(IN-[A-Z]{2})-(\d{1,3})$/;
const seatSchema = z.object({
  seat: z.string().regex(SEAT),
  /** The day the result was declared; null only while the file has no result (nominations before the poll). */
  declaredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  candidates: z.array(z.object({
    name: z.string().trim().min(1).max(200), party: z.string().trim().min(1).max(200).nullable(),
    votes: z.number().int().nonnegative().nullable(), status: z.enum(["won", "lost", "withdrawn", "rejected", "nota"]),
  }).strict()).min(1),
}).strict().superRefine((s, ctx) => {
  const n = (st: string) => s.candidates.filter((c) => c.status === st).length;
  // A tie is decided by the Returning Officer's draw of lots: the declared winner counts, never the higher number of votes.
  if ((n("won") || n("lost")) && (n("won") !== 1 || !s.declaredOn)) ctx.addIssue({ code: "custom", message: `${s.seat}: a result needs exactly one winner and declaredOn` });
  if (n("nota") > 1) ctx.addIssue({ code: "custom", message: `${s.seat}: NOTA is listed twice` });
});
const bodySchema = z.object({ seats: z.array(seatSchema).min(1) }).strict();
export type Seat = z.infer<typeof seatSchema>;
export type Candidate = Seat["candidates"][number];

// "u" flag via RegExp: tsc targets ES5.
const WORD_START = new RegExp("(^|[^\\p{L}\\p{M}])(\\p{L})", "gu");
const squash = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
/** "ASHOK ANAND" as "Ashok Anand"; a mixed-case name stays. A relative named to tell namesakes apart ("S/O ...") is never kept. */
export function cleanName(raw: string): string {
  const s = squash(raw.replace(/(?:[\s,(]*\b[SDWC]\s*\/\s*O\b|[\s,(]+F\s*-).*$/i, "")); // "F-" is a father, as Odisha's reports write it
  return /[a-z]/.test(s) ? s : s.toLowerCase().replace(WORD_START, (_, a: string, b: string) => a + b.toUpperCase());
}

/** A saved or fetched `candidateswise-<State><no>.htm` page; null while its result is not declared. Throws on any other page. */
export function pageOf(html: string): Seat | null {
  const $ = load(html);
  const title = /^(Assembly|Parliamentary) Constituency\s+(\d+)\s*-\s*.+\(([^()]+)\)$/.exec(squash($("h2").first().text()));
  const self = /(?:Constituencywise|Roundwise)([SU]\d{2})(\d{1,3})\.htm/.exec(html); // the page's own number, in the links to its other views
  if (!title || !self) throw new Error("eci-results: not a constituency result page (the page layout changed?)");
  const [, house, no, stateName] = title, state = STATES[self[1]];
  if (!state || stateKey(state[1]) !== stateKey(stateName) || self[2] !== no) throw new Error(`eci-results: page title and number do not agree (${self[1]}${self[2]}, ${no}, ${stateName})`);
  const seat = `${house === "Assembly" ? "AC" : "PC"}-IN-${state[0]}-${no}`;

  const rows = $(".cand-box").toArray().map((el) => {
    const text = (sel: string) => squash($(el).find(sel).first().text());
    // "won 13358 (+ 8482)": the Assembly and Lok Sabha pages nest these three differently.
    const [, word, votes] = /^([^\d(]*?)\s*(\d*)\s*(?:\(.*\))?$/.exec(text(".status")) ?? [, "", ""];
    return { name: text("h5"), party: text("h6"), word: word!.toLowerCase(), votes: votes! };
  });
  if (!rows.length || rows.some((r) => !r.name)) throw new Error(`eci-results: ${seat} lists no candidates (the page layout changed?)`);
  if (!rows.some((r) => /\bwon\b/.test(r.word))) {
    // Leading or trailing: the count goes on. Any other word may be a changed layout, which must not pass for "not declared yet".
    if (!rows.some((r) => /\b(leading|trailing)\b/.test(r.word))) log.warn("no known status on a result page", { seat, words: Array.from(new Set(rows.map((r) => r.word))) });
    return null;
  }

  const updated = /Last Updated at.*?\b(\d{2})\/(\d{2})\/(\d{4})/i.exec(squash($("body").text())); // "11:06 pm On 09/10/2026" is 9 October
  if (!updated) throw new Error(`eci-results: ${seat} has no "Last Updated" date`);
  const uncontested = rows.length === 1;
  const s = seatSchema.safeParse({
    seat, declaredOn: `${updated[3]}-${updated[2]}-${updated[1]}`,
    candidates: rows.map((r): Candidate => {
      const nota = r.name.toUpperCase() === "NOTA";
      if (!/^\d+$/.test(r.votes) && !uncontested) throw new Error(`eci-results: ${seat} has a vote count that is not a number`);
      return { name: nota ? "NOTA" : r.name, party: nota ? null : r.party || null, votes: /^\d+$/.test(r.votes) ? Number(r.votes) : null, status: nota ? "nota" : /\bwon\b/.test(r.word) ? "won" : "lost" };
    }),
  });
  if (!s.success) throw new Error(`eci-results: ${s.error.issues[0].message}`);
  return s.data;
}

export const label = (r: ElectionRef) => `${r.jurisdiction}:${r.type}:${r.year}:${r.kind}`;
/** The Election a document key starts with: `IN-BR:assembly:2025:general`, `IN:lok_sabha:2029:general`, or a bye-election on its seat. */
export function refOf(key: string): ElectionRef | null {
  const m = /^([A-Z0-9-]+):(assembly|lok_sabha):(\d{4}):(general|bye)(?::|$)/.exec(key);
  if (!m) return null;
  const [, jurisdiction, type, year, kind] = m, seat = SEAT.exec(jurisdiction);
  const fits = kind === "bye" ? seat?.[1] === (type === "assembly" ? "AC" : "PC") : type === "lok_sabha" ? jurisdiction === "IN" : /^IN-[A-Z]{2}$/.test(jurisdiction);
  return fits ? { jurisdiction, type, year: Number(year), kind: kind as ElectionRef["kind"] } : null;
}
export const seatIn = (r: ElectionRef, seat: string) =>
  r.kind === "bye" ? seat === r.jurisdiction : seat.startsWith(r.type === "assembly" ? `AC-${r.jurisdiction}-` : "PC-IN-");

const seatsOf = (doc: RawDoc) => bodySchema.parse(JSON.parse(doc.body)).seats;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The stored side of a document's seats. Read only. */
export async function stored(ref: ElectionRef, seats: string[], source = ID) {
  const election = await prisma.election.findFirst({
    where: { type: ref.type, year: ref.year, kind: ref.kind, status: { in: ["counting", "declared"] }, jurisdiction: { code: ref.jurisdiction } }, select: { id: true },
  });
  if (!election) throw new ImportInvalid(`${label(ref)}: no such Election is counting or declared. Add it or set its status first (POST and PATCH /api/admin/elections)`);
  const positions = await prisma.position.findMany({
    where: { seatNo: { not: null }, jurisdiction: { code: { in: seats } } }, orderBy: { seatNo: "asc" }, // 2 or 3 seats in 1951 and 1957
    select: { id: true, jurisdictionId: true, jurisdiction: { select: { code: true, name: true, parent: { select: { name: true, stateUT: { select: { code: true } } } } } } },
  });
  const ids = positions.map((p) => p.id), places = positions.map((p) => p.jurisdictionId!);
  const [ext, terms, tenures, vacancies, records, waiting] = await Promise.all([
    prisma.externalId.findMany({ where: { entityType: "person", system: { in: seats.map((s) => systemOf(ref, s)) } }, select: { system: true, value: true, entityId: true } }),
    prisma.externalId.findMany({ where: { entityType: "tenure", system: TERM_SYSTEM, value: { in: seats.map((s) => termOf(ref, s)) } }, select: { value: true, entityId: true } }),
    prisma.tenure.findMany({
      where: { positionId: { in: ids } },
      select: { id: true, positionId: true, personId: true, startDate: true, startDateApproximate: true, endDate: true, termNo: true, person: { select: { name: true, aliases: { select: { name: true } } } } },
    }),
    prisma.vacancy.findMany({ where: { positionId: { in: ids }, endsOn: null }, select: { id: true, positionId: true, startsOn: true } }),
    prisma.candidateRecord.findMany({
      where: { electionId: election.id, jurisdictionId: { in: places } },
      select: { id: true, jurisdictionId: true, personId: true, status: true, partyName: true, votes: true, voteShare: true, result: true, source: { select: { name: true } } },
    }),
    prisma.changeProposal.findMany({ where: { source, entityType: "tenure", op: "create", status: "NEEDS_REVIEW" }, select: { matchKey: true, after: true } }),
  ]);
  return {
    electionId: election.id,
    /** Start dates of new terms that wait in the queue, by matchKey. */
    waiting: new Map(waiting.map((w) => [w.matchKey, (w.after as { startDate?: string }).startDate])),
    people: new Map(ext.map((e) => [extKey(e.system, e.value), e.entityId])),
    seat(code: string) {
      const all = positions.filter((x) => x.jurisdiction!.code === code), p = all[0];
      if (!p) throw new Error(`eci-results: unknown constituency ${code}`);
      const { name, parent } = p.jurisdiction!;
      return {
        positionId: p.id, seatIds: all.map((x) => x.id), jurisdictionId: p.jurisdictionId!, name, state: parent!.name, stateCode: parent!.stateUT?.code,
        tenures: tenures.filter((t) => all.some((x) => x.id === t.positionId)), term: terms.find((t) => t.value === termOf(ref, code))?.entityId, vacancy: vacancies.find((v) => v.positionId === p.id),
        records: records.filter((r) => r.jurisdictionId === p.jurisdictionId),
      };
    },
  };
}
export type Db = Awaited<ReturnType<typeof stored>>;

/** Id of the term an Election began in a seat: there is one, whoever the declared winner is. */
export const TERM_SYSTEM = "eci-term";
export const termOf = (ref: ElectionRef, seat: string) => `${seat}:${ref.year}:${ref.kind}`;
/**
 * What the statistical reports do differently (Story 10.8). `source`: the adapter, whose final figures replace this feed's rows.
 * `known`: the stored person a row is, or the id of one who still waits for review. `terms`: the winner's terms, in place of ours.
 */
export interface Final {
  source: string;
  group: string;
  known(row: Candidate & { name: string }): { personId: string } | { ref: { system: string; value: string } } | undefined;
  terms?(winners: Row[]): Proposal[];
  lokSabhaTerm?: number;
}
export interface Row {
  c: Candidate; system: string; value: string; matchKey: string;
  known: string | undefined; personId: string | undefined; pending: { system: string; value: string } | undefined;
}

/** One id system per seat and Election: two rows of one result are two people, and the same person stands again in later ones. */
export const systemOf = (ref: ElectionRef, seat: string) => `eci:${termOf(ref, seat)}`;

/**
 * The seat's rows with their ids and the stored person, if known: the one this row was matched to before, or the sitting
 * member when the name is the same and no other candidate of the seat has it. Anyone else is a new person for the reviewer.
 */
export function rowsOf(ref: ElectionRef, s: Seat, db: Db, final?: Final): Row[] {
  const at = db.seat(s.seat), system = systemOf(ref, s.seat), holder = at.tenures.find((t) => !t.endDate);
  const people = s.candidates.filter((c) => c.status !== "nota").map((c) => ({ ...c, name: cleanName(c.name) }));
  const refused = (c: Candidate) => c.status === "withdrawn" || c.status === "rejected";
  const stood = new Set(people.filter((c) => !refused(c)).map((c) => normalizeName(c.name)));
  const seen = new Set<string>();
  return people.flatMap((c) => {
    const name = normalizeName(c.name), papers = refused(c);
    if (papers && stood.has(name)) return []; // more nomination papers of a candidate who stood
    const same = people.filter((x) => normalizeName(x.name) === name && refused(x) === papers);
    let value = same.length > 1 && !papers ? `${name}|${normalizeName(c.party ?? "")}` : name;
    if (seen.has(value)) {
      if (papers) return []; // a second set of papers
      // shortcut: namesakes of one party (or two Independents) are told apart by their order; ask ECI for a stable id if a recount ever swaps two.
      for (let n = 2; ; n++) if (!seen.has(`${value}#${n}`)) { value = `${value}#${n}`; break; }
    }
    seen.add(value);
    const known = db.people.get(extKey(system, value));
    const names = holder ? [holder.person.name, ...holder.person.aliases.map((a) => a.name)] : [];
    const sitting = !known && same.length === 1 && names.some((n) => normalizeName(n) === name) ? holder!.personId : undefined;
    const found = known ? undefined : final?.known(c), pending = found && "ref" in found ? found.ref : undefined;
    return [{ c, system, value, known, pending, personId: known ?? (found && "personId" in found ? found.personId : pending ? undefined : sitting), matchKey: `${system}:${value}` }];
  });
}

const personAfter = z.object({ name: z.string(), stateCode: z.string().optional(), constituency: z.string().optional() }).strict();
const ref = z.object({ system: z.string(), value: z.string() }).strict();
const recordAfter = z.object({
  status: z.enum(["contested", "withdrawn", "rejected", "nota"]), partyName: z.string().nullable(), votes: z.number().nullable(), voteShare: z.number().nullable(), result: z.enum(["won", "lost"]).nullable(),
}).strict();

export const eciResults: SourceAdapter = {
  id: ID,
  scraperSource: "ECI_PORTAL",
  cadence: "*/15 * * * *", // while due(): see below
  due: async () => (await prisma.election.count({ where: { status: "counting" } })) > 0,
  schema: z.union([
    proposalSchema("person", "create", personAfter, true),
    proposalSchema("person", "update", z.object({}).strict(), true), // saves the candidate's id on a sitting member
    proposalSchema("candidateRecord", "create", recordAfter.extend({ label: z.string(), electionId: z.string(), jurisdictionId: z.string(), personId: z.string().optional(), personRef: ref.optional() }).strict()),
    proposalSchema("candidateRecord", "update", recordAfter.partial().strict()),
    proposalSchema("tenure", "create", z.object({
      label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), partyName: z.string().nullable(), mechanism: z.literal("elected"), startDate: z.string(), endDate: z.null(), externalRef: ref,
    }).strict()),
    proposalSchema("tenure", "close", z.object({ label: z.string(), endDate: z.string() }).strict()),
    proposalSchema("vacancy", "close", z.object({ label: z.string(), endsOn: z.string() }).strict()),
  ]),
  expectsItems: true,
  reviewNewPeople: true,
  importTypes: ["html", "json"],
  importKey: "the Election, e.g. IN-BR:assembly:2025:general, or AC-IN-BR-1:assembly:2026:bye for a bye-election",
  electionOf: (doc) => refOf(doc.key),

  /** A saved seat page, or the typed JSON of docs/etl-pipelines.md. */
  importBody(body) {
    if (body.trimStart().startsWith("{")) {
      const r = bodySchema.safeParse(JSON.parse(body));
      if (!r.success) throw new ImportInvalid(`eci-results: ${r.error.issues[0].path.join(".") || "file"}: ${r.error.issues[0].message}`);
      return JSON.stringify(r.data);
    }
    let seat: Seat | null;
    try { seat = pageOf(body); } catch (e) { throw new ImportInvalid((e as Error).message); }
    if (!seat) throw new ImportInvalid("eci-results: this seat has no declared result yet");
    return JSON.stringify({ seats: [seat] });
  },

  /**
   * The seats of every Election that is counting (or declared, while the site still shows it) with a declared result. Any
   * failed request fails the run before anything is stored.
   * shortcut: one request a second, so five States at once (about 820 seats) fill the 15 minutes; read only the seats the
   * State's summary page calls declared once that page has been seen.
   */
  async fetch(): Promise<RawDoc[]> {
    const elections = await prisma.election.findMany({ where: { status: { in: ["counting", "declared"] } }, select: { id: true, type: true, year: true, kind: true, status: true, jurisdiction: { select: { code: true } } } });
    if (!elections.length) return [];
    const root = (await httpGet(`${SITE}/`, "text/html")).body;
    const next = /http-equiv\s*=\s*["']refresh["'][^>]*url\s*=\s*([^"'>\s]+)/i.exec(root)?.[1];
    const index = next && new URL(next, SITE).origin === SITE ? (await httpGet(new URL(next, SITE).href, "text/html")).body : "";
    // e.g. ResultAcByeOct2026: the folder of one round of elections
    const folders = Array.from(new Set(`${next ?? ""} ${root} ${index}`.match(/\b(?:Result(?:Ac|Pc)|(?:Ac|Pc)Result)(?:Gen|Bye)[A-Za-z]+\d{4}\b/g) ?? []));

    const docs: RawDoc[] = [];
    let found = false;
    for (const e of elections) {
      const r: ElectionRef = { jurisdiction: e.jurisdiction.code, type: e.type, year: e.year, kind: e.kind };
      const mine = folders.filter((f) => f.includes(e.type === "assembly" ? "Ac" : "Pc") && f.includes(e.kind === "bye" ? "Bye" : "Gen") && f.endsWith(String(e.year)));
      if (!mine.length || !refOf(label(r))) { if (e.status === "counting") log.warn("no results site for this Election yet", { election: label(r), folders }); continue; }
      const read = await readElection(r, e.id, mine);
      if (read) { found = true; docs.push(...read); } else if (e.status === "counting") log.warn("no result pages for this Election yet", { election: label(r), folders: mine });
    }
    if (!found && elections.some((e) => e.status === "counting")) throw new Error(`eci-results: no result pages for any Election that is counting (the site shows ${folders.join(", ") || "none"})`);
    return docs;
  },

  async parse(doc) {
    const r = refOf(doc.key);
    if (!r) throw new ImportInvalid(`eci-results: the key must be ${eciResults.importKey}`);
    const seats = seatsOf(doc), db = await stored(r, seats.map((s) => s.seat));
    return seats.flatMap((s) => {
      if (!seatIn(r, s.seat)) throw new ImportInvalid(`eci-results: ${s.seat} is not a seat of ${label(r)}`);
      if (s.declaredOn && Number(s.declaredOn.slice(0, 4)) !== r.year) throw new ImportInvalid(`eci-results: ${s.seat} was declared on ${s.declaredOn}, not in ${r.year}`);
      return seatProposals(r, s, db, doc.url);
    });
  },

  countItems: (doc) => seatsOf(doc).reduce((n, s) => n + s.candidates.length, 0),

  /** The rows of every seat in the document: a result read again and still the same. */
  async checkedScope(doc) {
    const r = refOf(doc.key)!, seats = seatsOf(doc), db = await stored(r, seats.map((s) => s.seat));
    return { entityType: "candidateRecord", rows: seats.flatMap((s) => {
      const records = db.seat(s.seat).records, nota = s.candidates.some((c) => c.status === "nota") && records.find((x) => x.status === "nota");
      return [...rowsOf(r, s, db).flatMap((x) => { const rec = x.known && records.find((y) => y.personId === x.known); return rec ? [{ id: rec.id, matchKey: x.matchKey }] : []; }),
        ...(nota ? [{ id: nota.id, matchKey: `${systemOf(r, s.seat)}:nota` }] : [])];
    }) };
  },

  // Not used while an Election is counting or declared (guardElection), and parse() accepts no other.
  async recordCounts() {
    const [active, total] = await Promise.all([prisma.tenure.count({ where: { endDate: null } }), prisma.candidateRecord.count()]);
    return { active, total };
  },
};

/** Seats without a page that one run accepts: the poll of a seat can be put off (a candidate's death). More means the site is broken. */
const MAX_MISSING = 3;
const RECENT_MS = 60 * 60_000;

/** The declared seats of one Election, or null when none of the folders has its pages. */
async function readElection(r: ElectionRef, electionId: string, folders: string[]): Promise<RawDoc[] | null> {
  const seats = r.kind === "bye" ? [r.jurisdiction] : (await prisma.jurisdiction.findMany({
    where: { code: { startsWith: r.type === "assembly" ? `AC-${r.jurisdiction}-` : "PC-IN-" }, validTo: null }, select: { code: true }, orderBy: { code: "asc" },
  })).map((j) => j.code);
  // A stored result is read again once an hour (a recount or a re-poll changes it), unless a review decision cleared its hash.
  const [won, snaps] = await Promise.all([
    prisma.candidateRecord.findMany({ where: { electionId, result: "won", lastCheckedAt: { gt: new Date(Date.now() - RECENT_MS) } }, select: { jurisdiction: { select: { code: true } } } }),
    prisma.sourceSnapshot.findMany({ where: { source: ID, key: { startsWith: `${label(r)}:` }, contentHash: { not: "" } }, select: { key: true } }),
  ]);
  const recent = new Set(won.map((w) => w.jurisdiction.code)), read = new Set(snaps.map((x) => x.key));
  const due = seats.filter((s) => !(recent.has(s) && read.has(`${label(r)}:${s}`)));
  if (!due.length) return [];

  const urlOf = (folder: string, seat: string) => {
    const [, , state, no] = SEAT.exec(seat)!;
    return `${SITE}/${folder}/candidateswise-${Object.keys(STATES).find((k) => `IN-${STATES[k][0]}` === state)}${no}.htm`;
  };
  /** The page, or null when there is none (404); every other failure is thrown. */
  const page = async (url: string) => {
    try { return (await httpGet(url, "text/html")).body; } catch (e) { if ((e as { httpStatus?: number }).httpStatus === 404) return null; throw e; }
  };
  for (const folder of folders) {
    const docs: RawDoc[] = [], missing: string[] = [];
    let any = due.length < seats.length; // the others were read from it within the hour
    for (const seat of due) {
      const url = urlOf(folder, seat), html = await page(url);
      if (html === null) {
        missing.push(seat);
        if (missing.length > MAX_MISSING || missing.length === due.length) break;
        continue;
      }
      any = true;
      const s = pageOf(html);
      if (s && s.seat !== seat) throw new Error(`eci-results: ${url} is the page of ${s.seat}`);
      if (s) docs.push({ key: `${label(r)}:${seat}`, url, body: JSON.stringify({ seats: [s] }), contentType: "application/json" });
    }
    if (any && missing.length > MAX_MISSING) throw new Error(`eci-results: ${label(r)} has no page for ${missing.join(", ")}: nothing used`);
    if (missing.length && any) log.warn("seats without a result page", { election: label(r), missing });
    if (any) return docs;
  }
  return null;
}

/** People first, then the terms that end, the results and the winner's new term: the later ones need the earlier. */
export function seatProposals(r: ElectionRef, s: Seat, db: Db, sourceUrl: string, final?: Final): Proposal[] {
  const at = db.seat(s.seat), system = systemOf(r, s.seat), rows = rowsOf(r, s, db, final);
  const place = `${at.name} (${at.state})`, group = (final?.group ?? `${place}, ${r.kind === "bye" ? "bye-election " : ""}${r.year}`).slice(0, 100);
  const base = { sourceUrl, group };
  const people: Proposal[] = [], records: Proposal[] = [];

  const nota = s.candidates.find((c) => c.status === "nota"), counted = [...rows.map((x) => x.c), ...(nota ? [nota] : [])].filter((c) => c.votes !== null);
  const total = counted.reduce((n, c) => n + c.votes!, 0);
  // ECI's own share: of all votes with NOTA. Without the NOTA row the list may not be complete, so there is no share.
  const share = (c: Candidate) => (nota?.votes != null && total > 0 && c.votes !== null ? Math.round((c.votes / total) * 10_000) / 100 : null);

  const record = (c: Candidate, matchKey: string, who: { personId?: string; personRef?: { system: string; value: string } }, name: string) => {
    const contested = c.status === "won" || c.status === "lost";
    const after: Record<string, unknown> = {
      status: contested ? "contested" : c.status, partyName: c.party, votes: c.votes, voteShare: share(c), result: contested ? c.status : null,
    };
    const old = c.status === "nota" ? at.records.find((x) => x.status === "nota") : who.personId ? at.records.find((x) => x.personId === who.personId) : undefined;
    if (!old) {
      records.push({ ...base, entityType: "candidateRecord", op: "create", matchKey, after: { label: `${name}, ${place}`, electionId: db.electionId, jurisdictionId: at.jurisdictionId, ...who, ...after } });
      return;
    }
    if (old.source && old.source.name !== ID && old.source.name !== final?.source) return; // the statistical report's final figures stand (Story 10.8)
    const was: Record<string, unknown> = { ...old, voteShare: old.voteShare === null ? null : Number(old.voteShare) };
    const changed = Object.fromEntries(Object.entries(after).filter(([k, v]) => was[k] !== v));
    if (Object.keys(changed).length) records.push({ ...base, entityType: "candidateRecord", op: "update", matchKey, entityId: old.id, after: changed });
  };

  for (const x of rows) {
    const hint = { system, value: x.value, name: x.c.name, ...(at.stateCode ? { stateCode: at.stateCode } : {}), constituency: at.name, ...(final?.lokSabhaTerm && x.c.status === "won" ? { lokSabhaTerm: final.lokSabhaTerm } : {}) };
    if (x.pending) { record(x.c, x.matchKey, { personRef: x.pending }, x.c.name); continue; }
    if (!x.personId) people.push({ ...base, entityType: "person", op: "create", matchKey: `person:${x.matchKey}`, person: hint, after: {
      // Only a member's Constituency is a fact about the Person; where a candidate stood is on the CandidateRecord.
      name: x.c.name, ...(at.stateCode ? { stateCode: at.stateCode } : {}), ...(x.c.status === "won" ? { constituency: at.name } : {}),
    } });
    else if (!x.known) people.push({ ...base, entityType: "person", op: "update", matchKey: `person:${x.matchKey}`, entityId: x.personId, person: hint, after: {} });
    record(x.c, x.matchKey, x.personId ? { personId: x.personId } : { personRef: { system, value: x.value } }, x.c.name);
  }
  if (nota) record(nota, `${system}:nota`, {}, "NOTA");

  if (final?.terms) return [...people, ...records, ...final.terms(rows.filter((x) => x.c.status === "won"))];
  const winner = rows.find((x) => x.c.status === "won");
  const closes: Proposal[] = [], terms: Proposal[] = [];
  if (winner && s.declaredOn) {
    // The site prints one "Last Updated" on every page and moves it on: a term that waits keeps the day it was first seen.
    const matchKey = `tenure:${winner.matchKey}`, day = db.waiting.get(matchKey) ?? s.declaredOn, name = winner.c.name, open = at.tenures.find((t) => !t.endDate);
    const begun = at.tenures.find((t) => t.id === at.term);
    // Or the same term from another feed ("June 2024" is stored as an approximate 1 June).
    const recorded = !!winner.personId && (begun?.personId === winner.personId || at.tenures.some((t) => t.personId === winner.personId
      && (ymd(t.startDate) >= day || (t.startDateApproximate && ymd(t.startDate).slice(0, 7) === day.slice(0, 7)))));
    if (!recorded) {
      // A re-poll changed the winner: the first one never held the seat by this Election, so no end date is made up. The new
      // term waits as `overlap`, and cannot be stored (one TERM_SYSTEM id), until that Tenure is undone.
      const replaced = !!begun;
      // The predecessor stays until the winner's own term can be stored, so the seat never looks empty.
      if (winner.personId && open && !replaced && ymd(open.startDate) < day) {
        closes.push({ ...base, entityType: "tenure", op: "close", matchKey: `close:${open.id}`, entityId: open.id, after: { label: `${open.person.name}, ${place}`, endDate: day } });
      }
      terms.push({ ...base, entityType: "tenure", op: "create", matchKey, after: {
        label: `${name}, ${place}${replaced ? ": the result changed, undo the earlier winner's term first" : ""}`,
        ...(winner.personId ? { personId: winner.personId } : { personRef: { system, value: winner.value } }),
        positionId: at.positionId, partyName: winner.c.party, mechanism: "elected", startDate: day, endDate: null,
        externalRef: { system: TERM_SYSTEM, value: termOf(r, s.seat) },
      } });
    }
    if (winner.personId && at.vacancy && ymd(at.vacancy.startsOn) <= day) {
      terms.push({ ...base, entityType: "vacancy", op: "close", matchKey: `vacancy:${at.vacancy.id}`, entityId: at.vacancy.id, after: { label: place, endsOn: day } });
    }
  }
  return [...people, ...closes, ...records, ...terms];
}
