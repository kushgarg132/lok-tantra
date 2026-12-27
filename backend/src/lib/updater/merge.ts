import { Prisma, type Person, type Tenure } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/observability/logger";
import type { FieldProvenance } from "@/types/provenance";
import type { Tx } from "./apply/types";
import { normalizeName } from "./match";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected } from "./review-errors";

// Merge of two Person rows that are one human, and its undo (Story 10.6, CV-FR-12). Only an admin merges: a run never does.
// Everything that names the dropped person moves to the kept one. A row both have is kept once, the other goes whole into the MergeLog.

const log = createLogger("UPDATER");

/** Every place that names a Person: `where` picks the rows of a polymorphic table, `same` the columns that make a row a repeat of one the kept person has. */
interface Ref { table: string; column: string; where?: string; same?: string[] }
const PERSON_LIKE = `"entityType" IN ('person', 'activity')`; // an activity proposal's entity is the member
export const PERSON_REFS: Ref[] = [
  { table: "Tenure", column: "personId", same: ["positionId", "startDate"] },
  { table: "PersonPartyHistory", column: "personId", same: ["partyId", "validFrom"] },
  { table: "PersonRole", column: "personId", same: ["title", "institutionId", "committeeId", "validFrom"] },
  { table: "PersonAlias", column: "personId", same: ["name", "lang"] },
  { table: "ActivityRecord", column: "personId", same: ["legislature", "session", "kind"] },
  { table: "CandidateRecord", column: "personId" },
  { table: "ElectionResult", column: "winnerId" },
  { table: "AuditSample", column: "personId" },
  { table: "ExternalId", column: "entityId", where: `"entityType" = 'person'` },
  { table: "MediaAsset", column: "entityId", where: `"entityType" = 'person'`, same: ["mediaType"] },
  { table: "Suppression", column: "entityId", where: `"entityType" = 'Person'`, same: ["field"] },
  { table: "DataProvenance", column: "entityId", where: PERSON_LIKE },
  { table: "EntityEvent", column: "entityId", where: PERSON_LIKE },
  // A create stays with the dropped id: undoing it later must not delete the kept person.
  { table: "ChangeProposal", column: "entityId", where: `${PERSON_LIKE} AND op <> 'create'` },
];

interface Payload {
  person: Record<string, unknown>;
  moved: Record<string, string[]>;
  /** Rows both people had: removed from the dropped one, put back by the undo. */
  parked: Record<string, Record<string, unknown>[]>;
  filled: Record<string, { from: unknown; to: unknown }>;
  aliasId: string | null;
}

const id = (name: string) => Prisma.raw(`"${name}"`);
const cond = (r: Ref, alias: string) => Prisma.raw(r.where ? ` AND ${r.where.replace(/"entityType"|\bop\b/g, (c) => `${alias}.${c}`)}` : "");
const json = (v: unknown) => JSON.parse(JSON.stringify(v ?? null)) as unknown;
const equal = (a: unknown, b: unknown) => JSON.stringify(json(a)) === JSON.stringify(json(b));

const SHOWN = {
  id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, photoUrl: true, lokSabhaTerms: true, party: { select: { name: true } },
  tenures: { select: { startDate: true, endDate: true, position: { select: { title: true } } }, orderBy: { startDate: "desc" }, take: 5 },
  _count: { select: { tenures: true, candidacies: true } },
} satisfies Prisma.PersonSelect;

