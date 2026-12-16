import { describe, it, expect, vi } from "vitest";

const { finishRun } = vi.hoisted(() => ({ finishRun: vi.fn() }));
vi.mock("../scraper-run", () => ({ startRun: vi.fn().mockResolvedValue("run-1"), finishRun }));
vi.mock("../metrics", () => ({ incr: vi.fn(), recordTimeSeries: vi.fn() }));
vi.mock("../logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { withJobInstrumentation } from "../instrumentation";

describe("withJobInstrumentation", () => {
  it("rethrows the job's own error even when recording the failure throws", async () => {
    class Special extends Error {}
    finishRun.mockRejectedValue(new Error("db down"));
    const err = await withJobInstrumentation(async () => { throw new Special("boom"); }, { source: "ADR_MYNETA" }).catch((e) => e);
    expect(err).toBeInstanceOf(Special);
  });
});
