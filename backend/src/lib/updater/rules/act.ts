import type { Rule } from "../types";
import { day } from "./tenure";

// Act rules (Story 5.9). Proposal `after`: { title, year, enactedOn, billId, summary? } for a create.

export const actRules: Rule[] = [
  (p) => (typeof p.after.title === "string" && p.after.title.trim() ? null : "no_title"),
  (p) => (p.op === "create" && !day(p.after.enactedOn) ? "no_enacted" : null),
  (p) => { const d = day(p.after.enactedOn); return d && p.after.year !== d.getUTCFullYear() ? "year_mismatch" : null; },
];
