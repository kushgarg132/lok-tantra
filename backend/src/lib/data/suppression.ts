import { prisma } from "@/lib/db";

// Story 8.5 (D14, P3): a suppressed Fact never reaches a page, Ask or an export. Every Fact-returning reader in lib/data
// loads the Suppressions of the entities it returns (one query, no cache: a hide applies at once) and passes its rows
// through withSuppression(). Paginated readers also exclude "*" ids in SQL (notHidden) so total/limit/offset stay right.

/** Prisma model names (P5) of the tables that hold Facts. Editorial explainers (Constitution text, guides) are not Facts. */
export const FACT_ENTITIES = [
  "Person", "Tenure", "Position", "Institution", "PoliticalParty", "ElectionSummary", "PartyElectionResult",
  "StateElectionResult", "StateAssemblyElection", "StateUT", "Court", "LandmarkCase", "TimelineEvent", "Ministry",
  "BureaucraticLevel", "CivilService", "Jurisdiction", "ActivityRecord",
  "Act", // Story 5.9
  "Bill", // Story 5.8
  "CandidateRecord", // Story 10.3
  "Affidavit", "AffidavitCase", // Story 10.4
] as const;
export type FactEntity = (typeof FACT_ENTITIES)[number];

export type Suppressions = {
  /** True when (entity, id) is hidden whole ("*"), or when `field` is hidden. */
  has(entity: FactEntity, id: string, field?: string): boolean;
  fields(entity: FactEntity, id: string): ReadonlySet<string>;
  /** Ids hidden whole, for a SQL `NOT id IN` filter. */
  hidden(entity: FactEntity): string[];
  /** True when any row of `entity` has a suppression. */
  any(entity: FactEntity): boolean;
  /** Is this the name of a hidden party? A term or candidacy keeps its party as the Source's text, not as a key. */
  hidesParty(name: string): boolean;
};

const ALL = "*";
const EMPTY: ReadonlySet<string> = new Set();
// Fields that hide the whole row. Open Question 2: a Person without a name is still identifiable by the rest; a nameless
// row of any entity is useless; the id and a Tenure's dates or ends are what joins and date rules read (a null endDate
// would make a past holder current).
const WHOLE_ROW_ANY = new Set(["id", "name", "title"]);
const WHOLE_ROW_FIELDS: Partial<Record<FactEntity, ReadonlySet<string>>> = {
  Tenure: new Set(["startDate", "endDate", "personId", "positionId"]),
  CandidateRecord: new Set(["personId", "electionId", "jurisdictionId", "result", "status"]), // Story 10.3: who stood where, and whether they won
  Affidavit: new Set(["candidateRecordId"]), AffidavitCase: new Set(["affidavitId", "position", "text"]), // Story 10.4
  TimelineEvent: new Set(["date"]), // the slider places an event by it
  Act: new Set(["enactedOn", "year", "title"]), // Story 5.9: the acts view formats and sorts by them
};
export const wholeRow = (e: string, field: string) => WHOLE_ROW_ANY.has(field) || !!WHOLE_ROW_FIELDS[e as FactEntity]?.has(field);
// A hidden field also hides the columns that carry the same value, and a hidden foreign key `<x>Id` hides the
// relation `<x>` a reader selected with it (Story 8.6 review: hiding Person.partyId must not leave `party` shown).
const TWINS: Record<string, string[]> = { photoUrl: ["thumbnailUrl"] };
const twinsOf = (field: string) => [...(TWINS[field] ?? []), ...(field.length > 2 && field.endsWith("Id") ? [field.slice(0, -2)] : [])];

const foldParty = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const NAMES_PARTY: ReadonlySet<FactEntity> = new Set<FactEntity>(["Tenure", "CandidateRecord"]);

export function suppressionsOf(rows: { entityType: string; entityId: string; field: string }[], hiddenPartyNames: (string | null)[] = []): Suppressions {
  const parties = new Set(hiddenPartyNames.flatMap((n) => (n ? [foldParty(n)] : [])));
  const byKey = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = `${r.entityType}:${r.entityId}`;
    const set = byKey.get(key) ?? byKey.set(key, new Set()).get(key)!;
    for (const f of wholeRow(r.entityType, r.field) ? [ALL] : [r.field, ...twinsOf(r.field)]) set.add(f);
  }
  const fields = (e: FactEntity, id: string) => byKey.get(`${e}:${id}`) ?? EMPTY;
  return {
    fields,
    has: (e, id, field = ALL) => { const f = fields(e, id); return f.has(ALL) || f.has(field); },
    hidden: (e) => Array.from(byKey).filter(([k, f]) => k.startsWith(`${e}:`) && f.has(ALL)).map(([k]) => k.slice(e.length + 1)),
    any: (e) => Array.from(byKey.keys()).some((k) => k.startsWith(`${e}:`)),
    hidesParty: (name) => parties.size > 0 && parties.has(foldParty(name)),
  };
}

