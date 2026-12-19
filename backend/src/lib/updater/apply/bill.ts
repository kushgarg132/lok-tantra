import { BILL_STATUSES, BILL_TYPES, isBackward, SYSTEM } from "../adapters/prs-bills";
import type { Tx, EntityApplier, Fields } from "./types";

// Bill writes (Story 5.8). A create (or an approved attach of a stored Bill) saves the PRS slug from the matchKey
// (`prs-bill:<slug>`) as the Bill's ExternalId; apply.ts removes it again on an undo's delete. `summary` is the reviewed
// AI summary (Story 5.7): null while pending.

const FIELDS = ["title", "type", "introducedIn", "introducedOn", "status", "summary", "ministry", "fullTextUrl"] as const;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The `after` keys this applier stores, with dates as Date. */
function dataOf(a: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) if (k in a) out[k] = k === "introducedOn" ? (typeof a[k] === "string" ? new Date(`${a[k]}T00:00:00Z`) : null) : (a[k] ?? null);
  return out;
}

/** Maps the PRS slug to `billId`. A dangling id (its Bill deleted) is re-pointed; one held by another live Bill is an error. */
async function mapSlug(tx: Tx, matchKey: string, billId: string) {
  if (!matchKey.startsWith(`${SYSTEM}:`)) return;
  const slug = matchKey.slice(SYSTEM.length + 1);
  const ext = await tx.externalId.findUnique({ where: { system_value: { system: SYSTEM, value: slug } }, select: { id: true, entityId: true } });
  if (ext?.entityId === billId) return;
  if (ext && (await tx.bill.findUnique({ where: { id: ext.entityId }, select: { id: true } }))) throw new Error(`ExternalId ${SYSTEM}:${slug} already maps to bill ${ext.entityId}`);
  if (ext) await tx.externalId.update({ where: { id: ext.id }, data: { entityType: "bill", entityId: billId } });
  else await tx.externalId.create({ data: { entityType: "bill", entityId: billId, system: SYSTEM, value: slug } });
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
      // A reviewer may have edited `after`: the hard invariants hold whatever the proposal says.
      if (typeof a.title !== "string" || !a.title.trim()) throw new Error("bill: empty title");
      if (!(BILL_STATUSES as readonly unknown[]).includes(a.status)) throw new Error(`bill: unknown status ${String(a.status)}`);
      if (!(BILL_TYPES as readonly unknown[]).includes(a.type)) throw new Error(`bill: unknown type ${String(a.type)}`);
      const data = dataOf(a) as { title: string; type: string; introducedIn: string; status: string };
      const bill = await tx.bill.create({ data: { ...data, summary: (a.summary as string | null | undefined) ?? null }, select: { id: true } });
      await mapSlug(tx, p.matchKey, bill.id);
      return { entityId: bill.id };
    }
    if (p.op === "update" && p.entityId) {
      // An approval may come after a later status applied. Not for an undo (checkedAt null), nor for a backward change a
      // human approved in review (`status_backward` on the proposal is the override the Review Queue offers).
      if (meta.checkedAt && typeof a.status === "string" && !p.failedChecks.includes("status_backward")) {
        const cur = await tx.bill.findUnique({ where: { id: p.entityId }, select: { status: true } });
        if (cur && isBackward(cur.status, a.status)) throw new Error(`bill: status ${cur.status} cannot move back to ${a.status}`);
      }
      if ("title" in a && (typeof a.title !== "string" || !a.title.trim())) throw new Error("bill: empty title");
      await tx.bill.update({ where: { id: p.entityId }, data: dataOf(a) });
      // shortcut: an undo of an attach leaves the PRS id on the Bill; undo the Bill's later changes by hand if needed.
      if (meta.checkedAt) await mapSlug(tx, p.matchKey, p.entityId);
      return { entityId: p.entityId };
    }
    throw new Error(`bill: ${p.op} not supported`);
  },
};
