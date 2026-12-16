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

const MASK = "[redacted]";

/** Masks emails, phone numbers, PAN, Aadhaar and address-looking text. Pure. Cannot detect names. */
export function redactPII(text: string): string {
  // Order matters: email and PAN before the digit patterns, address last (it swallows whole runs).
  return [PII.email, PII.pan, PII.aadhaar, PII.phone, PII.address, ADDRESS_WORDS].reduce((t, re) => t.replace(re, MASK), text);
}
