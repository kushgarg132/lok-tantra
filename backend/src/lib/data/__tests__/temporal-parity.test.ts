import { describe, it, expect } from "vitest";
// The fixture and resolver are the frontend's (Story 3.2); they import only @/types and @/data, which map to shared/.
import { cases, positionIds, tenures, windows } from "../../../../../frontend/src/lib/power-explorer/__fixtures__/tenure-test-data";
import { resolveNodeStatesAtDate } from "../../../../../frontend/src/lib/power-explorer/tenure-resolver";
import { buildTemporalGraph, type RawNode } from "@/lib/services/temporal-graph";

const rawNodes: RawNode[] = positionIds.map((id) => ({
  id, kind: "office", label: id, basis: null,
  establishedOn: windows[id]?.establishedOn ?? null, abolishedOn: windows[id]?.abolishedOn ?? null,
}));
const rawTenures = tenures.map((t) => ({ ...t, mechanism: t.mechanism }));

describe("temporal parity: server buildTemporalGraph vs client resolver", () => {
  it.each(cases)("$rule ($positionId @ $date)", (c) => {
    const server = buildTemporalGraph({ nodes: rawNodes, edges: [], tenures: rawTenures }, c.date).nodes.find((n) => n.id === c.positionId)!;
    expect(server.state).toBe(c.expectedState);
    expect(server.personId).toBe(c.expectedPersonId);

    const client = resolveNodeStatesAtDate(buildTemporalGraph({ nodes: rawNodes, edges: [], tenures: [] }, c.date).nodes, tenures, new Date(c.date)).get(c.positionId)!;
    expect(client.state).toBe(server.state);
    expect(client.tenure?.personId ?? null).toBe(server.personId);
  });
});
