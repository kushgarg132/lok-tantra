import { z } from "zod";
import { prisma } from "@/lib/db";
import { ImportInvalid, proposalSchema } from "../contract";
import { normalizeName, trigramSimilarity } from "../match";
import { waitingMembers } from "../rules/person";
import type { ElectionRef, Proposal, RawDoc, SourceAdapter } from "../types";
import { cleanName, eciResults, label, refOf, rowsOf, seatProposals, stored, termOf, TERM_SYSTEM, type Candidate, type Db, type Final, type Row, type Seat } from "./eci-results";
import houseData from "./eci-stats/houses.json";
import partyNames from "./eci-stats/parties.json";
import { readReport, type ReportSeat } from "./eci-stats/read";
import { CURRENT_LS, seatKey, stateKey } from "./sansad-ls";

// Final results from the Election Commission's statistical reports (Lok Sabha: Story 10.8, Assemblies: Story 10.9), uploaded by
// hand. The report gives neither the date of the result nor who holds the seat now, so both come from the key and our own rows.
// Everything per candidate is eci-results' code: the same ids, so a result read by both is one row, and these figures win.
// Checked against the 21 files of 2023 to 2026 listed in story 10-9. The 11 of 2022 and 2023 that followed read the same. Older reports: not checked.

export const ID = "eci-stats";
type House = { no: number; years: number[]; from: string; to: string | null };
const HOUSES = houseData.houses as House[];
const PARTIES = partyNames as Record<string, string>;

/** Abbreviations are reused over the years: only those of the lists of 2022 and later are written out. */
export const partyName = (abbreviation: string | null, year: number) => (abbreviation && year >= 2022 ? PARTIES[abbreviation.toUpperCase()] ?? abbreviation : abbreviation);

interface Key { ref: ElectionRef; on: string | null; until: string | null; state: string; house: House | null }
const DAY = "\\d{4}-\\d{2}-\\d{2}";
/** What the uploader states about the file; see importKey. */
function keyOf(key: string): Key {
  const ref = refOf(key), bad = () => { throw new ImportInvalid(`eci-stats: the key must be ${eciStats.importKey}`); };
  const rest = ref && key.slice(label(ref).length).replace(/:r\d+$/, "");
  if (!ref || rest === null) return bad();
  if (ref.type === "lok_sabha" && ref.kind === "general") {
    const m = /^:(IN-[A-Z]{2})$/.exec(rest), house = HOUSES.find((h) => h.years.includes(ref.year));
    if (!m) return bad();
    if (!house) throw new ImportInvalid(`eci-stats: no Lok Sabha was elected in ${ref.year}`);
    return { ref, on: null, until: null, state: m[1], house };
  }
  const m = new RegExp(`^:(${DAY})(?:/(${DAY}))?$`).exec(rest);
  if (!m || Number(m[1].slice(0, 4)) !== ref.year || (m[2] && m[2] <= m[1])) return bad();
  return { ref, on: m[1], until: m[2] ?? null, state: ref.kind === "bye" ? ref.jurisdiction.slice(3, 8) : ref.jurisdiction, house: null };
}

