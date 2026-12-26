import { z } from "zod";

const words = (s: string) => s.trim().split(/\s+/).length;
const kind = z.enum(["person", "office", "institution"]);

export const AnswerBlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("relation"),
    nodes: z.array(z.object({ id: z.string(), label: z.string(), kind })).min(3).max(5),
    edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string(), citationRef: z.string().optional() })),
  }),
  z.object({ type: z.literal("article"), ref: z.string(), quote: z.string(), highlight: z.string() }),
  z.object({
    type: z.literal("timeline"),
    events: z.array(z.object({ date: z.string(), label: z.string(), approximate: z.boolean().optional() })).min(2).max(6),
  }),
  z.object({ type: z.literal("stat"), value: z.string(), unit: z.string(), label: z.string() }),
  z.object({
    type: z.literal("compare"),
    unit: z.string(),
    items: z.array(z.object({ label: z.string(), value: z.number() })).max(6),
  }),
]);

/** What the model returns; citationRefs are article numbers or chunk ids from the SOURCE list. */
export const ModelCardSchema = z.object({
  shortAnswer: z.string().refine((s) => words(s) <= 25, "shortAnswer over 25 words"),
  block: AnswerBlockSchema,
  why: z.string(),
  citationRefs: z.array(z.string()).min(1),
  followUps: z.array(z.string()).length(3),
});
export type ModelCard = z.infer<typeof ModelCardSchema>;

export const AskRequestSchema = z.object({
  question: z.string().trim().min(1).max(500),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  pick: z.string().regex(/^[\w-]{1,64}$/).optional(),
});
