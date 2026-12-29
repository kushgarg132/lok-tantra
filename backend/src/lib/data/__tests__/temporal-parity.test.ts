import { describe, it, expect } from "vitest";
import { cases, positionIds, tenures, windows } from "./tenure-test-data";
import { buildTemporalGraph, type RawNode } from "@/lib/services/temporal-graph";

const rawNodes: RawNode[] = positionIds.map((id) => ({
  id, kind: "office", label: id, basis: null,
  establishedOn: windows[id]?.establishedOn ?? null, abolishedOn: windows[id]?.abolishedOn ?? null,
}));
const rawTenures = tenures.map((t) => ({ ...t, mechanism: t.mechanism }));

describe("buildTemporalGraph follows the tenure rules", () => {
  it.each(cases)("$rule ($positionId @ $date)", (c) => {
    const server = buildTemporalGraph({ nodes: rawNodes, edges: [], tenures: rawTenures }, c.date).nodes.find((n) => n.id === c.positionId)!;
    expect(server.state).toBe(c.expectedState);
    expect(server.personId).toBe(c.expectedPersonId);
  });
});
