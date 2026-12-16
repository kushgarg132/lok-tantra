import { z } from "zod";
import { redactPII } from "./redact";
import type { Proposal, ProposalOp, SourceAdapter } from "./types";

// Adapter contract helpers (Story 8.7, D17, P4): strict schemas, enforced by the runner.

export class AdapterSchemaError extends Error {
  constructor(adapterId: string, docKey: string, path: string) {
    super(`${adapterId}: proposal from ${docKey} violates its schema at ${path || "(root)"}`); // never the value: it may be PII
    this.name = "AdapterSchemaError";
  }
}

export const aliasSchema = z.object({ name: z.string(), lang: z.string(), script: z.string() }).strict();

export const personHintSchema = z.object({
  system: z.string(), value: z.string(), name: z.string(),
  dateOfBirth: z.string().optional(), stateCode: z.string().optional(), constituency: z.string().optional(),
}).strict();

/** One strict proposal shape: the envelope keys, a fixed entityType and op, and a strict `after`. */
export const proposalSchema = (entityType: string, op: ProposalOp, after: z.ZodTypeAny, person = false) =>
  z.object({
    entityType: z.literal(entityType), op: z.literal(op), matchKey: z.string(), entityId: z.string().optional(),
    ...(person ? { person: personHintSchema } : {}), after, sourceUrl: z.string(),
  }).strict();

/** Throws AdapterSchemaError on the first proposal the adapter's schema rejects. */
export function assertProposals(adapter: Pick<SourceAdapter, "id" | "schema">, docKey: string, proposals: Proposal[]): void {
  for (const p of proposals) {
    const r = adapter.schema.safeParse(p);
    if (!r.success) throw new AdapterSchemaError(adapter.id, docKey, r.error.issues[0].path.join("."));
  }
}

/** Masks PII in the adapter's declared free-text fields (top-level keys of `after`), in place. */
export function redactFreeText(adapter: Pick<SourceAdapter, "freeTextFields">, proposals: Proposal[]): void {
  for (const f of adapter.freeTextFields ?? []) {
    for (const p of proposals) {
      const v = p.after?.[f];
      if (typeof v === "string") p.after[f] = redactPII(v);
    }
  }
}

/** Top-level `after` keys a schema can carry (walks unions and objects); null when it cannot tell (e.g. z.any()). */
function afterKeys(schema: z.ZodTypeAny): Set<string> | null {
  if (schema instanceof z.ZodUnion) {
    const parts = (schema.options as z.ZodTypeAny[]).map(afterKeys);
    return parts.some((p) => !p) ? null : new Set(parts.flatMap((p) => Array.from(p!)));
  }
  if (!(schema instanceof z.ZodObject)) return null;
  const after = schema.shape.after as z.ZodTypeAny | undefined;
  return after instanceof z.ZodObject ? new Set(Object.keys(after.shape)) : null;
}

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const CRON = /^\S+ \S+ \S+ \S+ \S+$/;

/** Load-time check of a registered adapter (adapters/index.ts). */
export function checkAdapter(a: SourceAdapter): void {
  if (!KEBAB.test(a.id)) throw new Error(`adapter id must be kebab-case: ${a.id}`);
  if (!CRON.test(a.cadence)) throw new Error(`${a.id}: cadence must be a 5-field cron pattern`);
  const keys = afterKeys(a.schema);
  for (const f of a.freeTextFields ?? []) {
    if (!f) throw new Error(`${a.id}: empty freeTextFields entry`);
    if (keys && !keys.has(f)) throw new Error(`${a.id}: freeTextFields "${f}" is not a key of the schema's after`);
  }
}
