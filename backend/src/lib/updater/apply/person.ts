import { Prisma } from "@prisma/client";
import type { EntityApplier, Fields } from "./types";

// Fields an updater may write on a Person (Story 5.1); anything else in `after` is refused.
const FIELDS = ["name", "dateOfBirth", "photoUrl", "stateCode", "constituency", "assets", "criminalCases"] as const;
const SELECT = Object.fromEntries(FIELDS.map((f) => [f, true])) as Record<(typeof FIELDS)[number], true>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function toData(after: Fields): Prisma.PersonUncheckedUpdateInput {
  const unknown = Object.keys(after).filter((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`person: fields not writable by the updater: ${unknown.join(", ")}`);
  const data: Record<string, unknown> = { ...after };
  if (typeof after.dateOfBirth === "string") data.dateOfBirth = new Date(`${after.dateOfBirth}T00:00:00Z`);
  for (const k of ["assets", "criminalCases"] as const) if (k in after && after[k] === null) data[k] = Prisma.DbNull;
  return data as Prisma.PersonUncheckedUpdateInput;
}

export const personApplier: EntityApplier = {
  async load(tx, id) {
    const p = await tx.person.findUnique({ where: { id }, select: SELECT });
    if (!p) return null;
    return { ...p, dateOfBirth: p.dateOfBirth ? ymd(p.dateOfBirth) : null } as Fields;
  },

  async apply(tx, p) {
    const after = p.after as Fields;
    if (p.op === "create") {
      if (typeof after.name !== "string") throw new Error("person: create needs a name");
      const row = await tx.person.create({ data: toData(after) as Prisma.PersonUncheckedCreateInput, select: { id: true } });
      return { entityId: row.id };
    }
    if (!p.entityId) throw new Error(`person: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      const id = p.entityId;
      const linked = await Promise.all([
        tx.tenure.count({ where: { personId: id } }), tx.electionCandidate.count({ where: { personId: id } }),
        tx.electionResult.count({ where: { winnerId: id } }), tx.personPartyHistory.count({ where: { personId: id } }),
        tx.personRole.count({ where: { personId: id } }),
      ]);
      const names = ["tenures", "election rows", "election wins", "party history rows", "roles"];
      const found = linked.map((n, i) => (n ? `${n} ${names[i]}` : "")).filter(Boolean);
      if (found.length) throw new Error(`person: not deleted, it has ${found.join(", ")}`);
      await tx.person.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op !== "update") throw new Error(`person: op ${p.op} not supported`);
    await tx.person.update({ where: { id: p.entityId }, data: toData(after) });
    return { entityId: p.entityId };
  },
};
