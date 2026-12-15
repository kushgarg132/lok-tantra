import { describe, it, expect, beforeAll, afterAll } from "vitest";
import neo4j, { type Driver } from "neo4j-driver";

// Runs only against a real Neo4j: NEO4J_TEST_URI=bolt://127.0.0.1:7688 NEO4J_TEST_PASSWORD=... npx vitest run <this file>
const uri = process.env.NEO4J_TEST_URI;

describe.skipIf(!uri)("GraphService temporal methods against a real Neo4j", () => {
  let driver: Driver;
  let GraphService: typeof import("@/lib/services/graph.service").GraphService;
  const p = `it-${Date.now()}-`;

  const write = async (cypher: string, params: Record<string, unknown> = {}) => {
    const s = driver.session();
    try { await s.run(cypher, params); } finally { await s.close(); }
  };

  beforeAll(async () => {
    process.env.NEO4J_URI = uri;
    process.env.NEO4J_PASSWORD = process.env.NEO4J_TEST_PASSWORD ?? "password";
    ({ GraphService } = await import("@/lib/services/graph.service"));
    driver = neo4j.driver(uri!, neo4j.auth.basic("neo4j", process.env.NEO4J_PASSWORD));
    await write(`
      CREATE (pres:Institution {id: $p + "pres", slug: $p + "president", name: "President of India"})
      CREATE (pmo:Institution {id: $p + "pmo", slug: "pm", name: "Prime Minister's Office", establishedOn: date("1947-08-15")})
      CREATE (far:Institution {id: $p + "far", slug: $p + "far", name: "Far Body"})
      CREATE (pres)-[:APPOINTS {basis: "Art. 75(1)"}]->(pmo)
      CREATE (far)-[:REPORTS_TO]->(pres)
      CREATE (pm:Position {id: $p + "pm", title: "Prime Minister", constitutionalBasis: "Art. 75"})-[:PART_OF]->(pmo)
      CREATE (dpm:Position {id: $p + "dpm", title: "Deputy Prime Minister"})-[:PART_OF]->(pmo)
      CREATE (a:Person {id: $p + "a", name: "Person A"})-[:HOLDS_POSITION {tenureId: $p + "t1", startDate: date("2004-05-22"), endDate: date("2014-05-25"), startDateApproximate: false}]->(pm)
      CREATE (b:Person {id: $p + "b", name: "Person B", photoUrl: "https://x/b.jpg"})-[:HOLDS_POSITION {tenureId: $p + "t2", startDate: date("2014-05-26"), startDateApproximate: false, mechanism: "appointed"}]->(pm)
      CREATE (b)-[:BELONGS_TO]->(:Party {id: $p + "bjp", abbreviation: "BJP"})
    `, { p });
  });
  afterAll(async () => {
    await write("MATCH (n) WHERE n.id STARTS WITH $p DETACH DELETE n", { p });
    await driver.close();
    const { closeNeo4jDriver } = await import("@/lib/neo4j/driver");
    await closeNeo4jDriver();
  });

  it("current subgraph centers on the PM and resolves the occupant", async () => {
    const g = await GraphService.getTemporalSubgraph("2025-01-01", 1);
    const ids = g.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining([p + "pmo", p + "pres", p + "pm", p + "dpm"]));
    expect(ids).not.toContain(p + "far"); // 2 hops away, depth 1
    expect(g.rootId).toBe(p + "pmo");
    expect(g.nodes.find((n) => n.id === p + "pm")).toMatchObject({
      state: "occupied", personId: p + "b", photoUrl: "https://x/b.jpg", partyAbbreviation: "BJP", partyTagSlot: null,
      tenureStartDate: "2014-05-26", constitutionalBasis: "75",
    });
    expect(g.edges.map((e) => e.type).sort()).toEqual(["appoints", "part_of", "part_of"]);
    expect(g.tenures).toHaveLength(2);
    expect((await GraphService.getTemporalSubgraph("2025-01-01", 2)).nodes.map((n) => n.id)).toContain(p + "far");
  });

  it("historical subgraph resolves the earlier occupant and not-established", async () => {
    const g = await GraphService.getTemporalSubgraph("2010-01-01", 2);
    expect(g.nodes.find((n) => n.id === p + "pm")).toMatchObject({ state: "occupied", personId: p + "a", partyAbbreviation: null });
    const early = await GraphService.getTemporalSubgraph("1940-01-01", 2);
    expect(early.nodes.find((n) => n.id === p + "pmo")?.state).toBe("not-established");
  });

  it("expand is one hop: the vacant neighbor, not the neighbors' other offices; null for unknown", async () => {
    const g = await GraphService.expandNode(p + "pmo", "2025-01-01");
    expect(g?.nodes.find((n) => n.id === p + "dpm")).toMatchObject({ state: "vacant", personId: null });
    const fromOffice = await GraphService.expandNode(p + "dpm", "2025-01-01");
    expect(fromOffice?.nodes.map((n) => n.id).sort()).toEqual([p + "dpm", p + "pmo"].sort());
    expect(await GraphService.expandNode(p + "missing", "2025-01-01")).toBeNull();
  });
});
