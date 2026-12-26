import { getDeclaredCases } from "@/lib/data/accountability";
import { foldName, searchPeople } from "@/lib/data/name-search";
import type { AskResult } from "@/types/answer-card";

// "Is X corrupt?" (Story 12.6, CV-FR-14): what X declared in an affidavit, or that we hold none. Never yes or no.
// Not a stored card: there is no link to share and nothing to go stale.

const MAX = 10;

/** Null when no visible Person has the name: the caller declines. `pick` is the id of a choice already offered. */
export async function declaredCases(question: string, name: string, pick?: string): Promise<AskResult | null> {
  const asked = foldName(name).split(" ");
  // The search also guesses at spelling. Next to an accusation a guess would name someone nobody asked about, so every
  // word asked must be a word of the name.
  const results = (await searchPeople(name, 50, 0)).results
    .filter((p) => [p.name, p.matched ?? ""].some((n) => { const has = foldName(n).split(" "); return asked.every((w) => has.includes(w)); }))
    .slice(0, MAX);
  if (!results.length) return null;
  const exact = results.filter((p) => foldName(p.matched ?? p.name) === foldName(name));
  // Only a full name that one Person has is taken as meant; anything looser is confirmed first.
  const one = results.find((p) => p.id === pick) ?? (exact.length === 1 ? exact[0] : null);
  if (!one) {
    return { status: "choices", question, options: results.map((p) => ({ label: p.name, detail: [p.designation, p.state].filter(Boolean).join(", "), question, pick: p.id })) };
  }
  const found = await getDeclaredCases(one.id);
  return found && { status: "declared_cases", question, ...found };
}
