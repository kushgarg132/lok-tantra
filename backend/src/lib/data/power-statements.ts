import { z } from "zod";
import type { PowerStatement } from "@/types/power-explorer";

/** A stored power statement (Story 2.3): Article chips for constitutional powers, a source for the rest. */
export const statementSchema = z.object({
  text: z.string().trim().min(1),
  articles: z.array(z.string().regex(/^\d{1,3}[A-Z]{0,2}$/)),
  basis: z.enum(["constitution", "statute", "convention"]),
  source: z.string().trim().min(1).nullable(),
}).refine((s) => (s.basis === "constitution") === (s.articles.length > 0), "articles only and always for a constitutional power")
  .refine((s) => s.basis === "constitution" || s.source !== null, "a non-constitutional power needs a source");

/** The valid statements of a `powerStatements` column; invalid entries are dropped and logged once per Office. */
export function parseStatements(raw: unknown, officeId: string): PowerStatement[] {
  if (!Array.isArray(raw)) return [];
  const ok: PowerStatement[] = [];
  for (const item of raw) {
    const r = statementSchema.safeParse(item);
    if (r.success) ok.push(r.data);
  }
  if (ok.length !== raw.length) console.error("[profiles] invalid power statement dropped", officeId);
  return ok;
}
