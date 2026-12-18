import type { EntityApplier, Fields } from "./types";

// Vacancy writes for the updater (Story 8.11): an Office is vacant from `startsOn` until `endsOn`.

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const date = (v: unknown) => (typeof v === "string" ? new Date(`${v}T00:00:00Z`) : null);
const SELECT = { positionId: true, startsOn: true, endsOn: true } as const;

export const vacancyApplier: EntityApplier = {
  inputKeys: ["label"], // what the reviewer reads

  async load(tx, id) {
    const v = await tx.vacancy.findUnique({ where: { id }, select: SELECT });
    return v && ({ positionId: v.positionId, startsOn: ymd(v.startsOn), endsOn: v.endsOn ? ymd(v.endsOn) : null } as Fields);
  },

  async apply(tx, p, meta) {
    const after = p.after as Fields;
    const prov = { sourceId: meta.sourceId, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}), ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}) };
    if (p.op === "create") {
      const startsOn = date(after.startsOn), endsOn = date(after.endsOn);
      if (typeof after.positionId !== "string" || !startsOn) throw new Error("vacancy: create needs positionId and startsOn");
      if (endsOn && endsOn < startsOn) throw new Error("vacancy: endsOn is before startsOn");
      if (!endsOn && (await tx.vacancy.count({ where: { positionId: after.positionId, endsOn: null } }))) throw new Error("vacancy: the Office already has an open one");
      const row = await tx.vacancy.create({ data: { positionId: after.positionId, startsOn, endsOn, ...prov }, select: { id: true } });
      return { entityId: row.id };
    }
    if (!p.entityId) throw new Error(`vacancy: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      await tx.vacancy.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    // "update" only re-opens or re-dates the end (undo of a close).
    if ((p.op !== "close" && p.op !== "update") || Object.keys(after).some((k) => k !== "endsOn" && k !== "label")) throw new Error(`vacancy: ${p.op} not supported for ${Object.keys(after).join(", ")}`);
    const endsOn = date(after.endsOn);
    if (p.op === "close" && !endsOn) throw new Error("vacancy: close needs endsOn");
    const current = await tx.vacancy.findUniqueOrThrow({ where: { id: p.entityId }, select: SELECT });
    if (endsOn && endsOn < current.startsOn) throw new Error("vacancy: endsOn is before startsOn");
    await tx.vacancy.update({ where: { id: p.entityId }, data: { endsOn, ...prov } });
    return { entityId: p.entityId };
  },
};
