import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { gatedPeople } from "@/lib/data/district-gate";
import { personSlug } from "@/lib/data/person";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { HitPage, PersonHit, PlaceHit } from "@/types/people-search";

// Story 12.1 (D15): Person and place search in Postgres, no Elasticsearch and no extension (pg_trgm is not enabled
// on the VM). Names and aliases are folded the same way here and in SQL: Latin accents and the Devanagari nukta
// dropped, lowercase, punctuation as spaces. Ranks: 0 exact, 1 prefix, 2 every word starts a word (any order),
// 3 substring, 4 every word's consonant skeleton starts a skeleton word (spelling variants: Narender/Narendra,
// Chowdhury/Chaudhary, Laxmi/Lakshmi). Ties go to the shorter name, then the name.
// shortcut: each query scans the name tables (~10^4 rows today, tens of ms); add pg_trgm GIN indexes when it grows.

const MARKS = `[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}${String.fromCharCode(0x93c)}]`;
// Dots and apostrophes join ("J.P." is "jp", "O'Brien" is "obrien"); other punctuation separates words.
const JOIN = "[.'’‘`]+";
const PUNCT = "[\\s,;:\"()\\[\\]/\\\\_%&–-]+";
const MAX_WORDS = 8;

/** The JS twin of the SQL fold below. */
export function foldName(s: string): string {
  return s.normalize("NFD").replace(new RegExp(MARKS, "g"), "").toLowerCase()
    .replace(new RegExp(JOIN, "g"), "").replace(new RegExp(PUNCT, "g"), " ").trim();
}

/** Consonant skeleton of a folded name, word by word; the JS twin of the SQL skeleton below. */
export function skeleton(folded: string): string {
  return folded.replace(/x/g, "ks").replace(/q/g, "k").replace(/z/g, "j").replace(/w/g, "v")
    .replace(/([^ ])[aeiouyhv]+/g, "$1").replace(/(.)\1+/g, "$1");
}

const foldSql = (col: Prisma.Sql) =>
  Prisma.sql`btrim(regexp_replace(regexp_replace(lower(regexp_replace(normalize(${col}, NFD), ${MARKS}, '', 'g')), ${JOIN}, '', 'g'), ${PUNCT}, ' ', 'g'))`;
const skeletonSql = (f: Prisma.Sql) =>
  Prisma.sql`regexp_replace(regexp_replace(translate(replace(${f}, 'x', 'ks'), 'qzw', 'kjv'), '([^ ])[aeiouyhv]+', '\\1', 'g'), '(.)\\1+', '\\1', 'g')`;

type Ranked = { id: string; matched: string; total: number };

/** Every name row of `names` (id, name, ord) matching `q`: best rank per id, one page, hidden ids left out. */
async function rank(names: Prisma.Sql, q: string, hidden: string[], limit: number, offset: number): Promise<Ranked[]> {
  const fq = foldName(q);
  const words = fq.split(" ").filter(Boolean).slice(0, MAX_WORDS);
  if (!words.length) return [];
  const skel = words.map(skeleton);
  const allWords = (col: "f" | "s", ws: string[]) =>
    Prisma.join(ws.map((w) => Prisma.sql`strpos(' ' || ${Prisma.raw(col)}, ${` ${w}`}) > 0`), " AND ");
  // A skeleton of under 3 letters matches too much to be worth a guess. Its regexes are the slow part, so they run only
  // for a name whose words start with the right letters: a skeleton keeps each word's first letter.
  const initials = Prisma.join(skel.map((w) => Prisma.sql`strpos(' ' || translate(f, 'xqzw', 'kkjv'), ${` ${w[0]}`}) > 0`), " AND ");
  const skelTier = skel.join("").length >= 3
    ? Prisma.sql`WHEN CASE WHEN ${initials} THEN ${allWords("s", skel)} ELSE false END THEN 4` : Prisma.empty;
  return prisma.$queryRaw<Ranked[]>`
    WITH n AS MATERIALIZED (SELECT id, name, ord, ${foldSql(Prisma.sql`name`)} AS f FROM (${names}) x WHERE NOT (id = ANY(${hidden}::text[]))),
    r AS (
      SELECT id, name, ord, length(f) AS len,
        CASE WHEN f = ${fq} THEN 0
             WHEN starts_with(f, ${fq}) THEN 1
             WHEN ${allWords("f", words)} THEN 2
             WHEN strpos(f, ${fq}) > 0 THEN 3
             ${skelTier}
        END AS rank
      FROM (SELECT id, name, ord, f, ${skeletonSql(Prisma.sql`f`)} AS s FROM n) y
    ),
    best AS (SELECT DISTINCT ON (id) id, name, ord, rank, len FROM r WHERE rank IS NOT NULL ORDER BY id, rank, len, name)
    SELECT id, name AS matched, (count(*) OVER ())::int AS total
    FROM best ORDER BY rank, ord, len, name, id
    LIMIT ${limit} OFFSET ${offset}`;
}

