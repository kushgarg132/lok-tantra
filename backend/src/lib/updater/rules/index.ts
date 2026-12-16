import type { Proposal, Rule, RuleContext } from "../types";
import { personRules } from "./person";

const RULES: Record<string, Rule[]> = { person: personRules };

export const rulesFor = (entityType: string): Rule[] => RULES[entityType] ?? [];

/** Every failed-check code, in rule order; [] when the proposal passes. */
export function validate(proposal: Proposal, ctx: RuleContext): string[] {
  const a = proposal.after as unknown;
  if (!a || typeof a !== "object" || Array.isArray(a)) return ["after_invalid"];
  if (proposal.op === "delete") return ["op_not_allowed"]; // only undo deletes
  return rulesFor(proposal.entityType).map((r) => r(proposal, ctx)).filter((c): c is string => c !== null);
}
