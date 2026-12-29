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

  it("idOf picks the id; a row without one fails closed once the entity has suppressions", () => {
    expect(withSuppression(s, "Person", [{ personId: "p1" }, { personId: "p9" }], (r) => r.personId)).toEqual([{ personId: "p9" }]);
    expect(() => withSuppression(s, "Person", [{ name: "no id" }])).toThrow("row has no id");
    expect(withSuppression(s, "Court", [{ name: "no id" }])).toEqual([{ name: "no id" }]);
  });

  it("id, name, title and a Tenure's dates or ends hide the whole row; photoUrl takes thumbnailUrl with it", () => {
    const t = suppressionsOf([
      { entityType: "Tenure", entityId: "t1", field: "endDate" }, { entityType: "Position", entityId: "o1", field: "title" },
      { entityType: "Court", entityId: "c1", field: "id" }, { entityType: "Tenure", entityId: "t2", field: "mechanism" },
      { entityType: "Person", entityId: "p1", field: "photoUrl" },
    ]);
    expect(t.hidden("Tenure")).toEqual(["t1"]);
    expect(t.has("Position", "o1") && t.has("Court", "c1")).toBe(true);
    expect(withSuppression(t, "Tenure", { id: "t2", mechanism: "m", endDate: null })).toEqual({ id: "t2", mechanism: null, endDate: null });
    expect(withSuppression(t, "Person", { id: "p1", photoUrl: "a", thumbnailUrl: "b" })).toEqual({ id: "p1", photoUrl: null, thumbnailUrl: null });
  });

  it("a hidden foreign key also hides the relation selected with it", () => {
    const t = suppressionsOf([{ entityType: "Person", entityId: "p1", field: "partyId" }]);
    expect(withSuppression(t, "Person", { id: "p1", partyId: "x", party: { name: "P" }, name: "N" })).toEqual({ id: "p1", partyId: null, party: null, name: "N" });
    expect(suppressionsOf([{ entityType: "Person", entityId: "p1", field: "Id" }]).fields("Person", "p1")).toEqual(new Set(["Id"]));
  });
});

describe("withNested / notHidden", () => {
  it("nulls a hidden to-one relation and filters a to-many one", () => {
    const rows = [{ id: "t1", person: { id: "p1" }, people: [{ id: "p1" }, { id: "p4" }] }];
    expect(withNested(s, "Person", rows, "person")).toEqual([{ id: "t1", person: null, people: rows[0].people }]);
    // The foreign key of a hidden to-one relation goes too.
    expect(withNested(s, "Person", [{ personId: "p1", person: { id: "p1" } }], "person")).toEqual([{ personId: null, person: null }]);
    expect(withNested(s, "Person", rows, "people")[0].people).toEqual([{ id: "p4" }]);
  });

  it("adds NOT id IN only when something is hidden, keeping the where as is otherwise", () => {
    expect(notHidden(s, "Tenure", { a: 1, NOT: { b: 2 } })).toEqual({ AND: [{ a: 1, NOT: { b: 2 } }, { id: { notIn: ["p2"] } }] });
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

it("a hidden party's name leaves terms and candidacies, whoever reads them; nothing else changes", () => {
  const s = suppressionsOf([{ entityType: "PoliticalParty", entityId: "pp", field: "*" }], ["Hidden Party", "HP"]);
  const row = (partyName: string | null) => ({ id: "x", partyName, votes: 5 });
  for (const e of ["Tenure", "CandidateRecord"] as const) {
    expect(withSuppression(s, e, [row("Hidden  party"), row("HP"), row("Other"), row(null)])).toEqual([row(null), row(null), row("Other"), row(null)]);
  }
  expect(withSuppression(s, "Person", row("HP"))).toEqual(row("HP")); // not a party field there
});
