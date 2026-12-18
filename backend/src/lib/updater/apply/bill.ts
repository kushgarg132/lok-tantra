import { isBackward, SYSTEM } from "../adapters/prs-bills";
import type { EntityApplier, Fields } from "./types";

// Bill writes (Story 5.8). A create saves the PRS slug from the matchKey (`prs-bill:<slug>`) as the Bill's ExternalId;
// apply.ts removes it again on an undo's delete. `summary` is the reviewed AI summary (Story 5.7): null while pending.

const FIELDS = ["title", "type", "introducedIn", "introducedOn", "status", "summary", "ministry", "fullTextUrl"] as const;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The `after` keys this applier stores, with dates as Date. */
function dataOf(a: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) if (k in a) out[k] = k === "introducedOn" ? (typeof a[k] === "string" ? new Date(`${a[k]}T00:00:00Z`) : null) : (a[k] ?? null);
  return out;
}

export const billApplier: EntityApplier = {
  async load(tx, id) {
    const b = await tx.bill.findUnique({ where: { id }, select: { title: true, type: true, introducedIn: true, introducedOn: true, status: true, summary: true, ministry: true, fullTextUrl: true } });
    return b ? { ...b, introducedOn: ymd(b.introducedOn) } : null;
  },

  async apply(tx, p, meta) {
    const a = p.after as Fields;
    if (p.op === "delete" && p.entityId) {
      await tx.bill.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op === "create") {
      if (typeof a.title !== "string" || !a.title.trim()) throw new Error("bill: empty title");
      const data = dataOf(a) as { title: string; type: string; introducedIn: string; status: string };
      const bill = await tx.bill.create({ data: { ...data, summary: (a.summary as string | null | undefined) ?? null }, select: { id: true } });
      const slug = p.matchKey.startsWith(`${SYSTEM}:`) ? p.matchKey.slice(SYSTEM.length + 1) : null;
      if (slug) {
        const ext = await tx.externalId.findUnique({ where: { system_value: { system: SYSTEM, value: slug } }, select: { entityId: true } });
        if (ext) throw new Error(`ExternalId ${SYSTEM}:${slug} already maps to bill ${ext.entityId}`);
        await tx.externalId.create({ data: { entityType: "bill", entityId: bill.id, system: SYSTEM, value: slug } });
      }
      return { entityId: bill.id };
    }
    if (p.op === "update" && p.entityId) {
      // An approval may come after a later status applied; an undo (checkedAt null) restores whatever was stored.
      if (meta.checkedAt && typeof a.status === "string") {
        const cur = await tx.bill.findUnique({ where: { id: p.entityId }, select: { status: true } });
        if (cur && isBackward(cur.status, a.status)) throw new Error(`bill: status ${cur.status} cannot move back to ${a.status}`);
      }
      await tx.bill.update({ where: { id: p.entityId }, data: dataOf(a) });
      return { entityId: p.entityId };
    }
    throw new Error(`bill: ${p.op} not supported`);
  },
};
