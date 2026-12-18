import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

// Story 5.7: AI wrapper (stubbed fetch, in-memory Redis counter) and the runner's AI fill. No network.
const redis = vi.hoisted(() => ({ counts: new Map<string, number>(), fail: false }));
vi.mock("@/lib/etl/queue", () => ({
  redisConnection: {
    incr: async (k: string) => { if (redis.fail) throw new Error("redis down"); const n = (redis.counts.get(k) ?? 0) + 1; redis.counts.set(k, n); return n; },
    expire: async () => 1,
  },
}));
const logs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), ...logs }) }));
const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { aiComplete, readJudgmentFields, summarize } from "../ai";
import { runAdapter } from "../run";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal } from "../types";

const ENV = { OMNIROUTE_URL: "http://omniroute:20128/v1/", OMNIROUTE_API_KEY: "k", OMNIROUTE_MODEL: "agy/gemini-3.1-flash-lite" };
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
let fetchMock: ReturnType<typeof vi.fn<unknown[], Promise<Response>>>;

beforeEach(() => {
  redis.counts.clear(); redis.fail = false;
  for (const f of Object.values(logs)) f.mockClear();
  Object.assign(process.env, ENV);
  delete process.env.AI_DAILY_CALL_CAP;
  fetchMock = vi.fn<unknown[], Promise<Response>>(async () => reply("A plain summary."));
  vi.stubGlobal("fetch", fetchMock);
  fake.current = fakePrisma();
});
afterEach(() => { vi.unstubAllGlobals(); for (const k of Object.keys(ENV)) delete process.env[k]; });

describe("aiComplete", () => {
  it("calls OmniRoute's chat completions with the key and model, and returns the text", async () => {
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 50 })).toBe("A plain summary.");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://omniroute:20128/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: ENV.OMNIROUTE_MODEL, max_tokens: 50, messages: [{ role: "user", content: "p" }] });
  });

  it("returns null without calling at the daily cap", async () => {
    process.env.AI_DAILY_CALL_CAP = "2";
    for (let i = 0; i < 2; i++) expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).not.toBeNull();
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logs.warn).toHaveBeenCalledWith("AI daily call cap reached", expect.objectContaining({ cap: 2 }));
  });

  it("returns null and logs on a provider error, a network error, an empty answer or Redis down", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }));
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    fetchMock.mockResolvedValueOnce(reply("  "));
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    redis.fail = true;
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(logs.error).toHaveBeenCalledTimes(4);
  });

  it("is off (null, no Redis, no fetch) while any OmniRoute variable is unset", async () => {
    delete process.env.OMNIROUTE_API_KEY;
    expect(await aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redis.counts.size).toBe(0);
  });
});

describe("summarize / readJudgmentFields", () => {
  it("asks for plain language with no opinion or characterization beyond the source", async () => {
    await summarize("bill", "The Bill amends section 2.");
    const prompt = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string).messages[0].content as string;
    expect(prompt).toMatch(/plain language/);
    expect(prompt).toMatch(/No opinion/);
    expect(prompt).toMatch(/no characterization .* beyond what the text itself states/);
    expect(prompt).toContain("The Bill amends section 2.");
  });

  it("reads bench size and date from a JSON answer, and rejects a malformed one", async () => {
    fetchMock.mockResolvedValueOnce(reply('```json\n{"benchSize": 5, "dateDecided": "2024-02-15"}\n```'));
    expect(await readJudgmentFields("text")).toEqual({ benchSize: 5, dateDecided: "2024-02-15" });
    fetchMock.mockResolvedValueOnce(reply('{"benchSize": "five", "dateDecided": "15 Feb"}'));
    expect(await readJudgmentFields("text")).toBeNull();
  });
});

describe("runAdapter AI fields", () => {
  const URL = "https://example.org/b";
  const bill = (title: string, extra: Partial<Proposal> = {}): Proposal => ({
    entityType: "test-bill", op: "create", matchKey: `bill:${title}`, after: { title }, sourceUrl: URL,
    ai: [{ kind: "bill", field: "summary", text: `Text of ${title}` }], ...extra,
  });

  it("fills the field, marks aiGenerated and holds the proposal for review", async () => {
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    const [p] = fake.current.rows("changeProposal");
    expect(p).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: true, aiPending: false, after: { title: "One", summary: "A plain summary." } });
    expect(p.aiInput).toEqual([{ kind: "bill", field: "summary", text: "Text of One", done: true }]);
  });

  it("creates the proposal aiPending when AI fails, and a later run fills it", async () => {
    fetchMock.mockResolvedValue(new Response("down", { status: 503 }));
    const a = doc("a", [bill("One")]);
    await runAdapter(testAdapter([a]));
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: false, aiPending: true, after: { title: "One" } });

    fetchMock.mockResolvedValue(reply("Filled later."));
    const r = await runAdapter(testAdapter([a])); // same doc: not parsed again, the pending field still fills
    expect(r.counts).toMatchObject({ skipped: 1, aiFilled: 1 });
    const rows = fake.current.rows("changeProposal");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: true, aiPending: false, after: { title: "One", summary: "Filled later." } });
  });

  it("does not re-propose (or call AI for) an open AI proposal when its listing changes", async () => {
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    await runAdapter(testAdapter([doc("a", [bill("One"), bill("Two")])]));
    expect(fake.current.rows("changeProposal").map((p) => p.matchKey)).toEqual(["bill:One", "bill:Two"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("judgment fields fill only what the adapter left empty", async () => {
    fetchMock.mockResolvedValue(reply('{"benchSize": 7, "dateDecided": "2023-01-02"}'));
    await runAdapter(testAdapter([doc("a", [bill("Case", { ai: [{ kind: "judgment", text: "judgment text" }], after: { title: "Case", dateDecided: "2023-01-03", benchSize: null } })])]));
    expect(fake.current.rows("changeProposal")[0]).toMatchObject({ aiGenerated: true, after: { benchSize: 7, dateDecided: "2023-01-03" } });
  });
});
