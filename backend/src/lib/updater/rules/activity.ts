import { prisma } from "@/lib/db";
import { LEGISLATURE, SESSION } from "../adapters/activity";
import type { Proposal, Rule, RuleContext } from "../types";
import { day } from "./tenure";

// Activity rules (Story 8.16). Counts over a term only grow: a lower one means a wrong file or a wrong match. A stored
// figure that turns to "not reported" (a new minister, or a file that lost a column) needs a human too.

const COUNTS = { questions: "QUESTIONS", debates: "DEBATES", privateMemberBills: "PRIVATE_MEMBER_BILLS" } as const;
const FIGURES = { ...COUNTS, attendancePct: "ATTENDANCE_PCT" } as const;
type Stored = Map<string, Partial<Record<keyof typeof FIGURES, number>>>;
const stored = (ctx: RuleContext) => ctx.extra?.activity as Stored | undefined;

export const activityRules: Rule[] = [
  (p) => { const f = day(p.after.periodFrom), t = day(p.after.periodTo); return f && t && f > t ? "period_order" : null; },
  (p, { now }) => { const t = day(p.after.periodTo); return t && t > now ? "period_future" : null; },
  (p, ctx) => {
    const before = p.entityId ? stored(ctx)?.get(p.entityId) : undefined;
    if (!before) return null;
    return (Object.keys(COUNTS) as (keyof typeof COUNTS)[]).some((k) => typeof p.after[k] === "number" && before[k] !== undefined && (p.after[k] as number) < before[k]!) ? "figure_decrease" : null;
  },
  (p, ctx) => {
    const before = p.entityId ? stored(ctx)?.get(p.entityId) : undefined;
    if (!before) return null;
    return (Object.keys(FIGURES) as (keyof typeof FIGURES)[]).some((k) => before[k] !== undefined && p.after[k] == null) ? "figure_dropped" : null;
  },
];

export async function prepareActivityRules(all: Proposal[]): Promise<Stored> {
  const ids = all.filter((p) => p.entityType === "activity" && p.entityId).map((p) => p.entityId!);
  const out: Stored = new Map();
  if (!ids.length) return out;
  const rows = await prisma.activityRecord.findMany({
    where: { personId: { in: ids }, legislature: LEGISLATURE, session: SESSION, kind: { in: Object.values(FIGURES) } }, select: { personId: true, kind: true, value: true },
  });
  for (const r of rows) {
    if (r.value == null) continue;
    const key = (Object.keys(FIGURES) as (keyof typeof FIGURES)[]).find((k) => FIGURES[k] === r.kind)!;
    out.set(r.personId, { ...out.get(r.personId), [key]: Number(r.value) });
  }
  return out;
}
