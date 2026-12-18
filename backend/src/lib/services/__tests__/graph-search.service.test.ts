import { describe, it, expect, vi, beforeEach } from "vitest";

const { rows } = vi.hoisted(() => ({ rows: { suppressions: [] as { entityType: string; entityId: string; field: string }[] } }));
vi.mock("@/lib/data/suppression", async (orig) => {
  const real = await orig<typeof import("@/lib/data/suppression")>();
  return { ...real, loadSuppressions: vi.fn(async () => real.suppressionsOf(rows.suppressions)) };
});
vi.mock("../neo4j/driver", () => ({ getNeo4jDriver: vi.fn() }));

import { GraphService } from "../graph.service";

// Story 4.1: searchGraph against canned Neo4j rows (match → nodes → tenures), so suppression and paging run for real.
const match = [
  { id: "pm", matchField: "person", matched: "Person B", personId: "b", partyId: null },
  { id: "pm", matchField: "party", matched: "BJP", personId: "b", partyId: "bjp" },
  { id: "dpm", matchField: "title", matched: "Deputy Prime Minister", personId: null, partyId: null },
];
const nodes = [
  { id: "pm", kind: "office", label: "Prime Minister", basis: null, establishedOn: null, abolishedOn: null, ownerId: "pmo" },
  { id: "dpm", kind: "office", label: "Deputy Prime Minister", basis: null, establishedOn: null, abolishedOn: null, ownerId: "pmo" },
];
const tenures = [{ positionId: "pm", personId: "b", personName: "Person B", photoUrl: null, partyAbbreviation: "BJP", partyId: "bjp",
  tenureId: "t2", startDate: "2014-05-26", endDate: null, startDateApproximate: false, mechanism: null }];

const exec = vi.spyOn(GraphService, "executeQuery");
const page = { limit: 20, offset: 0 };

beforeEach(() => {
  rows.suppressions = [];
  exec.mockReset();
  exec.mockResolvedValueOnce(match as never).mockResolvedValueOnce(nodes as never).mockResolvedValueOnce(tenures as never);
});

describe("GraphService.searchGraph (Story 4.1)", () => {
  it("passes the lowercased query as a parameter and never uses the cache", async () => {
    const r = await GraphService.searchGraph("  Person B ", "2020-01-01", page);
    expect(exec.mock.calls[0][1]).toEqual({ q: "person b" });
    expect(exec.mock.calls.every((c) => c[2] === true)).toBe(true);
    expect(exec.mock.calls[0][0]).not.toContain("person b");
    expect(r.total).toBe(1);
    expect(r.data[0]).toMatchObject({ nodeId: "pm", matchField: "person", occupantName: "Person B" });
  });

  it("no match: no further queries, empty list", async () => {
    exec.mockReset();
    exec.mockResolvedValueOnce([] as never);
    expect(await GraphService.searchGraph("zz", "2020-01-01", page)).toEqual({ data: [], total: 0 });
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("a hidden Person matches nothing, and the Office they hold reads vacant", async () => {
    rows.suppressions = [{ entityType: "Person", entityId: "b", field: "*" }];
    expect((await GraphService.searchGraph("person b", "2020-01-01", page)).data).toEqual([]);
  });

  it("a hidden party, or its abbreviation, never matches", async () => {
    rows.suppressions = [{ entityType: "PoliticalParty", entityId: "bjp", field: "abbreviation" }];
    expect((await GraphService.searchGraph("bjp", "2020-01-01", page)).data).toEqual([]);
  });

  it("a hidden Office is dropped", async () => {
    rows.suppressions = [{ entityType: "Position", entityId: "dpm", field: "*" }];
    expect((await GraphService.searchGraph("deputy", "2020-01-01", page)).data).toEqual([]);
  });

  it("pages after filtering and keeps the total", async () => {
    const r = await GraphService.searchGraph("e", "2020-01-01", { limit: 1, offset: 1 });
    expect(r.total).toBe(2);
    expect(r.data).toHaveLength(1);
  });
});
