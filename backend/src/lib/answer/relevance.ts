import { ALL_CHUNKS, retrieveRelevantChunks } from "@/lib/rag/knowledge";
import type { KnowledgeChunk } from "@/types/rag";

// Retrieval is fuzzy and always returns its nearest text: "Who is current pm" got Article 22 (Story 12.6). A chunk may
// answer only when it holds at least half of the question's own words, one of them in its title or keywords: a passing
// "PM" deep in the text of the judiciary chunk does not make it about the Prime Minister.

const STOP = new Set(("a an the of in on at to for from by with and or is are was were be been do does did can could will would should has have had " +
  "how what who whom whose which when where why it its this that these those there me my i we you our your tell about explain give name say said mean " +
  "current currently present now today india indian please " +
  "ka ki ke ko kaise kya kaun hai hain hota hoti hote").split(" "));
const SPLIT = new RegExp("[^\\p{L}\\p{M}\\p{N}]+", "u"); // any script; not a literal: the build target predates the flag
const words = (s: string) => s.toLowerCase().normalize("NFKC").split(SPLIT).filter(Boolean);
const VOTE = /^vot(?:e|es|ed|er|ers|ing)$/;
/** Same word, a plural, or for longer words the same first five letters (appoints, appointed). */
const GOVERNOR = /^governors?$/; // not the same word as "government"
const same = (a: string, b: string) => a === b || `${a}s` === b || a === `${b}s` || (VOTE.test(a) && VOTE.test(b)) || (a.length > 5 && b.length > 5 && GOVERNOR.test(a) === GOVERNOR.test(b) && a.slice(0, 5) === b.slice(0, 5));

const contentWords = (q: string) => Array.from(new Set(words(q))).filter((w) => !STOP.has(w));
const has = (text: string[], w: string) => text.some((x) => same(w, x));

type Indexed = { title: string[]; about: string[]; all: string[] };
const indexed = new WeakMap<KnowledgeChunk, Indexed>();
function index(c: KnowledgeChunk): Indexed {
  let i = indexed.get(c);
  if (!i) {
    const about = Array.from(new Set(words([c.title, ...c.keywords].join(" "))));
    indexed.set(c, i = { title: words(c.title), about, all: Array.from(new Set([...about, ...words([c.content, ...c.articleRefs].join(" "))])) });
  }
  return i;
}

export function isRelevant(question: string, c: KnowledgeChunk): boolean {
  const asked = contentWords(question), { about, all } = index(c);
  return asked.some((w) => has(about, w)) && asked.filter((w) => has(all, w)).length * 2 >= asked.length;
}

/**
 * The texts that may answer, best first. Retrieval ranks by spelling alone, so "Union cabinet" got the Union Budget text:
 * a rare word ("cabinet") now counts more than a common one ("union"), a word in the title more than one in the keywords,
 * and equal texts keep the order of retrieval.
 */
export function relevantChunks(question: string, limit = 5): KnowledgeChunk[] {
  const asked = contentWords(question);
  const weight = new Map(asked.map((w) => [w, Math.log(1 + ALL_CHUNKS.length / (1 + ALL_CHUNKS.filter((c) => has(index(c).about, w)).length))]));
  const score = (c: KnowledgeChunk) => asked.reduce((n, w) => n + weight.get(w)! * (has(index(c).title, w) ? 1.5 : has(index(c).about, w) ? 1 : 0), 0);
  const found = retrieveRelevantChunks(question, 20);
  // Retrieval goes by spelling, so "the" and "of" hide the cabinet text for "The Union cabinet of India", and "Appointment of
  // Governor" is missing for "who appoints governors": search again by the question's own words, and add a title that holds
  // them all. Not for one word: "How do I vote?" would get every text about any vote.
  if (asked.length > 1) found.push(...retrieveRelevantChunks(asked.join(" "), 20), ...ALL_CHUNKS.filter((c) => asked.every((w) => has(index(c).title, w))));
  return Array.from(new Set(found)).filter((c) => isRelevant(question, c))
    .map((c) => ({ c, n: score(c) })).sort((a, b) => b.n - a.n).slice(0, limit).map((x) => x.c);
}
