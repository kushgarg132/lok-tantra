import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { UnrecoverableError } from "bullmq";

const { alertCreate, alertFind, alertResolve, instrument, openCount, sourceFind } = vi.hoisted(() => ({
  alertResolve: vi.fn(),
  openCount: vi.fn(),
  sourceFind: vi.fn(),
  alertCreate: vi.fn(),
  alertFind: vi.fn(),
  instrument: vi.fn(async (fn: () => Promise<unknown>, _opts: unknown) => fn()),
}));
vi.mock("@/lib/etl/queue", () => ({ redisConnection: {} }));
vi.mock("@/lib/db", () => ({ prisma: { alertEvent: { create: alertCreate, findFirst: alertFind, updateMany: alertResolve }, changeProposal: { count: openCount }, source: { findUnique: sourceFind } } }));
vi.mock("@/lib/observability/instrumentation", () => ({ withJobInstrumentation: instrument }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { deadLettered, processSourceSync, registerSourceSchedules, retryDelay } from "@/worker/source-sync";
import { reviewQueuePauseAt } from "@/lib/updater/review";
import { ZeroItemsError } from "@/lib/updater/run";
import { AdapterSchemaError } from "@/lib/updater/contract";
import { RobotsDisallowedError } from "@/lib/updater/fetch";
import { testAdapter } from "@/lib/updater/__tests__/test-adapter";

const a = { ...testAdapter([]), id: "alpha", cadence: "0 */6 * * *" };
const b = { ...testAdapter([]), id: "beta", cadence: "0 2 * * 1", scraperSource: "PRS_INDIA" as const };
const result = { runId: "r1", status: "applied", heldReason: null, counts: { docs: 1, skipped: 0, proposals: 4, duplicates: 0, unchanged: 0, applied: 4, review: 0, failed: 0 } };

beforeEach(() => { vi.clearAllMocks(); alertCreate.mockResolvedValue({}); alertFind.mockResolvedValue(null); alertResolve.mockResolvedValue({ count: 0 }); });
const zero = () => new ZeroItemsError("alpha", "run-9", [{ key: "doc-1", previousItems: 12 }]);

describe("processSourceSync", () => {
  it("runs the adapter named in the job, instrumented under its scraperSource", async () => {
    const run = vi.fn().mockResolvedValue(result);
    const r = await processSourceSync({ id: "j1", data: { adapterId: "beta" } }, { adapters: [a, b], runAdapter: run as never });
    expect(run).toHaveBeenCalledWith(b);
    expect(instrument).toHaveBeenCalledWith(expect.any(Function), { source: "PRS_INDIA", jobId: "j1" });
    expect(r).toMatchObject({ runId: "r1", recordsProcessed: 4 });
  });

  it("Story 10.7: a scheduled run with nothing due is skipped; one queued by hand runs", async () => {
    const run = vi.fn().mockResolvedValue(result), due = vi.fn().mockResolvedValue(false), deps = { adapters: [{ ...a, due }], runAdapter: run as never };
    expect(await processSourceSync({ id: "j1", data: { adapterId: "alpha", scheduled: true } }, deps)).toEqual({ status: "idle" });
    expect(run).not.toHaveBeenCalled();
    await processSourceSync({ id: "j2", data: { adapterId: "alpha" } }, deps);
    due.mockResolvedValue(true);
    await processSourceSync({ id: "j3", data: { adapterId: "alpha", scheduled: true } }, deps);
    expect(run).toHaveBeenCalledTimes(2);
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

  it("Story 9.7 review: a 429 on any other adapter is retried after Retry-After, with no alert", async () => {
    const e = Object.assign(new Error("GET x failed: HTTP 429 (retry-after 120s)"), { httpStatus: 429, retryAfterSec: 120 });
    const err = await processSourceSync({ id: "j8", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: vi.fn().mockRejectedValue(e) as never }).catch((x) => x);
    expect(err).not.toBeInstanceOf(UnrecoverableError);
    expect(retryDelay(1, undefined, err)).toBe(120_000);
    expect(alertCreate).not.toHaveBeenCalled();
  });

  it("does not repeat an open zero-items alert", async () => {
    alertFind.mockResolvedValue({ id: "al-1" });
    const run = vi.fn().mockRejectedValue(zero());
    await expect(processSourceSync({ id: "j4", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never })).rejects.toBeInstanceOf(UnrecoverableError);
    expect(alertCreate).not.toHaveBeenCalled();
  });

  it("Story 5.9: a robots refusal, a 403, or a 429 on a finalOn429 adapter (Story 9.7) fails without retry, with one open fetch-refused alert per adapter", async () => {
    const refusals = [new RobotsDisallowedError("https://indiacode.gov.in/x"), Object.assign(new Error("GET x failed: HTTP 403"), { httpStatus: 403 }), Object.assign(new Error("GET x failed: HTTP 429 (retry-after 120s)"), { httpStatus: 429, retryAfterSec: 120 })];
    for (const e of refusals) {
      const err = await processSourceSync({ id: "j6", data: { adapterId: "alpha" } }, { adapters: [{ ...a, finalOn429: true }], runAdapter: vi.fn().mockRejectedValue(e) as never }).catch((x) => x);
      expect(err).toBeInstanceOf(UnrecoverableError);
      expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(false); // alerted here, not by the dlq path
    }
    expect(alertCreate).toHaveBeenCalledTimes(3); // alertFind answers "none open" in this test
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({ rule: "updater.fetch-refused", severity: "warning", context: { adapterId: "alpha", url: "https://indiacode.gov.in/x" } });
    expect(alertFind.mock.calls[0][0].where).toMatchObject({ rule: "updater.fetch-refused", resolvedAt: null, context: { path: ["adapterId"], equals: "alpha" } });

    vi.clearAllMocks(); alertFind.mockResolvedValue({ id: "al-2" });
    await expect(processSourceSync({ id: "j7", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: vi.fn().mockRejectedValue(refusals[0]) as never })).rejects.toBeInstanceOf(UnrecoverableError);
    expect(alertCreate).not.toHaveBeenCalled();

    // A 500 or a network error is retried as before.
    const e500 = Object.assign(new Error("HTTP 500"), { httpStatus: 500 });
    await expect(processSourceSync({ id: "j8", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: vi.fn().mockRejectedValue(e500) as never })).rejects.toBe(e500);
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

  it("Story 13.3: fails a schema violation without retry, with one open schema-mismatch alert per adapter", async () => {
    const run = vi.fn().mockRejectedValue(new AdapterSchemaError("alpha", "doc-1", "after.phone"));
    const err = await processSourceSync({ id: "j5", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch((e) => e);
    expect(err).toBeInstanceOf(UnrecoverableError);
    expect(err.message).toMatch(/after\.phone/);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(false); // alerted here, not by the dlq path
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({ rule: "updater.schema-mismatch", severity: "critical", context: { adapterId: "alpha", jobId: "j5" } });
    expect(alertResolve).not.toHaveBeenCalled();
    alertFind.mockResolvedValue({ id: "al-1" });
    await processSourceSync({ id: "j5b", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch(() => {});
    expect(alertCreate).toHaveBeenCalledTimes(1);
  });

  it("Story 13.3: the dlq path alerts a schema violation when its alert cannot be written", async () => {
    alertCreate.mockRejectedValue(new Error("db down"));
    const run = vi.fn().mockRejectedValue(new AdapterSchemaError("alpha", "doc-1", "after.phone"));
    const err = await processSourceSync({ id: "j5c", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never }).catch((e) => e);
    expect(deadLettered({ attemptsMade: 1, opts: { attempts: 3 } }, err)).toBe(true);
  });

  it("Story 13.3: a run that parses resolves the adapter's open schema-mismatch alert, and a failing resolve never fails the job", async () => {
    const run = vi.fn().mockResolvedValue(result);
    await processSourceSync({ id: "j5d", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never });
    expect(alertResolve.mock.calls[0][0].where).toMatchObject({ rule: "updater.schema-mismatch", resolvedAt: null, context: { path: ["adapterId"], equals: "alpha" } });
    alertResolve.mockRejectedValue(new Error("db down"));
    await expect(processSourceSync({ id: "j5e", data: { adapterId: "alpha" } }, { adapters: [a], runAdapter: run as never })).resolves.toMatchObject({ runId: "r1" });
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

  it("Story 9.2: registers no scheduler for an import-only adapter and removes one left from before", async () => {
    const q = {
      upsertJobScheduler: vi.fn().mockResolvedValue({}),
      getJobSchedulers: vi.fn().mockResolvedValue([{ key: "source-sync:beta" }]),
      removeJobScheduler: vi.fn().mockResolvedValue(true),
    };
    await registerSourceSchedules(q as never, [a, { ...b, importOnly: true }]);
    expect(q.upsertJobScheduler.mock.calls.map((c) => c[0])).toEqual(["source-sync:alpha"]);
    expect(q.removeJobScheduler.mock.calls).toEqual([["source-sync:beta"]]);
    vi.clearAllMocks();
    await registerSourceSchedules(q as never, [a, { ...b, manualOnly: true }]); // Story 5.9: queued by hand only
    expect(q.upsertJobScheduler.mock.calls.map((c) => c[0])).toEqual(["source-sync:alpha"]);
    expect(q.removeJobScheduler.mock.calls).toEqual([["source-sync:beta"]]);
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

describe("expansion pause (CV-NFR-14, Story 8.8)", () => {
  const exp = { ...a, expansion: true };
  const go = (adapter: typeof a, name?: string) => {
    const run = vi.fn().mockResolvedValue(result);
    return processSourceSync({ id: "j", name, data: { adapterId: "alpha" } }, { adapters: [adapter], runAdapter: run as never, raiseReviewAlerts: async () => {} }).then((r) => ({ r, run }));
  };
  afterEach(() => { delete process.env.REVIEW_QUEUE_PAUSE_AT; });

  it("pauses at 50 open items without a run, and runs at 49", async () => {
    openCount.mockResolvedValue(50);
    const paused = await go(exp, "run");
    expect(paused.r).toEqual({ status: "paused", openReview: 50 });
    expect(paused.run).not.toHaveBeenCalled();
    expect(instrument).not.toHaveBeenCalled();
    openCount.mockResolvedValue(49);
    expect((await go(exp, "run")).run).toHaveBeenCalledTimes(1);
  });

  it("never pauses other adapters", async () => {
    openCount.mockResolvedValue(500);
    expect((await go(a, "run")).run).toHaveBeenCalledTimes(1);
  });

  it("takes the limit from REVIEW_QUEUE_PAUSE_AT, 50 when it is not a whole number above 0", async () => {
    process.env.REVIEW_QUEUE_PAUSE_AT = "10";
    openCount.mockResolvedValue(10);
    expect((await go(exp)).r).toMatchObject({ status: "paused" });
    for (const v of ["x", "0", "-5", "1.5", ""]) { process.env.REVIEW_QUEUE_PAUSE_AT = v; expect(reviewQueuePauseAt()).toBe(50); }
  });
});

describe("permission lock (CV-NFR-13, Story 5.6)", () => {
  const locked = { ...a, requiresPermission: true };
  const go = (adapter: typeof a) => {
    const run = vi.fn().mockResolvedValue(result);
    return processSourceSync({ id: "j", name: "run", data: { adapterId: "alpha" } }, { adapters: [adapter], runAdapter: run as never, raiseReviewAlerts: async () => {} }).then((r) => ({ r, run }));
  };

  it("refuses without a run while the Source row is missing, pending or anything but granted", async () => {
    for (const row of [null, { permissionStatus: "pending" }, { permissionStatus: "unknown" }, { permissionStatus: "open" }]) {
      sourceFind.mockResolvedValueOnce(row);
      const { r, run } = await go(locked);
      expect(r).toMatchObject({ status: "locked", reason: expect.stringContaining("alpha: permission") });
      expect(run).not.toHaveBeenCalled();
    }
    expect(instrument).not.toHaveBeenCalled();
    expect(sourceFind).toHaveBeenCalledWith({ where: { name: "alpha" }, select: { permissionStatus: true } });
  });

  it("runs once permission is granted, and never asks for other adapters", async () => {
    sourceFind.mockResolvedValueOnce({ permissionStatus: "granted" });
    expect((await go(locked)).run).toHaveBeenCalledTimes(1);
    expect((await go(a)).run).toHaveBeenCalledTimes(1);
    expect(sourceFind).toHaveBeenCalledTimes(1);
  });
});

describe("import jobs (Story 8.8)", () => {
  const importMeta = { fileName: "roster.json", size: 2, sha256: "s", url: "https://example.org/x", key: "k1", uploadedBy: "admin-1" };
  let file: string;
  beforeEach(() => { file = join(mkdtempSync(join(tmpdir(), "lt-import-job-")), "u.json"); writeFileSync(file, "[]"); process.env.IMPORT_DIR = dirname(file); });
  afterEach(() => { rmSync(dirname(file), { recursive: true, force: true }); delete process.env.IMPORT_DIR; });
  const job = () => ({ id: "j", name: "import", data: { adapterId: "alpha", path: file, key: "k1", url: importMeta.url, contentType: "application/json", ext: "json", importMeta } });
  const deps = (run: unknown, adapter: typeof a & { expansion?: boolean } = a) => ({ adapters: [adapter], runAdapter: run as never, raiseReviewAlerts: async () => {} });

  it("runs the adapter on the file, even a paused expansion one, and deletes the file", async () => {
    openCount.mockResolvedValue(500);
    const run = vi.fn().mockResolvedValue(result);
    const exp = { ...a, expansion: true };
    await processSourceSync(job(), deps(run, exp));
    expect(run).toHaveBeenCalledWith(exp, { docs: [{ key: "k1", url: importMeta.url, body: "[]", contentType: "application/json" }], trigger: "import", importMeta });
    expect(existsSync(file)).toBe(false);
  });

  it("refuses an import of a locked adapter and still deletes the file", async () => {
    sourceFind.mockResolvedValueOnce({ permissionStatus: "pending" });
    const run = vi.fn();
    expect(await processSourceSync(job(), deps(run, { ...a, requiresPermission: true } as typeof a))).toMatchObject({ status: "locked" });
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(file)).toBe(false);
  });

  it("raises the held alert like a scheduled run", async () => {
    await processSourceSync(job(), deps(vi.fn().mockResolvedValue({ ...result, status: "held", heldReason: "rows 7 < 80% of 10 (k1)" })));
    expect(alertCreate.mock.calls[0][0].data).toMatchObject({ rule: "updater.held" });
  });

  it("deletes the file when the run fails", async () => {
    await expect(processSourceSync(job(), deps(vi.fn().mockRejectedValue(new Error("boom"))))).rejects.toThrow("boom");
    expect(existsSync(file)).toBe(false);
  });

  it("neither reads nor deletes a path outside IMPORT_DIR", async () => {
    process.env.IMPORT_DIR = join(dirname(file), "imports");
    const run = vi.fn();
    await expect(processSourceSync(job(), deps(run))).rejects.toBeInstanceOf(UnrecoverableError);
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(file)).toBe(true);
  });

  it("fails for good when the file is gone, e.g. a requeued import", async () => {
    rmSync(file);
    const run = vi.fn();
    const err = await processSourceSync(job(), deps(run)).catch((e) => e);
    expect(err).toBeInstanceOf(UnrecoverableError);
    expect(err.message).toBe("import file not readable (ENOENT), upload it again: roster.json");
    expect(run).not.toHaveBeenCalled();
  });
});

describe("retryDelay", () => {
  it("is exponential from 5 s, or the source's Retry-After when longer, at most a day", () => {
    const after = (retryAfterSec?: number) => Object.assign(new Error("HTTP 429"), { retryAfterSec });
    expect([1, 2, 3].map((n) => retryDelay(n, "source", new Error("x")))).toEqual([5000, 10_000, 20_000]);
    expect(retryDelay(1, "source", after())).toBe(5000);
    expect(retryDelay(1, "source", after(120))).toBe(120_000);
    expect(retryDelay(2, "source", after(1))).toBe(10_000);
    expect(retryDelay(1, "source", after(10 ** 9))).toBe(86_400_000);
  });
});
