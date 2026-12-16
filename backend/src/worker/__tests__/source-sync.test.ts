import { describe, it, expect, vi, beforeEach } from "vitest";
import { UnrecoverableError } from "bullmq";

const { alertCreate, alertFind, instrument } = vi.hoisted(() => ({
  alertCreate: vi.fn(),
  alertFind: vi.fn(),
  instrument: vi.fn(async (fn: () => Promise<unknown>, _opts: unknown) => fn()),
}));
vi.mock("@/lib/etl/queue", () => ({ redisConnection: {} }));
vi.mock("@/lib/db", () => ({ prisma: { alertEvent: { create: alertCreate, findFirst: alertFind } } }));
vi.mock("@/lib/observability/instrumentation", () => ({ withJobInstrumentation: instrument }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { deadLettered, processSourceSync, registerSourceSchedules } from "@/worker/source-sync";
import { ZeroItemsError } from "@/lib/updater/run";
import { AdapterSchemaError } from "@/lib/updater/contract";
import { testAdapter } from "@/lib/updater/__tests__/test-adapter";

const a = { ...testAdapter([]), id: "alpha", cadence: "0 */6 * * *" };
const b = { ...testAdapter([]), id: "beta", cadence: "0 2 * * 1", scraperSource: "PRS_INDIA" as const };
const result = { runId: "r1", status: "applied", heldReason: null, counts: { docs: 1, skipped: 0, proposals: 4, duplicates: 0, unchanged: 0, applied: 4, review: 0, failed: 0 } };

beforeEach(() => { vi.clearAllMocks(); alertCreate.mockResolvedValue({}); alertFind.mockResolvedValue(null); });
const zero = () => new ZeroItemsError("alpha", "run-9", [{ key: "doc-1", previousItems: 12 }]);

describe("processSourceSync", () => {
  it("runs the adapter named in the job, instrumented under its scraperSource", async () => {
    const run = vi.fn().mockResolvedValue(result);
    const r = await processSourceSync({ id: "j1", data: { adapterId: "beta" } }, { adapters: [a, b], runAdapter: run as never });
    expect(run).toHaveBeenCalledWith(b);
    expect(instrument).toHaveBeenCalledWith(expect.any(Function), { source: "PRS_INDIA", jobId: "j1" });
    expect(r).toMatchObject({ runId: "r1", recordsProcessed: 4 });
  });

  it("fails an unknown or missing adapter without retry and without running anything", async () => {
    const run = vi.fn();
    for (const data of [{ adapterId: "nope" }, {}, undefined]) {
      await expect(processSourceSync({ id: "j", data }, { adapters: [a], runAdapter: run as never })).rejects.toBeInstanceOf(UnrecoverableError);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("raises one zero-items alert with the run id and fails without retry", async () => {
    const run = vi.fn().mockRejectedValue(zero());
    const err = await processSourceSync({ id: "j2", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch((e) => e);
    expect(err).toBeInstanceOf(UnrecoverableError);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(false); // alerted here, not again by the dlq path
    expect(alertCreate).toHaveBeenCalledTimes(1);
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({
      rule: "updater.zero-items", severity: "critical", context: { adapterId: "alpha", runId: "run-9", docs: [{ key: "doc-1", previousItems: 12 }] },
    });
    expect(alertFind.mock.calls[0][0].where).toMatchObject({ rule: "updater.zero-items", resolvedAt: null, context: { path: ["adapterId"], equals: "alpha" } });
  });

  it("does not repeat an open zero-items alert", async () => {
    alertFind.mockResolvedValue({ id: "al-1" });
    const run = vi.fn().mockRejectedValue(zero());
    await expect(processSourceSync({ id: "j4", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never })).rejects.toBeInstanceOf(UnrecoverableError);
    expect(alertCreate).not.toHaveBeenCalled();
  });

  it("falls back to the dlq alert when the zero-items alert cannot be written", async () => {
    alertCreate.mockRejectedValue(new Error("db down"));
    const run = vi.fn().mockRejectedValue(zero());
    const err = await processSourceSync({ id: "j5", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch((e) => e);
    expect(err).toBeInstanceOf(UnrecoverableError);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(true);
  });

  it("raises one held-run alert when the run is held, and checks review alerts after every run", async () => {
    const run = vi.fn().mockResolvedValue({ ...result, status: "held", heldReason: "close 5 > max(3, 10% of 9)" });
    const review = vi.fn().mockResolvedValue(undefined);
    await processSourceSync({ id: "j6", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never, raiseReviewAlerts: review });
    expect(alertCreate).toHaveBeenCalledTimes(1);
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({ rule: "updater.held", severity: "warning", context: { adapterId: "alpha", runId: "r1" } });
    expect(review).toHaveBeenCalledTimes(1);
    alertFind.mockResolvedValue({ id: "al-1" });
    await processSourceSync({ id: "j7", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never, raiseReviewAlerts: review });
    expect(alertCreate).toHaveBeenCalledTimes(1);
  });

  it("does not fail the job when the review alert check or the held alert fails", async () => {
    alertCreate.mockRejectedValue(new Error("db down"));
    const run = vi.fn().mockResolvedValue({ ...result, status: "held", heldReason: "x" });
    const review = vi.fn().mockRejectedValue(new Error("db down"));
    await expect(processSourceSync({ id: "j8", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never, raiseReviewAlerts: review }))
      .resolves.toMatchObject({ runId: "r1" });
    const failing = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    await expect(processSourceSync({ id: "j9", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: failing as never, raiseReviewAlerts: review }))
      .rejects.toThrow("ECONNRESET");
    expect(review).toHaveBeenCalledTimes(2);
  });

  it("rethrows other errors unchanged so BullMQ retries them", async () => {
    const boom = new Error("ECONNRESET");
    const run = vi.fn().mockRejectedValue(boom);
    await expect(processSourceSync({ id: "j3", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never })).rejects.toBe(boom);
    expect(alertCreate).not.toHaveBeenCalled();
  });

  it("fails a schema violation without retry, and the dlq path alerts it", async () => {
    const run = vi.fn().mockRejectedValue(new AdapterSchemaError("alpha", "doc-1", "after.phone"));
    const err = await processSourceSync({ id: "j5", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch((e) => e);
    expect(err).toBeInstanceOf(UnrecoverableError);
    expect(err.message).toMatch(/after\.phone/);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(true);
  });
});

describe("deadLettered", () => {
  it("is true once attempts are used up, or at once for an unrecoverable error", () => {
    const e = new Error("x");
    expect(deadLettered({ attemptsMade: 2, opts: { attempts: 3 } }, e)).toBe(false);
    expect(deadLettered({ attemptsMade: 3, opts: { attempts: 3 } }, e)).toBe(true);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, new UnrecoverableError("unknown adapter: x"))).toBe(true);
  });
});

describe("registerSourceSchedules", () => {
  it("upserts one scheduler per adapter and removes only stale source-sync ones", async () => {
    const q = {
      upsertJobScheduler: vi.fn().mockResolvedValue({}),
      getJobSchedulers: vi.fn().mockResolvedValue([{ key: "source-sync:alpha" }, { key: "source-sync:gone" }, { key: "neo4j-reconcile" }]),
      removeJobScheduler: vi.fn().mockResolvedValue(true),
    };
    await registerSourceSchedules(q as never, [a, b]);
    expect(q.upsertJobScheduler.mock.calls).toEqual([
      ["source-sync:alpha", { pattern: "0 */6 * * *" }, { name: "run", data: { adapterId: "alpha" } }],
      ["source-sync:beta", { pattern: "0 2 * * 1" }, { name: "run", data: { adapterId: "beta" } }],
    ]);
    expect(q.removeJobScheduler.mock.calls).toEqual([["source-sync:gone"]]);
    expect(alertCreate).not.toHaveBeenCalled();
  });

  it("keeps going when one adapter fails to register, still removes stale ones, and raises one alert", async () => {
    const q = {
      upsertJobScheduler: vi.fn().mockRejectedValueOnce(new Error("Invalid cron")).mockResolvedValue({}),
      getJobSchedulers: vi.fn().mockResolvedValue([{ key: "source-sync:gone" }]),
      removeJobScheduler: vi.fn().mockResolvedValue(true),
    };
    await registerSourceSchedules(q as never, [a, b]);
    expect(q.upsertJobScheduler).toHaveBeenCalledTimes(2);
    expect(q.removeJobScheduler).toHaveBeenCalledWith("source-sync:gone");
    expect(alertCreate).toHaveBeenCalledTimes(1);
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({ rule: "updater.schedule", context: { failed: [{ key: "source-sync:alpha", error: "Invalid cron" }] } });
  });
});
