import { prisma } from "@/lib/db";
import { trigramSimilarity } from "../match";
import type { Proposal, Rule } from "../types";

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
  (p) => ("lokSabhaTerms" in p.after && !termsValid(p.after.lokSabhaTerms) ? "terms_invalid" : null),
  // Story 10.8: a winner of an old Lok Sabha whose name is close to a member of that House who still waits in the queue.
  (p, ctx) => {
    const term = p.person?.lokSabhaTerm, waiting = ctx.extra?.person as WaitingMembers | undefined;
    return p.op === "create" && term && waiting?.some((w) => w.terms.includes(term) && trigramSimilarity(w.name, p.person!.name) >= 0.4) ? "former_member_waiting" : null;
  },
];

type WaitingMembers = { value: string; name: string; terms: number[] }[];
/** The former members `sansad-ls-history` (Story 8.12) proposed and nobody has decided on yet. */
export async function waitingMembers(): Promise<WaitingMembers> {
  const rows = await prisma.changeProposal.findMany({ where: { source: "sansad-ls-history", entityType: "person", op: "create", status: "NEEDS_REVIEW" }, select: { after: true, person: true } });
  return rows.map((r) => {
    const a = r.after as { name: string; lokSabhaTerms?: number[] };
    return { value: (r.person as { value: string }).value, name: a.name, terms: a.lokSabhaTerms ?? [] };
  });
}
export const preparePersonRules = async (all: Proposal[]) => (all.some((p) => p.person?.lokSabhaTerm) ? waitingMembers() : []);

/** House numbers, ascending without repeats. Empty only when an undo restores it. */
function termsValid(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 99 && (i === 0 || n > v[i - 1]));
}
