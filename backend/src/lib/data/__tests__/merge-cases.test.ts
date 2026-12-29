import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { mergeCases } from "../../../../prisma/merge-cases";

const count = (n: number) => ({ count: vi.fn().mockResolvedValue(n) });
function db(hidden: number) {
  const tx = {
    landmarkCase: { findMany: vi.fn().mockResolvedValue([{ id: "old", name: "Old" }, { id: "new", name: "New" }]), update: vi.fn(), deleteMany: vi.fn() },
    suppression: count(hidden), externalId: count(0), dataProvenance: count(0), entityEvent: count(0),
  };
  return { tx, prisma: { $transaction: (run: (t: typeof tx) => unknown) => run(tx) } as unknown as PrismaClient };
}
const notes = [{ name: "New", was: ["Old"], year: 1967, citation: "x", summary: "s", articles: ["13"] }];

describe("merging a case stored twice", () => {
  it("keeps the row with the right name and removes the other", async () => {
    const { tx, prisma } = db(0);
    await mergeCases(prisma, notes);
    expect(tx.landmarkCase.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["old"] } } });
    expect(tx.landmarkCase.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "new" } }));
  });
  it("stops, and removes nothing, when a hidden fact names the duplicate", async () => {
    const { tx, prisma } = db(1);
    await expect(mergeCases(prisma, notes)).rejects.toThrow("name a duplicate row (old)");
    expect(tx.landmarkCase.deleteMany).not.toHaveBeenCalled();
  });
});
