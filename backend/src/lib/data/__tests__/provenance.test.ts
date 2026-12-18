import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({ suppression: { findMany: async () => [] }, tenure: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { buildProvenance, tenureProvenance } from "../provenance";

const NOW = new Date("2026-12-16T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const WD = { id: "s1", name: "wikidata-offices", publisher: "Wikidata", url: "https://www.wikidata.org", licence: "CC0 1.0 Universal", permissionStatus: "open" };

beforeEach(() => { vi.clearAllMocks(); });

describe("buildProvenance (P1)", () => {
  it("builds the P1 shape with ISO dates", () => {
    expect(buildProvenance(WD, null, daysAgo(1))).toEqual({
      source: { id: "s1", publisher: "Wikidata", url: "https://www.wikidata.org", licence: "CC0 1.0 Universal" },
      sourceUpdated: null, lastChecked: daysAgo(1).toISOString(),
    });
  });

  it("Story 9.2: links the row's own document when it has one", () => {
    expect(buildProvenance(WD, null, daysAgo(1), "https://pib.gov.in/PressReleasePage.aspx?PRID=1")?.source.url).toBe("https://pib.gov.in/PressReleasePage.aspx?PRID=1");
    expect(buildProvenance(WD, null, daysAgo(1), null)?.source.url).toBe("https://www.wikidata.org");
  });

  it("is null without a Source or a check (hand-entered or seeded Facts)", () => {
    expect(buildProvenance(null, null, daysAgo(1))).toBeNull();
    expect(buildProvenance(WD, null, null)).toBeNull();
  });

  it("makes no licence claim while permission is pending", () => {
    expect(buildProvenance({ ...WD, permissionStatus: "pending" }, null, NOW)?.source.licence).toBe("licence not stated");
  });

  it("makes no licence claim for an unregistered Source, and names it by its id", () => {
    const p = buildProvenance({ ...WD, publisher: null, licence: "CC BY 4.0", permissionStatus: "unknown" }, null, NOW);
    expect(p?.source).toMatchObject({ publisher: "wikidata-offices", licence: "licence not stated" });
  });
});

describe("tenureProvenance", () => {
  it("one selective query; freshness from the Position's Layer and Tier", async () => {
    prisma.tenure.findMany.mockResolvedValue([
      { id: "a", sourceUpdatedAt: null, lastCheckedAt: daysAgo(3), source: WD, position: { layer: "UNION", tier: "A" } },
      { id: "b", sourceUpdatedAt: null, lastCheckedAt: daysAgo(31), source: WD, position: { layer: "STATE", tier: "B" } },
      { id: "c", sourceUpdatedAt: null, lastCheckedAt: daysAgo(200), source: WD, position: { layer: "DISTRICT", tier: "A" } },
      { id: "d", sourceUpdatedAt: null, lastCheckedAt: null, source: null, position: { layer: "UNION", tier: "A" } },
    ]);
    const m = await tenureProvenance(["a", "b", "c", "d"], NOW);
    expect(prisma.tenure.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.tenure.findMany.mock.calls[0][0].select.source).toEqual({ select: expect.any(Object) });
    expect(Array.from(m.entries()).map(([id, v]) => [id, v.freshness, v.provenance === null])).toEqual([
      ["a", "fresh", false], ["b", "flagged", false], ["c", "hidden", false], ["d", "flagged", true],
    ]);
  });

  it("refuses to guess a rule for a Position without layer or tier", async () => {
    prisma.tenure.findMany.mockResolvedValue([{ id: "a", sourceUpdatedAt: null, lastCheckedAt: NOW, source: WD, position: { layer: null, tier: "A" } }]);
    await expect(tenureProvenance(["a"], NOW)).rejects.toThrow("no layer/tier");
  });

  it("does not query for no ids", async () => {
    expect((await tenureProvenance([])).size).toBe(0);
    expect(prisma.tenure.findMany).not.toHaveBeenCalled();
  });
});
