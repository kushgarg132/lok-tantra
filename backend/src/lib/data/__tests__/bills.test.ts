import { describe, it, expect, vi } from "vitest";

const db = vi.hoisted(() => ({ bills: [] as Record<string, unknown>[], prov: [] as Record<string, unknown>[], ai: [] as Record<string, unknown>[], provArgs: null as unknown }));
vi.mock("@/lib/db", () => ({ prisma: {
  suppression: { findMany: async () => [] },
  bill: { findMany: async () => db.bills },
  dataProvenance: { findMany: async (a: unknown) => { db.provArgs = a; return db.prov; } },
  changeProposal: { findMany: async () => db.ai },
} }));

import { getBillsView } from "../bills";

const source = { name: "prs-bills", publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack" };

describe("getBillsView (Story 5.8, AC 5)", () => {
  it("gives each bill the source link and date of its latest provenance row; a bill without one has neither", async () => {
    // Rows as Postgres returns them for distinct + orderBy (entityId, fetchedAt desc): the first per bill is the latest.
    db.bills = [
      { id: "b1", title: "The A Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: new Date("2026-08-10T00:00:00Z"), status: "passed", summary: null, ministry: "Law and Justice" },
      { id: "b2", title: "The B Bill, 2026", type: "bill", introducedIn: "Rajya Sabha", introducedOn: null, status: "introduced", summary: null, ministry: null },
    ];
    db.prov = [
      { entityId: "b1", fetchedAt: new Date("2026-12-18T05:15:00Z"), rawData: { sourceUrl: "https://prsindia.org/billtrack/a" }, source },
    ];
    expect(await getBillsView()).toEqual([
      { ...db.bills[0], introducedOn: "2026-08-10", summaryAi: false, source: { publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack/a" }, lastUpdated: "2026-12-18T05:15:00.000Z" },
      { ...db.bills[1], introducedOn: null, summaryAi: false, source: null, lastUpdated: null },
    ]);
    expect(db.provArgs).toMatchObject({ distinct: ["entityId"], orderBy: [{ entityId: "asc" }, { fetchedAt: "desc" }] });
  });

  it("labels a summary AI-assisted only when an approved AI proposal wrote it", async () => {
    db.bills = [
      { id: "b1", title: "A", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "passed", summary: "Fed summary.", ministry: null },
      { id: "b2", title: "B", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "passed", summary: "Seeded text.", ministry: null },
    ];
    db.prov = [];
    db.ai = [{ entityId: "b1" }];
    expect((await getBillsView()).map((b) => b.summaryAi)).toEqual([true, false]);
  });
});
