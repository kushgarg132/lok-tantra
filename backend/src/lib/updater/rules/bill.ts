import { prisma } from "@/lib/db";
import { billKey, isBackward, SYSTEM } from "../adapters/prs-bills";
import type { Proposal, Rule, RuleContext } from "../types";

// Bill rules (Story 5.8, AC 3): a title is never blank, a status only moves forward in the order of `BILL_STATUSES`, and
// a bill stored before this feed is never doubled or taken over without a human (`possible_duplicate`).

interface Stored { status: Map<string, string>; slugOf: Map<string, string>; titles: Set<string> }
const stored = (ctx: RuleContext) => ctx.extra?.bill as Stored | undefined;
const slugOf = (p: Proposal) => p.matchKey.slice(SYSTEM.length + 1);

export const billRules: Rule[] = [
  (p) => (!("title" in p.after) && p.op !== "create") || (typeof p.after.title === "string" && p.after.title.trim()) ? null : "title_empty",
  (p, ctx) => {
    const before = p.entityId ? stored(ctx)?.status.get(p.entityId) : undefined;
    return p.op === "update" && before !== undefined && typeof p.after.status === "string" && isBackward(before, p.after.status) ? "status_backward" : null;
  },
  (p, ctx) => {
    const s = stored(ctx);
    if (!s || !p.matchKey.startsWith(`${SYSTEM}:`)) return null;
    if (p.op === "create") return typeof p.after.title === "string" && s.titles.has(billKey(p.after.title)) ? "possible_duplicate" : null;
    // An update of a Bill that is not this slug's yet: attaching a stored Bill to the PRS id.
    return p.op === "update" && p.entityId && s.slugOf.get(p.entityId) !== slugOf(p) ? "possible_duplicate" : null;
  },
];

export async function prepareBillRules(all: Proposal[]): Promise<Stored> {
  const bills = all.filter((p) => p.entityType === "bill");
  const ids = bills.filter((p) => p.op === "update" && p.entityId).map((p) => p.entityId!);
  const [rows, ext, titles] = await Promise.all([
    ids.length ? prisma.bill.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }) : [],
    ids.length ? prisma.externalId.findMany({ where: { entityType: "bill", system: SYSTEM, entityId: { in: ids } }, select: { entityId: true, value: true } }) : [],
    bills.some((p) => p.op === "create") ? prisma.bill.findMany({ select: { title: true }, take: 5000 }) : [],
  ]);
  return {
    status: new Map(rows.map((r) => [r.id, r.status])),
    slugOf: new Map(ext.map((e) => [e.entityId, e.value])),
    titles: new Set(titles.map((t) => billKey(t.title))),
  };
}
