import type { MatchCandidate, PersonHint } from "./types";

// Person matching, no AI (Decision 8): ExternalId → exact normalized name + one agreeing field → review with candidates.

const HONORIFICS = new Set(["shri", "sri", "smt", "shrimati", "sushri", "kumari", "km", "dr", "prof", "adv", "mr", "mrs", "ms", "late"]);
// Latin combining accents only (U+0300–U+036F): Indic vowel signs are marks too and must stay.
const LATIN_ACCENTS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");

// Anything but a letter, mark or digit of any script, or a space ("u" flag via RegExp: tsc targets ES5).
const NOT_NAME_CHAR = new RegExp("[^\\p{L}\\p{M}\\p{N}\\s]", "gu");

/** Remembers results per name: an import compares thousands of new names with every stored one (Story 8.12). */
function memo<T>(f: (s: string) => T): (s: string) => T {
  const seen = new Map<string, T>();
  return (s) => {
    let v = seen.get(s);
    if (v === undefined) {
      if (seen.size >= 100_000) seen.clear();
      seen.set(s, (v = f(s)));
    }
    return v;
  };
}

/** Lowercase, no Latin accents, punctuation and honorifics; letters of every script are kept. */
export const normalizeName = memo((name) =>
  name.normalize("NFKD").replace(LATIN_ACCENTS, "").toLowerCase()
    .replace(NOT_NAME_CHAR, " ").split(/\s+/).filter((w) => w && !HONORIFICS.has(w)).join(" "));

const grams = memo((name) => {
  const out = new Set<string>();
  for (const w of normalizeName(name).split(" ").filter(Boolean)) {
    const p = `  ${w} `; // pg_trgm padding: two spaces before, one after each word
    for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  }
  return out;
});

/** pg_trgm-style similarity of two names: |A∩B| / |A∪B| over padded 3-grams of the normalized names. */
export function trigramSimilarity(a: string, b: string): number {
  const A = grams(a), B = grams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let common = 0;
  A.forEach((g) => { if (B.has(g)) common++; });
  return common / (A.size + B.size - common);
}

export interface PersonRow { id: string; name: string; dateOfBirth: Date | null; stateCode: string | null; constituency: string | null; lokSabhaTerms?: number[] }

/** Similarity of a hint's name to a stored person, 0 to 1. A run passes the scores of Postgres (similar.ts); the default is their JS twin. */
export type Score = (name: string, p: PersonRow) => number;
const jsScore: Score = (name, p) => trigramSimilarity(name, p.name);
const round = (n: number) => Math.round(n * 1000) / 1000;

export type MatchResult =
  | { personId: string; saveExternalId: boolean }
  | { failed: "unmatched"; candidates: MatchCandidate[] };

/** Map key for an external id; JSON so a ':' inside system or value cannot collide. */
export const extKey = (system: string, value: string) => JSON.stringify([system, value]);

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const norm = (s?: string | null) => (s ? normalizeName(s) : "");

/** Compares the optional fields: agree = both set and equal, conflict = both set and different. */
function compare(hint: PersonHint, p: PersonRow) {
  const pairs: [string, string][] = [
    [hint.dateOfBirth ?? "", p.dateOfBirth ? ymd(p.dateOfBirth) : ""],
    [norm(hint.stateCode), norm(p.stateCode)],
    [norm(hint.constituency), norm(p.constituency)],
  ];
  const both = pairs.filter(([a, b]) => a && b);
  return { agree: both.some(([a, b]) => a === b), conflict: both.some(([a, b]) => a !== b) };
}

/** "J.P. Nadda" and "Jagat Prakash Nadda": same last word, one side has only initials and they agree. The number of initials, else 0. */
export function sharedInitials(a: string, b: string): number {
  const [x, y] = [a, b].map((n) => normalizeName(n).split(" "));
  if (x.length < 2 || y.length < 2 || x[x.length - 1] !== y[y.length - 1]) return 0;
  const [fx, fy] = [x.slice(0, -1), y.slice(0, -1)];
  const short = (w: string[]) => w.every((s) => s.length === 1), letters = (w: string[]) => w.map((s) => s[0]).join("");
  return (short(fx) || short(fy)) && letters(fx) === letters(fy) ? fx.length : 0;
}

