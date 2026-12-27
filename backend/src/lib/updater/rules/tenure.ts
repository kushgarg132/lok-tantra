import { prisma } from "@/lib/db";
import { extKey, lookalikes, matchPerson, normalizeName, personRefOf, type PersonRow } from "../match";
import { nameIndex } from "../similar";
import type { Proposal, Rule, RuleContext } from "../types";
import { personRules } from "./person";

// Tenure rules (Story 5.4). Proposal `after`: { personQid? | personRef? | personId?, positionId, startDate, endDate, ... }.

export interface TenureRuleData {
  /** Open tenures in the DB per position, minus those this run closes with a close that passes its own checks. */
  openByPosition: Map<string, string[]>;
  /** Start date (YYYY-MM-DD) of each tenure a close in this run targets, to check the end against. */
  closeStarts: Map<string, string>;
  /** End of the term a valid close in this run ends, per position: the next one cannot begin before it. */
  closeEnds: Map<string, string>;
  /** Open (no end) tenure creates of this run per position. */
  openCreates: Map<string, number>;
  /** Latest start (YYYY-MM-DD) per position of any stored term or create in this run (Story 9.3, `later_holder`). */
  latestStart: Map<string, string>;
  /** Positions with many holders at once (Story 9.4): `overlap` and `later_holder` do not apply per seat. */
  multi: Set<string>;
  /** `${personId}|${positionId}` of open tenures (not closed in this run) and open creates by person id on multi-holder Positions. */
  multiHolders: Map<string, number>;
  /** Who has a term with this House number, by person or person id of the Source: the seats of it, stored and in this run (Story 10.8, `two_seats`). */
  houseSeats: Map<string, Set<string>>;
  /** Stored `lokSabhaTerms` of the people named by id, where on record (Story 10.8, `term_not_listed`). */
  listedTerms: Map<string, number[]>;
  /** extKey() of the people the applier can resolve: already mapped, or a create in this run that will apply. */
  resolvable: Set<string>;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const day = (s: unknown) => {
  if (typeof s !== "string" || !YMD.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(d.getTime()) || !d.toISOString().startsWith(s) ? null : d;
};
const data = (ctx: { extra?: Record<string, unknown> }) => ctx.extra?.tenure as TenureRuleData | undefined;
const pos = (p: Proposal) => String(p.after.positionId ?? "");
/** One person and one House: `personId`, or the Source's id of someone not stored yet. */
const houseKey = (after: Record<string, unknown>) => `${typeof after.personId === "string" ? after.personId : JSON.stringify(personRefOf(after))}|${after.termNo}`;

export const tenureRules: Rule[] = [
  // Story 10.8: elected from two seats of one House, a member gives one up. The report does not say which.
  (p, ctx) => (p.op === "create" && typeof p.after.termNo === "number" && p.after.endDate != null && (data(ctx)?.houseSeats?.get(houseKey(p.after))?.size ?? 0) > 1 ? "two_seats" : null),
  // Story 10.8: the report names a House that sansad.in does not list for this person: probably a namesake.
  (p, ctx) => {
    const terms = p.op === "create" && p.after.endDate != null && typeof p.after.personId === "string" ? data(ctx)?.listedTerms.get(p.after.personId) : undefined;
    return terms && typeof p.after.termNo === "number" && !terms.includes(p.after.termNo) ? "term_not_listed" : null;
  },
  (p) => (p.op === "create" || "startDate" in p.after ? (day(p.after.startDate) ? null : "no_start") : null),
  (p, { now }) => { const s = day(p.after.startDate); return s && s > now ? "start_future" : null; },
  (p, ctx) => endCheck(p, ctx.now, data(ctx)),
  // Story 9.3 (AC 2): an open-ended statement is not current when a later term of the Position is known (stored or in this run).
  (p, ctx) => {
    const d = data(ctx);
    if (!d || p.op !== "create" || p.after.endDate != null || !day(p.after.startDate) || d.multi.has(pos(p))) return null;
    return String(p.after.startDate) < (d.latestStart.get(pos(p)) ?? "") ? "later_holder" : null;
  },
  // A multi-holder Position (a Council of Ministers rank) has no seat to overlap on, but one person holds it once at a time.
  // Open creates that start before the latest are `later_holder` above, so only ties at the latest start count here.
  (p, ctx) => {
    const d = data(ctx);
    if (!d || p.op !== "create" || p.after.endDate != null || !day(p.after.startDate)) return null; // no start: already no_start
    if (d.multi.has(pos(p))) return typeof p.after.personId === "string" && (d.multiHolders.get(`${p.after.personId}|${pos(p)}`) ?? 0) > 1 ? "overlap" : null;
    if (String(p.after.startDate) < (d.latestStart.get(pos(p)) ?? "")) return null;
    return (d.openByPosition.get(pos(p))?.length ?? 0) > 0 || String(p.after.startDate) < (d.closeEnds.get(pos(p)) ?? "") || (d.openCreates.get(pos(p)) ?? 0) > 1 ? "overlap" : null;
  },
  (p, ctx) => {
    const d = data(ctx), ref = personRefOf(p.after);
    if (!d || p.op !== "create" || p.after.personId) return null;
    return ref && d.resolvable.has(extKey(ref.system, ref.value)) ? null : "person_pending";
  },
];

/** End-date check shared by the rule and by prepare (a close that fails it does not free the seat). */
function endCheck(p: Proposal, now: Date, d?: TenureRuleData): string | null {
  if (p.after.endDate == null) return p.op === "close" ? "close_without_end" : null;
  const e = day(p.after.endDate);
  if (!e) return "end_invalid";
  if (e > now) return "end_future"; // an announced retirement: the holder is still sitting
  const s = day(p.after.startDate) ?? (p.entityId ? day(d?.closeStarts.get(p.entityId)) : null);
  return s && e < s ? "end_before_start" : null;
}

export async function prepareTenureRules(all: Proposal[], ctx: RuleContext): Promise<TenureRuleData> {
  const tenures = all.filter((p) => p.entityType === "tenure");
  const closes = tenures.filter((p) => p.op === "close" && p.entityId);
  const targets = closes.length
    ? await prisma.tenure.findMany({ where: { id: { in: closes.map((p) => p.entityId!) } }, select: { id: true, positionId: true, startDate: true } })
    : [];
  const closeStarts = new Map(targets.map((t) => [t.id, t.startDate.toISOString().slice(0, 10)]));
  const positions = Array.from(new Set([...tenures.map(pos), ...targets.map((t) => t.positionId)].filter(Boolean)));
  const closing = new Set(closes.filter((p) => !endCheck(p, ctx.now, { closeStarts } as TenureRuleData)).map((p) => p.entityId!));
  const closeEnds = new Map(closes.filter((p) => closing.has(p.entityId!)).flatMap((p) => { const t = targets.find((x) => x.id === p.entityId); return t ? [[t.positionId, String(p.after.endDate)] as const] : []; }));
  const multi = new Set(positions.length
    ? (await prisma.position.findMany({ where: { id: { in: positions }, multiHolder: true }, select: { id: true } })).map((x) => x.id)
    : []);
  const open = positions.length
    ? await prisma.tenure.findMany({ where: { positionId: { in: positions }, endDate: null }, select: { id: true, positionId: true, personId: true } })
    : [];
  const multiHolders = new Map<string, number>();
  const hold = (k: string) => multiHolders.set(k, (multiHolders.get(k) ?? 0) + 1);
  for (const t of open) if (multi.has(t.positionId) && !closing.has(t.id)) hold(`${t.personId}|${t.positionId}`);
  for (const p of tenures) if (p.op === "create" && p.after.endDate == null && multi.has(pos(p)) && typeof p.after.personId === "string") hold(`${p.after.personId}|${pos(p)}`);
  const openByPosition = new Map<string, string[]>();
  for (const t of open) if (!closing.has(t.id)) openByPosition.set(t.positionId, [...(openByPosition.get(t.positionId) ?? []), t.id]);
  const latestStart = new Map<string, string>();
  const later = (k: string, s: string) => { if (s > (latestStart.get(k) ?? "")) latestStart.set(k, s); };
  const stored = positions.length
    ? await prisma.tenure.findMany({ where: { positionId: { in: positions } }, select: { positionId: true, startDate: true } })
    : [];
  for (const t of stored) later(t.positionId, t.startDate.toISOString().slice(0, 10));
  // A future start (an announced swearing-in, held as start_future) does not make today's holder an older one.
  for (const p of tenures) if (p.op === "create" && day(p.after.startDate) && day(p.after.startDate)! <= ctx.now) later(pos(p), String(p.after.startDate));
  const openCreates = new Map<string, number>();
  // A statement without start or end is not an open term, just missing data (no_start). Counted at the latest start only (overlap).
  for (const p of tenures) if (p.op === "create" && p.after.endDate == null && day(p.after.startDate) && String(p.after.startDate) === latestStart.get(pos(p))) openCreates.set(pos(p), (openCreates.get(pos(p)) ?? 0) + 1);

  const houseSeats = new Map<string, Set<string>>();
  const sat = (k: string, position: string) => houseSeats.set(k, (houseSeats.get(k) ?? new Set()).add(position));
  const members = tenures.filter((p) => p.op === "create" && typeof p.after.termNo === "number" && p.after.endDate != null);
  for (const p of members) sat(houseKey(p.after), pos(p));
  const ids = members.flatMap((p) => (typeof p.after.personId === "string" ? [p.after.personId] : []));
  if (ids.length) for (const t of await prisma.tenure.findMany({ where: { personId: { in: ids }, termNo: { not: null }, position: { institution: { slug: "lok-sabha" } } }, select: { personId: true, termNo: true, positionId: true } })) sat(houseKey(t), t.positionId);

  const listed = ids.length ? await prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, lokSabhaTerms: true } }) : [];
  const listedTerms = new Map(listed.flatMap((x) => (x.lokSabhaTerms?.length ? [[x.id, x.lokSabhaTerms] as [string, number[]]] : [])));

  return { openByPosition, listedTerms, houseSeats, closeStarts, closeEnds, openCreates, latestStart, multi, multiHolders, resolvable: await resolvableRefs(tenures, all, ctx) };
}

