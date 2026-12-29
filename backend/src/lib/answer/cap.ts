import Redis from "ioredis";
import { createLogger } from "@/lib/observability/logger";
import { registerCloser } from "@/lib/lifecycle/closers";

// Story 12.5 (D28, CV-NFR-7): one daily budget for every LLM call of Ask (intent parsing, the answer card with its `why`
// line), the assistant, search answers and constitution explain. Past the cap, or with Redis unavailable, callers make no LLM call and fall
// back to pattern routing and template text. The updater's AI_DAILY_CALL_CAP (lib/updater/ai.ts) is a separate budget.

const log = createLogger("ASK");
const DEFAULT_CAP = 1000;
const REDIS_TIMEOUT_MS = 1_500;
const IST_OFFSET_MS = 5.5 * 3600_000;

export type AskLlmPurpose = "intent" | "card" | "assistant" | "search" | "explain";

/** ASK_LLM_DAILY_CAP: a whole number from 0 (0 = no LLM calls); default 1000 when unset or not a number. */
export function askLlmDailyCap(): number {
  const raw = process.env.ASK_LLM_DAILY_CAP?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_CAP;
}

/** The IST calendar day (YYYY-MM-DD) of `now`: the counter resets at IST midnight. */
export const istDay = (now = new Date()) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

// Own client, not lib/etl/queue's: that one opens BullMQ queues and never fails a command while Redis is down.
let redis: Redis | undefined;
function client(): Redis {
  if (!redis) {
    const r = new Redis(process.env.REDIS_URL || "redis://localhost:6379", { connectTimeout: REDIS_TIMEOUT_MS, maxRetriesPerRequest: 1 });
    r.on("error", () => {}); // a failed call is logged below; reconnect noise is not
    registerCloser(() => r.quit());
    redis = r;
  }
  return redis;
}

/**
 * Counts one LLM call against today's IST cap and says whether it may be made. False at or past the cap and when Redis
 * fails or does not answer in 1.5 s (fail closed). Never throws. Call it right before the LLM call, not for cache hits.
 */
export async function takeAskLlmCall(purpose: AskLlmPurpose, now = new Date()): Promise<boolean> {
  const cap = askLlmDailyCap();
  if (cap === 0) { log.warn("Ask LLM daily cap reached", { purpose, cap }); return false; }
  const key = `ask:llm:${istDay(now)}`;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Redis timeout")), REDIS_TIMEOUT_MS); });
  try {
    const res = await Promise.race([client().multi().incr(key).expire(key, 2 * 86400).exec(), timeout]);
    const [err, n] = res?.[0] ?? [new Error("no reply"), 0];
    if (err) throw err;
    if ((n as number) > cap) { log.warn("Ask LLM daily cap reached", { purpose, cap }); return false; }
    return true;
  } catch (e) {
    log.error("Ask LLM cap check failed, answering without the LLM", { purpose, error: e instanceof Error ? e.message : String(e) });
    return false;
  } finally { clearTimeout(timer); }
}
