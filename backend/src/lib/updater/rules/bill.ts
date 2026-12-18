import { prisma } from "@/lib/db";
import { isBackward } from "../adapters/prs-bills";
import type { Proposal, Rule, RuleContext } from "../types";

// Bill rules (Story 5.8, AC 3): a title is never blank, and a status only moves forward in the order of `BILL_STATUSES`.

type Stored = Map<string, string>; // bill id -> stored status
const stored = (ctx: RuleContext) => ctx.extra?.bill as Stored | undefined;

export const billRules: Rule[] = [
  (p) => (!("title" in p.after) && p.op !== "create") || (typeof p.after.title === "string" && p.after.title.trim()) ? null : "title_empty",
  (p, ctx) => {
    const before = p.entityId ? stored(ctx)?.get(p.entityId) : undefined;
    return p.op === "update" && before !== undefined && typeof p.after.status === "string" && isBackward(before, p.after.status) ? "status_backward" : null;
  },
];

export async function prepareBillRules(all: Proposal[]): Promise<Stored> {
  const ids = all.filter((p) => p.entityType === "bill" && p.op === "update" && p.entityId).map((p) => p.entityId!);
  if (!ids.length) return new Map();
  const rows = await prisma.bill.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
  return new Map(rows.map((r) => [r.id, r.status]));
}
