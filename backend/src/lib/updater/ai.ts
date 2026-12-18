import { z } from "zod";
import { createLogger } from "@/lib/observability/logger";
import type { AiRequest, SummaryKind } from "./types";

// The one AI entry point of the updater (Story 5.7, AR-13, NFR-7): OmniRoute's OpenAI-compatible API, capped per day.
// Only summarize() and readJudgmentFields() call aiComplete(); feeds never call either, they mark fields (`Proposal.ai`)
// and runAdapter fills them. Every AI output is reviewed.

const log = createLogger("UPDATER");
const DEFAULT_CAP = 50;
let offLogged = false;

export type AiPurpose = "summary" | "judgment";

/** Calls today since UTC midnight; counts every attempt, also failed ones. */
async function underCap(purpose: AiPurpose): Promise<boolean> {
  const cap = Number(process.env.AI_DAILY_CALL_CAP) || DEFAULT_CAP;
  const key = `ai:calls:${new Date().toISOString().slice(0, 10)}`;
  // Lazy: queue.ts opens Redis at import, and with AI off nothing should.
  const { redisConnection } = await import("@/lib/etl/queue");
  const n = await redisConnection.incr(key);
  if (n === 1) await redisConnection.expire(key, 2 * 86400);
  if (n > cap) { log.warn("AI daily call cap reached", { purpose, cap }); return false; }
  return true;
}

/**
 * One chat completion through OmniRoute, or null: AI off (any of OMNIROUTE_URL, OMNIROUTE_API_KEY, OMNIROUTE_MODEL unset),
 * daily cap reached (AI_DAILY_CALL_CAP, default 50), Redis or provider error, or an empty answer. Never throws.
 */
export async function aiComplete({ purpose, prompt, maxTokens }: { purpose: AiPurpose; prompt: string; maxTokens: number }): Promise<string | null> {
  const { OMNIROUTE_URL: url, OMNIROUTE_API_KEY: key, OMNIROUTE_MODEL: model } = process.env;
  if (!url || !key || !model) {
    if (!offLogged) { log.info("AI is off: OMNIROUTE_URL, OMNIROUTE_API_KEY or OMNIROUTE_MODEL unset"); offLogged = true; }
    return null;
  }
  try {
    if (!(await underCap(purpose))) return null;
    const res = await fetch(`${url.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) { log.error("AI call failed", { purpose, status: res.status }); return null; }
    const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) { log.error("AI call returned no text", { purpose }); return null; }
    return text.trim();
  } catch (e) {
    log.error("AI call failed", { purpose, error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

const NOUN: Record<SummaryKind, string> = { bill: "Bill", act: "Act", case: "Constitution Bench judgment" };

/** A plain-language summary (at most ~120 words) of an official text, or null (AI off, cap, error). */
export async function summarize(kind: SummaryKind, sourceText: string): Promise<string | null> {
  const prompt = [
    `Summarize this ${NOUN[kind]} for an ordinary Indian citizen in at most 120 words.`,
    "Rules: plain language, short sentences, no jargon (explain any legal term you must use).",
    "State only what the text says. No opinion, no praise or criticism, no prediction, and no characterization of any person, party or government beyond what the text itself states.",
    "If the text does not say something, leave it out. Reply with the summary only.",
    "", "TEXT:", sourceText.slice(0, 12_000),
  ].join("\n");
  return aiComplete({ purpose: "summary", prompt, maxTokens: 400 });
}

const judgmentSchema = z.object({
  benchSize: z.number().int().min(1).max(15).nullable(),
  dateDecided: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type JudgmentFields = z.infer<typeof judgmentSchema>;

/** Bench size and decision date read from a judgment's text (fallback when the listing lacks them), or null. */
export async function readJudgmentFields(pdfText: string): Promise<JudgmentFields | null> {
  const prompt = [
    "From this Supreme Court of India judgment, give the number of judges on the bench and the date the judgment was delivered.",
    'Reply with JSON only: {"benchSize": <integer or null>, "dateDecided": "<YYYY-MM-DD or null>"}. Use null when the text does not state it.',
    "", "TEXT:", pdfText.slice(0, 8_000), // the bench and date are on the first pages
  ].join("\n");
  const out = await aiComplete({ purpose: "judgment", prompt, maxTokens: 100 });
  const json = out?.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    const r = judgmentSchema.safeParse(JSON.parse(json));
    if (r.success) return r.data;
  } catch { /* not JSON */ }
  log.error("AI judgment fields unreadable", { purpose: "judgment" });
  return null;
}

/** `after` keys an AI request writes (left out when proposals are compared, D-7). */
export const aiFields = (r: AiRequest): string[] => (r.kind === "judgment" ? ["benchSize", "dateDecided"] : [r.field]);

/**
 * Runs the requests not done yet, writing their output into `after` (in place). A summary sets `after[field]`; judgment
 * fields fill only keys the adapter left null or absent. Returns the requests with `done` set, and whether any output was written.
 */
export async function fillAi(after: Record<string, unknown>, requests: AiRequest[]): Promise<{ requests: AiRequest[]; generated: boolean }> {
  let generated = false;
  const out: AiRequest[] = [];
  for (const r of requests) {
    if (r.done) { out.push(r); continue; }
    if (r.kind === "judgment") {
      const f = await readJudgmentFields(r.text);
      if (f) for (const k of ["benchSize", "dateDecided"] as const) if (after[k] == null && f[k] != null) { after[k] = f[k]; generated = true; }
      out.push({ ...r, done: !!f });
    } else {
      const s = await summarize(r.kind, r.text);
      if (s) { after[r.field] = s; generated = true; }
      out.push({ ...r, done: !!s });
    }
  }
  return { requests: out, generated };
}
