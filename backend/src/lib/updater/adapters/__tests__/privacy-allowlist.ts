import { PII, PII_KEY } from "../../redact";
import type { Proposal } from "../../types";

/**
 * Findings (path + reason, never the value) for structured keys/values that look like personal data. A `freeText` key is
 * skipped only where the runner redacts it: a string at the top level of `after` (redactFreeText).
 */
export function scanProposals(proposals: Proposal[], freeText: readonly string[] = []): string[] {
  const out: string[] = [];
  const walk = (v: unknown, path: string, key: string) => {
    if (typeof v === "string" && /^#\d+\.after\.[^.[]+$/.test(path) && freeText.includes(key)) return;
    if (typeof v === "string" && /^#\d+\.ai\[\d+\]\.text$/.test(path)) return; // AI input: redacted by the runner like free text (Story 5.7)
    if (PII_KEY.test(key)) out.push(`${path}: key name`);
    if (typeof v === "string") {
      // URLs: only email-like text, after dropping the query string (Wikidata ids and Commons file names carry digit runs).
      const s = /^https?:\/\//.test(v) ? v.split("?")[0] : v;
      for (const [name, re] of Object.entries(PII)) {
        if (/^https?:\/\//.test(v) && name !== "email") continue;
        if (new RegExp(re.source).test(s)) out.push(`${path}: looks like ${name}`);
      }
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, k);
  };
  proposals.forEach((p, i) => walk(p, `#${i}`, ""));
  return out;
}
