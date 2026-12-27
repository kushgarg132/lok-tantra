import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

// Story 5.7: AI wrapper (stubbed fetch, in-memory Redis counter), the runner's AI fill, and review of AI proposals. No network.
const redis = vi.hoisted(() => ({ counts: new Map<string, number>(), fail: false, hang: false }));
vi.mock("@/lib/etl/queue", () => ({
  redisConnection: {
    incr: async (k: string) => {
      if (redis.hang) return new Promise(() => {});
      if (redis.fail) throw new Error("redis down");
      const n = (redis.counts.get(k) ?? 0) + 1; redis.counts.set(k, n); return n;
    },
    expire: async () => 1,
  },
}));
const logs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), ...logs }) }));
const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { AI_MAX_TRIES, aiComplete, readJudgmentFields, summarize } from "../ai";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { runAdapter } from "../run";
import { afterHash, approve } from "../review";
import { ReviewStale } from "../review-errors";
import { groupWhere, HELD_ROW } from "../spot-check";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal } from "../types";

const ENV = { OMNIROUTE_URL: "http://omniroute:20128/v1/", OMNIROUTE_API_KEY: "k", OMNIROUTE_MODEL: "agy/gemini-3.1-flash-lite" };
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const down = () => new Response("down", { status: 503 });
let fetchMock: ReturnType<typeof vi.fn<unknown[], Promise<Response>>>;
const call = () => aiComplete({ purpose: "summary", prompt: "p", maxTokens: 5 });

beforeEach(() => {
  redis.counts.clear(); redis.fail = false; redis.hang = false;
  for (const f of Object.values(logs)) f.mockClear();
  Object.assign(process.env, ENV);
  delete process.env.AI_DAILY_CALL_CAP;
  fetchMock = vi.fn<unknown[], Promise<Response>>(async () => reply("A plain summary."));
  vi.stubGlobal("fetch", fetchMock);
  fake.current = fakePrisma();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); for (const k of Object.keys(ENV)) delete process.env[k]; });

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
    for (let i = 0; i < 2; i++) expect(await call()).not.toBeNull();
    expect(await call()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logs.warn).toHaveBeenCalledWith("AI daily call cap reached", expect.objectContaining({ cap: 2 }));
  });

  it("cap 0 means no calls; a cap that is not a number means 50", async () => {
    process.env.AI_DAILY_CALL_CAP = "0";
    expect(await call()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    process.env.AI_DAILY_CALL_CAP = "lots";
    expect(await call()).not.toBeNull();
    expect(logs.warn).toHaveBeenCalledTimes(1);
  });

  it("returns null and logs on a provider error, a network error, an empty answer or Redis down", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }));
    expect(await call()).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    expect(await call()).toBeNull();
    fetchMock.mockResolvedValueOnce(reply("  "));
    expect(await call()).toBeNull();
    redis.fail = true;
    expect(await call()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(logs.error).toHaveBeenCalledTimes(4);
  });

  it("fails closed when Redis does not answer within 2 s", async () => {
    vi.useFakeTimers();
    redis.hang = true;
    const r = call();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await r).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is off (null, no Redis, no fetch) while any OmniRoute variable is unset", async () => {
    delete process.env.OMNIROUTE_API_KEY;
    expect(await call()).toBeNull();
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

  it("rejects a summary over 2,000 characters", async () => {
    fetchMock.mockResolvedValueOnce(reply("x".repeat(2_001)));
    expect(await summarize("act", "t")).toBeNull();
  });

  it("rejects a summary cut off by the token limit, whatever the provider reports", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "A whole sentence." } }] }), { status: 200 }));
    expect(await summarize("bill", "t")).toBeNull();
    fetchMock.mockResolvedValueOnce(reply("The Boilers Bill, 2024 replaces an older 1923 law. It"));
    expect(await summarize("bill", "t")).toBeNull();
    fetchMock.mockResolvedValueOnce(reply('It adds "Khond Porja."'));
    expect(await summarize("bill", "t")).toBe('It adds "Khond Porja."');
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string).max_tokens).toBeGreaterThanOrEqual(4_000); // the model's reasoning counts too
  });

  it("reads bench size and date, each field checked on its own", async () => {
    fetchMock.mockResolvedValueOnce(reply('```json\n{"benchSize": 5, "dateDecided": "2024-02-15"}\n```'));
    expect(await readJudgmentFields("text")).toEqual({ benchSize: 5, dateDecided: "2024-02-15" });
    fetchMock.mockResolvedValueOnce(reply('{"benchSize": 7, "dateDecided": "2024-02-30"}')); // not a real date
    expect(await readJudgmentFields("text")).toEqual({ benchSize: 7, dateDecided: null });
    fetchMock.mockResolvedValueOnce(reply('{"benchSize": 20, "dateDecided": "2999-01-01"}')); // too big, in the future
    expect(await readJudgmentFields("text")).toEqual({ benchSize: null, dateDecided: null });
    fetchMock.mockResolvedValueOnce(reply("no idea"));
    expect(await readJudgmentFields("text")).toBeNull();
  });
});

