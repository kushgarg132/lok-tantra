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
const same = (a: string, b: string) => a === b || `${a}s` === b || a === `${b}s` || (VOTE.test(a) && VOTE.test(b)) || (a.length > 5 && b.length > 5 && a.slice(0, 5) === b.slice(0, 5));

export function isRelevant(question: string, c: KnowledgeChunk): boolean {
  const asked = Array.from(new Set(words(question))).filter((w) => !STOP.has(w));
  const held = (parts: string[]) => { const text = Array.from(new Set(words(parts.join(" ")))); return asked.filter((w) => text.some((x) => same(w, x))).length; };
  const about = [c.title, ...c.keywords];
  return held(about) > 0 && held([...about, c.content, ...c.articleRefs]) * 2 >= asked.length;
}
