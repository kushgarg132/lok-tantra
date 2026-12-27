import { createLogger } from "@/lib/observability/logger";
import type { AiRequest, SummaryKind } from "./types";

// The one AI entry point of the updater (Story 5.7, AR-13, NFR-7): OmniRoute's OpenAI-compatible API, capped per day.
// Only summarize() and readJudgmentFields() (and their *Result forms) call aiComplete(); feeds never call either, they mark
// fields (`Proposal.ai`) and runAdapter fills them. Every AI output is reviewed.

const log = createLogger("UPDATER");
const DEFAULT_CAP = 50;
const REDIS_TIMEOUT_MS = 2_000;
const MAX_SUMMARY = 2_000;
/** Room for the model's hidden reasoning, which counts against max_tokens: at 400 most Bill summaries were cut mid-sentence. */
const MAX_TOKENS = 4_000;
/** Characters of source text the model is given (and that `aiInput` stores), per request kind. */
export const AI_TEXT_LIMIT = { summary: 12_000, judgment: 8_000 } as const;
/** Failed tries of one request (bad answers) before it is given up. */
export const AI_MAX_TRIES = 3;
let offLogged = false;

export type AiPurpose = "summary" | "judgment";
/**
 * Why there is no output. `off`, `cap` and `unreachable` (network, timeout, 5xx, 429, auth, Redis) are not the request's
 * fault: the runner stops calling for the rest of the run. `invalid` (empty, too long, unreadable answer, 400/413/422) is a
 * failed try of that request.
 */
export type AiFailure = "off" | "cap" | "unreachable" | "invalid";
export type AiResult<T> = { ok: true; value: T } | { ok: false; reason: AiFailure };

/** AI_DAILY_CALL_CAP: a whole number from 0 (0 = no calls); default 50 when unset or not a number. */
function dailyCap(): number {
  const raw = process.env.AI_DAILY_CALL_CAP?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_CAP;
}

/** Counts this call (every attempt, failed ones too) against today's UTC cap. Throws when Redis does not answer in 2 s. */
async function underCap(purpose: AiPurpose): Promise<boolean> {
  const cap = dailyCap();
  if (cap === 0) { log.warn("AI daily call cap reached", { purpose, cap }); return false; }
  const key = `ai:calls:${new Date().toISOString().slice(0, 10)}`;
  // Lazy: queue.ts opens Redis at import, and with AI off nothing should.
  const { redisConnection } = await import("@/lib/etl/queue");
  let timer: NodeJS.Timeout | undefined;
  // The shared connection has maxRetriesPerRequest: null, so a Redis outage would hang the command: fail closed instead.
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Redis timeout")), REDIS_TIMEOUT_MS); });
  try {
    const n = await Promise.race([redisConnection.incr(key), timeout]);
    if (n === 1) await Promise.race([redisConnection.expire(key, 2 * 86400), timeout]);
    if (n > cap) { log.warn("AI daily call cap reached", { purpose, cap }); return false; }
    return true;
  } finally { clearTimeout(timer); }
}

const ROW_STATUSES = new Set([400, 413, 422]); // this prompt was refused: a failed try, not an outage

/** One chat completion through OmniRoute, with the reason when there is none. Never throws. */
export async function aiCompleteResult({ purpose, prompt, maxTokens }: { purpose: AiPurpose; prompt: string; maxTokens: number }): Promise<AiResult<string>> {
  const { OMNIROUTE_URL: url, OMNIROUTE_API_KEY: key, OMNIROUTE_MODEL: model } = process.env;
  if (!url || !key || !model) {
    if (!offLogged) { log.info("AI is off: OMNIROUTE_URL, OMNIROUTE_API_KEY or OMNIROUTE_MODEL unset"); offLogged = true; }
    return { ok: false, reason: "off" };
  }
  try {
    if (!(await underCap(purpose))) return { ok: false, reason: "cap" };
  } catch (e) {
    log.error("AI cap check failed", { purpose, error: e instanceof Error ? e.message : String(e) });
    return { ok: false, reason: "unreachable" };
  }
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      log.error("AI call failed", { purpose, status: res.status });
      return { ok: false, reason: ROW_STATUSES.has(res.status) ? "invalid" : "unreachable" };
    }
    const body = (await res.json()) as { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] };
    if (body.choices?.[0]?.finish_reason === "length") { log.error("AI answer cut off", { purpose }); return { ok: false, reason: "invalid" }; }
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) { log.error("AI call returned no text", { purpose }); return { ok: false, reason: "invalid" }; }
    return { ok: true, value: text.trim() };
  } catch (e) {
    log.error("AI call failed", { purpose, error: e instanceof Error ? e.message : String(e) });
    return { ok: false, reason: "unreachable" };
  }
}

/**
 * One chat completion through OmniRoute, or null: AI off (any of OMNIROUTE_URL, OMNIROUTE_API_KEY, OMNIROUTE_MODEL unset),
 * daily cap reached (AI_DAILY_CALL_CAP, default 50), Redis or provider error, or an empty answer. Never throws.
 */
export async function aiComplete(opts: { purpose: AiPurpose; prompt: string; maxTokens: number }): Promise<string | null> {
  const r = await aiCompleteResult(opts);
  return r.ok ? r.value : null;
}

const NOUN: Record<SummaryKind, string> = { bill: "Bill", act: "Act", case: "Constitution Bench judgment" };

