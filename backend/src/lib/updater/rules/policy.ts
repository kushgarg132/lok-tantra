import { stableJson } from "../json";
import type { Proposal } from "../types";

// Per-field apply policy (Story 10.5, D20). Keys are `Entity.field` (P5); `Entity.*` covers every field of a row. A field that is
// not listed is "auto": it applies once its rules pass. "review": the first value of the field waits for a human (the proposal is
// held for the spot-check of its group, Story 8.10); a later change of a reviewed value is "auto" again (CV-FR-21).

export const POLICY: Record<string, "auto" | "review"> = {
  "AffidavitCase.*": "review",
  "Affidavit.caseCount": "review", // "0 cases" is a statement about a person as much as a case is
  "Affidavit.totalAssets": "review",
  "Affidavit.totalLiabilities": "review",
  "Affidavit.education": "auto",
  "Affidavit.filingUrl": "auto",
};

/** Policy key of one key of a proposal's `after`. */
export const fieldKey = (entityType: string, key: string) =>
  entityType === "affidavit" && key === "cases" ? "AffidavitCase.*" : `${entityType[0].toUpperCase()}${entityType.slice(1)}.${key}`;

/** The proposal's fields that wait for review. `current`: what is stored now (the applier's load()), null for a new row. */
export function reviewFields(p: Pick<Proposal, "entityType" | "op" | "after">, current: Record<string, unknown> | null): string[] {
  if (p.op !== "create" && p.op !== "update") return [];
  return Object.keys(p.after).filter((k) => {
    if (POLICY[fieldKey(p.entityType, k)] !== "review" || p.after[k] == null) return false;
    const was = current?.[k] ?? null;
    if (was === null || !Array.isArray(p.after[k])) return was === null;
    // A list of rows (the declared cases): a row that is not stored yet is a first import too.
    const known = new Set((Array.isArray(was) ? was : []).map((x) => stableJson(x)));
    return (p.after[k] as unknown[]).some((x) => !known.has(stableJson(x)));
  }).map((k) => fieldKey(p.entityType, k));
}
