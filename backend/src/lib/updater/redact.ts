// PII patterns shared by the redactor and the privacy allow-list test (Story 8.7, CV-NFR-9) so they cannot drift.
export const PII = {
  email: /[\w.+-]+@[\w-]+\.[\w.-]+/g,
  phone: /(?<!\d)(?:(?:\+91|0)[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g,
  pan: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
  aadhaar: /(?<!\d)\d{4}\s?\d{4}\s?\d{4}(?!\d)/g,
  address: /[^,\n]*\b\d{6}\b|[^\n]*\b(?:Road|Street|Marg|Nagar|Colony|Flat|House No)\b[^\n]*/g,
} as const;

/** Key names that must never appear in a structured proposal field. */
export const PII_KEY = /phone|mobile|e-?mail|address|aadhaar|aadhar|\bpan\b|contact|passport|voter/i;

const MASK = "[redacted]";

/** Masks emails, phone numbers, PAN, Aadhaar and address-looking text. Pure. Cannot detect names. */
export function redactPII(text: string): string {
  // Order matters: email and PAN before the digit patterns, address last (it swallows whole runs).
  return [PII.email, PII.pan, PII.aadhaar, PII.phone, PII.address].reduce((t, re) => t.replace(re, MASK), text);
}
