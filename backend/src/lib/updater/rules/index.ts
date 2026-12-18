import type { Proposal, Rule, RuleContext } from "../types";
import { activityRules, prepareActivityRules } from "./activity";
import { billRules, prepareBillRules } from "./bill";
import { personRules, preparePersonRules } from "./person";
import { prepareTenureRules, tenureRules } from "./tenure";
import { prepareVacancyRules, vacancyRules } from "./vacancy";

const RULES: Record<string, Rule[]> = { person: personRules, tenure: tenureRules, vacancy: vacancyRules, activity: activityRules };
/** Per entity type: loads what its rules need from the DB once per run (rules stay pure). Gets the run's valid proposals. */
const PREPARE: Record<string, (all: Proposal[], ctx: RuleContext) => Promise<unknown>> = { person: preparePersonRules, tenure: prepareTenureRules, vacancy: prepareVacancyRules, activity: prepareActivityRules };
RULES.bill = billRules; PREPARE.bill = prepareBillRules; // Story 5.8

export const rulesFor = (entityType: string): Rule[] => RULES[entityType] ?? [];

export async function prepareRules(proposals: Proposal[], ctx: RuleContext): Promise<Record<string, unknown>> {
  const extra: Record<string, unknown> = {};
  for (const t of Array.from(new Set(proposals.map((p) => p.entityType)))) if (PREPARE[t]) extra[t] = await PREPARE[t](proposals, ctx);
  return extra;
}

/** Every failed-check code, in rule order; [] when the proposal passes. */
export function validate(proposal: Proposal, ctx: RuleContext): string[] {
  const a = proposal.after as unknown;
  if (!a || typeof a !== "object" || Array.isArray(a)) return ["after_invalid"];
  if (proposal.op === "delete") return ["op_not_allowed"]; // only undo deletes
  return rulesFor(proposal.entityType).map((r) => r(proposal, ctx)).filter((c): c is string => c !== null);
}
