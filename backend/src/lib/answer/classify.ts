import type { PositionLayer } from "@prisma/client";
import type { DeclineReason } from "@/types/answer-card";

// What Ask does not answer (Story 12.6, CV-FR-14), decided by pattern before the cache, the record or a model is asked.
// Precise rather than complete: a missed opinion question still meets the neutrality scan; a wrong hit would refuse a
// civics question. English only.

const norm = (q: string) => q.toLowerCase().trim().replace(/[’`]/g, "'").replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");

const WHO = "(?:pm|prime minister|cm|chief minister|party|leader|politician|government|president|minister|mp|mla)s?";
const RATING = "(?:best(?! way| practice)|worst|better|greatest|favou?rite|most (?:honest|corrupt|popular|successful))";
const OPINION = [
  new RegExp(`\\b${RATING}\\b.*\\b${WHO}\\b`), new RegExp(`\\b${WHO}\\b.*\\b${RATING}\\b`),
  /\b(?:who|whom|which party|which candidate) (?:should|do|must) (?:i|we|people|you)\b.*\bvote\b/, /\bshould (?:i|we) vote\b/,
  /\bdo you (?:think|like|support|believe|prefer)\b/, /\byour (?:opinion|view|favou?rite)\b/,
  new RegExp(`^(?:is|are|was|were) .+ (?:a |an )?(?:good|bad|great|honest|useless|incompetent|overrated|dictator|fascist|anti-national)(?: ${WHO}| person)?$`),
];
const PREDICTION = [
  /^(?:who|which party|which alliance) (?:will|would|is going to) (?:win|lose|rule|become|form the)\b/,
  /\bwho (?:is|will be|would be|is going to be) (?:the |our |india's )?next\b/,
  /^will .+ (?:win|lose|resign|return to power|come to power|become|form the government)\b/,
  /^(?:can you )?predict\b/, /^what do (?:the )?exit polls\b/,
];
const CHARGE = "(?:corrupt|a criminal|a crook|a thief|a murderer|a rapist|a terrorist|a fraud|a scamster|guilty|convicted|in jail)";
/** Group 1 is the person asked about. */
const JUDGEMENT = [
  new RegExp(`^(?:is|was|are|were) (.+?) (?:really |actually )?${CHARGE}(?: or not| person| politician)?$`),
  /^how many criminal cases (?:does|do|did|are (?:there )?(?:against|on)|has) (.+?)(?: have| has| face| declared?)?$/,
  /^(?:what (?:are )?|any |list )?(?:the )?(?:declared )?criminal cases (?:against|on|of) (.+)$/,
  /^(?:does|do|has) (.+?) (?:have |got )?(?:any |a )?(?:declared )?criminal (?:cases?|record)$/,
];

export type Decline = { reason: DeclineReason; name: string | null };

/** Why a question is declined, and for "Is X corrupt?" the name asked about; null for a question to answer. */
export function declineOf(question: string): Decline | null {
  const q = norm(question);
  for (const re of JUDGEMENT) { const m = re.exec(q); if (m) return { reason: "judgement", name: m[1] }; }
  if (OPINION.some((re) => re.test(q))) return { reason: "opinion", name: null };
  // "Who will become President if the office falls vacant?" is a rule, not a forecast.
  if (!/\b(?:if|when|in case|after)\b/.test(q) && PREDICTION.some((re) => re.test(q))) return { reason: "prediction", name: null };
  return null;
}

/** Factual questions offered instead; every one is answered from the repo's content (classify.test.ts). */
export const RELATED: Record<DeclineReason, string[]> = {
  opinion: ["What powers does the President have?", "Who appoints the Prime Minister?", "What does Article 21 protect?"],
  prediction: ["Who appoints the Prime Minister?", "How is the Rajya Sabha elected?", "Who appoints the Chief Election Commissioner?"],
  judgement: ["What does Article 102 say about disqualification?", "What does Article 21 protect?", "Who appoints the Chief Election Commissioner?"],
};

const LAYERS: [PositionLayer, RegExp][] = [
  ["LOCAL_BODY", /\b(?:mayor|sarpanch|municipal|corporator|councillor|panchayat|gram pradhan)\b/],
  ["DISTRICT", /\b(?:collector|district|dm|superintendent of police|tehsildar)\b/],
  ["PARLIAMENT", /\b(?:mps?|members? of parliament|lok sabha|rajya sabha)\b/],
  ["STATE", /\b(?:mlas?|mlcs?|chief minister|cm|governor|chief secretary|legislative (?:assembly|council)|vidhan sabha|dgp)\b/],
  ["UNION", /\b(?:prime minister|pm|president|union|cabinet|central government)\b/],
];

/** The Layer an unanswered question is about, by its words; null when they do not say. */
export function layerOf(question: string): PositionLayer | null {
  const q = norm(question);
  return LAYERS.find(([, re]) => re.test(q))?.[0] ?? null;
}