/** States as a report names them, where today's map differs: today's codes, the first one being the rest of it, and the last year of the old extent. */
const DIVIDED: [name: string, codes: string[], until: number][] = [
  ["andhrapradesh", ["IN-AP", "IN-TS"], 2014], ["bihar", ["IN-BR", "IN-JH"], 2000], ["madhyapradesh", ["IN-MP", "IN-CG"], 2000], ["uttarpradesh", ["IN-UP", "IN-UK"], 2000],
  ["jammuandkashmir", ["IN-JK", "IN-LA"], 2019], ["jammukashmir", ["IN-JK", "IN-LA"], 2019], ["punjab", ["IN-PB", "IN-HR", "IN-HP", "IN-CH"], 1966], ["assam", ["IN-AS", "IN-ML", "IN-MZ", "IN-NL"], 1971],
  ["goadamananddiu", ["IN-GA", "IN-DH"], 1987], ["madras", ["IN-TN", "IN-AP", "IN-KL", "IN-KA"], 1967], ["bombay", ["IN-MH", "IN-GJ", "IN-KA"], 1960], ["mysore", ["IN-KA"], 1973],
  ["hyderabad", ["IN-TS", "IN-MH", "IN-KA"], 1956], ["travancorecochin", ["IN-KL", "IN-TN"], 1956], ["saurashtra", ["IN-GJ"], 1956], ["kutch", ["IN-GJ"], 1956], ["pepsu", ["IN-PB", "IN-HR"], 1956],
  ["patialaandeastpunjabstatesunion", ["IN-PB", "IN-HR"], 1956], ["madhyabharat", ["IN-MP"], 1956], ["bhopal", ["IN-MP"], 1956], ["vindhyapradesh", ["IN-MP"], 1956], ["ajmer", ["IN-RJ"], 1956], ["coorg", ["IN-KA"], 1956], ["bilaspur", ["IN-HP"], 1954],
];
/** A State spelled as one of ours, or renamed since. */
const RENAMED: Record<string, string> = { jammukashmir: "jammuandkashmir", orissa: "odisha", pondicherry: "puducherry", uttaranchal: "uttarakhand", laccadiveminicoyandamindiviislands: "lakshadweep" };
const letters = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");
const sameState = (s: string) => { const k = stateKey(s); return RENAMED[k] ?? RENAMED[letters(s)] ?? k; };

/** "GUNTUR EAST (SC)": the reservation is not part of the name. */
function placeName(raw: string): { name: string; reservation: string | null } {
  const m = /^(.*?)((?:\s*\((?:SC|ST|BL|GEN|SANGHA)\))+)$/i.exec(raw), name = cleanName(m?.[1] ?? raw);
  return { name, reservation: m ? /\((\w+)\)$/.exec(m[2].toUpperCase())![1] : null };
}

interface Place { code: string; seat: ReportSeat; id: string | null; validFrom: Date | null; validTo: Date | null; historyFrom: number | null; name: string; reservation: string | null; state: string; former: string | null }

