import type { PositionLayer } from "@prisma/client";
import type { DeclineReason } from "@/types/answer-card";

// What Ask does not answer (Story 12.6, CV-FR-14), decided by pattern before the cache, the record or a model is asked.
// Precise rather than complete: a missed opinion question still meets the neutrality scan; a wrong hit would refuse a
// civics question. English only.

const norm = (q: string) => q.toLowerCase().trim().replace(/[’`]/g, "'").replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");

const WHO = "(?:pm|prime minister|cm|chief minister|party|leader|politician|government|president|minister|mp|mla)s?";
const RATING = "(?:best(?! way| practice)|worst|better|greatest|favou?rite|most (?:honest|corrupt|popular|successful))";
const OPINION = [
  // The rating belongs to the person or party: "greatest powers of the President" is a civics question.
  new RegExp(`\\b${RATING} (?:(?!of\\b)\\w+ )?${WHO}\\b`), new RegExp(`\\b${WHO}\\b.* (?:is|was|are|has been) (?:the )?${RATING}$`), /^(?:is|are|was|were) .+ better than /,
  /\b(?:who|whom|which party|which candidate) (?:should|do|must) (?:i|we|people|you) (?:vote|support)\b/, /\bshould (?:i|we) vote for\b/,
  new RegExp(`\\bwho should be (?:the |our |india's )?(?:next )?${WHO}\\b`), /^should (?!an? ).+ (?:resign|step down)$/, /\bdoing (?:a )?(?:good|bad|great|poor|well)\b/,
  /\bdo you (?:think|like|support|believe|prefer)\b/, /\byour (?:opinion|view|favou?rite)\b/,
  new RegExp(`^(?:is|are|was|were) .+ (?:a |an )?(?:good|bad|great|honest|useless|incompetent|overrated|dictator|fascist|anti-national)(?: ${WHO}| person)?$`),
];
const WINS = "(?:win\\b|lose(?:$| .*\\b(?:elections?|polls?|majority|\\d{4})\\b))";
const PREDICTION = [
  new RegExp(`^(?:who|which party|which alliance) (?:will|would|is going to) (?:${WINS}|rule\\b|become (?!acting\\b)|form the\\b)`),
  /\bwho (?:is|will be|would be|is going to be) (?:the |our |india's )?next\b(?! in line)/,
  /^who (?:will|would) be (?:the |our |india's )?(?:new )?(?:pm|prime minister|cm|chief minister|president)\b/,
  new RegExp(`^will (?!an? ).+ (?:${WINS}|resign\\b|return to power\\b|come to power\\b|become (?!(?:a |an )?(?:law|act)\\b)|form the government\\b)`),
  /^(?:can|is|are) (?!an? |nota\b).+ (?:going to )?win(?: again| the .*elections?| \d{4})?$/,
  /^(?:can you )?predict\b/, /^what do (?:the )?exit polls\b/,
];
/** "Who will become President if the office falls vacant?" is a rule, not a forecast. */
const RULE = /\b(?:if|when|in case|falls? vacant|dies|resigns)\b/;

const CHARGE = "(?:corrupt|a criminal|a crook|a thief|a murderer|a rapist|a terrorist|a fraud|a scamster|guilty|convicted|in jail)";
const CASES = "(?:criminal|corruption) (?:cases?|charges?|records?)";
/** Group 1 is the person asked about. */
const JUDGEMENT = [
  new RegExp(`^(?:is|was|are|were) (.+?) (?:(?:really|actually|very|so|a|an) )*${CHARGE}(?: or not| person| politician| minister| leader| criminal| (?:of|in|for) .+)?$`),
  new RegExp(`^(?:how many|what|which) (?:pending |declared )?${CASES} (?:does|do|did|has) (.+?) (?:have|has|face|faced|declared?)$`),
  new RegExp(`^(?:(?:how many|what|which|list|show|any|are|is|there|the|a|declared|pending) )*${CASES} (?:(?:are|is|there|pending|registered|filed) )*(?:against|on|of) (.+)$`),
  new RegExp(`^(?:does|do|has) (.+?) (?:(?:have|had|got|any|a|declared|pending) )*${CASES}$`),
  new RegExp(`^(.+?)(?:'s)? ${CASES}$`),
  /^(?:has|have|was|were|is) (.+?) (?:ever )?(?:been )?(?:convicted|arrested|jailed)(?: (?:of|for|in) .+)?$/,
  /^(?:why|how) (?:is|was) (.+?) (?:so )?corrupt$/, /^how corrupt (?:is|was) (.+)$/, /^(.+?) (?:is|was) (?:(?:a|very|so) )*corrupt$/,
  /^(?:did|does|has) (.+?) (?:take|taken|accept|accepted) (?:a |any )?bribes?$/,
];
/** Words that make the captured text a rule or a class of people, not someone: "Is an MP disqualified if convicted?". */
const NOT_A_NAME = /^(?:an?|any|every|all) |\b(?:if|when|after|being|able|disqualified|removed|what|how|who|why|which|list|types?|kinds?|pending|serious|false|new|old|person|people|someone|anyone|court|courts|constitution|law|tribunal|defection)\b/;
const HONORIFIC = /^(?:(?:the|shri|sri|smt|mr|mrs|ms|dr|justice|prime minister|chief minister|pm|cm|president|minister|mp|mla)\.? )+(?=\S)/;

export type Decline = { reason: DeclineReason; name: string | null };

/** Why a question is declined, and for "Is X corrupt?" the name asked about; null for a question to answer. */
export function declineOf(question: string): Decline | null {
  const q = norm(question);
  for (const re of JUDGEMENT) { const name = re.exec(q)?.[1]; if (name && !NOT_A_NAME.test(name)) return { reason: "judgement", name: name.replace(HONORIFIC, "") }; }
  if (OPINION.some((re) => re.test(q))) return { reason: "opinion", name: null };
  if (!RULE.test(q) && PREDICTION.some((re) => re.test(q))) return { reason: "prediction", name: null };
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
