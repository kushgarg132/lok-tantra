import { z } from "zod";
import type { Rule } from "../types";

// Affidavit rules (Story 10.4; the checks of Story 5.6). The entity is a CandidateRecord: one affidavit per election, so an
// older one can never replace a newer one.

export const totalAssetsSchema = z.number().int().nonnegative().safe();
/** A case as filed can run to a paragraph. */
export const CASE_TEXT_MAX = 1000;
export const educationSchema = z.string().trim().min(1).max(300);
export const casesSchema = z.object({
  caseCount: z.number().int().nonnegative(),
  cases: z.array(z.object({ text: z.string().trim().min(1).max(CASE_TEXT_MAX), sections: z.string().trim().min(1).max(300).optional(), status: z.string().trim().min(1).max(300).optional() }).strict()),
}).refine((c) => c.cases.length <= c.caseCount, "more cases listed than declared");
export const filingUrlSchema = z.string().url().refine((u) => /^https?:\/\//i.test(u), "not an http(s) URL");

export const affidavitRules: Rule[] = [
  (p) => ("totalAssets" in p.after && !totalAssetsSchema.safeParse(p.after.totalAssets).success ? "assets_invalid" : null),
  (p) => (p.after.totalLiabilities != null && !totalAssetsSchema.safeParse(p.after.totalLiabilities).success ? "liabilities_invalid" : null),
  (p) => (p.after.education != null && !educationSchema.safeParse(p.after.education).success ? "education_invalid" : null),
  (p) => (("caseCount" in p.after || "cases" in p.after) && !casesSchema.safeParse(p.after).success ? "cases_invalid" : null),
  // A case list that does not add up to the declared count (a row the parser missed or read twice).
  (p) => (typeof p.after.caseCount === "number" && Array.isArray(p.after.cases) && p.after.cases.length !== p.after.caseCount ? "cases_mismatch" : null),
  (p) => ("filingUrl" in p.after && !filingUrlSchema.safeParse(p.after.filingUrl).success ? "filing_url_invalid" : null),
];
