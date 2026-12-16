import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({ suppression: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { loadSuppressions, notHidden, suppressionsOf, withNested, withSuppression } from "../suppression";

beforeEach(() => { vi.clearAllMocks(); });

const s = suppressionsOf([
  { entityType: "Person", entityId: "p1", field: "*" },
  { entityType: "Person", entityId: "p2", field: "photoUrl" },
  { entityType: "Person", entityId: "p3", field: "name" },
  { entityType: "Tenure", entityId: "p2", field: "*" },
]);

describe("withSuppression", () => {
  it("drops a row hidden whole, nulls a hidden field on a copy, leaves the rest", () => {
    const rows = [{ id: "p1", name: "A" }, { id: "p2", name: "B", photoUrl: "b.jpg" }, { id: "p4", name: "D", photoUrl: "d.jpg" }];
    const out = withSuppression(s, "Person", rows);
    expect(out).toEqual([{ id: "p2", name: "B", photoUrl: null }, { id: "p4", name: "D", photoUrl: "d.jpg" }]);
    expect(rows[1].photoUrl).toBe("b.jpg"); // input untouched (may be cached)
    expect(out[1]).toBe(rows[2]); // untouched rows are not copied
  });

  it("is per entity: the same id under another entity is not hidden", () => {
    expect(withSuppression(s, "Position", [{ id: "p1" }])).toEqual([{ id: "p1" }]);
    expect(withSuppression(s, "Person", [{ id: "p2" }])).toEqual([{ id: "p2" }]); // field not selected: nothing to null
  });

  it("single row: hidden is null, null stays null", () => {
    expect(withSuppression(s, "Person", { id: "p1" })).toBeNull();
    expect(withSuppression(s, "Person", null)).toBeNull();
    expect(withSuppression(s, "Person", { id: "p2", photoUrl: "x" })).toEqual({ id: "p2", photoUrl: null });
  });

  it("a hidden Person name hides the Person (Open Question 2)", () => {
    expect(withSuppression(s, "Person", { id: "p3", name: "C" })).toBeNull();
    expect(s.hidden("Person").sort()).toEqual(["p1", "p3"]);
  });

  it("idOf picks the id; a row without one passes", () => {
    expect(withSuppression(s, "Person", [{ personId: "p1" }, { personId: "p9" }], (r) => r.personId)).toEqual([{ personId: "p9" }]);
    expect(withSuppression(s, "Person", [{ name: "no id" }])).toEqual([{ name: "no id" }]);
  });
});

describe("withNested / notHidden", () => {
  it("nulls a hidden to-one relation and filters a to-many one", () => {
    const rows = [{ id: "t1", person: { id: "p1" }, people: [{ id: "p1" }, { id: "p4" }] }];
    expect(withNested(s, "Person", rows, "person")).toEqual([{ id: "t1", person: null, people: rows[0].people }]);
    expect(withNested(s, "Person", rows, "people")[0].people).toEqual([{ id: "p4" }]);
  });

  it("adds NOT id IN only when something is hidden, keeping the where as is otherwise", () => {
    expect(notHidden(s, "Tenure", { a: 1 })).toEqual({ a: 1, NOT: { id: { in: ["p2"] } } });
    expect(notHidden(s, "Ministry", undefined)).toBeUndefined();
    const w = { a: 1 };
    expect(notHidden(s, "Ministry", w)).toBe(w);
  });
});

describe("loadSuppressions", () => {
  it("one query for the asked entities", async () => {
    prisma.suppression.findMany.mockResolvedValue([{ entityType: "Court", entityId: "c1", field: "*" }]);
    const got = await loadSuppressions(["Court", "LandmarkCase"]);
    expect(got.has("Court", "c1")).toBe(true);
    expect(prisma.suppression.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.suppression.findMany).toHaveBeenCalledWith({
      where: { entityType: { in: ["Court", "LandmarkCase"] } }, select: { entityType: true, entityId: true, field: true },
    });
  });

  it("no entity, no query", async () => {
    expect((await loadSuppressions([])).hidden("Person")).toEqual([]);
    expect(prisma.suppression.findMany).not.toHaveBeenCalled();
  });
});
