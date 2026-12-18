import type { EntityApplier, Fields } from "./types";

// LandmarkCase writes for the updater (Story 5.11): a Constitution Bench judgment of the Supreme Court, created once.

const SYSTEM = "sci";
const COURT = "Supreme Court of India";
const SELECT = { name: true, citation: true, year: true, dateDecided: true, benchSize: true, pdfUrl: true, summary: true } as const;
const ymd = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? d : null;
};

export const caseApplier: EntityApplier = {
  async load(tx, id) {
    const c = await tx.landmarkCase.findUnique({ where: { id }, select: SELECT });
    return c && ({ ...c, dateDecided: c.dateDecided ? c.dateDecided.toISOString().slice(0, 10) : null } as Fields);
  },

  async apply(tx, p) {
    if (p.op === "delete") { // undo of a create; apply.ts removes its ExternalId
      if (!p.entityId) throw new Error("case: delete needs an entityId");
      await tx.landmarkCase.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op !== "create") throw new Error(`case: ${p.op} not supported`);
    const a = p.after as Fields;
    // Checked here, not only in the rules: AI (Story 5.7) or a reviewer may have filled the bench after them.
    const bench = a.benchSize;
    if (typeof bench !== "number" || !Number.isInteger(bench) || bench < 5 || bench > 15) throw new Error("case: bench size unknown or below 5, not a Constitution Bench");
    if (a.dateDecided != null && !ymd(a.dateDecided)) throw new Error("case: dateDecided is not a date");
    const date = ymd(a.dateDecided);
    if (date && date > new Date()) throw new Error("case: dateDecided is in the future");
    const year = date ? date.getUTCFullYear() : typeof a.year === "number" ? a.year : null;
    if (!year) throw new Error("case: year unknown (no dateDecided or citation year)");
    if (typeof a.name !== "string" || !a.name.trim()) throw new Error("case: name required");
    if (typeof a.pdfUrl !== "string" || !/^https?:\/\//.test(a.pdfUrl)) throw new Error("case: pdfUrl required");
    const court = await tx.court.findFirst({ where: { name: COURT }, select: { id: true } });
    if (!court) throw new Error(`case: no Court "${COURT}"`);
    const row = await tx.landmarkCase.create({ data: {
      name: a.name, citation: typeof a.citation === "string" ? a.citation : null, year, dateDecided: date, benchSize: bench, pdfUrl: a.pdfUrl,
      courtId: court.id, summary: typeof a.summary === "string" ? a.summary : "", // null while AI is pending or given up
      significance: `Decided by a ${bench}-judge Constitution Bench of the Supreme Court.`,
    }, select: { id: true } });
    // Known to the feed from now on (the adapter skips it); a second approval of the same judgment fails on the unique key.
    await tx.externalId.create({ data: { entityType: "case", entityId: row.id, system: SYSTEM, value: p.matchKey.slice(SYSTEM.length + 1) } });
    return { entityId: row.id };
  },
};
