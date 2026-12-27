// PII patterns shared by the redactor and the privacy allow-list test (Story 8.7, CV-NFR-9) so they cannot drift.
// `PII` is what the scan looks for in structured values; free text also gets ADDRESS_WORDS (too broad for structured
// values: a constituency such as "Bidhan Nagar" would fail the scan).
export const PII = {
  email: /[\w.+-]+@[\w-]+\.[\w.-]+/g,
  // 98765 43210, 987 654 3210, 98-7654-3210, with an optional +91 or 0.
  phone: /(?<!\d)(?:(?:\+91|0)[\s-]?)?[6-9](?:\d{4}[\s-]?\d{5}|\d{2}[\s-]?\d{3}[\s-]?\d{4}|\d[\s-]?\d{4}[\s-]?\d{4})(?!\d)/g,
  pan: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
  // 12 digits, grouped 4-4-4 by spaces or dashes; not inside a dashed id such as a Wikidata statement GUID.
  aadhaar: /(?<![\w-])\d{4}[\s-]?\d{4}[\s-]?\d{4}(?![\w-])/g,
  // A 6-digit PIN code with the words before it on the same clause.
  address: /[^,\n]*\b[1-9]\d{5}\b/g,
} as const;

const ADDRESS_WORDS = /[^\n]*\b(?:Road|Street|Marg|Nagar|Colony|Flat|House No)\b[^\n]*/g;

/** Key names that must never appear in a structured proposal field. */
export const PII_KEY = /phone|mobile|e-?mail|address|aadhaar|aadhar|\bpan\b|contact|passport|voter/i;

// A relative's name or a home address in the words around it (Story 10.10): "S/o Ram Example", "wife of Smt. X Y", "his wife X Y",
// "father's name: X", "R/o village X". A name without such a word cannot be told from any other word. After "S/o" the next words are
// masked whatever their case; elsewhere only words with a capital, so "wife of the complainant" stays.
// "u" flag via RegExp: tsc targets ES5.
const WORD = "(?:\\p{L}\\.|[\\p{L}\\p{M}'’]+)", CAPITAL = "(?:\\p{Lu}\\.|\\p{Lu}[\\p{L}\\p{M}'’]*)";
const NAME = `(?:(?:[Ll]ate|LATE|Shri|SHRI|Sri|Smt|SMT|Mr|Mrs|Ms|Dr)\\.?\\s+)*${CAPITAL}(?:\\s+${CAPITAL}){0,3}`;
const KIN = ["son", "daughter", "wife", "widow", "husband", "father", "mother", "brother", "sister"];
const anyCase = KIN.flatMap((w) => [w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()]).join("|");
const RELATIVE = [
  `\\b[SDWCHsdwch]\\s*/\\s*[Oo]\\b[\\s.:-]*(?:${NAME}|${WORD}(?:\\s+${WORD}){0,2})`,
  `\\b(?:${anyCase})(?:['’][Ss])?\\s+(?:of|OF|[Nn]ame|NAME)\\b[\\s:-]*${NAME}`,
  `\\b(?:${KIN.join("|")})\\s+${NAME}`,
  "(?<![\\p{L}\\p{M}])(?:सुपुत्री|सुपुत्र|पुत्री|पुत्र|पत्नी|पिता|पति)(?![\\p{L}\\p{M}])[\\s:-]*(?:(?:का नाम|स्व\\.?|श्रीमती|श्री)[\\s:-]*)*[\\p{L}\\p{M}.]+(?:\\s+[\\p{L}\\p{M}.]+)?",
].map((p) => new RegExp(p, "gu"));
const RESIDENCE = /\b(?:[Rr]\s*\/\s*[Oo]|[Rr]esident of|[Rr]esiding at)\b(?!\s+(?:the|a|an|any|India)\b).*?(?=\.\s|;|$)/gm;

const MASK = "[redacted]";

/** Masks emails, phone numbers, PAN, Aadhaar, address-looking text and a name given as someone's relative. Pure. Cannot detect any other name. */
export function redactPII(text: string): string {
  // Order matters: email and PAN before the digit patterns, address last (it swallows whole runs).
  return [PII.email, PII.pan, PII.aadhaar, PII.phone, PII.address, ADDRESS_WORDS, RESIDENCE, ...RELATIVE].reduce((t, re) => t.replace(re, MASK), text);
}
