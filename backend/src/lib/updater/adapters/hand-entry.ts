import { prisma } from "@/lib/db";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// Hand entry (Story 9.2, from 13.6): an admin enters a holder or a vacancy of an Office from one official document (a PIB
// release, a gazette, a Secretariat page) through /admin/imports. The import's url is that document; every row written
// links it. The normal pipeline applies the entries: rules, run guard, Review Queue, undo. Format: docs/etl-pipelines.md.

export const SYSTEM = "hand-entry";
const QID = /^Q\d+$/;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !isNaN(d.getTime()) && d.toISOString().startsWith(s); }, "not a calendar date");
const office = z.string().max(200);
const person = z.union([
  z.object({ wikidata: z.string().regex(QID), name: z.string().trim().min(1).max(200) }).strict(),
  z.object({ personId: z.string().min(1).max(64) }).strict(),
]);
const entry = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addTenure"), office, person, startDate: day, startDateApproximate: z.boolean().optional(), endDate: day.optional(),
    department: z.string().trim().min(1).max(200).optional() }).strict(), // Story 9.7: a Union Secretary's department, stored as a Portfolio
  z.object({ op: z.literal("endTenure"), office, person, endDate: day }).strict(),
  z.object({ op: z.literal("addVacancy"), office, startsOn: day }).strict(),
  z.object({ op: z.literal("endVacancy"), office, endsOn: day }).strict(),
]);
export const fileSchema = z.object({ entries: z.array(entry).min(1).max(50) }).strict();
export type HandEntryFile = z.infer<typeof fileSchema>;
type Who = z.infer<typeof person>;

/** The file, or ImportInvalid naming the first wrong place (never its value). */
function read(body: string): HandEntryFile {
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw new ImportInvalid("hand-entry: the file is not JSON"); }
  const r = fileSchema.safeParse(json);
  if (!r.success) throw new ImportInvalid(`hand-entry: ${r.error.issues[0].path.join(".") || "(root)"}: ${r.error.issues[0].message}`);
  return r.data;
}

const who = (p: Who) => ("wikidata" in p ? p.wikidata : p.personId);

