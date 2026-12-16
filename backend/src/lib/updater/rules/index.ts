import type { Proposal, Rule, RuleContext } from "../types";
import { personRules } from "./person";

const RULES: Record<string, Rule[]> = { person: personRules };

export const rulesFor = (entityType: string): Rule[] => RULES[entityType] ?? [];

/** Every failed-check code, in rule order; [] when the proposal passes. */
export function validate(proposal: Proposal, ctx: RuleContext): string[] {
  return rulesFor(proposal.entityType).map((r) => r(proposal, ctx)).filter((c): c is string => c !== null);
}
