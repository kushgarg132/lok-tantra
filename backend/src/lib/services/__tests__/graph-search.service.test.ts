import { describe, it, expect, vi, beforeEach } from "vitest";

const { rows } = vi.hoisted(() => ({ rows: { suppressions: [] as { entityType: string; entityId: string; field: string }[] } }));
vi.mock("@/lib/data/suppression", async (orig) => {
  const real = await orig<typeof import("@/lib/data/suppression")>();
  return { ...real, loadSuppressions: vi.fn(async () => real.suppressionsOf(rows.suppressions)) };
});
vi.mock("../neo4j/driver", () => ({ getNeo4jDriver: vi.fn() }));

import { GraphService } from "../graph.service";

// Story 4.1: searchGraph against a fake Neo4j that answers each query as the real Cypher would, so the matching,
// suppression and paging run for real.
const people = [{ id: "b", name: "Person B", parties: [{ id: "bjp", abbreviation: "BJP", name: "Bharatiya Janata Party" }, { id: "inc", abbreviation: "INC", name: "Indian National Congress" }] }];
const positions = [{ id: "pm", title: "Prime Minister" }, { id: "dpm", title: "Deputy Prime Minister" }];
const holds = [{ personId: "b", positionId: "pm" }];
const owners = [{ source: "pm", target: "pmo" }, { source: "dpm", target: "pmo" }, { source: "dpm", target: "zz-board" }];
const nodes = positions.map((p) => ({ id: p.id, kind: "office", label: p.title, basis: null, establishedOn: null, abolishedOn: null, ownerId: "pmo" }));
// Party is head(collect(abbreviation)) ordered by abbreviation: BJP.
const tenures = [{ positionId: "pm", personId: "b", personName: "Person B", photoUrl: null, partyAbbreviation: "BJP", partyId: "bjp",
  tenureId: "t2", startDate: "2014-05-26", endDate: null, startDateApproximate: false, mechanism: null }];

function fakeNeo4j(cypher: string, params: Record<string, any>) {
  const has = (t: string) => t.toLowerCase().includes(params.q);
  if (cypher.includes("UNION ALL")) return [
    ...positions.filter((p) => has(p.title)).map((p) => ({ id: p.id, matchField: "title", matched: p.title, personId: null, partyId: null })),
    ...holds.flatMap((h) => {
      const p = people.find((x) => x.id === h.personId)!;
      return [
        ...(has(p.name) ? [{ id: h.positionId, matchField: "person", matched: p.name, personId: p.id, partyId: null }] : []),
        ...p.parties.filter((y) => has(y.name) || has(y.abbreviation))
          .map((y) => ({ id: h.positionId, matchField: "party", matched: has(y.abbreviation) ? y.abbreviation : y.name, personId: p.id, partyId: y.id })),
      ];
    }),
  ];
  if (cypher.includes("HOLDS_POSITION") && cypher.includes("startDate")) return tenures.filter((t) => params.ids.includes(t.positionId));
  if (cypher.includes("PART_OF]->(b:Institution)")) return owners.filter((e) => params.ids.includes(e.source)).map((e) => ({ ...e, rel: "PART_OF", basis: null }));
  return nodes.filter((n) => params.ids.includes(n.id));
}

const exec = vi.spyOn(GraphService, "executeQuery");
const page = { limit: 20, offset: 0 };

beforeEach(() => {
  rows.suppressions = [];
  exec.mockReset();
  exec.mockImplementation((async (c: string, p: Record<string, any>) => fakeNeo4j(c, p)) as never);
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
    expect(await GraphService.searchGraph("zz", "2020-01-01", page)).toEqual({ data: [], total: 0 });
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("a hidden Person matches nothing, and the Office they hold reads vacant", async () => {
    rows.suppressions = [{ entityType: "Person", entityId: "b", field: "*" }];
    expect((await GraphService.searchGraph("person b", "2020-01-01", page)).data).toEqual([]);
    expect((await GraphService.searchGraph("prime minister", "2020-01-01", page)).data[0]).toMatchObject({ nodeId: "pm", state: "vacant", occupantName: null });
  });

  it("a party matches only as the party the card shows; hidden, it never matches", async () => {
    expect((await GraphService.searchGraph("bjp", "2020-01-01", page)).data).toMatchObject([{ nodeId: "pm", matchField: "party", partyAbbreviation: "BJP" }]);
    expect((await GraphService.searchGraph("inc", "2020-01-01", page)).data).toEqual([]); // also BELONGS_TO INC, card shows BJP
    rows.suppressions = [{ entityType: "PoliticalParty", entityId: "bjp", field: "abbreviation" }];
    expect((await GraphService.searchGraph("bjp", "2020-01-01", page)).data).toEqual([]);
    expect((await GraphService.searchGraph("bharatiya", "2020-01-01", page)).data).toEqual([]);
  });

  it("a hidden Office is dropped, also when it is PART_OF a hidden Institution that is not its first owner", async () => {
    rows.suppressions = [{ entityType: "Position", entityId: "dpm", field: "*" }];
    expect((await GraphService.searchGraph("deputy", "2020-01-01", page)).data).toEqual([]);
    rows.suppressions = [{ entityType: "Institution", entityId: "zz-board", field: "*" }];
    expect((await GraphService.searchGraph("deputy", "2020-01-01", page)).data).toEqual([]);
    expect((await GraphService.searchGraph("prime minister", "2020-01-01", page)).data.map((x) => x.nodeId)).toEqual(["pm"]);
  });

  it("pages after filtering and keeps the total", async () => {
    const r = await GraphService.searchGraph("minister", "2020-01-01", { limit: 1, offset: 1 });
    expect(r.total).toBe(2);
    expect(r.data.map((x) => x.nodeId)).toEqual(["pm"]); // both word starts: Deputy…, then Prime…
  });
});
