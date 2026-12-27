import { extKey, personRefOf } from "../match";
import type { Proposal, Rule, RuleContext } from "../types";
import { resolvableRefs } from "./tenure";

// CandidateRecord rules (Story 10.7), the same for every results Source.

const STATUSES = ["contested", "withdrawn", "rejected", "nota"], RESULTS = ["won", "lost"];

/** Failed-check code of the values present in `r`, or null. Votes of 0 are data; null is not known. */
export function rowProblem(r: Record<string, unknown>): "votes_invalid" | "share_invalid" | "candidate_invalid" | null {
  if (r.votes != null && !(Number.isInteger(r.votes) && (r.votes as number) >= 0 && (r.votes as number) <= 2_147_483_647)) return "votes_invalid";
  if (r.voteShare != null && !(typeof r.voteShare === "number" && r.voteShare >= 0 && r.voteShare <= 100)) return "share_invalid";
  if ((r.status !== undefined && !STATUSES.includes(r.status as string)) || (r.result != null && !RESULTS.includes(r.result as string))) return "candidate_invalid";
  if (r.status === undefined) return null; // an update that leaves the status as it is: the applier checks the whole row
  const nota = r.status === "nota", person = r.personId != null || r.personRef != null;
  // NOTA is a result row, never a Person; a nomination that was withdrawn or rejected got no votes.
  if (("personId" in r || "electionId" in r) && nota === person) return "candidate_invalid";
  return (r.status !== "contested" && r.result != null) || ((r.status === "withdrawn" || r.status === "rejected") && r.votes != null) ? "candidate_invalid" : null;
}

export const candidateRecordRules: Rule[] = [
  (p) => rowProblem(p.after),
  (p, ctx) => {
    const ref = personRefOf(p.after), known = ctx.extra?.candidateRecord as Set<string> | undefined;
    return known && p.op === "create" && !p.after.personId && ref && !known.has(extKey(ref.system, ref.value)) ? "person_pending" : null;
  },
];

export const prepareCandidateRecordRules = (all: Proposal[], ctx: RuleContext) =>
  resolvableRefs(all.filter((p) => p.entityType === "candidateRecord"), all, ctx);
