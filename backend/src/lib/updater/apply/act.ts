import type { EntityApplier, Fields } from "./types";

// Act writes for the updater (Story 5.9). A create also saves the India Code id (ExternalId; apply.ts removes it on undo)
// and links the Bill the feed matched. Undo of a create deletes the Act and unlinks its Bill.

const SYSTEM = "india-code";
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const actApplier: EntityApplier = {
  async load(tx, id) {
    const a = await tx.act.findUnique({ where: { id }, select: { title: true, year: true, enactedOn: true, summary: true } });
    if (!a) return null;
    const bill = await tx.bill.findFirst({ where: { actId: id }, select: { id: true } });
    return { title: a.title, year: a.year, enactedOn: ymd(a.enactedOn), summary: a.summary, billId: bill?.id ?? null } as Fields;
  },

  async apply(tx, p) {
    const after = p.after as Fields;
    if (p.op === "create") {
      const enactedOn = typeof after.enactedOn === "string" ? new Date(`${after.enactedOn}T00:00:00Z`) : null;
      if (typeof after.title !== "string" || !after.title.trim() || !Number.isInteger(after.year) || !enactedOn || isNaN(enactedOn.getTime())) {
        throw new Error("act: create needs title, year and enactedOn");
      }
      const summary = typeof after.summary === "string" && after.summary.trim() ? after.summary : null; // null while pending
      const row = await tx.act.create({ data: { title: after.title, year: after.year as number, enactedOn, summary }, select: { id: true } });
      if (p.matchKey.startsWith(`${SYSTEM}:`)) {
        await tx.externalId.create({ data: { entityType: "act", entityId: row.id, system: SYSTEM, value: p.matchKey.slice(SYSTEM.length + 1) } });
      }
      if (typeof after.billId === "string") {
        const bill = await tx.bill.findUnique({ where: { id: after.billId }, select: { actId: true } });
        if (!bill) throw new Error(`act: bill ${after.billId} not found`);
        if (bill.actId) throw new Error(`act: bill ${after.billId} is already linked to act ${bill.actId}`);
        await tx.bill.update({ where: { id: after.billId }, data: { actId: row.id } });
      }
      return { entityId: row.id };
    }
    if (p.op === "delete" && p.entityId) {
      await tx.bill.updateMany({ where: { actId: p.entityId }, data: { actId: null } });
      await tx.act.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    throw new Error(`act: ${p.op} not supported`);
  },
};
