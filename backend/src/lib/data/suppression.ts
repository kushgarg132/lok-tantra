import { prisma } from "@/lib/db";

// Story 8.5 (D14, P3): a suppressed Fact never reaches a page, Ask or an export. Every Fact-returning reader in lib/data
// loads the Suppressions of the entities it returns (one query, no cache: a hide applies at once) and passes its rows
// through withSuppression(). Paginated readers also exclude "*" ids in SQL (notHidden) so total/limit/offset stay right.

/** Prisma model names (P5) of the tables that hold Facts. Editorial explainers (Constitution text, guides) are not Facts. */
export const FACT_ENTITIES = [
  "Person", "Tenure", "Position", "Institution", "PoliticalParty", "ElectionSummary", "PartyElectionResult",
  "StateElectionResult", "StateAssemblyElection", "StateUT", "Court", "LandmarkCase", "TimelineEvent", "Ministry",
  "BureaucraticLevel", "CivilService", "Jurisdiction",
] as const;
export type FactEntity = (typeof FACT_ENTITIES)[number];

export type Suppressions = {
  /** True when (entity, id) is hidden whole ("*"), or when `field` is hidden. */
  has(entity: FactEntity, id: string, field?: string): boolean;
  fields(entity: FactEntity, id: string): ReadonlySet<string>;
  /** Ids hidden whole, for a SQL `NOT id IN` filter. */
  hidden(entity: FactEntity): string[];
};

const ALL = "*";
const EMPTY: ReadonlySet<string> = new Set();
// Open Question 2: a Person without a name is still identifiable by the rest, so hiding the name hides the Person.
const WHOLE_ROW_FIELDS: Partial<Record<FactEntity, string>> = { Person: "name" };

export function suppressionsOf(rows: { entityType: string; entityId: string; field: string }[]): Suppressions {
  const byKey = new Map<string, Set<string>>();
  for (const r of rows) {
    const field = WHOLE_ROW_FIELDS[r.entityType as FactEntity] === r.field ? ALL : r.field;
    const key = `${r.entityType}:${r.entityId}`;
    (byKey.get(key) ?? byKey.set(key, new Set()).get(key)!).add(field);
  }
  const fields = (e: FactEntity, id: string) => byKey.get(`${e}:${id}`) ?? EMPTY;
  return {
    fields,
    has: (e, id, field = ALL) => { const f = fields(e, id); return f.has(ALL) || f.has(field); },
    hidden: (e) => Array.from(byKey).filter(([k, f]) => k.startsWith(`${e}:`) && f.has(ALL)).map(([k]) => k.slice(e.length + 1)),
  };
}

/** One query for the Suppressions of `entities`; none asked, no query. */
export async function loadSuppressions(entities: FactEntity[]): Promise<Suppressions> {
  if (!entities.length) return suppressionsOf([]);
  return suppressionsOf(await prisma.suppression.findMany({
    where: { entityType: { in: entities } },
    select: { entityType: true, entityId: true, field: true },
  }));
}

type IdOf<T> = (r: T) => string | null | undefined;
const byId = (r: object) => (r as { id?: string }).id;

function one<T extends object>(s: Suppressions, entity: FactEntity, row: T, idOf: IdOf<T>): T | null {
  const id = idOf(row);
  if (!id) return row;
  const f = s.fields(entity, id);
  if (f.has(ALL)) return null;
  if (!f.size) return row;
  // Shallow copy: the input may be a cached object (GraphService).
  const copy = { ...row } as Record<string, unknown>;
  f.forEach((k) => { if (k in copy) copy[k] = null; });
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
  return ids.length ? { ...(where ?? {}), NOT: { id: { in: ids } } } : where;
}

/** withSuppression on one relation (`key`) of each row: a hidden to-one relation becomes null, a to-many one loses its hidden rows. */
export function withNested<T extends object>(s: Suppressions, entity: FactEntity, rows: T[], key: keyof T): T[] {
  return rows.map((r) => {
    const v = r[key] as unknown;
    if (v == null || typeof v !== "object") return r;
    const out = Array.isArray(v) ? withSuppression(s, entity, v as object[]) : withSuppression(s, entity, v as object);
    return out === v ? r : { ...r, [key]: out };
  });
}