/** The report's seats that belong to the key's State, each with the constituency on record it is; `id` null for one that has to be made. */
async function placesOf(k: Key, seats: ReportSeat[]): Promise<Place[]> {
  const kind = k.ref.type === "assembly" ? "AC" : "PC", past = k.house ? k.house.to !== null : k.until !== null;
  const states = await prisma.jurisdiction.findMany({ where: { kind: "STATE" }, select: { code: true, name: true } });
  const key = new Map(states.map((s) => [s.code, stateKey(s.name)]));
  if (!key.has(k.state)) throw new ImportInvalid(`eci-stats: no State ${k.state}`);
  /** Today's codes a report's State covers, or none for a State that is not this key's. */
  const covers = (name: string | null): { codes: string[]; former: string | null } => {
    if (name === null) return { codes: [k.state], former: null };
    const old = DIVIDED.find(([n, , until]) => (n === letters(name) || n === sameState(name)) && k.ref.year <= until);
    if (old) return { codes: old[1], former: old[1].length > 1 || key.get(old[1][0]) !== sameState(name) ? name : null };
    const code = states.find((s) => stateKey(s.name) === sameState(name))?.code;
    if (!code) throw new ImportInvalid(`eci-stats: the report names a State we do not know: ${name}`);
    return { codes: [code], former: null };
  };
  const wanted = seats.map((seat) => ({ seat, ...covers(seat.state) })).filter((x) => x.codes.includes(k.state));
  if (!wanted.length) throw new ImportInvalid(`eci-stats: the report has no constituency of ${k.state}`);
  const codes = Array.from(new Set(wanted.flatMap((x) => x.codes)));
  const known = await prisma.jurisdiction.findMany({
    where: { kind, parent: { code: { in: codes } } },
    select: { id: true, code: true, name: true, validFrom: true, validTo: true, aliases: { select: { name: true } }, parent: { select: { code: true } }, positions: { where: { seatNo: 1 }, select: { historyFrom: true } } },
  });

  const out: Place[] = [], used = new Map<string, string>(), missing: string[] = [];
  for (const { seat, codes: cs, former } of wanted) {
    const { name, reservation } = placeName(seat.name), n = (s: string) => seatKey("", s);
    const inState = known.filter((j) => cs.includes(j.parent!.code)).sort((a, b) => cs.indexOf(a.parent!.code) - cs.indexOf(b.parent!.code));
    const byName = inState.filter((j) => n(j.name) === n(name) || j.aliases.some((a) => n(a.name) === n(name)));
    // Another spelling: the number of the same list and a similar name. The number alone says nothing, lists are renumbered.
    const alike = seat.no === null ? [] : inState.filter((j) => j.code.endsWith(`-${seat.no}`) && !j.validTo && trigramSimilarity(j.name, name) >= (past ? 0.6 : 0.3));
    // Two seats of one State can share a name (Pipra in Bihar): the number tells them apart.
    const numbered = byName.find((x) => !x.validTo && x.code.endsWith(`-${seat.no}`));
    const j = numbered ?? byName.find((x) => !x.validTo) ?? byName[0] ?? (alike.length === 1 ? alike[0] : undefined);
    if (j) {
      if (used.has(j.code)) throw new ImportInvalid(`eci-stats: ${seat.name} and ${used.get(j.code)} are both ${j.code}`);
      used.set(j.code, seat.name);
      if (j.parent!.code === k.state) out.push({ code: j.code, seat, id: j.id, validFrom: j.validFrom, validTo: j.validTo, historyFrom: j.positions[0]?.historyFrom ?? null, name: j.name, reservation, state: k.state, former: null });
      continue;
    }
    if (!past) { missing.push(seat.name); continue; }
    if (cs[0] !== k.state) continue; // made with the State that kept the rest of the old one
    // shortcut: two former seats of one State whose names agree in their first 20 letters collide, and the applier refuses the second.
    const code = `${kind}-${k.state}-X-${name.toUpperCase().normalize("NFKD").replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20).replace(/-$/, "")}`;
    out.push({ code, seat, id: null, validFrom: null, validTo: null, historyFrom: null, name, reservation, state: k.state, former });
  }
  if (missing.length) throw new ImportInvalid(`eci-stats: not on record in ${k.state}: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ` and ${missing.length - 10} more` : ""}`);
  return out;
}

/** One constituency's rows as eci-results reads them; null when nobody has a vote (a poll put off or cancelled). */
function seatOf(p: Place, k: Key): Seat | null {
  const people = p.seat.rows.filter((r) => !r.nota), voted = people.filter((r) => (r.votes ?? 0) > 0);
  const marked = people.filter((r) => r.won), n = p.seat.members;
  let winners = marked;
  if (!marked.length) {
    if (people.length === n && !voted.length && people.every((r) => r.votes === null)) winners = people; // elected unopposed
    else if (!voted.length) return null;
    else {
      const ranked = [...voted].sort((a, b) => b.votes! - a.votes!);
      if (ranked.length < n || (ranked[n] && ranked[n].votes === ranked[n - 1].votes)) throw new ImportInvalid(`eci-stats: ${p.seat.name}: a tie, the report does not say who won (add a RESULT column with "won")`);
      winners = ranked.slice(0, n);
    }
  }
  if (winners.length !== n) throw new ImportInvalid(`eci-stats: ${p.seat.name}: ${winners.length} winners for ${n} seat(s)`);
  return { seat: p.code, declaredOn: k.on ?? k.house!.from, candidates: p.seat.rows.map((r) => ({
    name: r.name, party: partyName(r.party, k.ref.year), votes: r.votes, status: r.nota ? "nota" as const : winners.includes(r) ? "won" as const : "lost" as const,
  })) };
}

