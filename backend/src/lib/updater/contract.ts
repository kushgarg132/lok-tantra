import { parseExpression } from "cron-parser";
import { z } from "zod";
import { redactPII } from "./redact";
import { IMPORT_TYPES } from "@/types/import";
import type { Proposal, ProposalOp, SourceAdapter } from "./types";

// Adapter contract helpers (Story 8.7, D17, P4): strict schemas, enforced by the runner.

/** The upload cannot be imported: HTTP 400 with this reason, which never quotes personal data from the file. */
export class ImportInvalid extends Error {
  constructor(message: string) { super(message); this.name = "ImportInvalid"; }
}

export class AdapterSchemaError extends Error {
  constructor(adapterId: string, docKey: string, path: string) {
    super(`${adapterId}: proposal from ${docKey} violates its schema at ${path || "(root)"}`); // never the value: it may be PII
    this.name = "AdapterSchemaError";
  }
}

export const aliasSchema = z.object({ name: z.string(), lang: z.string(), script: z.string() }).strict();

export const personHintSchema = z.object({
  system: z.string(), value: z.string(), name: z.string(),
  dateOfBirth: z.string().optional(), stateCode: z.string().optional(), constituency: z.string().optional(), lokSabhaTerm: z.number().optional(),
}).strict();

/** A proposal's AI requests (Story 5.7, `AiRequest`): a feed marks fields, the runner fills them. */
export const aiRequestSchema = z.union([
  z.object({ kind: z.enum(["bill", "act", "case"]), field: z.literal("summary"), text: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("judgment"), text: z.string().min(1) }).strict(),
]);

/** One strict proposal shape: the envelope keys, a fixed entityType and op, and a strict `after`; `ai` allows AI requests (Story 5.7). */
export const proposalSchema = (entityType: string, op: ProposalOp, after: z.ZodTypeAny, person = false, ai = false) =>
  z.object({
    entityType: z.literal(entityType), op: z.literal(op), matchKey: z.string(), entityId: z.string().optional(),
    ...(person ? { person: personHintSchema } : {}), after, sourceUrl: z.string(), group: z.string().max(100).optional(),
    ...(ai ? { ai: z.array(aiRequestSchema).optional() } : {}),
  }).strict();

/** Throws AdapterSchemaError on the first proposal the adapter's schema rejects. */
export function assertProposals(adapter: Pick<SourceAdapter, "id" | "schema">, docKey: string, proposals: Proposal[]): void {
  for (const p of proposals) {
    const r = adapter.schema.safeParse(p);
    if (!r.success) throw new AdapterSchemaError(adapter.id, docKey, deepestPath(r.error.issues[0]).join("."));
  }
}

/** zod 3 reports a failed union as one `invalid_union` issue at the root: name the deepest path any branch reached instead. */
function deepestPath(issue: z.ZodIssue): (string | number)[] {
  if (issue.code !== "invalid_union") return issue.path;
  let best = issue.path;
  for (const e of issue.unionErrors) for (const i of e.issues) { const p = deepestPath(i); if (p.length > best.length) best = p; }
  return best;
}

/** Every string in a free-text value: a string, or a list of rows such as the declared cases (Story 10.10). */
export const redactDeep = (v: unknown): unknown =>
  typeof v === "string" ? redactPII(v) : Array.isArray(v) ? v.map(redactDeep)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)])) : v;

/** Masks PII in the adapter's declared free-text fields (top-level keys of `after`) and in AI input text (Story 5.7), in place. */
export function redactFreeText(adapter: Pick<SourceAdapter, "freeTextFields">, proposals: Proposal[]): void {
  for (const p of proposals) for (const r of p.ai ?? []) r.text = redactPII(r.text); // sent to the AI gateway
  for (const f of adapter.freeTextFields ?? []) {
    for (const p of proposals) {
      if (p.after?.[f] != null) p.after[f] = redactDeep(p.after[f]);
    }
  }
}

