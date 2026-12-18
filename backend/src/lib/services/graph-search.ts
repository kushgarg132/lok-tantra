import type { GraphNodeData, GraphSearchResult } from "@/types/power-explorer";

// Graph search (Story 4.1): which matches survive at the date, best match per Node, ranking. Pure, no driver.

/** A raw match from Neo4j: the Node it points at, why, the text that matched, and the person behind a person/party match. */
export type SearchMatch = { id: string; matchField: GraphSearchResult["matchField"]; matched: string; personId: string | null };

const FIELD_ORDER: Record<GraphSearchResult["matchField"], number> = { title: 0, name: 0, person: 1, party: 2 };

// A letter in any script (it has case) or a digit. Scripts without case (Devanagari) count as boundaries: fine for English labels.
const wordChar = (c: string) => /\d/.test(c) || c.toLowerCase() !== c.toUpperCase();

/** 0 exact, 1 prefix of the text, 2 at a word start, 3 substring; 4 no match. Case-insensitive. */
export function matchScore(text: string, q: string): number {
  const t = text.toLowerCase(), n = q.trim().toLowerCase();
  if (!n || !t.includes(n)) return 4;
  if (t === n) return 0;
  if (t.startsWith(n)) return 1;
  // At any word start, several words included ("prime minister" in "Deputy Prime Minister").
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) if (!wordChar(t[i - 1])) return 2;
  return 3;
}

/**
 * Results at the date, ranked: a title or name match always stays (its state says vacant or not established, AC 7); a
 * person or party match only when that person holds the Office at the date (AC 1). One result per Node, its best
 * match (title or name over person over party); ranked exact > prefix > word start > substring, then that field order, then label
 * (structural, never salience).
 */
export function searchResults(matches: SearchMatch[], nodes: GraphNodeData[], q: string): GraphSearchResult[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const best = new Map<string, { m: SearchMatch; score: number }>();
  for (const m of matches) {
    const node = byId.get(m.id);
    if (!node) continue; // hidden (suppression) or gone
    if ((m.matchField === "person" || m.matchField === "party") && (!m.personId || node.personId !== m.personId)) continue;
    const score = matchScore(m.matched, q);
    if (score > 3) continue;
    const prev = best.get(m.id);
    const better = !prev || FIELD_ORDER[m.matchField] < FIELD_ORDER[prev.m.matchField]
      || (FIELD_ORDER[m.matchField] === FIELD_ORDER[prev.m.matchField] && score < prev.score);
    if (better) best.set(m.id, { m, score });
  }
  return Array.from(best.values())
    .map(({ m, score }) => ({ node: byId.get(m.id)!, m, score }))
    .sort((a, b) => a.score - b.score || FIELD_ORDER[a.m.matchField] - FIELD_ORDER[b.m.matchField] || a.node.label.localeCompare(b.node.label))
    .map(({ node, m }) => ({
      nodeId: node.id, type: node.type === "institution" ? "institution" : "office", label: node.label, state: node.state,
      occupantName: node.occupantName, partyAbbreviation: node.partyAbbreviation, matchField: m.matchField,
      tenureStartDate: node.tenureStartDate, tenureEndDate: node.tenureEndDate, startDateApproximate: node.startDateApproximate,
    }));
}
