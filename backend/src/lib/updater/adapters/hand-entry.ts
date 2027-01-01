import { prisma } from "@/lib/db";
import { z } from "zod";
import { ImportInvalid, proposalSchema } from "../contract";
import { normalizeName } from "../match";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// Hand entry (Story 9.2, from 13.6): an admin enters a holder or a vacancy of an Office from one official document (a PIB
// release, a gazette, a Secretariat page) through /admin/imports. The import's url is that document; every row written
// links it. The normal pipeline applies the entries: rules, run guard, Review Queue, undo. Format: docs/etl-pipelines.md.

export const SYSTEM = "hand-entry" as const;
const QID = /^Q\d+$/;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !isNaN(d.getTime()) && d.toISOString().startsWith(s); }, "not a calendar date");
const office = z.string().max(200);
const person = z.union([
  z.object({ wikidata: z.string().regex(QID), name: z.string().trim().min(1).max(200) }).strict(),
  z.object({ personId: z.string().min(1).max(64) }).strict(),
]);
/** Someone without a Wikidata item and not stored yet. The same name in the same document is the same person; a stored
 *  namesake sends the new person to review (possible_duplicate). */
const newPerson = z.object({ name: z.string().trim().min(1).max(200) }).strict();
const entry = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addTenure"), office, person: z.union([person, newPerson]), startDate: day, startDateApproximate: z.boolean().optional(), endDate: day.optional(),
    party: z.string().trim().min(1).max(200).optional(), // the party the holder was elected for, as the document names it
    department: z.string().trim().min(1).max(200).optional() }).strict(), // Story 9.7: a Union Secretary's department, stored as a Portfolio
  z.object({ op: z.literal("endTenure"), office, person, endDate: day }).strict(),
  z.object({ op: z.literal("addVacancy"), office, startsOn: day }).strict(),
  z.object({ op: z.literal("endVacancy"), office, endsOn: day }).strict(),
]);
export const fileSchema = z.object({ entries: z.array(entry).min(1).max(50) }).strict();
export type HandEntryFile = z.infer<typeof fileSchema>;
type Who = z.infer<typeof person> | z.infer<typeof newPerson>;

/** The file, or ImportInvalid naming the first wrong place (never its value). */
function read(body: string): HandEntryFile {
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw new ImportInvalid("hand-entry: the file is not JSON"); }
  const r = fileSchema.safeParse(json);
  if (!r.success) throw new ImportInvalid(`hand-entry: ${r.error.issues[0].path.join(".") || "(root)"}: ${r.error.issues[0].message}`);
  return r.data;
}

const isNew = (p: Who): p is z.infer<typeof newPerson> => !("wikidata" in p) && !("personId" in p);
const who = (p: Who) => ("wikidata" in p ? p.wikidata : "personId" in p ? p.personId : normalizeName(p.name));
/** The id a person is found by: the QID, or the document and the name. */
const refOf = (p: Who, url: string) => ("wikidata" in p ? { system: "wikidata" as const, value: p.wikidata } : { system: SYSTEM, value: `${url}#${who(p)}` });
const personRef = z.object({ system: z.enum(["wikidata", SYSTEM]), value: z.string() }).strict();

