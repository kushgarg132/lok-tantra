import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ cookies: [] as { value: string }[], cached: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => m.cookies }) }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown, _k: unknown, o: unknown) => { m.cached(o); return fn; } }));

import { isCoveragePage } from "@shared/flags";
import { coverageGet } from "../coverage";
import { FACT_REVALIDATE } from "../server";

const fetchMock = vi.fn();
const answer = (status: number, body: unknown = {}) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
beforeEach(() => { m.cookies = []; m.cached.mockReset(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("coverageGet", () => {
  it("flag off: nobody signed in, no request", async () => {
    expect(await coverageGet("/api/views/person/x")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("flag off: sends the session, caches nothing, and 404 means not found", async () => {
    m.cookies = [{ value: "tok" }];
    answer(200, { id: "x" });
    expect(await coverageGet("/api/views/person/x")).toEqual({ id: "x" });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store", headers: { cookie: "lt_session=tok" } });
    expect(m.cached).not.toHaveBeenCalled();
    answer(404);
    expect(await coverageGet("/api/views/person/x")).toBeNull();
    answer(500);
    await expect(coverageGet("/api/views/person/x")).rejects.toThrow("answered 500");
  });

  it("flag on: cached for at most 10 minutes, without the session", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    m.cookies = [{ value: "tok" }];
    answer(200, { id: "x" });
    await coverageGet("/api/views/person/x");
    expect(m.cached).toHaveBeenCalledWith(expect.objectContaining({ revalidate: FACT_REVALIDATE }));
    expect(JSON.stringify(fetchMock.mock.calls[0])).not.toContain("tok");
  });
});

it("isCoveragePage matches whole first segments", () => {
  expect(["/p/x", "/me", "/place/IN-KL"].map(isCoveragePage)).toEqual([true, true, true]);
  expect(["/", "/parties", "/power-explorer", "/a/p"].map(isCoveragePage)).toEqual([false, false, false, false]);
});