const reports = new WeakMap<Uint8Array, Promise<ReportSeat[]>>(); // a PDF of the whole country takes seconds, and one run reads it more than once
const STATE_NAMES = async () => new Set([...(await prisma.jurisdiction.findMany({ where: { kind: "STATE" }, select: { name: true } })).map((s) => stateKey(s.name)), ...DIVIDED.map(([n]) => n)]);
async function load(doc: RawDoc) {
  if (!doc.bytes) throw new ImportInvalid("eci-stats: send the report as xlsx or pdf");
  const k = keyOf(doc.key);
  if (!reports.has(doc.bytes)) {
    const names = await STATE_NAMES();
    reports.set(doc.bytes, readReport(doc.bytes, (s) => names.has(sameState(s)) || names.has(letters(s))));
  }
  let read: ReportSeat[];
  // The reader's own messages name a constituency and a number, never a candidate.
  try { read = await reports.get(doc.bytes)!; } catch (e) { reports.delete(doc.bytes); throw new ImportInvalid((e as Error).message.startsWith("eci-stats") ? (e as Error).message : "eci-stats: this file cannot be read"); }
  if (k.ref.kind === "bye") read = read.length === 1 ? read : (() => { throw new ImportInvalid("eci-stats: a bye-election file has one constituency"); })();
  const places = await placesOf(k, read);
  if (k.ref.kind === "bye" && places[0].code !== k.ref.jurisdiction) throw new ImportInvalid(`eci-stats: the file is the result of ${places[0].code}, not ${k.ref.jurisdiction}`);
  const seats = places.flatMap((p) => { const s = seatOf(p, k); return s ? [{ p, s }] : []; });
  return { k, seats, db: await stored(k.ref, places.filter((p) => p.id).map((p) => p.code), ID) };
}

/** A former constituency has no seat on record until its proposal is applied: only its people can be proposed. */
const unborn = (p: Place, stateName: string, stateCode?: string): ReturnType<Db["seat"]> => ({
  positionId: "", seatIds: [], jurisdictionId: "", name: p.name, state: stateName, stateCode, tenures: [], term: undefined, vacancy: undefined, records: [],
});

