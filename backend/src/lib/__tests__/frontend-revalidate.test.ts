import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => log }));

import { revalidateFrontend } from "../frontend-revalidate";

const URL_ = "https://web.test/internal/revalidate";
const SECRET = "top-secret-value";
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("REVALIDATE_URL", URL_);
  vi.stubEnv("REVALIDATE_SECRET", SECRET);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("revalidateFrontend", () => {
  it("POSTs the secret in a header only, with a timeout and no redirects", async () => {
    fetchMock.mockResolvedValue(new Response("{}"));
    await revalidateFrontend();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL_);
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "x-revalidate-secret": SECRET } });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(log.error).not.toHaveBeenCalled();
  });

  it.each(["REVALIDATE_URL", "REVALIDATE_SECRET"])("skips quietly without %s", async (name) => {
    vi.stubEnv(name, "");
    await revalidateFrontend();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("a failed or refused call is logged, never thrown, and the secret is not logged", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError(`fetch failed ${SECRET}`)).mockResolvedValueOnce(new Response("", { status: 401 }));
    await expect(revalidateFrontend()).resolves.toBeUndefined();
    await expect(revalidateFrontend()).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.error.mock.calls)).not.toContain(SECRET);
  });
});
