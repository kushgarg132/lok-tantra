import { prisma } from "@/lib/db";
import { normalizeName, type PersonRow, type Score } from "./match";

// Name similarity in Postgres (Story 10.6, D15): pg_trgm over Person.name and PersonAlias.name, through the GIN indexes on
// name_key(name), the SQL twin of normalizeName(). match.ts decides with these scores; its thresholds are unchanged.

/** The lowest score any rule of match.ts looks at (lookalikes(), same seat). */
export const MIN_SCORE = 0.25;
const BATCH = 500;

export interface NameIndex {
  /** The people match.ts has to look at for a name: similar by name or alias, or with the same last word (initials). In the order given; everyone when fewer than three. */
  near(name: string): PersonRow[];
  /** Best similarity of the name to the person's name and aliases; 0 below MIN_SCORE. */
  score: Score;
}

/** Scores the names against everyone stored, once per run. `people`: the stored people the caller has loaded. */
export async function nameIndex(names: string[], people: PersonRow[]): Promise<NameIndex> {
  const keys = Array.from(new Set(names.map((n) => normalizeName(n)))).filter(Boolean);
  const scores = new Map<string, Map<string, number>>();
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    const [, rows] = await prisma.$transaction([
      prisma.$executeRaw`SELECT set_config('pg_trgm.similarity_threshold', ${String(MIN_SCORE)}, true)`,
      prisma.$queryRaw<{ key: string; personId: string; score: number }[]>`
        SELECT key, "personId", max(score)::float8 AS score FROM (
          SELECT h.key, p.id AS "personId", similarity(name_key(p.name), h.key) AS score
            FROM unnest(${batch}::text[]) AS h(key) JOIN "Person" p ON name_key(p.name) % h.key
          UNION ALL
          SELECT h.key, a."personId", similarity(name_key(a.name), h.key)
            FROM unnest(${batch}::text[]) AS h(key) JOIN "PersonAlias" a ON name_key(a.name) % h.key
        ) s GROUP BY key, "personId"`,
    ]);
    for (const r of rows) {
      if (!scores.has(r.key)) scores.set(r.key, new Map());
      scores.get(r.key)!.set(r.personId, r.score);
    }
  }
  const order = new Map(people.map((p, i) => [p.id, i]));
  const byName = new Map<string, number[]>(), byLast = new Map<string, number[]>();
  const add = (m: Map<string, number[]>, k: string, i: number) => { const l = m.get(k); if (l) l.push(i); else m.set(k, [i]); };
  const last = (key: string) => key.slice(key.lastIndexOf(" ") + 1);
  people.forEach((p, i) => { const k = normalizeName(p.name); if (k) { add(byName, k, i); add(byLast, last(k), i); } });
  return {
    near(name) {
      const k = normalizeName(name);
      if (!k) return people;
      const hits = new Set([...(byName.get(k) ?? []), ...(byLast.get(last(k)) ?? [])]);
      scores.get(k)?.forEach((_, id) => { const i = order.get(id); if (i !== undefined) hits.add(i); });
      if (hits.size < 3) return people; // a rare name: the reviewer still sees the three closest
      return Array.from(hits).sort((a, b) => a - b).map((i) => people[i]);
    },
    score: (name, p) => scores.get(normalizeName(name))?.get(p.id) ?? 0,
  };
}