/** People by name or alias (any script). Aliases hide with their Person; a hidden field is null. */
export async function searchPeople(q: string, limit: number, offset: number): Promise<HitPage<PersonHit>> {
  const s = await loadSuppressions(["Person"]);
  const hits = await rank(
    Prisma.sql`SELECT id, name, 0 AS ord FROM "Person" UNION ALL SELECT "personId" AS id, name, 0 AS ord FROM "PersonAlias"`,
    q, [...s.hidden("Person"), ...(await gatedPeople())], limit, offset,
  );
  const rows = hits.length ? await prisma.person.findMany({
    where: { id: { in: hits.map((h) => h.id) } },
    select: { id: true, name: true, designation: true, state: true },
  }) : [];
  const byId = new Map(withSuppression(s, "Person", rows).map((p) => [p.id, p]));
  const results = hits.flatMap((h): PersonHit[] => {
    const p = byId.get(h.id);
    return p ? [{ id: p.id, slug: personSlug(p.id, p.name), name: p.name, matched: h.matched === p.name ? null : h.matched,
      designation: p.designation, state: p.state }] : [];
  });
  return { query: q, results, total: hits[0]?.total ?? 0, limit, offset };
}

/** Places by name, alias or P7 code; current Jurisdictions only (a closed one keeps its page, not a search hit). */
export async function lookupPlaces(q: string, limit: number, offset: number, now = new Date()): Promise<HitPage<PlaceHit>> {
  const s = await loadSuppressions(["Jurisdiction"]);
  // Bigger places first among equal ranks: a State before a constituency of the same name.
  const kind = Prisma.sql`array_position(ARRAY['INDIA','STATE','DISTRICT','PC','AC','LOCAL'], j.kind::text)`;
  const open = Prisma.sql`(j."validTo" IS NULL OR j."validTo" > ${now})`;
  const hits = await rank(
    Prisma.sql`SELECT j.id, j.name, ${kind} AS ord FROM "Jurisdiction" j WHERE ${open}
      UNION ALL SELECT j.id, j.code, ${kind} FROM "Jurisdiction" j WHERE ${open}
      UNION ALL SELECT j.id, a.name, ${kind} FROM "JurisdictionAlias" a JOIN "Jurisdiction" j ON j.id = a."jurisdictionId" WHERE a.name <> j.name AND ${open}`,
    q, s.hidden("Jurisdiction"), limit, offset,
  );
  const rows = hits.length ? await prisma.jurisdiction.findMany({
    where: { id: { in: hits.map((h) => h.id) } },
    select: { id: true, code: true, name: true, kind: true, parent: { select: { id: true, code: true, name: true } } },
  }) : [];
  const byId = new Map(withSuppression(s, "Jurisdiction", rows).map((j) => [j.id, j]));
  const results = hits.flatMap((h): PlaceHit[] => {
    const j = byId.get(h.id);
    if (!j) return [];
    const parent = j.parent && withSuppression(s, "Jurisdiction", j.parent);
    return [{ code: j.code, name: j.name, kind: j.kind, matched: h.matched === j.name || h.matched === j.code ? null : h.matched,
      parent: parent ? { code: parent.code, name: parent.name } : null }];
  });
  return { query: q, results, total: hits[0]?.total ?? 0, limit, offset };
}
