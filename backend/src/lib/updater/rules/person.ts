import { prisma } from "@/lib/db";
import { assetsSchema, casesSchema } from "@/lib/data/accountability";
import type { Proposal, Rule, RuleContext } from "../types";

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
  // Story 5.6: a case list that does not add up to the declared count (a row the parser missed or read twice).
  (p) => { const c = p.after.criminalCases as { count?: unknown; cases?: unknown } | null | undefined;
    return c && typeof c.count === "number" && Array.isArray(c.cases) && c.cases.length !== c.count ? "cases_mismatch" : null; },
  (p) => ("lokSabhaTerms" in p.after && !termsValid(p.after.lokSabhaTerms) ? "terms_invalid" : null),
  // Story 5.6: an older affidavit never replaces a newer one (a stale page, or the wrong election's list).
  (p, ctx) => {
    const before = p.entityId ? (ctx.extra?.person as StoredYears | undefined)?.get(p.entityId) : undefined;
    if (!before) return null;
    return ACCOUNTABILITY.some((k) => before[k] !== undefined && yearOf(p.after[k]) !== undefined && yearOf(p.after[k])! < before[k]!) ? "affidavit_older" : null;
  },
];

const ACCOUNTABILITY = ["assets", "criminalCases"] as const;
type StoredYears = Map<string, Partial<Record<(typeof ACCOUNTABILITY)[number], number>>>;
const yearOf = (v: unknown) => { const y = (v as { affidavitYear?: unknown } | null)?.affidavitYear; return typeof y === "number" ? y : undefined; };

/** Affidavit years stored on the people that proposals with assets or cases name by id. */
export async function preparePersonRules(all: Proposal[], _ctx?: RuleContext): Promise<StoredYears> {
  const ids = all.filter((p) => p.entityType === "person" && p.entityId && ACCOUNTABILITY.some((k) => p.after?.[k] != null)).map((p) => p.entityId!);
  const out: StoredYears = new Map();
  if (!ids.length) return out;
  for (const r of await prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, assets: true, criminalCases: true } })) {
    out.set(r.id, Object.fromEntries(ACCOUNTABILITY.flatMap((k) => (yearOf(r[k]) !== undefined ? [[k, yearOf(r[k])]] : []))));
  }
  return out;
}

/** House numbers, ascending without repeats. Empty only when an undo restores it. */
function termsValid(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 99 && (i === 0 || n > v[i - 1]));
}