/** One query for the Suppressions of `entities`; none asked, no query. With terms or candidacies, the hidden parties too: a second query only when there are any. */
export async function loadSuppressions(entities: FactEntity[]): Promise<Suppressions> {
  if (!entities.length) return suppressionsOf([]);
  const asked = entities.some((e) => NAMES_PARTY.has(e)) ? Array.from(new Set<FactEntity>([...entities, "PoliticalParty"])) : entities;
  const rows = await prisma.suppression.findMany({
    where: { entityType: { in: asked } },
    select: { entityType: true, entityId: true, field: true },
  });
  const s = suppressionsOf(rows), ids = s.hidden("PoliticalParty");
  if (!ids.length || !asked.some((e) => NAMES_PARTY.has(e))) return s;
  const parties = await prisma.politicalParty.findMany({ where: { id: { in: ids } }, select: { name: true, abbreviation: true } });
  return suppressionsOf(rows, parties.flatMap((p) => [p.name, p.abbreviation]));
}

type IdOf<T> = (r: T) => string | null | undefined;
const byId = (r: object) => (r as { id?: string }).id;

function one<T extends object>(s: Suppressions, entity: FactEntity, row: T, idOf: IdOf<T>): T | null {
  const id = idOf(row);
  if (!id) {
    // Fail closed: a reader that forgets to select the id would otherwise pass hidden rows.
    if (s.any(entity)) throw new Error(`withSuppression(${entity}): row has no id; select it`);
    return row;
  }
  const f = s.fields(entity, id);
  if (f.has(ALL)) return null;
  const party = NAMES_PARTY.has(entity) && (row as { partyName?: string | null }).partyName;
  const noParty = !!party && s.hidesParty(party);
  if (!f.size && !noParty) return row;
  // Shallow copy: the input may be a cached object (GraphService).
  const copy = { ...row } as Record<string, unknown>;
  f.forEach((k) => { if (k in copy) copy[k] = null; });
  if (noParty) copy.partyName = null;
  return copy as T;
}

/** A row hidden whole is dropped (array) or null (single: the caller's not-found path); a hidden field is null. */
export function withSuppression<T extends object>(s: Suppressions, entity: FactEntity, rows: T[], idOf?: IdOf<T>): T[];
export function withSuppression<T extends object>(s: Suppressions, entity: FactEntity, row: T | null, idOf?: IdOf<T>): T | null;
export function withSuppression<T extends object>(s: Suppressions, entity: FactEntity, input: T[] | T | null, idOf: IdOf<T> = byId) {
  if (Array.isArray(input)) return input.map((r) => one(s, entity, r, idOf)).filter((r): r is T => r !== null);
  return input === null ? null : one(s, entity, input, idOf);
}

/**
 * `where` plus `NOT id IN (hidden)`, so rows hidden whole stay out of a paginated page and its count.
 * Nothing hidden: `where` itself, unchanged (undefined stays undefined).
 */
export function notHidden<W extends object | undefined>(s: Suppressions, entity: FactEntity, where?: W) {
  const ids = s.hidden(entity);
  // AND, not a spread: the caller's own NOT (or any key) stays intact.
  return ids.length ? { AND: [where ?? {}, { id: { notIn: ids } }] } : where;
}

/**
 * withSuppression on one relation (`key`) of each row: a hidden to-one relation becomes null with its `<key>Id` foreign key,
 * a to-many one loses its hidden rows.
 */
export function withNested<T extends object>(s: Suppressions, entity: FactEntity, rows: T[], key: keyof T): T[] {
  return rows.map((r) => {
    const v = r[key] as unknown;
    if (v == null || typeof v !== "object") return r;
    const out = Array.isArray(v) ? withSuppression(s, entity, v as object[]) : withSuppression(s, entity, v as object);
    if (out === v) return r;
    const fk = `${String(key)}Id`;
    return out === null && fk in r ? { ...r, [key]: null, [fk]: null } : { ...r, [key]: out };
  });
}
