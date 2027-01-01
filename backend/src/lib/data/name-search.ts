import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { gatedPeople } from "@/lib/data/district-gate";
import { personSlug } from "@/lib/data/person";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { HitPage, PersonHit, PlaceHit } from "@/types/people-search";

// Story 12.1 (D15): Person and place search in Postgres, no Elasticsearch. Names and aliases are folded the same way
// here and in SQL: Latin accents and the Devanagari nukta dropped, lowercase, punctuation as spaces. Ranks: 0 exact, 1 prefix, 2 every word starts a word (any order),
// 3 substring, 4 every word's consonant skeleton starts a skeleton word (spelling variants: Narender/Narendra,
// Chowdhury/Chaudhary, Laxmi/Lakshmi). Ties go to the shorter name, then the name.
// Person and PersonAlias store their folded name and skeleton (generated columns "nameFold", "nameSkeleton", not in
// schema.prisma): folding 50,000 names in the query took 400 ms, scanning the stored ones takes 20.
// shortcut: still a scan; past ~10^6 names use GIN trigram indexes on the two columns.

const MARKS = `[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}${String.fromCharCode(0x93c)}]`;
// Dots and apostrophes join ("J.P." is "jp", "O'Brien" is "obrien"); other punctuation separates words.
const JOIN = "[.'’‘`]+";
const PUNCT = "[\\s,;:\"()\\[\\]/\\\\_%&–-]+";
const MAX_WORDS = 8;

/** The JS twin of name_fold() (migration 20270101230000_name_search_columns). */
export function foldName(s: string): string {
  return s.normalize("NFD").replace(new RegExp(MARKS, "g"), "").toLowerCase()
    .replace(new RegExp(JOIN, "g"), "").replace(new RegExp(PUNCT, "g"), " ").trim();
}

/** Consonant skeleton of a folded name, word by word; the JS twin of name_skeleton(). */
export function skeleton(folded: string): string {
  return folded.replace(/x/g, "ks").replace(/q/g, "k").replace(/z/g, "j").replace(/w/g, "v")
    .replace(/([^ ])[aeiouyhv]+/g, "$1").replace(/(.)\1+/g, "$1");
}

type Ranked = { id: string; matched: string; total: number };

/** Every name row of `names` (id, name, ord, f = folded name, s = its skeleton) matching `q`: best rank per id, one page, hidden ids left out. */
async function rank(names: Prisma.Sql, q: string, hidden: string[], limit: number, offset: number): Promise<Ranked[]> {
  const fq = foldName(q);
  const words = fq.split(" ").filter(Boolean).slice(0, MAX_WORDS);
  if (!words.length) return [];
  const skel = words.map(skeleton);
  const allWords = (col: "f" | "s", ws: string[]) =>
    Prisma.join(ws.map((w) => Prisma.sql`strpos(' ' || ${Prisma.raw(col)}, ${` ${w}`}) > 0`), " AND ");
  // A skeleton of under 3 letters matches too much to be worth a guess.
  const skelTier = skel.join("").length >= 3 ? Prisma.sql`WHEN ${allWords("s", skel)} THEN 4` : Prisma.empty;
  return prisma.$queryRaw<Ranked[]>`
    WITH r AS (
      SELECT id, name, ord, length(f) AS len,
        CASE WHEN f = ${fq} THEN 0
             WHEN starts_with(f, ${fq}) THEN 1
             WHEN ${allWords("f", words)} THEN 2
             WHEN strpos(f, ${fq}) > 0 THEN 3
             ${skelTier}
        END AS rank
      FROM (${names}) n WHERE NOT (id = ANY(${hidden}::text[]))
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
    Prisma.sql`SELECT id, name, 0 AS ord, "nameFold" AS f, "nameSkeleton" AS s FROM "Person"
      UNION ALL SELECT "personId", name, 0, "nameFold", "nameSkeleton" FROM "PersonAlias"`,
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
  // OFFSET 0 keeps the fold from being computed again for every use of f.
  const hits = await rank(
    Prisma.sql`SELECT id, name, ord, f, name_skeleton(f) AS s FROM (SELECT id, name, ord, name_fold(name) AS f FROM (SELECT j.id, j.name, ${kind} AS ord FROM "Jurisdiction" j WHERE ${open}
      UNION ALL SELECT j.id, j.code, ${kind} FROM "Jurisdiction" j WHERE ${open}
      UNION ALL SELECT j.id, a.name, ${kind} FROM "JurisdictionAlias" a JOIN "Jurisdiction" j ON j.id = a."jurisdictionId" WHERE a.name <> j.name AND ${open}) x OFFSET 0) y`,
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
