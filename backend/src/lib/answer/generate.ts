// Structured output path: hand-written JSON schema in output_config.format + ModelCardSchema.safeParse.
// `zodOutputFormat` from @anthropic-ai/sdk/helpers/zod (sdk 1.21) throws "Expected a Zod 4 schema"
// on this repo's Zod 3, so the helper is not used.
import Anthropic from "@anthropic-ai/sdk";
import type { AnswerCard, AnswerCitation } from "@/types/answer-card";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import type { KnowledgeChunk } from "@/types/rag";
import { ModelCardSchema } from "./schema";

export const ANSWER_MODEL = "claude-haiku-5-5";

/** No key = offline fallback card; the route stores those under separate keys. */
export const isOffline = () => !process.env.ANTHROPIC_API_KEY;

// Frontend aborts at 20 s, so fail first and do not retry.
let client: Anthropic | undefined;
export const getClient = () => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 15_000, maxRetries: 0 }));
const bareRef = (r: string) => r.replace(/^Art(icle)?\.?\s*/i, "").trim();
const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

const str = { type: "string" } as const;
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", properties, required, additionalProperties: false });
const arr = (items: unknown) => ({ type: "array", items });

const CARD_JSON_SCHEMA = obj({
  shortAnswer: str,
  block: {
    anyOf: [
      obj({ type: { const: "relation" },
        nodes: arr(obj({ id: str, label: str, kind: { enum: ["person", "office", "institution"] } })),
        edges: arr(obj({ from: str, to: str, label: str, citationRef: str }, ["from", "to", "label"])) }),
      obj({ type: { const: "article" }, ref: str, quote: str, highlight: str }),
      obj({ type: { const: "timeline" },
        events: arr(obj({ date: str, label: str, approximate: { type: "boolean" } }, ["date", "label"])) }),
      obj({ type: { const: "stat" }, value: str, unit: str, label: str }),
      obj({ type: { const: "compare" }, unit: str, items: arr(obj({ label: str, value: { type: "number" } })) }),
    ],
  },
  why: str,
  citationRefs: arr(str),
  followUps: arr(str),
});

const SYSTEM_PROMPT = `You write one answer card for LokTantra, a platform on Indian democracy. Answer only from the SOURCE list in the user message.

LIMITS:
- shortAnswer: at most 25 words. why: at most 3 sentences. followUps: exactly 3 questions.
- block: choose the type that fits. relation has 3 to 5 nodes, timeline 2 to 6 events, compare at most 6 items.
- citationRefs: at least 1; each must be an article number or id exactly as shown in the SOURCE list. Cite only refs that appear in the SOURCE list. Never invent one.

RULES:
1. ACCURACY: state only facts the sources support. If they do not cover the question, still return the closest sourced answer; never invent facts.
2. NEUTRALITY: strictly politically neutral. No party, government or ideology is favoured. Describe constitutional provisions and legal positions only.
3. No commentary on current news or recent events, and no speculation.
4. Plain language, minimal jargon.`;

const sentences = (t: string) => t.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
const num = (ref: string) => /^\d+[A-Za-z]*$/.test(ref);

export function followUpsFor(question: string): string[] {
  return SUGGESTED_QUESTIONS.filter((q) => q !== question).slice(0, 3);
}

function citeChunk(c: KnowledgeChunk, article?: string): AnswerCitation {
  return {
    ref: article ? `Art. ${article}` : c.title,
    label: article ? `Article ${article}` : c.title,
    text: c.content.slice(0, 280),
    source: c.title,
  };
}

function build(
  question: string, asOf: string, m: { shortAnswer: string; block: AnswerCard["block"]; why: string; followUps: string[] },
  citations: AnswerCitation[],
): Omit<AnswerCard, "slug"> {
  return {
    question, shortAnswer: m.shortAnswer, block: m.block, why: m.why, citations, followUps: m.followUps,
    provenance: { asOf, sources: Array.from(new Set(citations.map((c) => c.source))), neutralityChecked: true },
  };
}

/** Template card: the top chunk's own text, no generated text (offline, and when the output checker fails a card). */
export function templateCard(question: string, asOf: string, c: KnowledgeChunk) {
  const [first = c.title, ...rest] = sentences(c.content);
  const art = c.articleRefs[0];
  return build(question, asOf, {
    shortAnswer: c.title,
    block: { type: "article", ref: art ? `Art. ${art}` : c.title, quote: first, highlight: first.split(/\s+/).slice(0, 6).join(" ") },
    why: rest.slice(0, 2).join(" "),
    followUps: followUpsFor(question),
  }, [citeChunk(c, art)]);
}

/** Null = no sourced answer. SDK, network and timeout errors propagate so the route answers 500 and the UI offers Retry. */
/** `offline`: template card without the model (no key, or the Ask LLM daily cap is spent: Story 12.5). */
export async function generateAnswerCard(
  question: string, asOf: string, chunks: KnowledgeChunk[], opts: { offline?: boolean } = {},
): Promise<Omit<AnswerCard, "slug"> | null> {
  if (chunks.length === 0) return null;
  if (opts.offline || isOffline()) return templateCard(question, asOf, chunks[0]);

  const sources = chunks
    .map((c) => `[id: ${c.id}] ${c.title}\narticleRefs: ${c.articleRefs.join(", ") || "none"}\n${c.content}`)
    .join("\n\n---\n\n");
    const res = await getClient().messages.create({
      model: ANSWER_MODEL,
      max_tokens: 2000,
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: { type: "json_schema", schema: CARD_JSON_SCHEMA } },
      messages: [{ role: "user", content: `SOURCE list:\n\n${sources}\n\nQUESTION: ${question}` }],
    });
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
    const textBlock = res.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return null;
    let json: unknown;
    try { json = JSON.parse(textBlock.text); } catch { return null; } // unparseable output fails the schema
    const parsed = ModelCardSchema.safeParse(json);
    if (!parsed.success) return null;

    const citations: AnswerCitation[] = [];
    for (const raw of parsed.data.citationRefs) {
      const ref = bareRef(raw);
      const byArticle = chunks.find((c) => c.articleRefs.includes(ref));
      const hit = byArticle ?? chunks.find((c) => c.id === raw || c.id === ref);
      if (!hit) return null; // cited something it was not given
      const cite = citeChunk(hit, byArticle && num(ref) ? ref : undefined);
      if (!citations.some((x) => x.ref === cite.ref)) citations.push(cite);
    }

    const block = parsed.data.block;
    if (block.type === "article") {
      const src = chunks.find((c) => c.articleRefs.includes(bareRef(block.ref)));
      if (!src || !norm(src.content).includes(norm(block.quote))) return null; // invented ref or quote
      if (!norm(block.quote).includes(norm(block.highlight))) block.highlight = "";
    } else if (block.type === "relation") {
      const refs = new Set(citations.map((c) => bareRef(c.ref)));
      for (const e of block.edges) if (e.citationRef && !refs.has(bareRef(e.citationRef))) e.citationRef = undefined;
    }
  return build(question, asOf, parsed.data, citations);
}
