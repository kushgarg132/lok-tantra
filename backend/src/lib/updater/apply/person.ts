import { Prisma } from "@prisma/client";
import { assetsSchema, casesSchema } from "@/lib/data/accountability";
import type { FieldProvenance } from "@/types/provenance";
import { normalizeName } from "../match";
import type { ApplyMeta, EntityApplier, Fields, Tx } from "./types";

// Fields an updater may write on a Person (Story 5.1); anything else in `after` is refused.
const FIELDS = ["name", "dateOfBirth", "photoUrl", "stateCode", "constituency", "assets", "criminalCases", "lokSabhaTerms"] as const;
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

/**
 * Story 5.6: an approval cannot store a malformed figure (approving skips the rules). An undo (no checkedAt) may restore
 * whatever was stored before, legacy shapes included.
 */
async function checkAccountability(tx: Tx, personId: string | null, after: Fields, meta: ApplyMeta) {
  if (meta.checkedAt === null) return;
  if (after.assets != null && !assetsSchema.safeParse(after.assets).success) throw new Error("person: assets are not a valid declared-assets record");
  if (after.criminalCases != null && !casesSchema.safeParse(after.criminalCases).success) throw new Error("person: criminalCases are not a valid declared-cases record");
  // AC 3 after matching: the rule sees only proposals that named their person; this holds whoever matched it.
  if (!personId || (after.assets == null && after.criminalCases == null)) return;
  const stored = await tx.person.findUnique({ where: { id: personId }, select: { assets: true, criminalCases: true } });
  const year = (v: unknown) => (v as { affidavitYear?: unknown } | null)?.affidavitYear;
  for (const k of ["assets", "criminalCases"] as const) {
    const was = year(stored?.[k]), now = year(after[k]);
    if (typeof was === "number" && typeof now === "number" && now < was) throw new Error(`person: ${k} affidavit ${now} is older than the stored ${was}`);
  }
}

// `aliases` is an input, not a Person column (Story 8.4): written to PersonAlias, ignored by undo's change check.
type AliasIn = { name: string; lang: string; script: string };

function readAliases(after: Fields): AliasIn[] {
  if (!("aliases" in after) || after.aliases == null) return [];
  if (!Array.isArray(after.aliases)) throw new Error("person: aliases must be an array");
  const seen = new Set<string>();
  const out: AliasIn[] = [];
  for (const a of after.aliases as Record<string, unknown>[]) {
    const name = typeof a?.name === "string" ? a.name.trim() : "";
    const lang = typeof a?.lang === "string" ? a.lang : "";
    const script = typeof a?.script === "string" ? a.script : "";
    if (!name || name.length > 200 || !/^[a-z]{2,3}$/.test(lang) || !/^[A-Z][a-z]{3}$/.test(script)) {
      throw new Error(`person: invalid alias ${JSON.stringify(a)}`);
    }
    const key = `${normalizeName(name)}|${lang}`;
    if (seen.has(key)) continue; // same name (after normalizeName) and language: one row, stored as first given
    seen.add(key);
    out.push({ name, lang, script });
  }
  return out;
}

async function writeAliases(tx: Tx, personId: string, aliases: AliasIn[], sourceId: string) {
  for (const a of aliases) {
    await tx.personAlias.upsert({
      where: { personId_name_lang: { personId, name: a.name, lang: a.lang } },
      create: { personId, name: a.name, lang: a.lang, script: a.script, sourceId }, update: {},
    });
  }
}

/** Commons `Special:FilePath/<file>` image URL to its file page (the licence and author live there). */
function commonsFilePage(url: string): string {
  const m = /commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)/.exec(url);
  return m ? `https://commons.wikimedia.org/wiki/File:${m[1]}` : url;
}

/**
 * Story 8.4 (V8): per-field Source and dates for the fields this write sets. The photo's licence and author are not
 * fetched yet: "unknown" and null until a Commons metadata step exists (story 8.4, Open Question 3). Never invented.
 */
async function fieldProvenance(tx: Tx, personId: string | null, after: Fields, meta: ApplyMeta): Promise<FieldProvenance | undefined> {
  const touched = (["name", "dateOfBirth", "lokSabhaTerms", "photoUrl"] as const).filter((k) => k in after);
  if (!touched.length || !meta.checkedAt) return undefined;
  const current = personId ? (await tx.person.findUnique({ where: { id: personId }, select: { fieldProvenance: true } }))?.fieldProvenance : null;
  const fp: FieldProvenance = { ...((current ?? {}) as FieldProvenance) };
  const entry = { sourceId: meta.sourceId, sourceUpdated: null, lastChecked: meta.checkedAt.toISOString() };
  if (touched.includes("name")) fp.name = entry;
  if (touched.includes("dateOfBirth")) fp.dateOfBirth = entry;
  if (touched.includes("lokSabhaTerms")) fp.lokSabhaTerms = entry;
  if (touched.includes("photoUrl")) {
    if (typeof after.photoUrl === "string") fp.photo = { ...entry, licence: "unknown", author: null, url: commonsFilePage(after.photoUrl) };
    else delete fp.photo;
  }
  return fp;
}

export const personApplier: EntityApplier = {
  inputKeys: ["aliases"],

  async load(tx, id) {
    const p = await tx.person.findUnique({ where: { id }, select: SELECT });
    if (!p) return null;
    return { ...p, dateOfBirth: p.dateOfBirth ? ymd(p.dateOfBirth) : null } as Fields;
  },

  async apply(tx, p, meta) {
    const aliases = readAliases(p.after as Fields);
    const after = { ...(p.after as Fields) };
    delete after.aliases;
    await checkAccountability(tx, p.entityId, after, meta);
    if (p.op === "create") {
      if (typeof after.name !== "string") throw new Error("person: create needs a name");
      const fp = await fieldProvenance(tx, null, after, meta);
      const row = await tx.person.create({
        data: { ...(toData(after) as Prisma.PersonUncheckedCreateInput), ...(fp ? { fieldProvenance: fp as Prisma.InputJsonObject } : {}) },
        select: { id: true },
      });
      await writeAliases(tx, row.id, aliases, meta.sourceId);
      return { entityId: row.id };
    }
    if (!p.entityId) throw new Error(`person: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      const id = p.entityId;
      const linked = await Promise.all([
        tx.tenure.count({ where: { personId: id } }), tx.candidateRecord.count({ where: { personId: id } }),
        tx.electionResult.count({ where: { winnerId: id } }), tx.personPartyHistory.count({ where: { personId: id } }),
        tx.personRole.count({ where: { personId: id } }),
      ]);
      const names = ["tenures", "candidate records", "election wins", "party history rows", "roles"];
      const found = linked.map((n, i) => (n ? `${n} ${names[i]}` : "")).filter(Boolean);
      if (found.length) throw new Error(`person: not deleted, it has ${found.join(", ")}`);
      await tx.person.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId };
    }
    if (p.op !== "update") throw new Error(`person: op ${p.op} not supported`);
    const data = toData(after);
    const fp = await fieldProvenance(tx, p.entityId, after, meta);
    await tx.person.update({ where: { id: p.entityId }, data: fp ? { ...data, fieldProvenance: fp as Prisma.InputJsonObject } : data });
    await writeAliases(tx, p.entityId, aliases, meta.sourceId);
    return { entityId: p.entityId };
  },
};