const unwrap = (t: z.ZodTypeAny): z.ZodTypeAny =>
  t instanceof z.ZodOptional || t instanceof z.ZodNullable ? unwrap(t.unwrap()) : t instanceof z.ZodDefault ? unwrap(t._def.innerType) : t;

/** Path of the first place the schema could let an unknown key through, or null when every object is `.strict()`. */
function looseAt(t: z.ZodTypeAny, path: string): string | null {
  t = unwrap(t);
  if (t instanceof z.ZodObject) {
    if (t._def.unknownKeys !== "strict") return path || "(root)";
    for (const [k, v] of Object.entries(t.shape as Record<string, z.ZodTypeAny>)) { const r = looseAt(v, path ? `${path}.${k}` : k); if (r) return r; }
    return null;
  }
  if (t instanceof z.ZodUnion || t instanceof z.ZodDiscriminatedUnion) {
    for (const o of t.options as z.ZodTypeAny[]) { const r = looseAt(o, path); if (r) return r; }
    return null;
  }
  if (t instanceof z.ZodArray) return looseAt(t.element, `${path}[]`);
  if (t instanceof z.ZodAny || t instanceof z.ZodUnknown || t instanceof z.ZodRecord || t instanceof z.ZodEffects || t instanceof z.ZodLazy || t instanceof z.ZodIntersection) return path || "(root)";
  return null; // scalars, literals, enums
}

const isText = (t: z.ZodTypeAny) => unwrap(t) instanceof z.ZodString;
const isTextRows = (t: z.ZodTypeAny) =>
  t instanceof z.ZodArray && t.element instanceof z.ZodObject && Object.values(t.element.shape as Record<string, z.ZodTypeAny>).every(isText);

/** Proposal branches of the schema (a strict object or a union of them). */
const branches = (t: z.ZodTypeAny): z.ZodTypeAny[] =>
  t instanceof z.ZodUnion || t instanceof z.ZodDiscriminatedUnion ? (t.options as z.ZodTypeAny[]).flatMap(branches) : [t];

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Load-time check of a registered adapter (adapters/index.ts). */
export function checkAdapter(a: SourceAdapter): void {
  if (!KEBAB.test(a.id)) throw new Error(`adapter id must be kebab-case: ${a.id}`);
  const cronOk = a.cadence.trim().split(/\s+/).length === 5 && (() => { try { parseExpression(a.cadence); return true; } catch { return false; } })();
  if (!cronOk) throw new Error(`${a.id}: cadence must be a valid 5-field cron pattern`);
  const badType = a.importTypes?.find((t) => !IMPORT_TYPES.includes(t));
  if (badType !== undefined) throw new Error(`${a.id}: importTypes "${badType}" is not one of ${IMPORT_TYPES.join(", ")}`);
  const loose = looseAt(a.schema, "");
  if (loose) throw new Error(`${a.id}: schema must be .strict() objects only (loose at ${loose})`);
  // Its NEEDS_REVIEW rows are superseded each run: every run would spend the AI cap again (Story 5.7).
  if (a.latestWins && branches(a.schema).some((b) => b instanceof z.ZodObject && "ai" in b.shape)) throw new Error(`${a.id}: a latestWins adapter cannot propose AI fields`);
  const afters = branches(a.schema)
    .map((b) => (b instanceof z.ZodObject ? unwrap(b.shape.after as z.ZodTypeAny) : undefined))
    .filter((o): o is z.AnyZodObject => o instanceof z.ZodObject);
  for (const f of a.freeTextFields ?? []) {
    const types = afters.map((o) => o.shape[f] as z.ZodTypeAny | undefined).filter((t): t is z.ZodTypeAny => !!t);
    if (!types.length) throw new Error(`${a.id}: freeTextFields "${f}" is not a key of the schema's after`);
    // Only strings, and rows made of strings, are redacted: a free-text field of another type would be neither redacted nor scanned.
    if (!types.every((t) => isText(t) || isTextRows(unwrap(t)))) throw new Error(`${a.id}: freeTextFields "${f}" must be a string, or a list of rows of strings, in every branch`);
  }
}