const PER_GROUP = 1500; // people one bulk approval can take in a minute
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const base = eciResults.schema as z.ZodUnion<[z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]>;
const ref = z.object({ system: z.string(), value: z.string() }).strict();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const eciStats: SourceAdapter = {
  id: ID,
  scraperSource: "ECI_PORTAL",
  cadence: "0 4 1 1 *", // never registered: importOnly
  importOnly: true,
  schema: z.union([
    ...base.options,
    proposalSchema("tenure", "create", z.object({
      label: z.string(), personId: z.string().optional(), personRef: ref.optional(), positionId: z.string(), partyName: z.string().nullable(), mechanism: z.literal("elected"),
      startDate: day, startDateApproximate: z.boolean(), endDate: day, termNo: z.number().int().nullable(), externalRef: ref,
    }).strict()),
    proposalSchema("constituency", "create", z.object({
      code: z.string(), name: z.string(), state: z.string(), reservation: z.string().nullable(), validFrom: day, validTo: day, seats: z.number().int().min(1).max(3), formerState: z.string().optional(),
    }).strict()),
    proposalSchema("constituency", "update", z.object({ label: z.string(), validFrom: day.optional(), validTo: day.optional(), historyFrom: z.number().int().optional() }).strict()),
  ] as unknown as [z.ZodTypeAny, z.ZodTypeAny]),
  expectsItems: false, // a file read again with nothing new has no proposals
  reviewNewPeople: true,
  importTypes: ["xlsx", "pdf"],
  importKey: "the Election and the day of its result, e.g. IN-RJ:assembly:2023:general:2023-12-03 (for an Assembly that has ended add the day its term ended: :2018-12-11/2023-12-03), AC-IN-RJ-193:assembly:2025:bye:2025-11-14, or a Lok Sabha and one State, e.g. IN:lok_sabha:2024:general:IN-UP",
  electionOf: (doc) => refOf(doc.key),
  fetch: async () => [],

  async parse(doc) {
    const { k, seats, db } = await load(doc);
    if (k.ref.type === "assembly" && k.ref.kind === "general") await assertLatest(k);
    const state = await prisma.jurisdiction.findUniqueOrThrow({ where: { code: k.state }, select: { name: true, stateUT: { select: { code: true } } } });
    const place = (s: string) => { const p = seats.find((x) => x.p.code === s)!.p; return p.id ? db.seat(s) : unborn(p, state.name, state.stateUT?.code); };
    const own: Db = { ...db, seat: place };
    const members = await formerMembers(k), what = `${state.name}, ${k.house ? `Lok Sabha ${k.ref.year}` : `Assembly ${k.ref.year}`}${k.ref.kind === "bye" ? " bye-election" : ""}`;

    const constituencies: Proposal[] = [], rest: Proposal[] = [], history: Proposal[] = [];
    let part = 1, people = 0;
    for (const { p, s } of seats) {
      const at = place(p.code);
      const out = seatProposals(k.ref, s, own, doc.url, {
        source: ID, group: `${what}, part ${part}`,
        known: knownIn(at, s, k, members),
        ...(k.house && k.house.to ? { lokSabhaTerm: k.house.no } : {}),
        // The members of the current House are kept by sansad-ls; those of an open Assembly term are eci-results' own logic.
        ...(k.house || k.until ? { terms: (winners: Row[]) => (k.house && !k.house.to ? [] : closedTerms(k, p, at, winners, doc.url, `${what}, part ${part}`)) } : {}),
      });
      rest.push(...(p.id ? out : out.filter((x) => x.entityType === "person")));
      people += out.filter((x) => x.entityType === "person").length;
      if (people > PER_GROUP) { part++; people = 0; }

      const from = k.house?.from ?? k.on!, to = k.house?.to ?? k.until;
      const b = { sourceUrl: doc.url, group: `${what}, constituencies` };
      if (!p.id) {
        constituencies.push({ ...b, entityType: "constituency", op: "create", matchKey: `constituency:${p.code}`, after: {
          code: p.code, name: p.name, state: p.state, reservation: p.reservation, validFrom: from, validTo: to, seats: p.seat.members, ...(p.former ? { formerState: p.former } : {}),
        } });
      } else {
        const won = rowsOf(k.ref, s, own, { source: ID, group: "", known: knownIn(at, s, k, members) }).some((x) => x.c.status === "won" && x.personId);
        const after = {
          ...(p.validTo && p.validFrom && from < ymd(p.validFrom) ? { validFrom: from } : {}), ...(p.validTo && to && to > ymd(p.validTo) ? { validTo: to } : {}),
          // The history of a seat starts where its first member is known, not where a file was uploaded.
          ...(won && k.ref.kind === "general" && (p.historyFrom === null || k.ref.year < p.historyFrom) ? { historyFrom: k.ref.year } : {}),
        };
        if (Object.keys(after).length) history.push({ ...b, entityType: "constituency", op: "update", matchKey: `constituency:${p.code}:${k.ref.year}`, entityId: p.id, after: { label: `${p.name} (${state.name})`, ...after } });
      }
    }
    return [...constituencies, ...rest, ...history];
  },

  /** The rows of every seat in the document: a report read again and still the same. */
  async checkedScope(doc) {
    const { k, seats, db } = await load(doc), members = await formerMembers(k);
    return { entityType: "candidateRecord", rows: seats.filter((x) => x.p.id).flatMap(({ p, s }) => {
      const at = db.seat(p.code), nota = at.records.find((r) => r.status === "nota");
      return [...rowsOf(k.ref, s, db, { source: ID, group: "", known: knownIn(at, s, k, members) }).flatMap((x) => { const r = x.personId && at.records.find((y) => y.personId === x.personId); return r ? [{ id: r.id, matchKey: x.matchKey }] : []; }),
        ...(nota && s.candidates.some((c) => c.status === "nota") ? [{ id: nota.id, matchKey: `eci:${termOf(k.ref, p.code)}:nota` }] : [])];
    }) };
  },

  recordCounts: () => eciResults.recordCounts(),
};