/** extKey() of the people named by the `personRef`s of `rows` that the applier can resolve (also candidate records, Story 10.7). */
export async function resolvableRefs(rows: Proposal[], all: Proposal[], ctx: RuleContext): Promise<Set<string>> {
  // A person create applies only when its id is unmapped and no existing person may be the same one (run.ts `possible_duplicate`).
  const refs = rows.flatMap((p) => personRefOf(p.after) ?? []);
  const systems = Array.from(new Set(refs.map((r) => r.system)));
  const hinted = all.filter((p) => p.entityType === "person" && p.person && systems.includes(p.person.system));
  const creates = hinted.filter((p) => p.op === "create"), updates = hinted.filter((p) => p.op === "update");
  const [mapped, people] = await Promise.all([
    systems.length ? prisma.externalId.findMany({ where: { entityType: "person", system: { in: systems } }, select: { system: true, value: true, entityId: true } }) : [],
    hinted.length ? prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, lokSabhaTerms: true } }) as Promise<PersonRow[]> : [],
  ]);
  const { near, score } = ctx.index ?? await nameIndex(hinted.map((p) => p.person!.name), people);
  const resolvable = new Set(mapped.map((m) => extKey(m.system, m.value)));
  const names = new Set<string>();
  for (const c of ctx.newIdsWait ? [] : creates) { // reviewNewIds: a new person waits for review, so their tenures wait too
    const h = c.person!, key = extKey(h.system, h.value), n = normalizeName(h.name);
    const valid = personRules.every((r) => r(c, ctx) === null); // a person create held for its own checks will not apply this run
    const taken = new Set(mapped.filter((m) => m.system === h.system).map((m) => m.entityId));
    if (!resolvable.has(key) && n && !names.has(n) && valid && !lookalikes(h, near(h.name), taken, score).length) resolvable.add(key);
    if (n) names.add(n); // a second id with the same name is a possible_duplicate (run.ts)
  }
  // An update that run.ts matches by name saves the id when it applies, before the tenures of the run.
  const ids = new Map(mapped.map((m) => [extKey(m.system, m.value), m.entityId]));
  for (const u of ctx.newIdsWait ? [] : updates) if ("personId" in matchPerson(u.person!, near(u.person!.name), ids, score) && personRules.every((r) => r(u, ctx) === null)) resolvable.add(extKey(u.person!.system, u.person!.value));
  return resolvable;
}
