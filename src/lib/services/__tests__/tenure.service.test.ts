import { describe, it, expect, vi, beforeEach } from "vitest";

const { publish, tenureDb } = vi.hoisted(() => ({
  publish: vi.fn(),
  tenureDb: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUniqueOrThrow: vi.fn() },
}));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: publish }));
vi.mock("@/lib/db", () => ({ prisma: { tenure: tenureDb } }));

import { createTenure, updateTenure, deleteTenure } from "@/lib/services/tenure.service";

const row = { id: "t1", personId: "p1", positionId: "pos1", startDate: new Date("2024-06-09"), endDate: null, startDateApproximate: false, mechanism: "appointed" };

beforeEach(() => { vi.clearAllMocks(); });

describe("tenure.service", () => {
  it("publishes an upsert after create", async () => {
    tenureDb.create.mockResolvedValue(row);
    await createTenure({ personId: "p1", positionId: "pos1", startDate: row.startDate });
    expect(publish).toHaveBeenCalledWith("upsert", row);
  });

  it("publishes an upsert after update", async () => {
    tenureDb.findUniqueOrThrow.mockResolvedValue({ startDate: row.startDate, endDate: null });
    tenureDb.update.mockResolvedValue({ ...row, endDate: new Date("2025-01-01") });
    await updateTenure("t1", { endDate: new Date("2025-01-01") });
    expect(publish).toHaveBeenCalledWith("upsert", expect.objectContaining({ id: "t1" }));
  });

  it("publishes a delete after delete", async () => {
    tenureDb.delete.mockResolvedValue(row);
    await deleteTenure("t1");
    expect(publish).toHaveBeenCalledWith("delete", { id: "t1" });
  });

  it("does not publish when the write fails", async () => {
    tenureDb.create.mockRejectedValue(new Error("unique violation"));
    await expect(createTenure({ personId: "p1", positionId: "pos1", startDate: row.startDate })).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  });

  it("rejects an end date before the start date, without writing", async () => {
    await expect(createTenure({ personId: "p1", positionId: "pos1", startDate: row.startDate, endDate: new Date("2020-01-01") })).rejects.toThrow(/before startDate/);
    tenureDb.findUniqueOrThrow.mockResolvedValue({ startDate: row.startDate, endDate: null });
    await expect(updateTenure("t1", { endDate: new Date("2020-01-01") })).rejects.toThrow(/before startDate/);
    expect(tenureDb.create).not.toHaveBeenCalled();
    expect(tenureDb.update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("rejects an invalid date", async () => {
    await expect(createTenure({ personId: "p1", positionId: "pos1", startDate: "not-a-date" })).rejects.toThrow(/not a valid date/);
  });
});