/** The people a reviewer may pick instead of a new person. */
export const toCandidates = (hint: PersonHint, people: PersonRow[], score = jsScore): MatchCandidate[] =>
  people.slice(0, 3).map((p) => ({ personId: p.id, name: p.name, score: round(score(hint.name, p) || jsScore(hint.name, p)) }));

/**
 * People who may be the same person as a new hint under another spelling (Story 8.11): same birth date, seat or State plus
 * a similar enough name, less similar for the same seat ("Lalan Singh" is Rajiv Ranjan Singh). Not those in `taken`: they already have another id in the hint's system.
 */
export function lookalikes(hint: PersonHint, people: PersonRow[], taken: ReadonlySet<string>, similarity = jsScore): PersonRow[] {
  const name = normalizeName(hint.name), state = norm(hint.stateCode), seat = norm(hint.constituency);
  if (!name) return [];
  return people.filter((p) => {
    if (normalizeName(p.name) === name) return true;
    if (taken.has(p.id)) return false;
    const dob = p.dateOfBirth ? ymd(p.dateOfBirth) : "";
    const score = similarity(hint.name, p), sameState = !!state && norm(p.stateCode) === state;
    const sameSeat = sameState && !!seat && norm(p.constituency) === seat;
    if (score > 0.999) return true; // the same words in another order, or the name of an alias
    // Sources disagree on birth dates: a similar name in the same seat still needs a human.
    if (hint.dateOfBirth && dob) return hint.dateOfBirth === dob ? score >= 0.3 : sameSeat && score >= 0.5;
    // Two initials are enough in any State: a Rajya Sabha member often sits for another State than before.
    const initials = sharedInitials(hint.name, p.name);
    if (hint.lokSabhaTerm && p.lokSabhaTerms?.includes(hint.lokSabhaTerm) && (initials > 0 || score >= 0.4)) return true; // both sat in that House (Story 10.8)
    return initials > 1 || (sameState && (initials > 0 || score >= (sameSeat ? 0.25 : 0.5)));
  });
}

/**
 * Whether a name match is safe without a human for a roster of members (Story 8.13): the same birth date or Constituency.
 * Name and State alone are not: both Houses since 1952 have namesakes from one State.
 */
export const corroborated = (hint: PersonHint, p?: PersonRow): boolean => !!p && (
  (!!hint.dateOfBirth && !!p.dateOfBirth && hint.dateOfBirth === ymd(p.dateOfBirth)) || (!!norm(hint.constituency) && norm(hint.constituency) === norm(p.constituency)));

/** The source id a tenure's `after` names its person by: `personRef`, or a Wikidata `personQid`. */
export function personRefOf(after: Record<string, unknown>): { system: string; value: string } | null {
  if (typeof after.personQid === "string") return { system: "wikidata", value: after.personQid };
  const r = after.personRef as { system?: unknown; value?: unknown } | null | undefined;
  return typeof r?.system === "string" && typeof r.value === "string" ? { system: r.system, value: r.value } : null;
}

/** `externalIds` maps extKey(system, value) → personId for the hints of this run. */
export function matchPerson(hint: PersonHint, people: PersonRow[], externalIds: Map<string, string>, score = jsScore): MatchResult {
  const byId = externalIds.get(extKey(hint.system, hint.value));
  if (byId) return { personId: byId, saveExternalId: false };

  // A person with another id in the same system is another person to that Source, whatever the name.
  const system = extKey(hint.system, "").slice(0, -2);
  const hasOtherId = (id: string) => Array.from(externalIds).some(([k, v]) => v === id && k.startsWith(system));
  const name = normalizeName(hint.name);
  const hits = name ? people.filter((p) => {
    if (normalizeName(p.name) !== name) return false;
    const c = compare(hint, p);
    return c.agree && !c.conflict && !hasOtherId(p.id);
  }) : [];
  if (hits.length === 1) return { personId: hits[0].id, saveExternalId: true };

  const candidates = people
    .map((p) => ({ personId: p.id, name: p.name, score: round(score(hint.name, p) || jsScore(hint.name, p)) }))
    .sort((x, y) => y.score - x.score || x.name.localeCompare(y.name))
    .slice(0, 3);
  return { failed: "unmatched", candidates };
}
