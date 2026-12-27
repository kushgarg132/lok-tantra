import type { EntityApplier, Fields } from "./types";

// The Districts of one Constituency (Story 11.2). The entity is the Constituency's Jurisdiction; its list is replaced whole.

export const districtConstituencyApplier: EntityApplier = {
  /** Its Districts, [] when none; null only when there is no such Constituency. */
  async load(tx, id) {
    const j = await tx.jurisdiction.findFirst({ where: { id, kind: { in: ["AC", "PC"] } }, select: { code: true, districtsOf: { select: { district: { select: { code: true } } } } } });
    return j && ({ constituency: j.code, districts: j.districtsOf.map((d) => d.district.code).sort() } as Fields);
  },

  async apply(tx, p, meta) {
    const after = p.after as Fields;
    // The undo of an undone create has no id: the code names the Constituency.
    const c = await tx.jurisdiction.findUnique({ where: p.entityId ? { id: p.entityId } : { code: String(after.constituency) }, select: { id: true, parentId: true } });
    if (!c) throw new Error("district_constituency: no such constituency");
    const codes = p.op === "delete" ? [] : after.districts;
    if (!Array.isArray(codes) || (p.op !== "delete" && !codes.length)) throw new Error("district_constituency: needs at least one District");
    const districts = await tx.jurisdiction.findMany({ where: { code: { in: codes as string[] }, kind: "DISTRICT", parentId: c.parentId }, select: { id: true } });
    if (districts.length !== codes.length) throw new Error("district_constituency: a District is unknown or in another State");
    await tx.districtConstituency.deleteMany({ where: { constituencyId: c.id } });
    await tx.districtConstituency.createMany({ data: districts.map((d) => ({ districtId: d.id, constituencyId: c.id, sourceId: meta.sourceId, lastCheckedAt: meta.checkedAt ?? new Date(), sourceUrl: meta.sourceUrl })) });
    return { entityId: c.id };
  },
};
