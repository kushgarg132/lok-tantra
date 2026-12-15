import { createHash } from "node:crypto";

export function normalizeQuestion(q: string): string {
  return q.toLowerCase().trim().replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
}

export function answerKey(question: string, asOf: string): string {
  return createHash("sha256").update(`${normalizeQuestion(question)}|${asOf}`).digest("hex");
}

export function answerSlug(question: string, key: string): string {
  const base = question.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 55).replace(/-+$/, "");
  return `${base || "q"}-${key.slice(0, 12)}`;
}
