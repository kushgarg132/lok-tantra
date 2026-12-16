import type { MatchCandidate, PersonHint } from "./types";

// Person matching, no AI (Decision 8): ExternalId → exact normalized name + one agreeing field → review with candidates.

const HONORIFICS = new Set(["shri", "sri", "smt", "shrimati", "kumari", "km", "dr", "prof", "adv", "mr", "mrs", "ms", "late"]);

export function normalizeName(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !HONORIFICS.has(w)).join(" ");
}

const grams = (s: string) => {
  const out = new Set<string>();
  for (const w of s.split(" ").filter(Boolean)) {
    const p = `  ${w} `; // pg_trgm padding: two spaces before, one after each word
    for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  }
  return out;
};

/** pg_trgm-style similarity of two names: |A∩B| / |A∪B| over padded 3-grams of the normalized names. */
export function trigramSimilarity(a: string, b: string): number {
  const A = grams(normalizeName(a)), B = grams(normalizeName(b));
  if (A.size === 0 || B.size === 0) return 0;
  let common = 0;
  A.forEach((g) => { if (B.has(g)) common++; });
  return common / (A.size + B.size - common);
}

export interface PersonRow { id: string; name: string; dateOfBirth: Date | null; stateCode: string | null; constituency: string | null }

export type MatchResult =
  | { personId: string; saveExternalId: boolean }
  | { failed: "unmatched"; candidates: MatchCandidate[] };

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const eqi = (a?: string | null, b?: string | null) => !!a && !!b && normalizeName(a) === normalizeName(b);

/** `externalIds` maps "<system>:<value>" → personId for the hints of this run. */
export function matchPerson(hint: PersonHint, people: PersonRow[], externalIds: Map<string, string>): MatchResult {
  const byId = externalIds.get(`${hint.system}:${hint.value}`);
  if (byId) return { personId: byId, saveExternalId: false };

  const name = normalizeName(hint.name);
  const hits = people.filter((p) => normalizeName(p.name) === name && (
    (!!hint.dateOfBirth && !!p.dateOfBirth && ymd(p.dateOfBirth) === hint.dateOfBirth)
    || eqi(hint.stateCode, p.stateCode) || eqi(hint.constituency, p.constituency)
  ));
  if (hits.length === 1) return { personId: hits[0].id, saveExternalId: true };

  const candidates = people
    .map((p) => ({ personId: p.id, name: p.name, score: Math.round(trigramSimilarity(hint.name, p.name) * 1000) / 1000 }))
    .sort((x, y) => y.score - x.score || x.name.localeCompare(y.name))
    .slice(0, 3);
  return { failed: "unmatched", candidates };
}
