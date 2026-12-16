import { z } from "zod";
import type { PowerStatement } from "@/types/power-explorer";

/** A stored power statement (Story 2.3): Article chips for constitutional powers, a source for the rest. */
export const statementSchema = z.object({
  text: z.string().trim().min(1),
  articles: z.array(z.string().regex(/^\d{1,3}[A-Z]{0,2}$/)).refine((a) => new Set(a).size === a.length, "an Article cited twice"),
  basis: z.enum(["constitution", "statute", "convention"]),
  source: z.string().trim().min(1).nullable(),
}).refine((s) => (s.basis === "constitution") === (s.articles.length > 0), "articles only and always for a constitutional power")
  .refine((s) => s.basis === "constitution" || s.source !== null, "a non-constitutional power needs a source");

/** The valid statements of a `powerStatements` column; invalid entries are dropped and logged once per Office. */
export function parseStatements(raw: unknown, officeId: string): PowerStatement[] {
  if (!Array.isArray(raw)) {
    if (raw != null) console.error("[profiles] powerStatements is not an array", officeId, typeof raw);
    return [];
  }
  const ok: PowerStatement[] = [];
  const bad: { index: number; issue: string }[] = [];
  raw.forEach((item, index) => {
    const r = statementSchema.safeParse(item);
    if (r.success) ok.push(r.data);
    else bad.push({ index, issue: r.error.issues[0]?.message ?? "invalid" });
  });
  if (bad.length > 0) console.error("[profiles] invalid power statement dropped", officeId, bad);
  return ok;
}
