import { z } from "zod";
import { prisma } from "@/lib/db";
import { personSlug } from "@/lib/data/person";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { CriminalCases, DeclaredAssets } from "@/types/power-explorer";

// Stored shapes of Person.assets / Person.criminalCases (Story 2.4), written by the MyNeta feed (Story 5.6).
const affidavit = {
  affidavitYear: z.number().int().min(1950).refine((y) => y <= new Date().getFullYear(), "affidavit year in the future"),
  sourceUrl: z.string().url().refine((u) => /^https?:\/\//i.test(u), "not an http(s) URL").nullable(),
  // Round-trip rejects impossible dates such as 2026-13-45.
  fetchedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !isNaN(d.getTime()) && d.toISOString().startsWith(s); }, "invalid date"),
};

export const assetsSchema = z.object({ total: z.number().int().nonnegative(), ...affidavit });

export const casesSchema = z.object({
  count: z.number().int().nonnegative(),
  cases: z.array(z.object({ summary: z.string().trim().min(1).max(300) })),
  ...affidavit,
}).refine((c) => c.cases.length <= c.count, "more case summaries than declared cases");

function parse<T>(schema: z.ZodType<T>, raw: unknown, personId: string, field: string): T | null {
  if (raw == null) return null;
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  console.error("[profiles] invalid accountability data", personId, field, r.error.issues[0]?.message ?? "invalid");
  return null;
}

/** Valid declared assets, else null ("not available"); an invalid value is logged, never shown. */
export const parseAssets = (raw: unknown, personId: string): DeclaredAssets | null => parse(assetsSchema, raw, personId, "assets");

/** Valid declared criminal cases, else null; a count of 0 is data, not missing. */
export const parseCases = (raw: unknown, personId: string): CriminalCases | null => parse(casesSchema, raw, personId, "criminalCases");

/** A Person's declared cases as year, count and link (Story 12.6); `cases` is null without a linked affidavit. Null: unknown or hidden. */
export async function getDeclaredCases(id: string) {
  const s = await loadSuppressions(["Person"]);
  const p = withSuppression(s, "Person", await prisma.person.findUnique({ where: { id }, select: { id: true, name: true, criminalCases: true } }));
  if (!p || p.name == null) return null;
  const c = parseCases(p.criminalCases, p.id);
  return { person: { name: p.name, slug: personSlug(p.id, p.name) }, cases: c?.sourceUrl ? { count: c.count, year: c.affidavitYear, sourceUrl: c.sourceUrl } : null };
}
