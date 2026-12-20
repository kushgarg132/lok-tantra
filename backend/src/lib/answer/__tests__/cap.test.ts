import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Story 12.5: Ask LLM daily cap on a fake ioredis (in-memory counter, failure and hang switches). No network.
const redis = vi.hoisted(() => ({ counts: new Map<string, number>(), ttl: new Map<string, number>(), fail: false, hang: false }));
vi.mock("ioredis", () => ({
  default: class {
    on() { return this; }
    async quit() { return "OK"; }
    multi() {
      const ops: [string, string, number?][] = [];
      const m = {
        incr: (k: string) => { ops.push(["incr", k]); return m; },
        expire: (k: string, s: number) => { ops.push(["expire", k, s]); return m; },
        exec: async () => {
          if (redis.hang) return new Promise(() => {});
          if (redis.fail) throw new Error("ECONNREFUSED");
          return ops.map(([op, k, s]) => {
            if (op === "expire") { redis.ttl.set(k, s!); return [null, 1]; }
            const n = (redis.counts.get(k) ?? 0) + 1; redis.counts.set(k, n); return [null, n];
          });
        },
      };
      return m;
    }
  },
}));
const logs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), ...logs }) }));

import { askLlmDailyCap, istDay, takeAskLlmCall } from "../cap";

beforeEach(() => {
  redis.counts.clear(); redis.ttl.clear(); redis.fail = false; redis.hang = false;
  for (const f of Object.values(logs)) f.mockClear();
  delete process.env.ASK_LLM_DAILY_CAP;
});
afterEach(() => { vi.useRealTimers(); });

describe("takeAskLlmCall", () => {
  it("allows calls up to the cap, then refuses; the key expires after 2 days", async () => {
    process.env.ASK_LLM_DAILY_CAP = "2";
    const now = new Date("2026-12-20T10:00:00Z");
    expect(await takeAskLlmCall("card", now)).toBe(true);
    expect(await takeAskLlmCall("intent", now)).toBe(true);
    expect(await takeAskLlmCall("assistant", now)).toBe(false);
    expect(redis.counts.get("ask:llm:2026-12-20")).toBe(3);
    expect(redis.ttl.get("ask:llm:2026-12-20")).toBe(2 * 86400);
    expect(logs.warn).toHaveBeenCalledWith("Ask LLM daily cap reached", { purpose: "assistant", cap: 2 });
  });

  it("resets at IST midnight (18:30 UTC), not UTC midnight", async () => {
    process.env.ASK_LLM_DAILY_CAP = "1";
    expect(await takeAskLlmCall("card", new Date("2026-12-20T18:29:59Z"))).toBe(true);
    expect(await takeAskLlmCall("card", new Date("2026-12-20T18:29:59Z"))).toBe(false);
    expect(await takeAskLlmCall("card", new Date("2026-12-20T18:30:00Z"))).toBe(true);
    expect(istDay(new Date("2026-12-20T18:30:00Z"))).toBe("2026-12-21");
    expect(istDay(new Date("2026-12-20T23:59:59Z"))).toBe("2026-12-21");
  });

  it("cap 0 means no calls and no Redis; default 1000 when unset or not a number", async () => {
    process.env.ASK_LLM_DAILY_CAP = "0";
    expect(await takeAskLlmCall("card")).toBe(false);
    expect(redis.counts.size).toBe(0);
    process.env.ASK_LLM_DAILY_CAP = "lots";
    expect(askLlmDailyCap()).toBe(1000);
    delete process.env.ASK_LLM_DAILY_CAP;
    expect(askLlmDailyCap()).toBe(1000);
  });

  it("fails closed when Redis errors", async () => {
    redis.fail = true;
    expect(await takeAskLlmCall("card")).toBe(false);
    expect(logs.error).toHaveBeenCalledTimes(1);
  });

  it("fails closed when Redis does not answer within 1.5 s", async () => {
    vi.useFakeTimers();
    redis.hang = true;
    const r = takeAskLlmCall("card");
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await r).toBe(false);
  });
});
