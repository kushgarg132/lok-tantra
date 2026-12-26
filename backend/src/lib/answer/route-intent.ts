import { z } from "zod";
import { createLogger } from "@/lib/observability/logger";
import { ASK_INTENTS, type AnswerCard, type AskChoice, type AskIntent, type Missing, type NearestLink } from "@/types/answer-card";
import { ANSWER_MODEL, getClient } from "./generate";
import { group, type GroupSlots } from "./intents/group";
import { myReps, type MyRepsSlots } from "./intents/my-reps";
import { officeHolder, type OfficeHolderSlots } from "./intents/office-holder";
import { person, type PersonSlots } from "./intents/person";
import { place, type PlaceSlots } from "./intents/place";

// Structured-first Ask (Story 12.2, D23): patterns plus alias lookup, else the model names the intent and its slots.
// The model never sees or writes a Fact here: its phrase goes through the same Office lookup as a typed one.

const log = createLogger("ASK");
type Slots = OfficeHolderSlots | MyRepsSlots | PersonSlots | PlaceSlots | GroupSlots;
type Built = Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing };
/** One file per intent. Its slots and row are its own; the router only passes them on. */
interface Intent<S extends Slots = Slots, R = unknown> {
  patterns: RegExp[];
  slots(phrase: string, pick?: string): Promise<S | Choices | null>;
  query(slots: S, asOf: string): Promise<R | null>;
  refs(slots: S, asOf: string): Promise<string[]>;
  template(row: R, question: string, asOf: string, today: string): Built;
}
const INTENTS: Record<AskIntent, Intent> = { my_reps: myReps as Intent, group: group as Intent, office_holder: officeHolder as Intent, place: place as Intent, person: person as Intent };
export type RoutedIntent = { intent: AskIntent; slots: Slots };
/** The question names several things: the caller asks which one (Story 12.6). */
export type Choices = { choices: AskChoice[] };

/** Deterministic routing, in the order of ASK_INTENTS; null when no pattern names something we know. `pick`: the id of a choice offered before. */
export async function routeByPattern(question: string, pick?: string): Promise<RoutedIntent | Choices | null> {
  const q = question.toLowerCase().trim().replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
  for (const intent of ASK_INTENTS) {
    for (const re of INTENTS[intent].patterns) {
      const phrase = re.exec(q)?.[1];
      const slots = phrase ? await INTENTS[intent].slots(phrase, pick) : null;
      if (slots) return "choices" in slots ? slots : { intent, slots };
    }
  }
  return null;
}

const LlmIntent = z.object({ intent: z.enum([...ASK_INTENTS, "none"]), slots: z.object({ phrase: z.string().max(200) }) });
const LLM_SCHEMA = {
  type: "object", required: ["intent", "slots"], additionalProperties: false,
  properties: {
    intent: { enum: [...ASK_INTENTS, "none"] },
    slots: { type: "object", required: ["phrase"], additionalProperties: false, properties: { phrase: { type: "string" } } },
  },
};
const PROMPT = `Classify a question about Indian government. Do not answer it.
office_holder: it asks only who holds one named public office now. Set slots.phrase to the office's full English title with its State, for example "Chief Minister of Bihar".
my_reps: it asks who represents the user, or a place, in the Lok Sabha or an Assembly. Set slots.phrase to "my MP", "my MLA" or, with a place, "the MP for Varanasi".
group: it asks for a list of ministers, MPs, or the holders of one office in every State. Set slots.phrase to, for example, "list the ministers of Bihar", "list all chief ministers", "list the MPs of Bihar" or "list the MPs of BJP".
place: it asks about a State, Union Territory or Lok Sabha constituency as a whole. Set slots.phrase to "about" and its name, for example "about Bihar".
person: it asks who one named person is. Set slots.phrase to the name in Latin letters.
none: anything else (powers, appointment, history, a past holder, opinion, several offices). Set slots.phrase to "".`;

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
  const slots = await INTENTS[out.intent].slots(out.slots.phrase.toLowerCase());
  return slots && ("choices" in slots ? slots : { intent: out.intent, slots });
}

/** The routing a stored structured card came from, so a repeat question needs no model call. */
export const routeOfCard = (card: AnswerCard | null): RoutedIntent | null =>
  card?.block.type === "holder" ? { intent: "office_holder", slots: { positionId: card.block.office.id } }
    : card?.block.type === "table" ? { intent: "group", slots: { kind: card.block.kind, id: card.block.id } }
    : card?.block.type !== "record" ? null
    : card.block.kind === "place" ? { intent: "place", slots: { code: card.block.id } } : { intent: "person", slots: { personId: card.block.id } };

/** A card that shows coverage Facts stays behind COVERAGE_PUBLIC, as the pages do. */
export const isFactCard = (card: AnswerCard) => ["holder", "record", "table"].includes(card.block.type);

/** Runs the intent's query and template; null when the entity is gone or hidden. */
export async function answerIntent(
  { intent, slots }: RoutedIntent, question: string, asOf: string, today: string,
): Promise<{ card: Omit<AnswerCard, "slug">; entityRefs: string[]; builtAt: Date } | { nearest: NearestLink[]; missing: Missing } | null> {
  const builtAt = new Date(); // before the reads: a change during them makes the card stale, not missed
  const [row, entityRefs] = await Promise.all([INTENTS[intent].query(slots, asOf), INTENTS[intent].refs(slots, asOf)]);
  const built = row ? INTENTS[intent].template(row, question, asOf, today) : null;
  return built && ("nearest" in built ? built : { card: built, entityRefs, builtAt });
}
