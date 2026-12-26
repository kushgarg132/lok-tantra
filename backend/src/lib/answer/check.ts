// Output checker (Story 12.4, D23 step 4): every name, number and date in generated card text must
// appear in the facts the card was built from, else the route ships template text only.
import type { AnswerCard } from "@/types/answer-card";
import type { KnowledgeChunk } from "@/types/rag";
import { normalizeName } from "@/lib/updater/match";

/** What a card was built from: free text (chunks, row fields) and names with their aliases (12.2 `holder` rows). */
export interface CheckFacts { texts: string[]; names?: string[] }

export type CheckResult = { ok: true } | { ok: false; unsourced: string[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const DATE_PATTERNS: { re: RegExp; parts: (m: RegExpExecArray) => [string, string | null, string | null] }[] = [
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, parts: (m) => [m[1], m[2], m[3]] },
  // Indian order: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g, parts: (m) => [m[3], m[2], m[1]] },
  { re: new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH},?\\s+(\\d{4})\\b`, "gi"), parts: (m) => [m[3], m[2], m[1]] },
  { re: new RegExp(`\\b${MONTH}\\s+${DAY},?\\s+(\\d{4})\\b`, "gi"), parts: (m) => [m[3], m[1], m[2]] },
  { re: new RegExp(`\\b${MONTH},?\\s+(\\d{4})\\b`, "gi"), parts: (m) => [m[2], m[1], null] },
];

const pad = (s: string) => s.padStart(2, "0");
const monthNum = (s: string) => (/^\d+$/.test(s) ? pad(s) : pad(String(MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1)));

/** Pulls dates out as ISO ("1950-01-26", or "1950-01" for month and year) and blanks them in the text. */
function takeDates(text: string): { dates: string[]; rest: string } {
  const dates: string[] = [];
  let rest = text;
  for (const { re, parts } of DATE_PATTERNS) {
    rest = rest.replace(re, (...args) => {
      const [y, mo, d] = parts(args.slice(0, -2) as unknown as RegExpExecArray);
      const mm = mo && monthNum(mo);
      if (!mm || mm === "00" || +mm > 12 || (d && (+d < 1 || +d > 31))) return args[0]; // not a date
      dates.push(d ? `${y}-${mm}-${pad(d)}` : `${y}-${mm}`);
      return " ";
    });
  }
  return { dates, rest };
}

const SCALE: Record<string, number> = { lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, million: 1e6, billion: 1e9 };
// Western (1,000,000) and Indian (10,00,000) grouping both reduce to digits once commas go.
const NUMBER = /(\d[\d,]*(?:\.\d+)?)(?:\s*(lakhs?|lacs?|crores?|million|billion)\b)?/gi;

/** Numbers as digit strings, lakh/crore/million applied ("2.5 lakh" -> "250000"). */
function takeNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of Array.from(text.matchAll(NUMBER))) {
    const v = parseFloat(m[1].replace(/,/g, "")) * (m[2] ? SCALE[m[2].toLowerCase()] : 1);
    out.push(String(Math.round(v * 1000) / 1000));
  }
  return out;
}

// Capitalised words that are civic vocabulary, not names; a run made only of these needs no source.
const GENERIC = new Set((
  "i india indian bharat constitution constitutional article articles part parts schedule schedules clause amendment act " +
  "union state states territory territories government central parliament parliamentary president vice prime chief minister ministers " +
  "council cabinet speaker chairman chairperson deputy governor lieutenant court supreme high justice judge judges lok sabha rajya vidhan " +
  "parishad assembly legislative legislature house houses election elections commission commissioner member members secretary " +
  "attorney general auditor comptroller fundamental rights right duties directive principles policy republic cm pm mp mps mla mlas " +
  "mlc cji eci cag upsc art yes no"
).split(" "));

// Runs of capitalised words (initials like "B.R." included); Devanagari has no case, so it is not checked.
// shortcut: names in Indic scripts pass unchecked, add a script-aware extractor when Ask answers in Hindi.
// "u" flag via RegExp: tsc targets ES5 (as in updater/match.ts).
const WORD = "[A-Z](?:\\.(?:[A-Z]\\.)*|[a-z'’-]+|[A-Z]+)?(?![\\p{L}\\p{M}])";
const CAP_RUN = new RegExp(`(?<![\\p{L}\\p{M}.])${WORD}(?:[ \\t]+${WORD})*`, "gu");

function nameRuns(text: string): { run: string; sentenceStart: boolean }[] {
  const out: { run: string; sentenceStart: boolean }[] = [];
  for (const m of Array.from(text.matchAll(CAP_RUN))) {
    out.push({ run: m[0].trim(), sentenceStart: /(?:^|[.!?:;\n"“(])\s*$/.test(text.slice(0, m.index)) });
  }
  return out;
}

// Common sentence starters; a capitalised first word is also plain when the facts use it in lower case.
const STARTERS = new Set((
  "the a an it its this that these those there they he she his her their we you under in on at by for to of from with without " +
  "when where who which what how why if as after before during since while only both each every any all some no not none one " +
  "also however such so but and or then thus here yes"
).split(" "));

function buildIndex(facts: CheckFacts) {
  const dates = new Set<string>(), numbers = new Set<string>();
  const names = new Set((facts.names ?? []).map((n) => normalizeName(n)).filter(Boolean));
  const texts = [...facts.texts, ...(facts.names ?? [])];
  const plain = new Set<string>();
  for (const t of texts) {
    const { dates: ds, rest } = takeDates(t);
    for (const d of ds) {
      dates.add(d); dates.add(d.slice(0, 7)); numbers.add(String(+d.slice(0, 4)));
      if (d.length === 10) numbers.add(String(+d.slice(8))); // "26 January 1950" also sources 26
    }
    for (const n of takeNumbers(rest)) numbers.add(n);
    for (const w of t.match(/\b[a-z]+\b/g) ?? []) plain.add(w);
  }
  const hay = ` ${texts.map((t) => normalizeName(t)).join(" | ")} `;
  return { dates, numbers, names, hay, plain };
}

/** Checks generated text against the facts; returns the unsourced names, numbers and dates. */
export function checkText(text: string, facts: CheckFacts): CheckResult {
  const ix = buildIndex(facts);
  const known = (n: string) => ix.names.has(n) || ix.hay.includes(` ${n} `);
  const unsourced: string[] = [];
  const { dates, rest } = takeDates(text);
  for (const d of dates) if (!ix.dates.has(d)) unsourced.push(d);
  for (const n of takeNumbers(rest)) if (!ix.numbers.has(n)) unsourced.push(n);
  for (const { run, sentenceStart } of nameRuns(rest)) {
    let words = normalizeName(run).split(" ").filter(Boolean);
    // A sentence's first word is capitalised anyway: drop it when it is a plain word.
    if (sentenceStart && words.length && (STARTERS.has(words[0]) || ix.plain.has(words[0]))) words = words.slice(1);
    // Civic words around or between names ("Bihar Chief Minister Nitish Kumar") need no source; each name between them does.
    const segments: string[] = [];
    let cur: string[] = [];
    for (const w of [...words, ""]) {
      if (w && !GENERIC.has(w)) { cur.push(w); continue; }
      if (cur.length) segments.push(cur.join(" "));
      cur = [];
    }
    if (segments.some((seg) => !known(seg))) unsourced.push(run);
  }
  return unsourced.length ? { ok: false, unsourced } : { ok: true };
}

/** Facts of today's RAG cards: the retrieved chunks. */
export const chunkFacts = (chunks: KnowledgeChunk[]): CheckFacts => ({
  texts: chunks.flatMap((c) => [c.title, c.content ?? "", ...c.articleRefs.map((a) => `Article ${a}`)]),
});

/** Generated text of a card: shortAnswer, why and the block. Follow-ups are questions, not claims. */
export function cardClaims(c: Pick<AnswerCard, "shortAnswer" | "why" | "block">): string {
  const b = c.block;
  const block =
    b.type === "article" ? `${b.ref}\n${b.quote}`
    : b.type === "relation" ? [...b.nodes.map((n) => n.label), ...b.edges.map((e) => e.label)].join("\n")
    : b.type === "timeline" ? b.events.map((e) => `${e.date}\n${e.label}`).join("\n")
    : b.type === "stat" ? `${b.value} ${b.unit}\n${b.label}`
    : b.type === "holder" ? [b.office.title, ...b.holders.map((h) => `${h.name}\n${h.since}`), b.vacant?.since ?? ""].join("\n")
    : b.type === "record" ? [b.title, ...b.rows.map((r) => [r.label, r.value, r.from, r.to].filter(Boolean).join("\n"))].join("\n")
    : b.type === "table" ? [b.title, ...b.rows.map((r) => [r.office.title, r.holder?.person.name, r.holder?.party, r.holder?.startDate, r.vacancy?.since].filter(Boolean).join("\n"))].join("\n")
    : [b.unit, ...b.items.map((i) => `${i.label}\n${i.value}`)].join("\n");
  return `${c.shortAnswer}\n${c.why}\n${block}`;
}

export const checkCard = (c: Pick<AnswerCard, "shortAnswer" | "why" | "block">, facts: CheckFacts) =>
  checkText(cardClaims(c), facts);
