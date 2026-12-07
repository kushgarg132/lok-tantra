import { describe, it, expect, beforeAll, afterAll } from "vitest";
import neo4j, { type Driver } from "neo4j-driver";
import { applyTenureEvent, type RunCypher } from "@/lib/neo4j/tenure-sync";
import { buildTenureEvent } from "@/lib/neo4j/tenure-event";

// Runs only against a real Neo4j: NEO4J_TEST_URI=bolt://127.0.0.1:7688 NEO4J_TEST_PASSWORD=... npm test
const uri = process.env.NEO4J_TEST_URI;

describe.skipIf(!uri)("neo4j-sync against a real Neo4j", () => {
  let driver: Driver;
  const prefix = `it-${Date.now()}-`;
  const ids = { tenure: `${prefix}t1`, person: `${prefix}p1`, pos1: `${prefix}pos1`, pos2: `${prefix}pos2` };

  const run: RunCypher = async (cypher, params) => {
    const s = driver.session();
    try { return await s.executeWrite((tx) => tx.run(cypher, params)); } finally { await s.close(); }
  };
  const edges = async () => {
    const s = driver.session();
    try {
      const r = await s.run(
        "MATCH (p:Person)-[r:HOLDS_POSITION {tenureId: $t}]->(pos:Position) RETURN p.id AS person, pos.id AS pos, toString(r.startDate) AS start, r.endDate AS end, r.mechanism AS mechanism",
        { t: ids.tenure },
      );
      return r.records.map((x) => x.toObject());
    } finally { await s.close(); }
  };
  const tenure = (positionId: string, endDate: Date | null = null) => ({
    id: ids.tenure, personId: ids.person, positionId, startDate: new Date("2024-06-09"), endDate, startDateApproximate: false, mechanism: "appointed",
  });

  beforeAll(() => {
    driver = neo4j.driver(uri!, neo4j.auth.basic(process.env.NEO4J_TEST_USER ?? "neo4j", process.env.NEO4J_TEST_PASSWORD ?? "password"));
  });
  afterAll(async () => {
    await run("MATCH (n) WHERE n.id STARTS WITH $prefix DETACH DELETE n", { prefix });
    await driver.close();
  });

  it("same upsert twice leaves exactly one edge", async () => {
    await applyTenureEvent(run, buildTenureEvent("upsert", tenure(ids.pos1)));
    await applyTenureEvent(run, buildTenureEvent("upsert", tenure(ids.pos1)));
    expect(await edges()).toEqual([{ person: ids.person, pos: ids.pos1, start: "2024-06-09", end: null, mechanism: "appointed" }]);
  });

  it("update that moves the tenure replaces the edge", async () => {
    await applyTenureEvent(run, buildTenureEvent("upsert", tenure(ids.pos2, new Date("2025-01-31"))));
    const e = await edges();
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ pos: ids.pos2 });
    expect(String(e[0].end)).toBe("2025-01-31");
  });

  it("delete removes the edge", async () => {
    await applyTenureEvent(run, buildTenureEvent("delete", { id: ids.tenure }));
    expect(await edges()).toEqual([]);
  });
});
