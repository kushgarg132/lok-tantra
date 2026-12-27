import type { Proposal, Rule, RuleContext } from "../types";
import { activityRules, prepareActivityRules } from "./activity";
import { affidavitRules } from "./affidavit";
import { actRules } from "./act";
import { billRules, prepareBillRules } from "./bill";
import { candidateRecordRules, prepareCandidateRecordRules } from "./candidate-record";
import { constituencyRules } from "./constituency";
import { districtRules } from "./district";
import { personRules, preparePersonRules } from "./person";
import { portfolioRules, preparePortfolioRules } from "./portfolio";
import { prepareTenureRules, tenureRules } from "./tenure";
import { prepareVacancyRules, vacancyRules } from "./vacancy";
import { caseRules } from "./case";

const RULES: Record<string, Rule[]> = { person: personRules, tenure: tenureRules, vacancy: vacancyRules, activity: activityRules };
RULES.act = actRules; // Story 5.9
RULES.case = caseRules; // Story 5.11
/** Per entity type: loads what its rules need from the DB once per run (rules stay pure). Gets the run's valid proposals. */
const PREPARE: Record<string, (all: Proposal[], ctx: RuleContext) => Promise<unknown>> = { tenure: prepareTenureRules, vacancy: prepareVacancyRules, activity: prepareActivityRules };
RULES.bill = billRules; PREPARE.bill = prepareBillRules; // Story 5.8
RULES.portfolio = portfolioRules; PREPARE.portfolio = preparePortfolioRules; // Story 9.4
RULES.affidavit = affidavitRules; // Story 10.4
RULES.candidateRecord = candidateRecordRules; PREPARE.candidateRecord = prepareCandidateRecordRules; // Story 10.7
PREPARE.person = preparePersonRules; // Story 10.8
RULES.constituency = constituencyRules; // Story 10.8
RULES.district = districtRules; // Story 11.1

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
