import { normTitle } from "../adapters/india-code";
import { day } from "../rules/tenure";
import { UNDO_NOTE, type EntityApplier, type Fields } from "./types";

// Act writes for the updater (Story 5.9). A create also saves the India Code id (ExternalId; apply.ts removes it on undo)
// and links the Bill the feed matched. An update writes only a missing summary. Undo of a create deletes the Act and
// unlinks the Bill that create linked.

const SYSTEM = "india-code";
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** A whitespace-only summary is no summary. */
const summaryOf = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

export const actApplier: EntityApplier = {
  inputKeys: ["billTitle", "label"], // what the reviewer reads

  async load(tx, id) {
    const a = await tx.act.findUnique({ where: { id }, select: { title: true, year: true, enactedOn: true, summary: true } });
    if (!a) return null;
    const bill = await tx.bill.findFirst({ where: { actId: id }, select: { id: true } });
    return { title: a.title, year: a.year, enactedOn: ymd(a.enactedOn), summary: a.summary, billId: bill?.id ?? null } as Fields;
  },

  async apply(tx, p) {
    const after = p.after as Fields;
    const undoOf = p.reviewNote?.startsWith(UNDO_NOTE) ? p.reviewNote.slice(UNDO_NOTE.length) : null;
    // Normalized in the proposal too, so undo compares what was stored.
    if ("summary" in after && after.summary !== summaryOf(after.summary)) {
      after.summary = summaryOf(after.summary);
      await tx.changeProposal.update({ where: { id: p.id }, data: { after: after as object } });
    }

    if (p.op === "create") {
      const year = typeof after.year === "string" && /^\d{4}$/.test(after.year) ? Number(after.year) : after.year;
      const enactedOn = day(after.enactedOn);
      if (typeof after.title !== "string" || !after.title.trim() || !Number.isInteger(year) || !enactedOn) throw new Error("act: create needs title, year and a real enactedOn");
      const handle = p.matchKey.startsWith(`${SYSTEM}:`) ? p.matchKey.slice(SYSTEM.length + 1) : null;
      // Refused here too: two proposals for one Act can both wait in the queue, or an Act be stored meanwhile.
      if (handle && await tx.externalId.findFirst({ where: { entityType: "act", system: SYSTEM, value: handle }, select: { id: true } })) throw new Error(`act: India Code ${handle} is already stored`);
      const norm = normTitle(after.title);
      if ((await tx.act.findMany({ where: { year: year as number }, select: { title: true }, take: 500 })).some((a) => normTitle(a.title) === norm)) throw new Error(`act: "${after.title}" (${year}) is already stored`);
      const row = await tx.act.create({ data: { title: after.title, year: year as number, enactedOn, summary: summaryOf(after.summary) }, select: { id: true } });
      if (handle) await tx.externalId.create({ data: { entityType: "act", entityId: row.id, system: SYSTEM, value: handle } });
      if (typeof after.billId === "string") {
        // Only while unlinked: a Bill linked meanwhile (another Act, another feed) fails the apply.
        const { count } = await tx.bill.updateMany({ where: { id: after.billId, actId: null }, data: { actId: row.id } });
        if (!count) throw new Error(`act: bill ${after.billId} is gone or already linked`);
      }
      return { entityId: row.id };
    }
    if (!p.entityId) throw new Error(`act: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      // Undo of a create: unlink only the Bill that create linked.
      const original = undoOf ? await tx.changeProposal.findUnique({ where: { id: undoOf }, select: { after: true } }) : null;
      const billId = (original?.after as Fields | null)?.billId;
      if (typeof billId === "string") await tx.bill.updateMany({ where: { id: billId, actId: p.entityId }, data: { actId: null } });
      await tx.act.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op !== "update" || Object.keys(after).some((k) => k !== "summary" && k !== "label")) throw new Error(`act: ${p.op} not supported for ${Object.keys(after).join(", ")}`);
    const summary = summaryOf(after.summary);
    if (!undoOf) {
      // A summary-only update fills a missing summary; it never replaces one.
      if (!summary) throw new Error("act: update needs a summary");
      const current = await tx.act.findUniqueOrThrow({ where: { id: p.entityId }, select: { summary: true } });
      if (current.summary != null) throw new Error("act: the Act has a summary already");
    }
    await tx.act.update({ where: { id: p.entityId }, data: { summary } });
    return { entityId: p.entityId };
  },
};
