import type { Prisma } from "@prisma/client";
import { rowProblem } from "../rules/candidate-record";
import type { EntityApplier, Fields, Tx } from "./types";

// CandidateRecord writes (Story 10.7): one row per person, seat and Election, plus one NOTA row without a person.
// `after`: electionId, jurisdictionId, personId | personRef, status, partyName, votes, voteShare, result. Not tied to any Source's format.

const KEYS = ["electionId", "jurisdictionId", "personId"] as const;
const FIELDS = ["status", "partyName", "votes", "voteShare", "result"] as const;
const SELECT = Object.fromEntries([...KEYS, ...FIELDS].map((f) => [f, true])) as Record<(typeof KEYS)[number] | (typeof FIELDS)[number], true>;
const INPUTS = ["personRef", "label"]; // label: what the reviewer reads

async function personFor(tx: Tx, after: Fields): Promise<string | null> {
  if (typeof after.personId === "string") return after.personId;
  const ref = after.personRef as { system: string; value: string } | undefined;
  if (!ref) return null; // NOTA; rowProblem() refuses it for anything else
  const ext = await tx.externalId.findUnique({ where: { system_value: { system: ref.system, value: ref.value } }, select: { entityType: true, entityId: true } });
  if (ext?.entityType !== "person") throw new Error(`person_unresolved: no person mapped to ${ref.system} ${ref.value}`);
  return ext.entityId;
}

export const candidateRecordApplier: EntityApplier = {
  inputKeys: INPUTS,

  async load(tx, id) {
    const r = await tx.candidateRecord.findUnique({ where: { id }, select: SELECT });
    return r && { ...r, voteShare: r.voteShare === null ? null : Number(r.voteShare) };
  },

  async apply(tx, p, meta) {
    const after = p.after as Fields, id = p.entityId;
    const prov = { sourceId: meta.sourceId, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}), ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}) };
    if (p.op === "delete") {
      if (!id) throw new Error("candidateRecord: delete needs an entityId");
      if (await tx.affidavit.findUnique({ where: { candidateRecordId: id }, select: { id: true } })) throw new Error("candidateRecord: not deleted, it has an affidavit: undo that first");
      await tx.candidateRecord.delete({ where: { id } });
      return { entityId: id };
    }
    if (p.op !== "create" && p.op !== "update") throw new Error(`candidateRecord: op ${p.op} not supported`);
    const allowed: string[] = [...FIELDS, ...INPUTS, ...(p.op === "create" ? KEYS : [])];
    const unknown = Object.keys(after).filter((k) => !allowed.includes(k));
    if (unknown.length) throw new Error(`candidateRecord: ${p.op} cannot write ${unknown.join(", ")}`);

    // An approval skips the rules: it cannot store a row that contradicts itself either.
    const row: Fields = { status: "contested", partyName: null, votes: null, voteShare: null, result: null, ...(id ? await candidateRecordApplier.load(tx, id) : {}), ...after };
    if (!id) row.personId = await personFor(tx, after);
    const problem = rowProblem(row);
    if (problem) throw new Error(`candidateRecord: ${problem}`);
    const data = { ...Object.fromEntries(FIELDS.map((f) => [f, row[f]])), ...prov };
    if (id) {
      await tx.candidateRecord.update({ where: { id }, data });
      return { entityId: id };
    }
    const { electionId, jurisdictionId, personId } = row as Record<string, string | null>;
    if (!electionId || !jurisdictionId) throw new Error("candidateRecord: create needs electionId and jurisdictionId");
    if (await tx.candidateRecord.findFirst({ where: { electionId, jurisdictionId, personId }, select: { id: true } })) {
      throw new Error(`candidateRecord: ${personId ? "this person" : "NOTA"} already has a row in this seat and Election`);
    }
    const created = await tx.candidateRecord.create({ data: { ...data, electionId, jurisdictionId, personId } as Prisma.CandidateRecordUncheckedCreateInput, select: { id: true } });
    return { entityId: created.id };
  },
};
