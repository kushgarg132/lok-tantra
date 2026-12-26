import { z } from "zod";
import { createLogger } from "@/lib/observability/logger";
import { ASK_INTENTS, type AnswerCard, type AskChoice, type AskIntent, type Missing, type NearestLink } from "@/types/answer-card";
import { ANSWER_MODEL, getClient } from "./generate";
import { officeHolder, type OfficeHolderSlots } from "./intents/office-holder";

// Structured-first Ask (Story 12.2, D23): patterns plus alias lookup, else the model names the intent and its slots.
// The model never sees or writes a Fact here: its phrase goes through the same Office lookup as a typed one.

const log = createLogger("ASK");
const INTENTS = { office_holder: officeHolder };
export type RoutedIntent = { intent: AskIntent; slots: OfficeHolderSlots };
/** The question names several things: the caller asks which one (Story 12.6). */
export type Choices = { choices: AskChoice[] };

/** Deterministic routing; null when no pattern names something we know. */
export async function routeByPattern(question: string): Promise<RoutedIntent | Choices | null> {
  const q = question.toLowerCase().trim().replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
  for (const intent of ASK_INTENTS) {
    for (const re of INTENTS[intent].patterns) {
      const phrase = re.exec(q)?.[1];
      const slots = phrase ? await INTENTS[intent].slots(phrase) : null;
      if (slots) return "choices" in slots ? slots : { intent, slots };
    }
  }
  return null;
}

const LlmIntent = z.object({ intent: z.enum([...ASK_INTENTS, "none"]), slots: z.object({ office: z.string().max(200) }) });
const LLM_SCHEMA = {
  type: "object", required: ["intent", "slots"], additionalProperties: false,
  properties: {
    intent: { enum: [...ASK_INTENTS, "none"] },
    slots: { type: "object", required: ["office"], additionalProperties: false, properties: { office: { type: "string" } } },
  },
};
const PROMPT = `Classify a question about Indian government. Do not answer it.
office_holder: it asks only who holds one named public office now. Set slots.office to the office's full English title with its State, for example "Chief Minister of Bihar".
none: anything else (powers, appointment, history, a past holder, opinion, a person, several offices). Set slots.office to "".`;

/** LLM routing for what the patterns miss (any wording or language). Bad output or any failure is null: the RAG path answers. */
export async function routeByLlm(question: string): Promise<RoutedIntent | Choices | null> {
  let out: z.infer<typeof LlmIntent>;
  try {
    // 4 s: the card call may still follow, and the browser gives up at 20 s.
    const res = await getClient().messages.create({
      model: ANSWER_MODEL, max_tokens: 200, system: PROMPT,
      output_config: { effort: "low", format: { type: "json_schema", schema: LLM_SCHEMA } },
      messages: [{ role: "user", content: question }],
    }, { timeout: 4_000 });
    const text = res.content.find((b) => b.type === "text");
    out = LlmIntent.parse(JSON.parse(text?.type === "text" ? text.text : ""));
  } catch (e) {
    log.warn("Ask intent not parsed, using the RAG path", { error: e instanceof Error ? e.name : "unknown" });
    return null;
  }
  if (out.intent === "none") return null;
  const slots = await INTENTS[out.intent].slots(out.slots.office);
  return slots && ("choices" in slots ? slots : { intent: out.intent, slots });
}

/** The routing a stored structured card came from, so a repeat question needs no model call. */
export const routeOfCard = (card: AnswerCard | null): RoutedIntent | null =>
  card?.block.type === "holder" ? { intent: "office_holder", slots: { positionId: card.block.office.id } } : null;

/** Runs the intent's query and template; null when the entity is gone or hidden. */
export async function answerIntent(
  { intent, slots }: RoutedIntent, question: string, asOf: string, today: string,
): Promise<{ card: Omit<AnswerCard, "slug">; entityRefs: string[]; builtAt: Date } | { nearest: NearestLink[]; missing: Missing } | null> {
  const builtAt = new Date(); // before the reads: a change during them makes the card stale, not missed
  const [row, entityRefs] = await Promise.all([INTENTS[intent].query(slots, asOf), INTENTS[intent].refs(slots, asOf)]);
  const built = row && INTENTS[intent].template(row, question, asOf, today);
  return built && ("nearest" in built ? built : { card: built, entityRefs, builtAt });
}
