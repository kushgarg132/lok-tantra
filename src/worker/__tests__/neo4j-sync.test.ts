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

import { applyTenureEvent, reconcileTenures, UPSERT_TENURE_CYPHER, DELETE_TENURE_CYPHER, DELETE_STALE_TENURES_CYPHER } from "@/lib/neo4j/tenure-sync";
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
  const row = { ...tenure, person: { name: "Narendra Modi", photoUrl: null }, position: { title: "Prime Minister", constitutionalBasis: "Art. 75" } };
  const upsert = buildTenureEvent("upsert", tenure);
  const params = {
    tenureId: "t1", personId: "p1", personName: "Narendra Modi", personPhotoUrl: null, positionId: "pos1", positionTitle: "Prime Minister", positionBasis: "Art. 75",
    startDate: "2024-06-09", endDate: null, startDateApproximate: false, mechanism: "appointed",
  };

  it("re-reads the row and runs the upsert Cypher with its values", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const load = vi.fn().mockResolvedValue(row);
    await expect(applyTenureEvent(run, upsert, load)).resolves.toBe("applied");
    expect(load).toHaveBeenCalledWith("t1");
    expect(run).toHaveBeenCalledWith(UPSERT_TENURE_CYPHER, params);
    expect(UPSERT_TENURE_CYPHER).not.toMatch(/\bCREATE\b/);
  });

  it("deletes the edge when the row is gone, even for a stale upsert event", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await applyTenureEvent(run, upsert, vi.fn().mockResolvedValue(null));
    expect(run).toHaveBeenCalledWith(DELETE_TENURE_CYPHER, { tenureId: "t1" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("writes the current row, not a stale event payload", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const newer = { ...row, endDate: new Date("2025-01-31T00:00:00Z") };
    await applyTenureEvent(run, upsert, vi.fn().mockResolvedValue(newer));
    expect(run).toHaveBeenCalledWith(UPSERT_TENURE_CYPHER, { ...params, endDate: "2025-01-31" });
  });

  it("is idempotent: same event twice issues the same MERGE", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const load = vi.fn().mockResolvedValue(row);
    await applyTenureEvent(run, upsert, load);
    await applyTenureEvent(run, upsert, load);
    expect(run.mock.calls[0]).toEqual(run.mock.calls[1]);
  });

  it("propagates a transient Neo4j failure so BullMQ retries", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("ServiceUnavailable"));
    await expect(applyTenureEvent(run, upsert, vi.fn().mockResolvedValue(row))).rejects.toThrow("ServiceUnavailable");
  });

  it("skips non-tenure events without touching Neo4j", async () => {
    const run = vi.fn();
    const load = vi.fn();
    const e: Neo4jSyncEvent = { action: "upsert", entityType: "person", entityId: "p1", timestamp: "x" };
    await expect(applyTenureEvent(run, e, load)).resolves.toBe("skipped");
    expect(run).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });
});

describe("reconcileTenures", () => {
  it("upserts every row, then deletes edges with no row", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const row = { ...tenure, person: { name: "A", photoUrl: null }, position: { title: "B", constitutionalBasis: null } };
    await reconcileTenures(run, [row, { ...row, id: "t2" }]);
    expect(run).toHaveBeenCalledTimes(3);
    expect(run).toHaveBeenLastCalledWith(DELETE_STALE_TENURES_CYPHER, { tenureIds: ["t1", "t2"] });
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

  it("still writes the alert when the DLQ write fails", async () => {
    queueAdd.mockRejectedValueOnce(new Error("redis down"));
    await moveToDlq(job(3), new Error("boom"));
    expect(alertCreate).toHaveBeenCalled();
    expect(logSpy.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ dlqWritten: false, alertWritten: true }));
  });
});