/** Why the two cannot be merged; empty when they can. */
async function blockers(db: Tx, keepId: string, dropId: string): Promise<string[]> {
  const out: string[] = [];
  const ids = await db.externalId.findMany({ where: { entityType: "person", entityId: { in: [keepId, dropId] } }, select: { system: true, value: true, entityId: true } });
  for (const a of ids.filter((x) => x.entityId === dropId)) {
    const b = ids.find((x) => x.entityId === keepId && x.system === a.system);
    if (b) out.push(`${a.system} lists them as two people (${b.value} and ${a.value})`);
  }
  const seats = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "CandidateRecord" d JOIN "CandidateRecord" k
    ON k."electionId" = d."electionId" AND k."jurisdictionId" = d."jurisdictionId" WHERE d."personId" = ${dropId} AND k."personId" = ${keepId}`;
  if (Number(seats[0].n)) out.push("both stood in the same Constituency in the same election");
  const shared = await db.$queryRaw<{ portfolios: bigint; hidden: bigint }[]>`SELECT count(f.id) AS portfolios, count(s.id) AS hidden FROM "Tenure" d
    JOIN "Tenure" k ON k."positionId" = d."positionId" AND k."startDate" = d."startDate" AND k."personId" = ${keepId}
    LEFT JOIN "Portfolio" f ON f."tenureId" = d.id LEFT JOIN "Suppression" s ON s."entityType" = 'Tenure' AND s."entityId" = d.id WHERE d."personId" = ${dropId}`;
  if (Number(shared[0].portfolios)) out.push("a term both have carries portfolios on the person to be dropped: keep that person instead");
  if (Number(shared[0].hidden)) out.push("a term both have is hidden on the person to be dropped: keep that person instead");
  return out;
}

/** Both people side by side, for the confirmation. */
export async function previewMerge(keepId: string, dropId: string) {
  if (keepId === dropId) throw new ReviewInvalid("choose two different people");
  const rows = await prisma.person.findMany({ where: { id: { in: [keepId, dropId] } }, select: SHOWN });
  const keep = rows.find((r) => r.id === keepId), drop = rows.find((r) => r.id === dropId);
  if (!keep || !drop) throw new ReviewNotFound(`person ${keep ? dropId : keepId} not found`);
  return { keep, drop, blockers: await blockers(prisma as unknown as Tx, keepId, dropId) };
}

/** Fields the kept person lacks and the dropped one has. The place fields go together or not at all. */
function toFill(keep: Person, drop: Person): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const group = (keys: (keyof Person)[]) => { if (keys.every((k) => keep[k] === null)) for (const k of keys) if (drop[k] !== null) out[k] = drop[k]; };
  group(["dateOfBirth"]); group(["gender"]); group(["partyId"]); group(["photoUrl", "thumbnailUrl"]);
  group(["stateCode", "state", "constituency", "chamber"]);
  const terms = Array.from(new Set([...keep.lokSabhaTerms, ...drop.lokSabhaTerms])).sort((a, b) => a - b);
  if (terms.length > keep.lokSabhaTerms.length) out.lokSabhaTerms = terms;
  const kp = (keep.fieldProvenance ?? {}) as FieldProvenance, dp = (drop.fieldProvenance ?? {}) as FieldProvenance, fp: FieldProvenance = { ...kp };
  if ("dateOfBirth" in out && dp.dateOfBirth) fp.dateOfBirth = dp.dateOfBirth;
  if ("photoUrl" in out && dp.photo) fp.photo = dp.photo;
  if ("lokSabhaTerms" in out && !kp.lokSabhaTerms && dp.lokSabhaTerms) fp.lokSabhaTerms = dp.lokSabhaTerms;
  if (!equal(fp, kp)) out.fieldProvenance = fp;
  return out;
}

/** The graph follows after the commit; its reconcile job repairs a lost event. */
async function syncTenures(ids: string[]) {
  if (!ids.length) return;
  try {
    const { publishTenureSync } = await import("@/lib/neo4j/sync-queue");
    const rows: Tenure[] = await prisma.tenure.findMany({ where: { id: { in: ids } } });
    for (const i of ids) {
      const row = rows.find((r) => r.id === i);
      if (row) publishTenureSync("upsert", row); else publishTenureSync("delete", { id: i });
    }
  } catch (e) { log.error("tenure sync after a merge failed", { error: e instanceof Error ? e.message : String(e) }); }
}

/** Locks both rows, in id order, so two merges cannot cross. */
const lockPeople = (tx: Tx, ids: string[]) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Person" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;

export async function mergePeople(keepId: string, dropId: string, by: string) {
  if (keepId === dropId) throw new ReviewInvalid("choose two different people");
  const done = await prisma.$transaction(async (tx) => {
    if ((await lockPeople(tx, [keepId, dropId])).length !== 2) throw new ReviewNotFound("person not found");
    const why = await blockers(tx, keepId, dropId);
    if (why.length) throw new ReviewRejected(why.join("; "));
    const keep = await tx.person.findUniqueOrThrow({ where: { id: keepId } }), drop = await tx.person.findUniqueOrThrow({ where: { id: dropId } });
    const [{ row }] = await tx.$queryRaw<{ row: Record<string, unknown> }[]>`SELECT to_jsonb(p) AS row FROM "Person" p WHERE id = ${dropId}`;
    const p: Payload = { person: row, moved: {}, parked: {}, filled: {}, aliasId: null };

    for (const r of PERSON_REFS) {
      const t = id(r.table), c = id(r.column);
      if (r.same) {
        const same = Prisma.join(r.same.map((k) => Prisma.sql`k.${id(k)} IS NOT DISTINCT FROM d.${id(k)}`), " AND ");
        const rows = await tx.$queryRaw<{ row: Record<string, unknown> }[]>`DELETE FROM ${t} d WHERE d.${c} = ${dropId}${cond(r, "d")}
          AND EXISTS (SELECT 1 FROM ${t} k WHERE k.${c} = ${keepId}${cond(r, "k")} AND ${same}) RETURNING to_jsonb(d) AS row`;
        if (rows.length) p.parked[r.table] = rows.map((x) => x.row);
      }
      const ids = await tx.$queryRaw<{ id: string }[]>`UPDATE ${t} d SET ${c} = ${keepId} WHERE d.${c} = ${dropId}${cond(r, "d")} RETURNING d.id`;
      if (ids.length) p.moved[r.table] = ids.map((x) => x.id);
    }

    const fill = toFill(keep, drop);
    if (Object.keys(fill).length) await tx.person.update({ where: { id: keepId }, data: fill as Prisma.PersonUncheckedUpdateInput });
    for (const k of Object.keys(fill)) p.filled[k] = { from: json(keep[k as keyof Person]), to: json(fill[k]) };
    if (normalizeName(drop.name) !== normalizeName(keep.name) && !(await tx.personAlias.count({ where: { personId: keepId, name: drop.name } }))) {
      const deva = /[\u0900-\u097f]/.test(drop.name);
      p.aliasId = (await tx.personAlias.create({ data: { personId: keepId, name: drop.name, lang: deva ? "hi" : "en", script: deva ? "Deva" : "Latn" }, select: { id: true } })).id;
    }
    await tx.person.delete({ where: { id: dropId } });
    const m = await tx.mergeLog.create({ data: { keptId: keepId, droppedId: dropId, keptName: keep.name, droppedName: drop.name, payload: p as unknown as Prisma.InputJsonObject, mergedBy: by }, select: { id: true } });
    return { id: m.id, tenures: [...(p.moved.Tenure ?? []), ...(p.parked.Tenure ?? []).map((x) => String(x.id))] };
  }, { timeout: 60_000 });
  await syncTenures(done.tenures);
  return { mergeId: done.id };
}

/** Puts both people back as they were. What was added to the kept person after the merge stays there. */
export async function undoMerge(mergeId: string, by: string) {
  const tenures = await prisma.$transaction(async (tx) => {
    const claimed = await tx.mergeLog.updateMany({ where: { id: mergeId, undoneAt: null }, data: { undoneAt: new Date(), undoneBy: by } });
    const m = await tx.mergeLog.findUnique({ where: { id: mergeId } });
    if (!m) throw new ReviewNotFound(`merge ${mergeId} not found`);
    if (!claimed.count) throw new ReviewConflict(`merge ${mergeId} already undone`);
    const p = m.payload as unknown as Payload;
    if (!(await lockPeople(tx, [m.keptId])).length) throw new ReviewRejected(`${m.keptName} was merged into another person since: undo that merge first`);
    const later = await tx.mergeLog.findFirst({ where: { keptId: m.keptId, undoneAt: null, mergedAt: { gt: m.mergedAt } }, select: { droppedName: true } });
    if (later) throw new ReviewRejected(`undo the later merge of ${later.droppedName} first`);

    await tx.$executeRaw`INSERT INTO "Person" SELECT * FROM jsonb_populate_record(NULL::"Person", ${JSON.stringify(p.person)}::jsonb)`;
    if (p.aliasId) await tx.personAlias.deleteMany({ where: { id: p.aliasId } });
    for (const r of PERSON_REFS) {
      const t = id(r.table), c = id(r.column);
      if (p.moved[r.table]) await tx.$executeRaw`UPDATE ${t} SET ${c} = ${m.droppedId} WHERE id = ANY(${p.moved[r.table]}) AND ${c} = ${m.keptId}`;
      if (p.parked[r.table]) await tx.$executeRaw`INSERT INTO ${t} SELECT * FROM jsonb_populate_recordset(NULL::${t}, ${JSON.stringify(p.parked[r.table])}::jsonb)`;
    }
    // A field the merge filled goes back, unless something changed it since.
    const keep = await tx.person.findUniqueOrThrow({ where: { id: m.keptId } });
    const back = Object.fromEntries(Object.entries(p.filled).filter(([k, v]) => equal(keep[k as keyof Person], v.to))
      .map(([k, v]) => [k, k === "fieldProvenance" && v.from === null ? Prisma.DbNull : v.from]));
    if (Object.keys(back).length) await tx.person.update({ where: { id: m.keptId }, data: back as Prisma.PersonUncheckedUpdateInput });
    return [...(p.moved.Tenure ?? []), ...(p.parked.Tenure ?? []).map((x) => String(x.id))];
  }, { timeout: 60_000 });
  await syncTenures(tenures);
}

export async function listMerges(q: { limit: number; offset: number }) {
  const [data, total] = await Promise.all([
    prisma.mergeLog.findMany({ orderBy: { mergedAt: "desc" }, take: q.limit, skip: q.offset,
      select: { id: true, keptId: true, keptName: true, droppedId: true, droppedName: true, mergedAt: true, undoneAt: true } }),
    prisma.mergeLog.count(),
  ]);
  return { data, total, ...q };
}

export interface DuplicateReport {
  people: number;
  /** People who share a normalised name and a birth year with an earlier one, and their share of all people. */
  duplicates: number;
  rate: number;
  /** Same name; `sameYear` false: a birth date is missing, so nothing tells whether it is one human. */
  groups: { name: string; sameYear: boolean; people: { id: string; name: string; dateOfBirth: string | null; stateCode: string | null; constituency: string | null }[] }[];
}
const GROUPS = 200; // shortcut: the list stops here, the counts do not; page it when the bulk imports of 10.8 reach it

/** Duplicate rate of the admin report (AC 4). One external id cannot be on two people: ExternalId is unique on (system, value). */
export async function duplicateReport(): Promise<DuplicateReport> {
  const [people, rows] = await Promise.all([
    prisma.person.count(),
    prisma.$queryRaw<{ sameYear: boolean; people: DuplicateReport["groups"][number]["people"] }[]>`
      WITH p AS (SELECT id, name, name_key(name) AS key, extract(year FROM "dateOfBirth") AS year, "dateOfBirth", "stateCode", constituency FROM "Person"),
      g AS (
        SELECT true AS same, key, year FROM p WHERE year IS NOT NULL AND key <> '' GROUP BY key, year HAVING count(*) > 1
        UNION ALL SELECT false, key, NULL FROM p WHERE key <> '' GROUP BY key HAVING count(*) > 1 AND count(year) < count(*))
      SELECT g.same AS "sameYear", jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'dateOfBirth', to_char(p."dateOfBirth", 'YYYY-MM-DD'),
        'stateCode', p."stateCode", 'constituency', p.constituency) ORDER BY p.id) AS people
      FROM g JOIN p ON p.key = g.key AND (NOT g.same OR p.year = g.year) GROUP BY g.same, g.key, g.year ORDER BY g.same DESC, g.key`,
  ]);
  const duplicates = rows.filter((r) => r.sameYear).reduce((n, r) => n + r.people.length - 1, 0);
  return { people, duplicates, rate: people ? duplicates / people : 0, groups: rows.slice(0, GROUPS).map((r) => ({ name: r.people[0].name, ...r })) };
}
