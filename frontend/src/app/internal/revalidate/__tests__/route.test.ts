import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ revalidateTag: vi.fn(), cached: vi.fn() }));
vi.mock("next/cache", () => ({ revalidateTag: m.revalidateTag, unstable_cache: (fn: () => unknown, _k: unknown, o: unknown) => { m.cached(o); return fn; } }));

import { apiGet } from "@/lib/api/server";
import { POST } from "../route";

const SECRET = "s".repeat(32);
const call = (headers: Record<string, string> = {}, body?: string) =>
  POST(new Request("https://x.test/internal/revalidate", { method: "POST", headers, body }));

beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("REVALIDATE_SECRET", SECRET); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("POST /internal/revalidate", () => {
  it("drops every cached API read at once, with the right secret", async () => {
    expect((await call({ "x-revalidate-secret": SECRET })).status).toBe(200);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    await apiGet("/api/x", { revalidate: 1 });
    const [tag, profile] = m.revalidateTag.mock.calls[0];
    expect(profile).toEqual({ expire: 0 });
    expect(m.cached.mock.calls[0][0].tags).toContain(tag);
  });

  it.each<Record<string, string>>([{}, { "x-revalidate-secret": "" }, { "x-revalidate-secret": `${SECRET}x` }, { "x-revalidate-secret": "s" }])("refuses %o", async (h) => {
    expect((await call(h)).status).toBe(401);
    expect(m.revalidateTag).not.toHaveBeenCalled();
  });

  it("refuses everything while the secret is unset", async () => {
    vi.stubEnv("REVALIDATE_SECRET", "");
    for (const h of [{}, { "x-revalidate-secret": "" }] as Record<string, string>[]) expect((await call(h)).status).toBe(401);
    expect(m.revalidateTag).not.toHaveBeenCalled();
  });

  it("takes no body", async () => {
    expect((await call({ "x-revalidate-secret": SECRET }, '{"tag":"x"}')).status).toBe(400);
    expect(m.revalidateTag).not.toHaveBeenCalled();
  });
});
