import { foldName, searchPeople } from "@/lib/data/name-search";
import { getPersonView } from "@/lib/data/person";
import type { PersonHit } from "@/types/people-search";
import type { AskChoice } from "@/types/answer-card";

/** Choices shown at most. */
const MAX = 10;

/**
 * Persons a name may mean. The search also guesses at spelling; here every word asked must be a word of the name (or of
 * an alias), so nobody is named whom the question did not name. `one` only for a full name one Person has, or for a
 * `pick` among the matches: a partial name is confirmed first.
 */
export async function matchPeople(name: string, pick?: string): Promise<{ one: PersonHit | null; matches: PersonHit[] }> {
  const asked = foldName(name).split(" ").filter(Boolean);
  if (!asked.length) return { one: null, matches: [] };
  const matches = (await searchPeople(name, 50, 0)).results
    .filter((p) => [p.name, p.matched ?? ""].some((n) => { const has = foldName(n).split(" "); return asked.every((w) => has.includes(w)); }));
  const full = matches.filter((p) => foldName(p.matched ?? p.name) === asked.join(" "));
  return { one: matches.find((p) => p.id === pick) ?? (full.length === 1 ? full[0] : null), matches: matches.slice(0, MAX) };
}

/** Namesakes are told apart by what they do; a Person without a designation by their latest Office. */
export const personChoices = (people: PersonHit[], question: (p: PersonHit) => string): Promise<AskChoice[]> =>
  Promise.all(people.map(async (p) => ({ label: p.name, question: question(p), pick: p.id,
    detail: [p.designation, p.state].filter(Boolean).join(", ") || (await getPersonView(p.id))?.tenures[0]?.title })));
