import { UNDO_NOTE, type EntityApplier, type Fields } from "./types";

// LandmarkCase writes for the updater (Story 5.11): a Constitution Bench judgment of the Supreme Court, created once.
// A judgment already stored (a seeded case: same year and the same parties or neutral citation) is attached instead: it
// gets the ExternalId and any missing bench, date or PDF link, and its undo removes only those.

const SYSTEM = "sci";
const COURT = "Supreme Court of India";
const SELECT = { name: true, citation: true, year: true, dateDecided: true, benchSize: true, pdfUrl: true, summary: true } as const;
const ymd = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? d : null;
};
/** A whole number, also from a reviewer's edit ("7"). */
const int = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : null);
/** Party names compared without case, "v."/"vs."/"versus", punctuation or spacing. */
export const normParties = (s: string) => s.toLowerCase().replace(/\b(vs?|versus)\b\.?/g, " v ").replace(/[^a-z0-9]+/g, " ").trim();

const view = (c: { dateDecided: Date | null } & Record<string, unknown>) => ({ ...c, dateDecided: c.dateDecided ? c.dateDecided.toISOString().slice(0, 10) : null });

export const caseApplier: EntityApplier = {
  inputKeys: ["attached"], // the attach record, not a stored field

  async load(tx, id) {
    const c = await tx.landmarkCase.findUnique({ where: { id }, select: SELECT });
    return c && (view(c) as Fields);
  },

  async apply(tx, p) {
    if (p.op === "delete") { // undo of a create; apply.ts removes its ExternalId
      if (!p.entityId) throw new Error("case: delete needs an entityId");
      const original = p.reviewNote?.startsWith(UNDO_NOTE)
        ? await tx.changeProposal.findUnique({ where: { id: p.reviewNote.slice(UNDO_NOTE.length) }, select: { after: true } }) : null;
      const attached = (original?.after as Fields | null)?.attached as string[] | undefined;
      // An attached (seeded) case stays: only the fields the attach filled are cleared.
      if (Array.isArray(attached)) await tx.landmarkCase.update({ where: { id: p.entityId }, data: Object.fromEntries(attached.map((k) => [k, null])) });
      else await tx.landmarkCase.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op !== "create") throw new Error(`case: ${p.op} not supported`);
    const a = p.after as Fields;
    // Checked here, not only in the rules: AI (Story 5.7) or a reviewer may have filled the bench after them.
    const bench = int(a.benchSize);
    if (bench === null || !Number.isInteger(bench) || bench < 5 || bench > 15) throw new Error("case: bench size unknown or below 5, not a Constitution Bench");
    if (a.dateDecided != null && !ymd(a.dateDecided)) throw new Error("case: dateDecided is not a date");
    const date = ymd(a.dateDecided);
    if (date && date > new Date()) throw new Error("case: dateDecided is in the future");
    const year = date ? date.getUTCFullYear() : int(a.year);
    if (!year) throw new Error("case: year unknown (no dateDecided or citation year)");
    if (typeof a.name !== "string" || !a.name.trim()) throw new Error("case: name required");
    if (typeof a.pdfUrl !== "string" || !/^https?:\/\//.test(a.pdfUrl)) throw new Error("case: pdfUrl required");
    const citation = typeof a.citation === "string" && a.citation.trim() ? a.citation.trim() : null;
    const value = p.matchKey.slice(SYSTEM.length + 1);
    const ext = await tx.externalId.findFirst({ where: { system: SYSTEM, value }, select: { entityId: true } });
    if (ext) throw new Error(`case: judgment ${value} is already stored (${ext.entityId})`);

    const sameYear = await tx.landmarkCase.findMany({ where: { year }, select: { id: true, name: true, citation: true, benchSize: true, dateDecided: true, pdfUrl: true }, take: 500 });
    const norm = normParties(a.name);
    const dup = sameYear.find((c) => normParties(c.name) === norm || (!!citation && c.citation === citation));
    if (dup) {
      const fill: Record<string, unknown> = {
        ...(dup.benchSize == null ? { benchSize: bench } : {}), ...(dup.dateDecided == null && date ? { dateDecided: date } : {}), ...(dup.pdfUrl == null ? { pdfUrl: a.pdfUrl } : {}),
      };
      if (Object.keys(fill).length) await tx.landmarkCase.update({ where: { id: dup.id }, data: fill });
      await tx.externalId.create({ data: { entityType: "case", entityId: dup.id, system: SYSTEM, value } });
      // `after` becomes the stored row (undo compares them) plus what was filled, kept on the proposal for its undo.
      const stored = await tx.landmarkCase.findUniqueOrThrow({ where: { id: dup.id }, select: SELECT });
      p.after = { ...view(stored), attached: Object.keys(fill) };
      await tx.changeProposal.update({ where: { id: p.id }, data: { after: p.after as object } });
      return { entityId: dup.id };
    }

    const summary = typeof a.summary === "string" ? a.summary.trim() : "";
    if (!summary) throw new Error("case: write a summary before approving");
    const court = await tx.court.findFirst({ where: { name: COURT }, select: { id: true } });
    if (!court) throw new Error(`case: no Court "${COURT}"`);
    const row = await tx.landmarkCase.create({ data: {
      name: a.name, citation, year, dateDecided: date, benchSize: bench, pdfUrl: a.pdfUrl, courtId: court.id, summary,
      significance: `Decided by a ${bench}-judge Constitution Bench of the Supreme Court.`,
    }, select: { id: true } });
    // Known to the feed from now on (the adapter skips it).
    await tx.externalId.create({ data: { entityType: "case", entityId: row.id, system: SYSTEM, value } });
    return { entityId: row.id };
  },
};
