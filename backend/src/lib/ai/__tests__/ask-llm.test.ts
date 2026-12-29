import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askLlm, isLlmOff } from "../ask-llm";

const fetchMock = vi.fn();
const req = { system: "s", messages: [{ role: "user" as const, content: "q" }], timeoutMs: 1000 };
const answer = (content: unknown, finish_reason = "stop") =>
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ finish_reason, message: { content } }] }) });

beforeEach(() => {
  fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OMNIROUTE_URL", "http://omni/v1/"); vi.stubEnv("OMNIROUTE_API_KEY", "k"); vi.stubEnv("OMNIROUTE_MODEL", "p/m");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("askLlm", () => {
  it("sends the schema and returns the text", async () => {
    answer(" ok ");
    expect(await askLlm({ ...req, schema: { type: "object" } })).toBe("ok");
    expect(fetchMock.mock.calls[0][0]).toBe("http://omni/v1/chat/completions");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: "p/m", response_format: { json_schema: { schema: { type: "object" } } } });
  });
  it.each([["cut", "half", "length"], ["refused", "x", "content_filter"], ["empty", " ", "stop"], ["missing", null, "stop"]])("%s answer is null", async (_, text, reason) => {
    answer(text, reason);
    expect(await askLlm(req)).toBeNull();
  });
  it("throws on an HTTP error", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    await expect(askLlm(req)).rejects.toThrow("503");
  });
  it("is off when any variable is unset", () => {
    expect(isLlmOff()).toBe(false);
    vi.stubEnv("OMNIROUTE_MODEL", "");
    expect(isLlmOff()).toBe(true);
  });
});
