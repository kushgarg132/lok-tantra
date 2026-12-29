import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (f: () => unknown) => f }));
import { apiGetSoon } from "../server";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("answers null after 3 seconds when the backend never replies", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const got = apiGetSoon("/api/views/power", { revalidate: 360 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(await got).toBeNull();
});
it("gives the reply when it comes in time", async () => {
  vi.stubGlobal("fetch", async () => new Response('{"a":1}'));
  expect(await apiGetSoon("/api/views/power", { revalidate: 360 })).toEqual({ a: 1 });
});
