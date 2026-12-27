import type { Rule } from "../types";

// A constituency of a State that was divided or renamed (Madras, Bombay) has no State of today in the report: a person picks it.
export const constituencyRules: Rule[] = [(p) => (p.op === "create" && p.after.formerState ? "former_state" : null)];
