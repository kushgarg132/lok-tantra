import { describe, it, expect, vi } from "vitest";

const db = vi.hoisted(() => ({ bills: [] as Record<string, unknown>[], prov: [] as Record<string, unknown>[] }));
vi.mock("@/lib/db", () => ({ prisma: {
  suppression: { findMany: async () => [] },
  bill: { findMany: async () => db.bills },
  dataProvenance: { findMany: async () => db.prov },
} }));

import { getBillsView } from "../bills";

const source = { name: "prs-bills", publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack" };

describe("getBillsView (Story 5.8, AC 5)", () => {
  it("gives each bill the source link and date of its latest provenance row; a bill without one has neither", async () => {
    db.bills = [
      { id: "b1", title: "The A Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: new Date("2026-08-10T00:00:00Z"), status: "passed", summary: null, ministry: "Law and Justice" },
      { id: "b2", title: "The B Bill, 2026", type: "bill", introducedIn: "Rajya Sabha", introducedOn: null, status: "introduced", summary: null, ministry: null },
    ];
    db.prov = [
      { entityId: "b1", fetchedAt: new Date("2026-12-18T05:15:00Z"), rawData: { sourceUrl: "https://prsindia.org/billtrack/a" }, source },
      { entityId: "b1", fetchedAt: new Date("2026-08-11T05:15:00Z"), rawData: { sourceUrl: "https://prsindia.org/billtrack/old" }, source },
    ];
    expect(await getBillsView()).toEqual([
      { ...db.bills[0], introducedOn: "2026-08-10", source: { publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack/a" }, lastUpdated: "2026-12-18T05:15:00.000Z" },
      { ...db.bills[1], introducedOn: null, source: null, lastUpdated: null },
    ]);
  });
});