export async function summarizeResult(kind: SummaryKind, sourceText: string): Promise<AiResult<string>> {
  const prompt = [
    `Summarize this ${NOUN[kind]} for an ordinary Indian citizen in at most 120 words.`,
    "Rules: plain language, short sentences, no jargon (explain any legal term you must use).",
    "State only what the text says. No opinion, no praise or criticism, no prediction, and no characterization of any person, party or government beyond what the text itself states.",
    "If the text does not say something, leave it out. Reply with the summary only.",
    "", "TEXT:", sourceText.slice(0, AI_TEXT_LIMIT.summary),
  ].join("\n");
  const r = await aiCompleteResult({ purpose: "summary", prompt, maxTokens: MAX_TOKENS });
  // Some providers report "stop" for a cut answer, so the text itself is checked too: a summary ends a sentence.
  if (r.ok && !/[.!?][)"'”’*]*$/.test(r.value)) { log.error("AI summary cut off", { length: r.value.length }); return { ok: false, reason: "invalid" }; }
  if (r.ok && r.value.length > MAX_SUMMARY) { log.error("AI summary too long", { length: r.value.length }); return { ok: false, reason: "invalid" }; }
  return r;
}

/** A plain-language summary (at most ~120 words, never over 2,000 characters) of an official text, or null. */
export async function summarize(kind: SummaryKind, sourceText: string): Promise<string | null> {
  const r = await summarizeResult(kind, sourceText);
  return r.ok ? r.value : null;
}

export interface JudgmentFields { benchSize: number | null; dateDecided: string | null }

/** Each field checked on its own: a bad one becomes null without losing the other. */
function judgmentFields(o: Record<string, unknown>, now: Date): JudgmentFields {
  const b = o.benchSize, d = o.dateDecided;
  const benchSize = typeof b === "number" && Number.isInteger(b) && b >= 1 && b <= 15 ? b : null;
  const valid = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))
    && new Date(d).toISOString().slice(0, 10) === d && d <= now.toISOString().slice(0, 10);
  return { benchSize, dateDecided: valid ? (d as string) : null };
}

export async function readJudgmentFieldsResult(pdfText: string, now = new Date()): Promise<AiResult<JudgmentFields>> {
  const prompt = [
    "From this Supreme Court of India judgment, give the number of judges on the bench and the date the judgment was delivered.",
    'Reply with JSON only: {"benchSize": <integer or null>, "dateDecided": "<YYYY-MM-DD or null>"}. Use null when the text does not state it.',
    "", "TEXT:", pdfText.slice(0, AI_TEXT_LIMIT.judgment), // the bench and date are on the first pages
  ].join("\n");
  const r = await aiCompleteResult({ purpose: "judgment", prompt, maxTokens: MAX_TOKENS });
  if (!r.ok) return r;
  const json = r.value.match(/\{[\s\S]*\}/)?.[0];
  try {
    const o = json ? JSON.parse(json) : null;
    if (o && typeof o === "object" && !Array.isArray(o)) return { ok: true, value: judgmentFields(o, now) };
  } catch { /* not JSON */ }
  log.error("AI judgment fields unreadable", { purpose: "judgment" });
  return { ok: false, reason: "invalid" };
}

/** Bench size (1–15) and decision date (a real date, not in the future) read from a judgment's text, or null. */
export async function readJudgmentFields(pdfText: string): Promise<JudgmentFields | null> {
  const r = await readJudgmentFieldsResult(pdfText);
  return r.ok ? r.value : null;
}

/** `after` keys an AI request writes (left out when proposals are compared). */
export const aiFields = (r: Pick<AiRequest, "kind">): string[] => (r.kind === "judgment" ? ["benchSize", "dateDecided"] : ["summary"]);

/** Open for the rest of a run after the first `off` / `cap` / `unreachable`: no more AI calls in that run. */
export interface AiBreaker { open: boolean }

/**
 * Runs the requests not done yet, writing their output into `after` (in place). A summary sets an empty `after.summary`; judgment
 * fields fill only keys the adapter left null or absent. A bad answer is a try; after AI_MAX_TRIES the request is given up
 * (done, nothing written). An outage opens the breaker and leaves the rest as they are.
 */
export async function fillAi(after: Record<string, unknown>, requests: AiRequest[], breaker: AiBreaker): Promise<{ requests: AiRequest[]; generated: boolean }> {
  let generated = false;
  const out: AiRequest[] = [];
  for (const r of requests) {
    if (r.done || breaker.open) { out.push(r); continue; }
    // Written meanwhile (a reviewer's edit): never overwritten, nothing to ask.
    if (r.kind !== "judgment" && after.summary != null) { out.push({ ...r, done: true }); continue; }
    const res = r.kind === "judgment" ? await readJudgmentFieldsResult(r.text) : await summarizeResult(r.kind, r.text);
    if (res.ok) {
      if (typeof res.value === "string") { after.summary = res.value; generated = true; }
      else for (const k of ["benchSize", "dateDecided"] as const) if (after[k] == null && res.value[k] != null) { after[k] = res.value[k]; generated = true; }
      out.push({ ...r, done: true });
    } else if (res.reason === "invalid") {
      const tries = (r.tries ?? 0) + 1;
      out.push({ ...r, tries, ...(tries >= AI_MAX_TRIES ? { done: true, gaveUp: true } : {}) });
    } else {
      breaker.open = true;
      out.push(r);
    }
  }
  return { requests: out, generated };
}
