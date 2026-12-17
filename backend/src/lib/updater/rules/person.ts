import { assetsSchema, casesSchema } from "@/lib/data/accountability";
import type { Rule } from "../types";

// Earliest plausible birth year for anyone who held office since 1947 (Nehru: 1889).
const MIN_BIRTH_YEAR = 1850;

const validYmd = (s: unknown) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().startsWith(s) && d.getUTCFullYear() >= MIN_BIRTH_YEAR;
};

export const personRules: Rule[] = [
  (p) => ("name" in p.after && !(typeof p.after.name === "string" && p.after.name.trim()) ? "name_empty" : null),
  (p, { now }) => {
    if (p.after.dateOfBirth == null) return null;
    return validYmd(p.after.dateOfBirth) && new Date(`${p.after.dateOfBirth}T00:00:00Z`) <= now ? null : "dob_invalid";
  },
  (p) => (p.after.assets != null && !assetsSchema.safeParse(p.after.assets).success ? "assets_invalid" : null),
  (p) => (p.after.criminalCases != null && !casesSchema.safeParse(p.after.criminalCases).success ? "cases_invalid" : null),
  (p) => ("lokSabhaTerms" in p.after && !termsValid(p.after.lokSabhaTerms) ? "terms_invalid" : null),
];

/** House numbers, ascending without repeats. Empty only when an undo restores it. */
function termsValid(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 99 && (i === 0 || n > v[i - 1]));
}
