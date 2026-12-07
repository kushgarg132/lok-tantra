import { describe, it, expect, vi, beforeEach } from "vitest";

const { queueAdd, alertCreate, logSpy } = vi.hoisted(() => ({
  queueAdd: vi.fn(),
  alertCreate: vi.fn(),
  logSpy: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("bullmq", () => ({
  Queue: vi.fn().mockImplementation((name: string) => ({ name, add: queueAdd })),
  Worker: vi.fn(),
}));
vi.mock("@/lib/etl/queue", () => ({ redisConnection: {} }));
vi.mock("@/lib/db", () => ({ prisma: { alertEvent: { create: alertCreate } } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => logSpy }));

import { applyTenureEvent, UPSERT_TENURE_CYPHER, DELETE_TENURE_CYPHER } from "@/lib/neo4j/tenure-sync";
import { buildTenureEvent, publishTenureSync } from "@/lib/neo4j/sync-queue";
import { shouldMoveToDlq, moveToDlq } from "@/worker/neo4j-sync";
import type { Neo4jSyncEvent } from "@/types/power-explorer";

const tenure = {
  id: "t1",
  personId: "p1",
  positionId: "pos1",
  startDate: new Date("2024-06-09T00:00:00Z"),
  endDate: null,
  startDateApproximate: false,
  mechanism: "appointed",
};

beforeEach(() => { vi.clearAllMocks(); });

describe("buildTenureEvent / publishTenureSync", () => {
  it("builds an upsert event with date-only strings", () => {
    const e = buildTenureEvent("upsert", tenure);
    expect(e).toMatchObject({
      action: "upsert",
      entityType: "tenure",
      entityId: "t1",
      data: { personId: "p1", positionId: "pos1", startDate: "2024-06-09", endDate: null, startDateApproximate: false, mechanism: "appointed" },
    });
    expect(typeof e.timestamp).toBe("string");
  });

  it("builds a delete event without data", () => {
    const e = buildTenureEvent("delete", { id: "t1" });
    expect(e).toMatchObject({ action: "delete", entityType: "tenure", entityId: "t1" });
    expect(e.data).toBeUndefined();
  });

  it("publishes fire-and-forget and swallows queue errors", async () => {
    queueAdd.mockRejectedValueOnce(new Error("redis down"));
    expect(() => publishTenureSync("upsert", tenure)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(queueAdd).toHaveBeenCalledWith("tenure", expect.objectContaining({ entityId: "t1" }));
    expect(logSpy.error).toHaveBeenCalled();
  });
});

describe("applyTenureEvent", () => {
  const upsert = buildTenureEvent("upsert", tenure);

  it("runs the upsert Cypher with tenure params", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await expect(applyTenureEvent(run, upsert)).resolves.toBe("applied");
    expect(run).toHaveBeenCalledWith(UPSERT_TENURE_CYPHER, {
      tenureId: "t1", personId: "p1", positionId: "pos1",
      startDate: "2024-06-09", endDate: null, startDateApproximate: false, mechanism: "appointed",
    });
    expect(UPSERT_TENURE_CYPHER).not.toMatch(/\bCREATE\b/);
  });

  it("runs the delete Cypher", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await applyTenureEvent(run, buildTenureEvent("delete", { id: "t1" }));
    expect(run).toHaveBeenCalledWith(DELETE_TENURE_CYPHER, { tenureId: "t1" });
  });

  it("is idempotent: same event twice issues the same MERGE", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await applyTenureEvent(run, upsert);
    await applyTenureEvent(run, upsert);
    expect(run.mock.calls[0]).toEqual(run.mock.calls[1]);
  });

  it("propagates a transient Neo4j failure so BullMQ retries", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("ServiceUnavailable"));
    await expect(applyTenureEvent(run, upsert)).rejects.toThrow("ServiceUnavailable");
  });

  it("skips non-tenure events without touching Neo4j", async () => {
    const run = vi.fn();
    const e: Neo4jSyncEvent = { action: "upsert", entityType: "person", entityId: "p1", timestamp: "x" };
    await expect(applyTenureEvent(run, e)).resolves.toBe("skipped");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects an upsert missing required data", async () => {
    const run = vi.fn();
    const e: Neo4jSyncEvent = { action: "upsert", entityType: "tenure", entityId: "t1", timestamp: "x", data: {} };
    await expect(applyTenureEvent(run, e)).rejects.toThrow(/missing/);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("DLQ routing", () => {
  const job = (attemptsMade: number) => ({ id: "j1", attemptsMade, opts: { attempts: 3 }, data: buildTenureEvent("delete", { id: "t1" }) });

  it("does not dead-letter before the 3rd failure", () => {
    expect(shouldMoveToDlq(job(1))).toBe(false);
    expect(shouldMoveToDlq(job(2))).toBe(false);
  });

  it("dead-letters after 3 failures, writes an alert, logs at error", async () => {
    expect(shouldMoveToDlq(job(3))).toBe(true);
    await moveToDlq(job(3), new Error("boom"));
    expect(queueAdd).toHaveBeenCalledWith("dead-event", expect.objectContaining({ originalJobId: "j1", errorMessage: "boom" }));
    expect(alertCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ rule: "dlq.neo4j-sync", severity: "critical" }) });
    expect(logSpy.error).toHaveBeenCalled();
  });
});
