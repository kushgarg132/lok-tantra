import { prisma } from "@/lib/db";
import { normalizeName } from "../match";
import type { Proposal, Rule } from "../types";

// Tenure rules (Story 5.4). Proposal `after`: { personQid?, personId?, positionId, startDate, endDate, startDateApproximate, statementId }.

export interface TenureRuleData {
  /** Open tenures in the DB per position, minus those this run closes with an end date. */
  openByPosition: Map<string, string[]>;
  /** Open (no end) tenure creates of this run per position. */
  openCreates: Map<string, number>;
  /** Wikidata person QIDs the applier can resolve: already mapped, or created cleanly earlier in this run. */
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
  (p) => {
    if (p.after.endDate == null) return p.op === "close" ? "close_without_end" : null;
    const e = day(p.after.endDate), s = day(p.after.startDate);
    if (!e) return "end_invalid";
    return s && e < s ? "end_before_start" : null;
  },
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

export async function prepareTenureRules(all: Proposal[]): Promise<TenureRuleData> {
  const tenures = all.filter((p) => p.entityType === "tenure");
  const positions = Array.from(new Set(tenures.map(pos).filter(Boolean)));
  const closing = new Set(tenures.filter((p) => p.op === "close" && p.after.endDate != null && p.entityId).map((p) => p.entityId!));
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
    if (!resolvable.has(q) && n && !names.has(n)) { resolvable.add(q); names.add(n); }
  }
  return { openByPosition, openCreates, resolvable };
}
