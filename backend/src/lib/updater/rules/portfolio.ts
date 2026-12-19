import { prisma } from "@/lib/db";
import { extKey, personRefOf } from "../match";
import type { Proposal, Rule, RuleContext } from "../types";
import { day } from "./tenure";

// Portfolio rules (Story 9.4). Proposal `after`: { label, personId | personRef, positionId, ministry, startDate } for a
// create, { label, endDate } for a close.

interface PortfolioRuleData {
  /** Start (YYYY-MM-DD) of each stored Portfolio a close in this run targets. */
  starts: Map<string, string>;
  /** `${personId}|${positionId}` of every open Tenure stored, and of every tenure create of this run that names a person by id. */
  tenures: Set<string>;
  /** extKey() of the person ids already mapped. */
  mapped: Set<string>;
}
const data = (ctx: RuleContext) => ctx.extra?.portfolio as PortfolioRuleData | undefined;

export const portfolioRules: Rule[] = [
  (p) => (p.op === "create" && !day(p.after.startDate) ? "no_start" : null),
  (p, { now }) => { const s = day(p.after.startDate); return p.op === "create" && s && s > now ? "start_future" : null; },
  (p, ctx) => {
    if (p.op !== "close") return null;
    const e = day(p.after.endDate), s = day(data(ctx)?.starts.get(p.entityId ?? ""));
    if (!e) return "close_without_end";
    return e > ctx.now ? "end_future" : s && e < s ? "end_before_start" : null;
  },
  // The Tenure it belongs to is not there yet: its person waits for review. Re-checked when the document is parsed again.
  (p, ctx) => {
    const d = data(ctx);
    if (!d || p.op !== "create") return null;
    if (typeof p.after.personId === "string") return d.tenures.has(`${p.after.personId}|${p.after.positionId}`) ? null : "tenure_pending";
    const ref = personRefOf(p.after);
    return ref && d.mapped.has(extKey(ref.system, ref.value)) ? null : "tenure_pending";
  },
];

export async function preparePortfolioRules(all: Proposal[]): Promise<PortfolioRuleData> {
  const mine = all.filter((p) => p.entityType === "portfolio");
  const closes = mine.filter((p) => p.op === "close" && p.entityId).map((p) => p.entityId!);
  const creates = mine.filter((p) => p.op === "create");
  const positions = Array.from(new Set(creates.map((p) => String(p.after.positionId ?? ""))));
  const refs = creates.flatMap((p) => personRefOf(p.after) ?? []);
  const [rows, open, mapped] = await Promise.all([
    closes.length ? prisma.portfolio.findMany({ where: { id: { in: closes } }, select: { id: true, startDate: true } }) : [],
    positions.length ? prisma.tenure.findMany({ where: { positionId: { in: positions }, endDate: null }, select: { personId: true, positionId: true } }) : [],
    refs.length ? prisma.externalId.findMany({ where: { entityType: "person", OR: refs.map((r) => ({ system: r.system, value: r.value })) }, select: { system: true, value: true } }) : [],
  ]);
  const tenures = new Set(open.map((t) => `${t.personId}|${t.positionId}`));
  for (const p of all) if (p.entityType === "tenure" && p.op === "create" && typeof p.after.personId === "string") tenures.add(`${p.after.personId}|${p.after.positionId}`);
  return {
    starts: new Map(rows.map((r) => [r.id, r.startDate.toISOString().slice(0, 10)])),
    tenures,
    mapped: new Set(mapped.map((m) => extKey(m.system, m.value))),
  };
}
