import type { GraphNodeData, GraphSearchResult } from "@/types/power-explorer";

// Graph search (Story 4.1): which matches survive at the date, best match per Node, ranking. Pure, no driver.

/** A raw match from Neo4j: the Node it points at, why, the text that matched, and the person (and party) behind a person/party match. */
export type SearchMatch = { id: string; matchField: GraphSearchResult["matchField"]; matched: string; personId: string | null; partyId?: string | null };

const FIELD_ORDER: Record<GraphSearchResult["matchField"], number> = { title: 0, name: 0, person: 1, party: 2 };
/** Score first, then field: one order for picking a Node's best match and for ranking Nodes. */
const rank = (score: number, m: SearchMatch) => score * 10 + FIELD_ORDER[m.matchField];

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
 * person or party match only when that person holds the Office at the date (AC 1), and a party match only for the party
 * the result shows (`partyOf`: person id → the party id the graph shows; a hidden abbreviation shows none). One result
 * per Node, its best match; ranked exact > prefix > word start > substring, then title or name > person > party, then
 * label, then id (structural, never salience; stable for paging).
 */
export function searchResults(matches: SearchMatch[], nodes: GraphNodeData[], q: string, partyOf: Map<string, string | null> = new Map()): GraphSearchResult[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const best = new Map<string, { m: SearchMatch; score: number }>();
  for (const m of matches) {
    const node = byId.get(m.id);
    if (!node) continue; // hidden (suppression) or gone
    if ((m.matchField === "person" || m.matchField === "party") && (!m.personId || node.personId !== m.personId)) continue;
    if (m.matchField === "party" && (!node.partyAbbreviation || !m.partyId || partyOf.get(m.personId!) !== m.partyId)) continue;
    // Neo4j matched it: a letter JavaScript lowercases differently must not drop it (4 → substring).
    const score = Math.min(matchScore(m.matched, q), 3);
    const prev = best.get(m.id);
    if (!prev || rank(score, m) < rank(prev.score, prev.m)) best.set(m.id, { m, score });
  }
  return Array.from(best.values())
    .map(({ m, score }) => ({ node: byId.get(m.id)!, m, score }))
    .sort((a, b) => rank(a.score, a.m) - rank(b.score, b.m) || a.node.label.localeCompare(b.node.label) || (a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0))
    .map(({ node, m }) => ({
      nodeId: node.id, type: node.type === "institution" ? "institution" : "office", label: node.label, state: node.state,
      occupantName: node.occupantName, partyAbbreviation: node.partyAbbreviation, matchField: m.matchField,
      tenureStartDate: node.tenureStartDate, tenureEndDate: node.tenureEndDate, startDateApproximate: node.startDateApproximate,
    }));
}