/** An Assembly's winners sit today only when no later one was elected: else the uploader has to say when their term ended. */
async function assertLatest(k: Key) {
  const later = await prisma.election.findFirst({ where: { type: "assembly", kind: "general", year: { gt: k.ref.year }, status: "declared", jurisdiction: { code: k.ref.jurisdiction } }, select: { year: true }, orderBy: { year: "asc" } });
  if (later && !k.until) throw new ImportInvalid(`eci-stats: ${k.ref.jurisdiction} elected a later Assembly in ${later.year}: add the day this one's term ended to the key, e.g. :${k.on}/${later.year}-12-31`);
}

interface Members { stored: { id: string; name: string }[]; waiting: { value: string; name: string }[] }
/** Who sat in the House, for a past Lok Sabha: stored people, and those sansad-ls-history still has in review (Story 8.12). */
async function formerMembers(k: Key): Promise<Members> {
  if (!k.house?.to) return { stored: [], waiting: [] };
  const no = k.house.no;
  const [stored, waiting] = await Promise.all([prisma.person.findMany({ where: { lokSabhaTerms: { has: no } }, select: { id: true, name: true } }), waitingMembers()]);
  return { stored, waiting: waiting.filter((w) => w.terms.includes(no)) };
}

const close = (a: string, b: string) => trigramSimilarity(a, b) >= 0.3 || normalizeName(a).split(" ").some((w) => w.length > 2 && normalizeName(b).split(" ").includes(w));

/** The stored person a row is, when more than the name says so. A similar name alone goes to the reviewer (lookalikes()). */
function knownIn(at: ReturnType<Db["seat"]>, s: Seat, k: Key, members: Members): Final["known"] {
  const rows = s.candidates.filter((c) => c.status !== "nota");
  const nameOf = (id: string) => at.tenures.find((t) => t.personId === id)?.person.name;
  return (c) => {
    // eci-results already has this Election's row: the same votes, which nobody else in the seat has.
    if (c.votes !== null && rows.filter((r) => r.votes === c.votes).length === 1) {
      const same = at.records.filter((r) => r.votes === c.votes && r.personId);
      if (same.length === 1) return { personId: same[0].personId! };
    }
    if (c.status !== "won" || !k.house) return undefined;
    // The member sansad.in has for this seat and House, whatever the spelling: the first one, before any bye-election.
    const holder = at.tenures.filter((t) => t.termNo === k.house!.no).sort((a, b) => +a.startDate - +b.startDate)[0];
    if (holder && close(nameOf(holder.personId)!, c.name)) return { personId: holder.personId };
    const exact = <T extends { name: string }>(l: T[]) => { const hit = l.filter((m) => normalizeName(m.name) === normalizeName(c.name)); return hit.length === 1 ? hit[0] : undefined; };
    const known = exact(members.stored), waits = exact(members.waiting);
    if (known && !waits) return { personId: known.id };
    return waits && !known ? { ref: { system: "sansad-ls", value: waits.value } } : undefined;
  };
}

/** The terms of a House or an Assembly that has ended, one per winner. */
function closedTerms(k: Key, p: Place, at: ReturnType<Db["seat"]>, winners: Row[], sourceUrl: string, group: string): Proposal[] {
  const start = k.house?.from ?? k.on!, endDate = k.house?.to ?? k.until!, termNo = k.house?.no ?? null;
  return winners.flatMap((x, i): Proposal[] => {
    const had = at.tenures.some((t) => t.personId === x.personId && (termNo !== null ? t.termNo === termNo : ymd(t.startDate) >= start && ymd(t.startDate) < endDate));
    if (x.personId && had) return [];
    return [{ sourceUrl, group, entityType: "tenure", op: "create", matchKey: `tenure:${x.matchKey}`, after: {
      label: `${x.c.name}, ${at.name} (${at.state})`,
      ...(x.personId ? { personId: x.personId } : { personRef: x.pending ?? { system: x.system, value: x.value } }),
      positionId: at.seatIds[i] ?? at.positionId, partyName: x.c.party, mechanism: "elected", startDate: start, startDateApproximate: k.house !== null, endDate, termNo,
      externalRef: { system: TERM_SYSTEM, value: `${termOf(k.ref, p.code)}${i ? `:${i + 1}` : ""}` },
    } }];
  });
}
