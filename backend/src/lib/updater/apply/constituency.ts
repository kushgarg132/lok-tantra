import type { EntityApplier, Fields } from "./types";

// Constituencies as the statistical reports show them (Stories 10.8 and 10.9): one that no longer exists is created closed (validTo)
// with its seat Position(s); one on record gets the year its history starts. Nothing is deleted or renamed.

const HOUSES = {
  PC: { slug: "lok-sabha", title: "Member of Lok Sabha", layer: "PARLIAMENT", basis: () => "Art. 81" },
  AC: { slug: "state-legislative-assembly", title: "Member of the Legislative Assembly", layer: "STATE",
    basis: (state: string) => (state === "IN-DL" ? "Art. 239AA" : state === "IN-PY" || state === "IN-JK" ? "Art. 239A" : "Art. 170") },
} as const;
const CREATE = ["code", "name", "state", "reservation", "validFrom", "validTo", "seats"], UPDATE = ["validFrom", "validTo", "historyFrom"], INPUTS = ["label", "formerState"];

const ymd = (d: Date | null) => d && d.toISOString().slice(0, 10);
function day(v: unknown): Date {
  const d = new Date(`${v}T00:00:00Z`);
  if (typeof v !== "string" || isNaN(d.getTime()) || ymd(d) !== v) throw new Error("constituency: a date must be a real day, YYYY-MM-DD");
  return d;
}

export const constituencyApplier: EntityApplier = {
  inputKeys: INPUTS,

  async load(tx, id) {
    const j = await tx.jurisdiction.findFirst({ where: { id, kind: { in: ["PC", "AC"] } }, select: {
      code: true, name: true, reservation: true, validFrom: true, validTo: true, parent: { select: { code: true } }, positions: { where: { seatNo: { not: null } }, select: { historyFrom: true } } } });
    return j && ({ code: j.code, name: j.name, state: j.parent?.code ?? null, reservation: j.reservation, validFrom: ymd(j.validFrom), validTo: ymd(j.validTo),
      seats: j.positions.length, historyFrom: j.positions[0]?.historyFrom ?? null } as Fields);
  },

  async apply(tx, p) {
    const after = p.after as Fields;
    if (p.op !== "create" && p.op !== "update") throw new Error(`constituency: op ${p.op} not supported (no Jurisdiction is deleted)`);
    const bad = Object.keys(after).filter((k) => ![...(p.op === "create" ? CREATE : UPDATE), ...INPUTS].includes(k));
    if (bad.length) throw new Error(`constituency: ${p.op} cannot write ${bad.join(", ")}`);

    if (p.op === "create") {
      const { code, name, seats } = after, kind = String(code).slice(0, 2) as keyof typeof HOUSES;
      // An open constituency comes from the delimitation data, never from a results file.
      if (typeof code !== "string" || !/^(PC|AC)-IN-[A-Z]{2}-X-[A-Z0-9-]{1,20}$/.test(code) || typeof name !== "string" || !name.trim()) throw new Error("constituency: create needs the code of a former constituency and a name");
      if (!Number.isInteger(seats) || (seats as number) < 1 || (seats as number) > 3) throw new Error("constituency: 1 to 3 seats");
      const validFrom = day(after.validFrom), validTo = day(after.validTo);
      if (validTo <= validFrom) throw new Error("constituency: validTo must be after validFrom");
      const state = await tx.jurisdiction.findUnique({ where: { code: String(after.state) }, select: { id: true, kind: true, name: true } });
      if (state?.kind !== "STATE") throw new Error(`constituency: no State ${after.state}`);
      const house = HOUSES[kind], institution = await tx.institution.findUnique({ where: { slug: house.slug }, select: { id: true } });
      if (!institution) throw new Error(`constituency: Institution ${house.slug} missing`);
      const { id } = await tx.jurisdiction.create({ data: { kind, code, name, parentId: state.id, reservation: typeof after.reservation === "string" ? after.reservation : null, validFrom, validTo }, select: { id: true } });
      await tx.position.createMany({ data: Array.from({ length: seats as number }, (_, i) => ({
        title: `${house.title}, ${name} (${state.name})`, institutionId: institution.id, jurisdictionId: id, layer: house.layer, tier: "A" as const, constitutionalBasis: house.basis(String(after.state)), seatNo: i + 1,
      })) });
      return { entityId: id };
    }

    if (!p.entityId) throw new Error("constituency: update needs an entityId");
    const id = p.entityId, now = await tx.jurisdiction.findUniqueOrThrow({ where: { id }, select: { kind: true, validFrom: true, validTo: true } });
    if (now.kind !== "PC" && now.kind !== "AC") throw new Error("constituency: not a constituency");
    if ("validFrom" in after || "validTo" in after) {
      if (!now.validTo) throw new Error("constituency: a results file does not close an existing constituency");
      const validFrom = "validFrom" in after ? day(after.validFrom) : now.validFrom, validTo = "validTo" in after ? day(after.validTo) : now.validTo;
      if (validFrom && validTo <= validFrom) throw new Error("constituency: validTo must be after validFrom");
      await tx.jurisdiction.update({ where: { id }, data: { validFrom, validTo } });
    }
    if ("historyFrom" in after) {
      const year = after.historyFrom; // null: undo of the first one
      if (year !== null && !(Number.isInteger(year) && (year as number) >= 1951 && (year as number) <= 2100)) throw new Error("constituency: historyFrom must be a year");
      await tx.position.updateMany({ where: { jurisdictionId: id, seatNo: { not: null } }, data: { historyFrom: year as number | null } });
    }
    return { entityId: id };
  },
};
