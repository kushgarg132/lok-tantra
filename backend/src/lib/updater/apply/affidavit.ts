import { casesSchema, educationSchema, filingUrlSchema, totalAssetsSchema } from "../rules/affidavit";
import type { EntityApplier, Fields } from "./types";

// Affidavit writes (Story 10.4). The entity is a CandidateRecord: its affidavit is created, replaced or, by an undo, removed.

const FIELDS = ["totalAssets", "totalLiabilities", "education", "caseCount", "cases", "filingUrl"];
const INPUTS = ["label"]; // what the reviewer reads (Story 10.10)

export const affidavitApplier: EntityApplier = {
  inputKeys: INPUTS,

  /** The stored affidavit, all null when there is none yet; null only when the CandidateRecord does not exist. */
  async load(tx, id) {
    if (!(await tx.candidateRecord.findUnique({ where: { id }, select: { id: true } }))) return null;
    const a = await tx.affidavit.findUnique({ where: { candidateRecordId: id }, select: { id: true, totalAssets: true, totalLiabilities: true, education: true, caseCount: true, filingUrl: true } });
    if (!a) return { totalAssets: null, totalLiabilities: null, education: null, caseCount: null, cases: null, filingUrl: null };
    const cases = await tx.affidavitCase.findMany({ where: { affidavitId: a.id }, orderBy: { position: "asc" }, select: { text: true, sections: true, status: true } });
    const rupees = (n: bigint | null) => (n == null ? null : Number(n));
    return {
      totalAssets: rupees(a.totalAssets), totalLiabilities: rupees(a.totalLiabilities), education: a.education ?? null, caseCount: a.caseCount, filingUrl: a.filingUrl,
      // Without the empty keys, as an adapter sends a case.
      cases: cases.map((c) => ({ text: c.text, ...(c.sections ? { sections: c.sections } : {}), ...(c.status ? { status: c.status } : {}) })),
    };
  },

  async apply(tx, p, meta) {
    if (p.op !== "update" || !p.entityId) throw new Error(`affidavit: ${p.op} not supported`);
    const after = p.after as Fields, id = p.entityId;
    const unknown = Object.keys(after).filter((k) => !FIELDS.includes(k) && !INPUTS.includes(k));
    if (unknown.length) throw new Error(`affidavit: fields not writable by the updater: ${unknown.join(", ")}`);
    const a: Fields = { ...(await affidavitApplier.load(tx, id)), ...after };
    // Undo of the first import: nothing was stored before, so the affidavit goes, its cases with it.
    if (meta.checkedAt === null && a.filingUrl === null) {
      await tx.affidavit.deleteMany({ where: { candidateRecordId: id } });
      return { entityId: id };
    }
    // An approval skips the rules: it cannot store a malformed figure either.
    if (!totalAssetsSchema.safeParse(a.totalAssets).success) throw new Error("affidavit: totalAssets is not a whole rupee amount");
    if (a.totalLiabilities != null && !totalAssetsSchema.safeParse(a.totalLiabilities).success) throw new Error("affidavit: totalLiabilities is not a whole rupee amount");
    if (a.education != null && !educationSchema.safeParse(a.education).success) throw new Error("affidavit: education is not valid");
    const cases = casesSchema.safeParse(a);
    if (!cases.success) throw new Error("affidavit: the declared cases are not valid");
    if (!filingUrlSchema.safeParse(a.filingUrl).success) throw new Error("affidavit: filingUrl is not an http(s) URL");
    const prov = { sourceId: meta.sourceId, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}) };
    const data = { totalAssets: BigInt(a.totalAssets as number), totalLiabilities: a.totalLiabilities == null ? null : BigInt(a.totalLiabilities as number), education: (a.education as string | null) ?? null, caseCount: cases.data.caseCount, filingUrl: a.filingUrl as string, ...prov };
    const row = await tx.affidavit.upsert({ where: { candidateRecordId: id }, create: { candidateRecordId: id, ...data }, update: data, select: { id: true } });
    // By position, so a case that stays keeps its id (what a hide or an error report points at).
    // shortcut: a list that changes its order moves the ids; match by text if a Source ever re-orders a filing.
    for (let i = 0; i < cases.data.cases.length; i++) {
      const key = { affidavitId: row.id, position: i + 1 }, c = cases.data.cases[i], fields = { text: c.text, sections: c.sections ?? null, status: c.status ?? null, ...prov };
      await tx.affidavitCase.upsert({ where: { affidavitId_position: key }, create: { ...key, ...fields }, update: fields });
    }
    await tx.affidavitCase.deleteMany({ where: { affidavitId: row.id, position: { gt: cases.data.cases.length } } });
    return { entityId: id };
  },
};