export const handEntry: SourceAdapter = {
  id: SYSTEM,
  scraperSource: "HAND_ENTRY",
  cadence: "0 0 1 1 *", // never registered: importOnly
  importOnly: true,
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string() }).strict(), true),
    proposalSchema("tenure", "create", z.object({
      personQid: z.string().optional(), personId: z.string().optional(), positionId: z.string(), startDate: z.string(),
      endDate: z.string().nullable(), startDateApproximate: z.boolean(), label: z.string(),
    }).strict()),
    proposalSchema("tenure", "close", z.object({ endDate: z.string(), label: z.string() }).strict()),
    proposalSchema("portfolio", "create", z.object({
      label: z.string(), personId: z.string().optional(), personRef: z.object({ system: z.literal("wikidata"), value: z.string() }).strict().optional(),
      positionId: z.string(), ministry: z.string(), startDate: z.string(), startDateApproximate: z.boolean(),
    }).strict()),
    proposalSchema("vacancy", "create", z.object({ positionId: z.string(), startsOn: z.string(), label: z.string() }).strict()),
    proposalSchema("vacancy", "close", z.object({ endsOn: z.string(), label: z.string() }).strict()),
  ]),
  expectsItems: false,
  importTypes: ["json"],

  async fetch(): Promise<RawDoc[]> { return []; },
  // A file is a delta, not a snapshot: a later, shorter file of the same key is no sign of a broken source (no 80% hold).
  countItems: () => 0,

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const { entries } = read(doc.body);
    // District Offices take no holder before their State's sample check exists (Story 11.3), so none shows by accident.
    const keys = Array.from(new Set(entries.map((e) => e.office)));
    const people = entries.flatMap((e) => ("person" in e ? [e.person] : []));
    const qids = people.flatMap((p) => ("wikidata" in p ? [p.wikidata] : []));
    const ids = people.flatMap((p) => ("personId" in p ? [p.personId] : []));
    const [positions, mapped, known] = await Promise.all([
      prisma.position.findMany({ where: { catalogueKey: { in: keys }, layer: { not: "DISTRICT" } }, select: { id: true, catalogueKey: true, title: true } }),
      qids.length ? prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person", value: { in: qids } }, select: { value: true, entityId: true } }) : [],
      ids.length ? prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [],
    ]);
    const pos = new Map(positions.map((p) => [p.catalogueKey!, p]));
    const qidToPerson = new Map(mapped.map((m) => [m.value, m.entityId]));
    const names = new Map(known.map((p) => [p.id, p.name]));
    const out: Proposal[] = [];
    const created = new Set<string>();
    // Two vacancy entries of one Office would apply in file order against one open row: one file, one change per Office.
    const vacancyOffices = entries.filter((e) => e.op === "addVacancy" || e.op === "endVacancy").map((e) => e.office);
    const twice = vacancyOffices.find((o, i) => vacancyOffices.indexOf(o) !== i);
    if (twice) throw new ImportInvalid(`hand-entry: more than one vacancy entry for ${twice}: upload them as separate files, in order`);

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const o = pos.get(e.office);
      if (!o) throw new ImportInvalid(`hand-entry: entries.${i}.office: no Office with catalogue key ${e.office}`);
      if ("person" in e && "personId" in e.person && !names.has(e.person.personId)) throw new ImportInvalid(`hand-entry: entries.${i}.person: no such personId`);
      const name = "person" in e ? ("wikidata" in e.person ? e.person.name : names.get(e.person.personId)!) : "";
      const base = { sourceUrl: doc.url };
      if (e.op === "addTenure") {
        const ref = "wikidata" in e.person ? { personQid: e.person.wikidata } : { personId: e.person.personId };
        if ("wikidata" in e.person && !qidToPerson.has(e.person.wikidata) && !created.has(e.person.wikidata)) {
          created.add(e.person.wikidata);
          out.unshift({ ...base, entityType: "person", op: "create", matchKey: `wikidata:${e.person.wikidata}`, after: { name },
            person: { system: "wikidata", value: e.person.wikidata, name } });
        }
        out.push({ ...base, entityType: "tenure", op: "create", matchKey: `${SYSTEM}:${e.office}:${who(e.person)}:${e.startDate}`, after: {
          ...ref, positionId: o.id, startDate: e.startDate, endDate: e.endDate ?? null, startDateApproximate: e.startDateApproximate ?? false,
          label: `${name}, ${o.title}${e.department ? `, ${e.department}` : ""}, from ${e.startDate}`,
        } });
        if (e.department) {
          // A Portfolio needs an open Tenure: a past term's department stays in the label only.
          if (e.endDate) throw new ImportInvalid(`hand-entry: entries.${i}.department: only for an open term (no endDate)`);
          out.push({ ...base, entityType: "portfolio", op: "create", matchKey: `${SYSTEM}:pf:${e.office}:${who(e.person)}:${e.department}`, after: {
            label: `${name}: ${e.department}`, ...("wikidata" in e.person ? { personRef: { system: "wikidata" as const, value: e.person.wikidata } } : { personId: e.person.personId }),
            positionId: o.id, ministry: e.department, startDate: e.startDate, startDateApproximate: e.startDateApproximate ?? false,
          } });
        }
      } else if (e.op === "endTenure") {
        const personId = "wikidata" in e.person ? qidToPerson.get(e.person.wikidata) : e.person.personId;
        const open = personId ? await prisma.tenure.findMany({ where: { positionId: o.id, personId, endDate: null }, select: { id: true } }) : [];
        if (open.length !== 1) throw new ImportInvalid(`hand-entry: entries.${i}: ${open.length ? "more than one" : "no"} open term of this person on ${e.office}`);
        out.push({ ...base, entityType: "tenure", op: "close", entityId: open[0].id, matchKey: `${SYSTEM}:tenure-end:${open[0].id}`,
          after: { endDate: e.endDate, label: `${name}, ${o.title}, until ${e.endDate}` } });
      } else if (e.op === "addVacancy") {
        out.push({ ...base, entityType: "vacancy", op: "create", matchKey: `${SYSTEM}:${e.office}:vacant:${e.startsOn}`,
          after: { positionId: o.id, startsOn: e.startsOn, label: `${o.title} vacant from ${e.startsOn}` } });
      } else {
        const open = await prisma.vacancy.findMany({ where: { positionId: o.id, endsOn: null }, select: { id: true } });
        if (open.length !== 1) throw new ImportInvalid(`hand-entry: entries.${i}: ${open.length ? "more than one" : "no"} open vacancy on ${e.office}`);
        out.push({ ...base, entityType: "vacancy", op: "close", entityId: open[0].id, matchKey: `${SYSTEM}:vacancy-end:${open[0].id}`,
          after: { endsOn: e.endsOn, label: `${o.title} filled on ${e.endsOn}` } });
      }
    }
    return out;
  },

  async recordCounts() {
    const src = await prisma.source.findUnique({ where: { name: SYSTEM }, select: { id: true } });
    if (!src) return { active: 0, total: 0 };
    const [active, total] = await Promise.all([
      prisma.tenure.count({ where: { sourceId: src.id, endDate: null } }),
      prisma.tenure.count({ where: { sourceId: src.id } }),
    ]);
    return { active, total };
  },
};