const URL = "https://example.org/b";
const bill = (title: string, extra: Partial<Proposal> = {}): Proposal => ({
  entityType: "test-bill", op: "create", matchKey: `bill:${title}`, after: { title }, sourceUrl: URL,
  ai: [{ kind: "bill", field: "summary", text: `Text of ${title}` }], ...extra,
});
const rows = () => fake.current.rows("changeProposal");

describe("runAdapter AI fields", () => {
  it("fills the field, marks aiGenerated and holds the proposal for individual review (ai_review)", async () => {
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    const [p] = rows();
    expect(p).toMatchObject({
      status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiGenerated: true, aiPending: false, aiKeys: ["summary"],
      after: { title: "One", summary: "A plain summary." },
    });
    expect(p.aiInput).toEqual([{ kind: "bill", field: "summary", text: "Text of One", done: true }]);
  });

  it("stores only the text the model is given", async () => {
    await runAdapter(testAdapter([doc("a", [bill("Long", { ai: [{ kind: "bill", field: "summary", text: "y".repeat(20_000) }] })])]));
    expect((rows()[0].aiInput as { text: string }[])[0].text).toHaveLength(12_000);
  });

  it("creates the proposal aiPending (summary empty) when AI is down, and a later run fills it", async () => {
    fetchMock.mockResolvedValue(down());
    const a = doc("a", [bill("One")]);
    await runAdapter(testAdapter([a]));
    expect(rows()[0]).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: false, aiPending: true, after: { title: "One", summary: null } });

    fetchMock.mockImplementation(async () => reply("Filled later."));
    const r = await runAdapter(testAdapter([a])); // same doc: not parsed again, the pending field still fills
    expect(r.counts).toMatchObject({ skipped: 1, aiFilled: 1 });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: true, aiPending: false, after: { title: "One", summary: "Filled later." } });
  });

  it("stops calling AI for the rest of the run after the first outage (breaker)", async () => {
    fetchMock.mockResolvedValue(down());
    await runAdapter(testAdapter([doc("a", [bill("One"), bill("Two"), bill("Three")])]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rows().every((p) => p.aiPending && (p.aiInput as { tries?: number }[])[0].tries === undefined)).toBe(true);
  });

  it("a bad answer is a try; after 3 the request is given up and the row leaves aiPending; a bad row does not stop the next", async () => {
    fetchMock.mockImplementation(async () => reply("   "));
    const a = doc("a", [bill("One")]);
    for (let i = 0; i < AI_MAX_TRIES; i++) await runAdapter(testAdapter([a]));
    expect(rows()[0]).toMatchObject({ aiPending: false, aiGenerated: false, after: { summary: null } });
    expect(rows()[0].aiInput).toEqual([expect.objectContaining({ tries: 3, done: true, gaveUp: true })]);

    fake.current = fakePrisma();
    fetchMock.mockResolvedValue(down());
    await runAdapter(testAdapter([doc("a", [bill("One"), bill("Two")])]));
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(reply(" ")).mockResolvedValueOnce(reply("Two, summarized."));
    await runAdapter(testAdapter([doc("a", [bill("One"), bill("Two")])]));
    const [one, two] = rows();
    expect(one).toMatchObject({ aiPending: true, aiInput: [expect.objectContaining({ tries: 1 })] });
    expect(two).toMatchObject({ aiPending: false, after: { summary: "Two, summarized." } });
  });

  it("clears aiPending of a row with nothing left to fill", async () => {
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    await prisma.changeProposal.updateMany({ where: { matchKey: "bill:One" }, data: { aiPending: true, aiInput: Prisma.DbNull } });
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    expect(rows()[0].aiPending).toBe(false);
  });

  it("does not re-propose (or call AI for) an open AI proposal when its listing changes, also with adapter-set judgment keys", async () => {
    await runAdapter(testAdapter([doc("a", [bill("One")])]));
    await runAdapter(testAdapter([doc("a", [bill("One"), bill("Two")])]));
    expect(rows().map((p) => p.matchKey)).toEqual(["bill:One", "bill:Two"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fake.current = fakePrisma();
    fetchMock.mockReset().mockImplementation(async () => reply('{"benchSize": 7, "dateDecided": "2023-01-02"}'));
    const judgment = (dateDecided: string | null) =>
      bill("Case", { ai: [{ kind: "judgment", text: "judgment text" }], after: { title: "Case", benchSize: null, dateDecided } });
    await runAdapter(testAdapter([doc("a", [judgment(null)])]));
    await runAdapter(testAdapter([doc("a", [judgment("2023-01-02"), bill("Other")])]));
    expect(rows().map((p) => p.matchKey)).toEqual(["bill:Case", "bill:Other"]);
  });

  it("judgment fields fill only what the adapter left empty", async () => {
    fetchMock.mockImplementation(async () => reply('{"benchSize": 7, "dateDecided": "2023-01-02"}'));
    await runAdapter(testAdapter([doc("a", [bill("Case", { ai: [{ kind: "judgment", text: "judgment text" }], after: { title: "Case", dateDecided: "2023-01-03", benchSize: null } })])]));
    expect(rows()[0]).toMatchObject({ aiGenerated: true, after: { benchSize: 7, dateDecided: "2023-01-03" } });
  });

  it("an AI proposal in a held run is never part of the run's bulk group", async () => {
    const people = ["p1", "p2"].map((id) => ({ id, name: id, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null }));
    fake.current = fakePrisma({ person: people });
    const upd = (id: string, ai?: Proposal["ai"]): Proposal =>
      ({ entityType: "person", op: "update", matchKey: `x:${id}`, entityId: id, after: { constituency: "Varanasi" }, sourceUrl: URL, ...(ai ? { ai } : {}) });
    const r = await runAdapter(testAdapter([doc("a", [upd("p1"), upd("p2", [{ kind: "bill", field: "summary", text: "t" }])])], { active: 1, total: 1 }));
    expect(r.status).toBe("held");
    const held = await prisma.changeProposal.findMany({ where: { runId: r.runId, ...HELD_ROW } });
    const group = await prisma.changeProposal.findMany({ where: groupWhere({ runId: r.runId, entityType: "person", op: "update", reviewGroup: "" }) });
    expect(held.map((p) => p.entityId)).toEqual(["p1"]);
    expect(group.map((p) => p.entityId)).toEqual(["p1"]);
    expect(rows().find((p) => p.entityId === "p2")).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"] });
  });
});

describe("approving an AI proposal", () => {
  const people = [{ id: "p1", name: "p1", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null }];
  const upd = (): Proposal => ({
    entityType: "person", op: "update", matchKey: "x:p1", entityId: "p1", sourceUrl: URL,
    after: { constituency: "Varanasi" }, ai: [{ kind: "bill", field: "summary", text: "t" }],
  });

  it("refuses a pending one unless allowPending, then clears aiPending", async () => {
    fake.current = fakePrisma({ person: people });
    fetchMock.mockResolvedValue(down());
    await runAdapter(testAdapter([doc("a", [upd()])]));
    const id = rows()[0].id;
    // The person applier has no summary field (a bill's will): take out the empty one the runner added.
    const { summary: _s, ...after } = rows()[0].after as Record<string, unknown>;
    await prisma.changeProposal.updateMany({ where: { id }, data: { after: after as Prisma.InputJsonValue } });
    await expect(approve(id, "admin-1")).rejects.toBeInstanceOf(ReviewStale);
    await approve(id, "admin-1", {}, undefined, { allowPending: true });
    expect(rows()[0]).toMatchObject({ status: "APPROVED", aiPending: false });
  });

  it("answers 409 (stale) when after changed since the reviewer saw it, and a late fill never overwrites an edit", async () => {
    fake.current = fakePrisma({ person: people });
    fetchMock.mockResolvedValue(down());
    await runAdapter(testAdapter([doc("a", [upd()])]));
    const p = rows()[0];
    const seen = afterHash(p.after);
    // The reviewer's edit lands first: the pending fill of the next run must not overwrite it.
    await prisma.changeProposal.updateMany({ where: { id: p.id }, data: { after: { ...(p.after as object), summary: "Written by hand." } } });
    fetchMock.mockImplementation(async () => reply("Late AI summary."));
    await runAdapter(testAdapter([doc("a", [upd()])]));
    expect(rows()[0].after).toMatchObject({ summary: "Written by hand." });
    await expect(approve(p.id, "admin-1", {}, undefined, { afterHash: seen, allowPending: true })).rejects.toThrow(/changed since it was shown/);
    // The fill found the field written: request done, row no longer pending, no AI call.
    expect(rows()[0]).toMatchObject({ aiPending: false, aiGenerated: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The current hash passes the checks and reaches the applier (the person applier has no summary field; a bill's will).
    await expect(approve(p.id, "admin-1", {}, undefined, { afterHash: afterHash(rows()[0].after) })).rejects.toThrow(/not writable by the updater: summary/);
  });
});
