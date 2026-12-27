import type { Rule } from "../types";

/**
 * A District made, closed, reopened or moved to another State after its State's first list (Story 11.1). LGD's file has no dates,
 * so the proposal carries the day of the import: a human sets the day of the State's order before approving.
 */
export const districtRules: Rule[] = [
  (p) => (p.op === "close" || p.after.validFrom || "validTo" in p.after || (p.op === "update" && "state" in p.after) ? "district_change" : null),
];