export const handEntry: SourceAdapter = {
  id: SYSTEM,
  scraperSource: "HAND_ENTRY",
  cadence: "0 0 1 1 *", // never registered: importOnly
  importOnly: true,
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string() }).strict(), true),
    proposalSchema("tenure", "create", z.object({
      personQid: z.string().optional(), personRef: personRef.optional(), personId: z.string().optional(), positionId: z.string(), startDate: z.string(),
      endDate: z.string().nullable(), startDateApproximate: z.boolean(), partyName: z.string().optional(), label: z.string(),
    }).strict()),
    proposalSchema("tenure", "close", z.object({ endDate: z.string(), label: z.string() }).strict()),
    proposalSchema("portfolio", "create", z.object({
      label: z.string(), personId: z.string().optional(), personRef: personRef.optional(),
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
    const newIds = people.flatMap((p) => (isNew(p) ? [refOf(p, doc.url).value] : []));
    const [positions, mapped, known, entered] = await Promise.all([
      prisma.position.findMany({ where: { catalogueKey: { in: keys }, layer: { not: "DISTRICT" } }, select: { id: true, catalogueKey: true, title: true } }),
      qids.length ? prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person", value: { in: qids } }, select: { value: true, entityId: true } }) : [],
      ids.length ? prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [],
      newIds.length ? prisma.externalId.findMany({ where: { system: SYSTEM, entityType: "person", value: { in: newIds } }, select: { value: true } }) : [],
    ]);
    const pos = new Map(positions.map((p) => [p.catalogueKey!, p]));
    const qidToPerson = new Map(mapped.map((m) => [m.value, m.entityId]));
    const names = new Map(known.map((p) => [p.id, p.name]));
    const out: Proposal[] = [];
    const created = new Set(entered.map((m) => m.value)); // people stored or proposed already
    const holding = new Set<string>(); // office and person whose term with a department is proposed already
    // Two vacancy entries of one Office would apply in file order against one open row: one file, one change per Office.
    const vacancyOffices = entries.filter((e) => e.op === "addVacancy" || e.op === "endVacancy").map((e) => e.office);
    const twice = vacancyOffices.find((o, i) => vacancyOffices.indexOf(o) !== i);
    if (twice) throw new ImportInvalid(`hand-entry: more than one vacancy entry for ${twice}: upload them as separate files, in order`);

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const o = pos.get(e.office);
      if (!o) throw new ImportInvalid(`hand-entry: entries.${i}.office: no Office with catalogue key ${e.office}`);
      if ("person" in e && "personId" in e.person && !names.has(e.person.personId)) throw new ImportInvalid(`hand-entry: entries.${i}.person: no such personId`);
      const name = "person" in e ? ("personId" in e.person ? names.get(e.person.personId)! : e.person.name) : "";
      const base = { sourceUrl: doc.url };
      if (e.op === "addTenure") {
        const id = refOf(e.person, doc.url);
        const ref = "wikidata" in e.person ? { personQid: e.person.wikidata } : "personId" in e.person ? { personId: e.person.personId } : { personRef: id };
        if (!("personId" in e.person) && !qidToPerson.has(id.value) && !created.has(id.value)) {
          created.add(id.value);
          out.unshift({ ...base, entityType: "person", op: "create", matchKey: `${id.system}:${id.value}`, after: { name }, person: { ...id, name } });
        }
        // One person with two departments of one Office (an additional charge) holds it once: later entries add only their Portfolio.
        const holds = e.department ? `${e.office}:${who(e.person)}` : null;
        if (!holds || !holding.has(holds)) out.push({ ...base, entityType: "tenure", op: "create", matchKey: `${SYSTEM}:${e.office}:${who(e.person)}:${e.startDate}`, after: {
          ...ref, positionId: o.id, startDate: e.startDate, endDate: e.endDate ?? null, startDateApproximate: e.startDateApproximate ?? false, ...(e.party ? { partyName: e.party } : {}),
          label: `${name}, ${o.title}${e.department ? `, ${e.department}` : ""}, from ${e.startDate}`,
        } });
        if (holds) holding.add(holds);
        if (e.department) {
          // A Portfolio needs an open Tenure: a past term's department stays in the label only.
          if (e.endDate) throw new ImportInvalid(`hand-entry: entries.${i}.department: only for an open term (no endDate)`);
          out.push({ ...base, entityType: "portfolio", op: "create", matchKey: `${SYSTEM}:pf:${e.office}:${who(e.person)}:${e.department}`, after: {
            label: `${name}: ${e.department}`, ...("personId" in e.person ? { personId: e.person.personId } : { personRef: id }),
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
