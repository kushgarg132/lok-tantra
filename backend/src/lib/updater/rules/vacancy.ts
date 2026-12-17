import { prisma } from "@/lib/db";
import type { Proposal, Rule, RuleContext } from "../types";
import { day } from "./tenure";

// Vacancy rules (Story 8.11). Proposal `after`: { positionId, startsOn, label } for a create, { endsOn, label } for a close.

interface VacancyRuleData { open: Map<string, string>; starts: Map<string, string> }
const data = (ctx: RuleContext) => ctx.extra?.vacancy as VacancyRuleData | undefined;

export const vacancyRules: Rule[] = [
  (p) => (p.op === "create" && !day(p.after.startsOn) ? "no_start" : null),
  (p, { now }) => { const s = day(p.after.startsOn); return s && s > now ? "start_future" : null; },
  (p, ctx) => (p.op === "create" && data(ctx)?.open.has(String(p.after.positionId)) ? "overlap" : null),
  (p, ctx) => {
    if (p.op !== "close") return null;
    const e = day(p.after.endsOn), s = day(data(ctx)?.starts.get(p.entityId ?? ""));
    if (!e) return "close_without_end";
    return e > ctx.now ? "end_future" : s && e < s ? "end_before_start" : null;
  },
];

export async function prepareVacancyRules(all: Proposal[]): Promise<VacancyRuleData> {
  const mine = all.filter((p) => p.entityType === "vacancy");
  const closing = new Set(mine.filter((p) => p.op === "close").map((p) => p.entityId));
  const rows = await prisma.vacancy.findMany({ where: { endsOn: null }, select: { id: true, positionId: true, startsOn: true } });
  return {
    open: new Map(rows.filter((r) => !closing.has(r.id)).map((r) => [r.positionId, r.id])),
    starts: new Map(rows.map((r) => [r.id, r.startsOn.toISOString().slice(0, 10)])),
  };
}
