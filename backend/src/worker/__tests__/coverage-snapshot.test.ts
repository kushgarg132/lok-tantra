import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ save: vi.fn(), findFirst: vi.fn(), purge: vi.fn(), draw: vi.fn() }));
vi.mock("@/lib/data/audit-sample", () => ({ drawAuditSamples: m.draw }));
vi.mock("@/lib/data/gap", () => ({ purgeGapQuestions: m.purge }));
vi.mock("@/lib/etl/queue", () => ({ redisConnection: {} }));
vi.mock("@/lib/db", () => ({ prisma: { coverageSnapshot: { findFirst: m.findFirst } } }));
vi.mock("@/lib/data/coverage", () => ({ saveCoverageSnapshot: m.save }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { processCoverageSnapshot, scheduleCoverageSnapshot, SNAPSHOT_JOB, SNAPSHOT_SCHEDULE } from "@/worker/coverage-snapshot";

beforeEach(() => { vi.clearAllMocks(); m.draw.mockResolvedValue([]); });
const queue = () => ({ upsertJobScheduler: vi.fn().mockResolvedValue({}), add: vi.fn().mockResolvedValue({}) });

describe("coverage-snapshot job (Story 13.1, D36)", () => {
  it("writes one snapshot through lib/data/coverage", async () => {
    const now = new Date("2026-12-21T22:00:00Z");
    m.save.mockResolvedValue({ generatedAt: now.toISOString(), layers: [{ layer: "PARLIAMENT", positions: 790, vacant: 0, covered: 1 }], tiers: [], states: [] });
    expect(await processCoverageSnapshot(now)).toEqual({ generatedAt: now.toISOString() });
    expect(m.save).toHaveBeenCalledWith(now);
    expect(m.purge).toHaveBeenCalledWith(now); // Story 12.6
  });

  it("then draws the month's audit samples (Story 13.2); a failed draw fails the job, with the snapshot written", async () => {
    const now = new Date("2026-12-31T22:00:00Z");
    m.save.mockResolvedValue({ generatedAt: now.toISOString(), layers: [], tiers: [], states: [] });
    m.draw.mockRejectedValue(new Error("db down"));
    await expect(processCoverageSnapshot(now)).rejects.toThrow("db down");
    expect(m.save).toHaveBeenCalled();
    expect(m.draw).toHaveBeenCalledWith(now);
  });

  it("a failed write fails the job (BullMQ retries, then the dlq alert)", async () => {
    m.save.mockRejectedValue(new Error("db down"));
    await expect(processCoverageSnapshot()).rejects.toThrow("db down");
  });

  it("schedules daily in Indian time; queues one at once only when no snapshot exists", async () => {
    expect(SNAPSHOT_SCHEDULE).toEqual({ pattern: "30 3 * * *", tz: "Asia/Kolkata" });
    const q = queue();
    m.findFirst.mockResolvedValue(null);
    await scheduleCoverageSnapshot(q as never);
    expect(q.upsertJobScheduler).toHaveBeenCalledWith("coverage-snapshot-daily", SNAPSHOT_SCHEDULE, { name: SNAPSHOT_JOB });
    expect(q.add).toHaveBeenCalledWith(SNAPSHOT_JOB, {});
    const q2 = queue();
    m.findFirst.mockResolvedValue({ id: "s1" });
    await scheduleCoverageSnapshot(q2 as never);
    expect(q2.add).not.toHaveBeenCalled();
  });
});
