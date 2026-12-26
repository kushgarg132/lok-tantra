import { getDeclaredCases } from "@/lib/data/accountability";
import type { AskResult } from "@/types/answer-card";
import { matchPeople, personChoices } from "./people";

// "Is X corrupt?" (Story 12.6, CV-FR-14): what X declared in an affidavit, or that we hold none. Never yes or no.
// Not a stored card: there is no link to share and nothing to go stale.

/** Null when no visible Person has the name: the caller declines. `pick` is the id of a choice already offered. */
export async function declaredCases(question: string, name: string, pick?: string): Promise<AskResult | null> {
  const { one, matches } = await matchPeople(name, pick);
  if (!one) return matches.length ? { status: "choices", question, options: await personChoices(matches, () => question) } : null;
  const found = await getDeclaredCases(one.id);
  return found && { status: "declared_cases", question, ...found };
}
