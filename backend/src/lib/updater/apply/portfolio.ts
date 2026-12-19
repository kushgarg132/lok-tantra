import { personRefOf } from "../match";
import type { EntityApplier, Fields, Tx } from "./types";

// Portfolio writes for the updater (Story 9.4): a ministry held during a Tenure, from `startDate` until `endDate`.
// A create names the Tenure by its person and Position (the Tenure may be created earlier in the same run), or by
// `tenureId` (undo of a delete). Rows are closed, never rewritten: a reshuffle is a close plus a create.

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const date = (v: unknown) => (typeof v === "string" ? new Date(`${v}T00:00:00Z`) : null);
const SELECT = { tenureId: true, ministry: true, startDate: true, endDate: true, startDateApproximate: true } as const;

async function tenureFor(tx: Tx, after: Fields): Promise<string> {
  if (typeof after.tenureId === "string") return after.tenureId;
  if (typeof after.positionId !== "string") throw new Error("portfolio: create needs positionId or tenureId");
  let personId = typeof after.personId === "string" ? after.personId : null;
  const ref = personRefOf(after);
  if (!personId && ref) {
    const ext = await tx.externalId.findUnique({ where: { system_value: ref }, select: { entityType: true, entityId: true } });
    if (ext?.entityType === "person") personId = ext.entityId;
  }
  if (!personId) throw new Error("tenure_pending: the minister is not resolved to a person yet");
  const open = await tx.tenure.findMany({ where: { personId, positionId: after.positionId, endDate: null }, select: { id: true } });
  if (open.length !== 1) throw new Error(`tenure_pending: ${open.length} open Tenures of the person on the Position`);
  return open[0].id;
}

export const portfolioApplier: EntityApplier = {
  inputKeys: ["label", "personId", "personRef", "positionId"], // the Tenure is found from these; label is what the reviewer reads

  async load(tx, id) {
    const r = await tx.portfolio.findUnique({ where: { id }, select: SELECT });
    return r && ({ tenureId: r.tenureId, ministry: r.ministry, startDate: ymd(r.startDate), endDate: r.endDate ? ymd(r.endDate) : null, startDateApproximate: r.startDateApproximate } as Fields);
  },

  async apply(tx, p, meta) {
    const after = p.after as Fields;
    const prov = { sourceId: meta.sourceId, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}), ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}) };
    if (p.op === "create") {
      const startDate = date(after.startDate), endDate = date(after.endDate);
      if (typeof after.ministry !== "string" || !after.ministry || !startDate) throw new Error("portfolio: create needs ministry and startDate");
      if (endDate && endDate < startDate) throw new Error("portfolio: endDate is before startDate");
      const tenureId = await tenureFor(tx, after);
      const tenure = await tx.tenure.findUniqueOrThrow({ where: { id: tenureId }, select: { startDate: true } });
      if (startDate < tenure.startDate) throw new Error("portfolio: starts before its Tenure");
      if (await tx.portfolio.count({ where: { tenureId, ministry: after.ministry, endDate: null } })) throw new Error("portfolio: already held (open) on this Tenure");
      const row = await tx.portfolio.create({ data: {
        tenureId, ministry: after.ministry, startDate, endDate, startDateApproximate: after.startDateApproximate === true, ...prov,
      }, select: { id: true } });
      return { entityId: row.id };
    }
    if (!p.entityId) throw new Error(`portfolio: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      await tx.portfolio.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    // "update" only re-opens or re-dates the end (undo of a close).
    if ((p.op !== "close" && p.op !== "update") || Object.keys(after).some((k) => k !== "endDate" && k !== "label")) {
      throw new Error(`portfolio: ${p.op} not supported for ${Object.keys(after).join(", ")}`);
    }
    const endDate = date(after.endDate);
    if (p.op === "close" && !endDate) throw new Error("portfolio: close needs endDate");
    const current = await tx.portfolio.findUniqueOrThrow({ where: { id: p.entityId }, select: SELECT });
    if (endDate && endDate < current.startDate) throw new Error("portfolio: endDate is before startDate");
    if (!endDate) { // re-open (undo of a close): only on an open Tenure, and only while the ministry has no newer open row there
      const tenure = await tx.tenure.findUniqueOrThrow({ where: { id: current.tenureId }, select: { endDate: true } });
      if (tenure.endDate) throw new Error("portfolio: not re-opened, its Tenure has ended");
      if (await tx.portfolio.count({ where: { tenureId: current.tenureId, ministry: current.ministry, endDate: null, NOT: { id: p.entityId } } })) throw new Error("portfolio: not re-opened, the ministry is held (open) again on this Tenure");
    }
    await tx.portfolio.update({ where: { id: p.entityId }, data: { endDate, ...prov } });
    return { entityId: p.entityId };
  },
};
