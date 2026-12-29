import { OFFICE_CARDS, type OfficeId } from "@/data/office-cards";
import { OFFICE_LINKS, type LinkKind, type OfficeLink } from "@/data/office-links";

// Redesign phase 3: the graph's links between the twelve offices come from the checked list (shared/src/data/office-links.ts),
// not from parent records. Used by scripts/seed-neo4j.ts and scripts/fix-office-links.ts.

const TYPE = { appoints: "APPOINTS", elects: "ELECTS", "answers-to": "ANSWERS_TO", chairs: "CHAIRS", "reports-to": "REPORTS_TO" } as const satisfies Record<LinkKind, string>;
export type OfficeEdge = { from: OfficeId; to: OfficeId; type: (typeof TYPE)[LinkKind]; basis: string };
export type RunCypher = (cypher: string, params?: Record<string, unknown>) => Promise<unknown>;

export const plannedEdges = (links: OfficeLink[], date: string): OfficeEdge[] =>
  links.filter((l) => (!l.start || l.start <= date) && (!l.end || date <= l.end))
    .map((l) => ({ from: l.from, to: l.to, type: TYPE[l.kind], basis: l.source.label }));

const BOARD = OFFICE_CARDS.map((c) => c.id);
// Appointments the old seed had wrong: the President appoints High Court judges (Article 217) and the CAG (Article 148).
const WRONG = [["supreme-court", "high-courts"], ["parliament", "cag"]];
const HIGH_COURT_JUDGES = { from: "president", to: "high-courts", type: "APPOINTS", basis: "Article 217(1)" };

/**
 * Between two of the twelve offices: only the checked links. Everywhere else a parent record means PART_OF, never
 * "reports to". Safe to run again. Run it in one transaction.
 */
export async function replaceOfficeEdges(run: RunCypher, date: string): Promise<void> {
  await run(`MATCH (a:Institution)-[:REPORTS_TO]->(b:Institution) WHERE NOT (a.slug IN $board AND b.slug IN $board)
    MERGE (a)-[:PART_OF]->(b)`, { board: BOARD });
  await run("MATCH (:Institution)-[r:REPORTS_TO]->(:Institution) DELETE r");
  await run(`MATCH (a:Institution)-[r:APPOINTS|ELECTS|ANSWERS_TO|CHAIRS]->(b:Institution)
    WHERE (a.slug IN $board AND b.slug IN $board) OR [a.slug, b.slug] IN $wrong DELETE r`, { board: BOARD, wrong: WRONG });
  const edges = [...plannedEdges(OFFICE_LINKS, date), HIGH_COURT_JUDGES];
  for (const type of Object.values(TYPE)) { // a relationship type cannot be a Cypher parameter
    await run(`UNWIND $edges AS e MATCH (a:Institution {slug: e.from}), (b:Institution {slug: e.to})
      MERGE (a)-[r:${type}]->(b) SET r.basis = e.basis`, { edges: edges.filter((e) => e.type === type) });
  }
}
