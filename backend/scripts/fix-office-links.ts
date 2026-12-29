/**
 * Corrects the links between offices in Neo4j (redesign phase 3) without re-seeding the graph.
 *   npx tsx scripts/fix-office-links.ts           # prints the links before and after, changes nothing
 *   npx tsx scripts/fix-office-links.ts --apply   # the same, and keeps the change
 * Both run the change in one transaction; without --apply it is rolled back.
 */
import "@/env";
import neo4j from "neo4j-driver";
import { replaceOfficeEdges } from "../src/lib/neo4j/office-edges";

const APPLY = process.argv.includes("--apply");

async function main() {
  const { NEO4J_URI: uri, NEO4J_USER: user = "neo4j", NEO4J_PASSWORD: password } = process.env;
  if (!uri || !password) throw new Error("Set NEO4J_URI and NEO4J_PASSWORD");
  const driver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  const session = driver.session();
  try {
    const tx = await session.beginTransaction();
    const list = async (label: string) => {
      const { records } = await tx.run("MATCH (a:Institution)-[r]->(b:Institution) RETURN a.slug + ' ' + type(r) + ' ' + b.slug + coalesce(' (' + r.basis + ')', '') AS edge ORDER BY type(r), edge");
      console.log(`${label}: ${records.length}\n${records.map((r) => `  ${r.get("edge")}`).join("\n")}`);
    };
    await list("Before");
    await replaceOfficeEdges((cypher, params) => tx.run(cypher, params), new Date().toISOString().slice(0, 10));
    await list("After");
    if (APPLY) await tx.commit(); else await tx.rollback();
    console.log(APPLY ? "Applied." : "Nothing changed (run with --apply).");
  } finally {
    await session.close();
    await driver.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
