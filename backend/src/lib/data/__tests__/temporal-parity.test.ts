import { describe, it, expect } from "vitest";
import fixture from "./fixtures/temporal-parity.json";
import { resolveOfficeState, type ExistenceWindow } from "@/lib/data/tenure";

const d = (s: string | null) => (s ? new Date(s) : null);
const tenures = fixture.tenures.map((t) => ({ ...t, startDate: d(t.startDate)!, endDate: d(t.endDate) }));
const windows = fixture.windows as Record<string, { establishedOn: string | null; abolishedOn: string | null }>;
const windowFor = (id: string): ExistenceWindow | undefined =>
  windows[id] ? { establishedOn: d(windows[id].establishedOn), abolishedOn: d(windows[id].abolishedOn) } : undefined;

describe("resolveOfficeState parity fixture", () => {
  it.each(fixture.cases)("$rule ($positionId @ $date)", (c) => {
    const r = resolveOfficeState(tenures, c.positionId, new Date(c.date), windowFor(c.positionId));
    expect(r.state).toBe(c.expectedState);
    expect(r.tenure?.personId ?? null).toBe(c.expectedPersonId);
  });
});
