import type { Proposal, Rule } from "../types";
import { day } from "./tenure";

// Act rules (Story 5.9). A create's `after`: { title, year, enactedOn, billId, billTitle, summary? }. A summary-only update
// ({ label, summary? }) has no rule of its own: its AI request already sends it to review.

const create = (p: Proposal) => p.op === "create";
const yearOf = (v: unknown) => (v == null || v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : null);

export const actRules: Rule[] = [
  (p) => (create(p) && !(typeof p.after.title === "string" && p.after.title.trim()) ? "no_title" : null),
  (p) => (create(p) && !day(p.after.enactedOn) ? "no_enacted" : null),
  (p) => (create(p) && yearOf(p.after.year) === null ? "no_year" : null),
  (p) => { const d = day(p.after.enactedOn), y = yearOf(p.after.year); return create(p) && d && y !== null && y !== d.getUTCFullYear() ? "year_mismatch" : null; },
  // No Long Title on the item page: no AI summary is asked for, and a human checks the Act.
  (p) => (create(p) && !p.ai?.length ? "no_long_title" : null),
];
