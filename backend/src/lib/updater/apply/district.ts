import type { EntityApplier, Fields, Tx } from "./types";

// District writes (Story 11.1): the Jurisdiction LGD-<code> under its State, its names, its three Offices, and the link of an
// existing District row (whose PIN codes come with it). A close sets validTo; nothing deletes.

/** The three Offices of a District: catalogue key suffix, Institution, title, basis. */
export const DISTRICT_OFFICES = [
  ["collector", "district-collector", "District Magistrate / Collector", null],
  ["police-head", "state-police", "Superintendent / Commissioner of Police", null],
  ["principal-judge", "district-courts", "Principal District Judge", "Art. 233"],
] as const;

const ymd = (d: Date | null) => d && d.toISOString().slice(0, 10);
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** null, or a real calendar day; anything else throws (a reviewer may have typed it). */
function date(v: unknown): Date | null {
  if (v == null) return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (isNaN(d.getTime()) || ymd(d) !== v) throw new Error("district: a date must be a real day, YYYY-MM-DD");
  return d;
}
const SELECT = { code: true, name: true, validFrom: true, validTo: true, parent: { select: { code: true } } } as const;

async function stateOf(tx: Tx, code: unknown) {
  const s = typeof code === "string" ? await tx.jurisdiction.findUnique({ where: { code }, select: { id: true, name: true, kind: true, stateUT: { select: { id: true } } } }) : null;
  if (s?.kind !== "STATE") throw new Error(`district: no State ${code}`);
  return s;
}

/** The District's own name and `extra` as aliases; the name it had stays one. */
async function addAliases(tx: Tx, jurisdictionId: string, name: string, extra: unknown) {
  const more = (Array.isArray(extra) ? extra : []) as { name: string; lang: string; script: string }[];
  await tx.jurisdictionAlias.createMany({ data: [{ name, lang: "en", script: "Latn" }, ...more].map((a) => ({ jurisdictionId, ...a })), skipDuplicates: true });
}

export const districtApplier: EntityApplier = {
  inputKeys: ["aliases"],

  async load(tx, id) {
    const j = await tx.jurisdiction.findFirst({ where: { id, kind: "DISTRICT" }, select: SELECT });
    return j && ({ code: j.code, name: j.name, state: j.parent?.code ?? null, validFrom: ymd(j.validFrom), validTo: ymd(j.validTo) } as Fields);
  },

  async apply(tx, p) {
    const after = p.after as Fields;
    // No Jurisdiction is ever deleted (Story 8.3): a wrong one is closed.
    if (p.op === "delete") throw new Error("district: a District is not deleted; upload a corrected LGD file, which closes it");
    if (p.op === "create") {
      const { code, name } = after;
      if (typeof code !== "string" || !/^LGD-\d+$/.test(code) || typeof name !== "string" || !name.trim()) throw new Error("district: create needs an LGD code and a name");
      const state = await stateOf(tx, after.state);
      const validFrom = date(after.validFrom), validTo = date(after.validTo);
      const { id } = await tx.jurisdiction.create({ data: { kind: "DISTRICT", code, name, parentId: state.id, validFrom, validTo }, select: { id: true } });
      await addAliases(tx, id, name, after.aliases);

      const houses = new Map((await tx.institution.findMany({ where: { slug: { in: DISTRICT_OFFICES.map((o) => o[1]) } }, select: { id: true, slug: true } })).map((i) => [i.slug, i.id]));
      await tx.position.createMany({ data: DISTRICT_OFFICES.map(([key, slug, title, constitutionalBasis]) => {
        const institutionId = houses.get(slug);
        if (!institutionId) throw new Error(`district: Institution ${slug} missing: run db:seed and db:seed:offices first`);
        return { title: `${title}, ${name} (${state.name})`, institutionId, jurisdictionId: id, layer: "DISTRICT" as const, tier: "B" as const, constitutionalBasis, catalogueKey: `district.${code}.${key}` };
      }) });
      const offices = await tx.position.count({ where: { jurisdictionId: id, layer: "DISTRICT", tier: "B" } });
      if (offices !== DISTRICT_OFFICES.length) throw new Error(`district: ${code} has ${offices} Offices, expected ${DISTRICT_OFFICES.length}`);

      // A legacy District row of the same State and name, and through it PinCode.districtId. Two of one name: not guessed.
      const legacy = state.stateUT ? await tx.district.findMany({ where: { stateId: state.stateUT.id, jurisdictionId: null }, select: { id: true, name: true } }) : [];
      const names = [name, ...((after.aliases ?? []) as { name: string }[]).map((a) => a.name)].map(letters);
      const same = legacy.filter((d) => names.includes(letters(d.name)));
      if (same.length === 1) await tx.district.update({ where: { id: same[0].id }, data: { jurisdictionId: id } });
      return { entityId: id };
    }
    if (!p.entityId) throw new Error(`district: ${p.op} needs an entityId`);
    const id = p.entityId;
    const bad = Object.keys(after).filter((k) => !(p.op === "close" ? ["validTo"] : ["name", "state", "validTo", "aliases"]).includes(k));
    if ((p.op !== "close" && p.op !== "update") || bad.length) throw new Error(`district: ${p.op} not supported for ${bad.join(", ")}`);
    if (p.op === "close" && !after.validTo) throw new Error("district: close needs validTo");
    const now = await tx.jurisdiction.findUniqueOrThrow({ where: { id }, select: SELECT });
    const validTo = "validTo" in after ? date(after.validTo) : now.validTo;
    if (validTo && now.validFrom && validTo < now.validFrom) throw new Error("district: validTo is before validFrom");
    const name = "name" in after ? after.name : now.name;
    if (typeof name !== "string" || !name.trim()) throw new Error("district: empty name");
    const state = await stateOf(tx, after.state ?? now.parent?.code);
    await tx.jurisdiction.update({ where: { id }, data: { name, parentId: state.id, validTo } });
    if ("name" in after || "state" in after) {
      await addAliases(tx, id, name, after.aliases);
      for (const [key, , title] of DISTRICT_OFFICES) await tx.position.updateMany({ where: { catalogueKey: `district.${now.code}.${key}` }, data: { title: `${title}, ${name} (${state.name})` } });
    }
    return { entityId: id };
  },
};
