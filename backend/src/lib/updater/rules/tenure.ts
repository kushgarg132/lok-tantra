import { prisma } from "@/lib/db";
import { normalizeName } from "../match";
import type { Proposal, Rule, RuleContext } from "../types";
import { personRules } from "./person";

// Tenure rules (Story 5.4). Proposal `after`: { personQid?, personId?, positionId, startDate, endDate, startDateApproximate, statementId }.

export interface TenureRuleData {
  /** Open tenures in the DB per position, minus those this run closes with a close that passes its own checks. */
  openByPosition: Map<string, string[]>;
  /** Start date (YYYY-MM-DD) of each tenure a close in this run targets, to check the end against. */
  closeStarts: Map<string, string>;
  /** Open (no end) tenure creates of this run per position. */
  openCreates: Map<string, number>;
  /** Wikidata person QIDs the applier can resolve: already mapped, or a create in this run that will apply. */
  resolvable: Set<string>;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const day = (s: unknown) => {
  if (typeof s !== "string" || !YMD.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(d.getTime()) || !d.toISOString().startsWith(s) ? null : d;
};
const data = (ctx: { extra?: Record<string, unknown> }) => ctx.extra?.tenure as TenureRuleData | undefined;
const pos = (p: Proposal) => String(p.after.positionId ?? "");

export const tenureRules: Rule[] = [
  (p) => (p.op === "create" || "startDate" in p.after ? (day(p.after.startDate) ? null : "no_start") : null),
  (p, { now }) => { const s = day(p.after.startDate); return s && s > now ? "start_future" : null; },
  (p, ctx) => endCheck(p, ctx.now, data(ctx)),
  // shortcut: every Position is one seat today; add a seat count to Position when a multi-holder office is seeded.
  (p, ctx) => {
    const d = data(ctx);
    if (!d || p.op !== "create" || p.after.endDate != null || !day(p.after.startDate)) return null; // no start: already no_start
    return (d.openByPosition.get(pos(p))?.length ?? 0) > 0 || (d.openCreates.get(pos(p)) ?? 0) > 1 ? "overlap" : null;
  },
  (p, ctx) => {
    const d = data(ctx), qid = p.after.personQid;
    if (!d || p.op !== "create" || p.after.personId) return null;
    return typeof qid === "string" && d.resolvable.has(qid) ? null : "person_pending";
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
  const open = positions.length
    ? await prisma.tenure.findMany({ where: { positionId: { in: positions }, endDate: null }, select: { id: true, positionId: true } })
    : [];
  const openByPosition = new Map<string, string[]>();
  for (const t of open) if (!closing.has(t.id)) openByPosition.set(t.positionId, [...(openByPosition.get(t.positionId) ?? []), t.id]);
  const openCreates = new Map<string, number>();
  // A statement without start or end is not an open term, just missing data (no_start).
  for (const p of tenures) if (p.op === "create" && p.after.endDate == null && day(p.after.startDate)) openCreates.set(pos(p), (openCreates.get(pos(p)) ?? 0) + 1);

  // A person create applies only when its QID is unmapped and no existing person has the same normalized name (run.ts `possible_duplicate`).
  const qids = Array.from(new Set(tenures.map((p) => p.after.personQid).filter((q): q is string => typeof q === "string")));
  const creates = all.filter((p) => p.entityType === "person" && p.op === "create" && p.person?.system === "wikidata");
  const [mapped, people] = await Promise.all([
    qids.length ? prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person", value: { in: qids } }, select: { value: true } }) : [],
    creates.length ? prisma.person.findMany({ select: { name: true } }) : [],
  ]);
  const resolvable = new Set(mapped.map((m) => m.value));
  const names = new Set(people.map((x) => normalizeName(x.name)));
  for (const c of creates) {
    const q = c.person!.value, n = normalizeName(c.person!.name);
    const valid = personRules.every((r) => r(c, ctx) === null); // a person create held for its own checks will not apply this run
    if (!resolvable.has(q) && n && !names.has(n) && valid) resolvable.add(q);
    if (n) names.add(n); // a second QID with the same name is a possible_duplicate (run.ts)
  }
  return { openByPosition, closeStarts, openCreates, resolvable };
}
