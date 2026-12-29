import { describe, expect, it } from "vitest";
import type { HierarchyNode } from "@/types/views/hierarchy";
import type { LinkId } from "@/data/hierarchy-links";
import { chainOf, findPeople, hierarchyHref, parseAt, underOf } from "../hierarchy-model";

const n = (id: string, name: string | null, office: string, up: [string, LinkId][] = [], ministries: string[] = []): HierarchyNode =>
  ({ id, name, office, ministries, slug: null, photo: null, since: null, sourceUrl: null, up: up.map(([u, link]) => ({ id: u, link, basis: "pm" })) });
export const nodes = [
  n("president", "Droupadi Murmu", "President of India"),
  n("pm", "Narendra Modi", "Prime Minister of India", [["president", "appointed-president"]], ["Space"]),
  n("t1", "Ajay Kumar", "Cabinet Minister", [["pm", "council-pm"]], ["Education"]),
  n("t2", "Ajay Kumar", "Cabinet Minister", [["pm", "council-pm"]], ["Steel"]),
  n("t3", "Two Jobs", "Minister of State", [["t1", "same-ministry"], ["t2", "same-ministry"]], ["Education", "Steel"]),
  n("t4", "Space Man", "Minister of State", [["pm", "same-ministry"]], ["Space"]),
  n("cag", null, "Comptroller and Auditor General of India", [["president", "appointed-president"]]),
];
const ids = (list: HierarchyNode[]) => list.map((x) => x.id);

describe("chainOf", () => {
  it("goes to the top, top first, without the person", () => expect(ids(chainOf(nodes, "t1"))).toEqual(["president", "pm"]));
  it("follows the one the reader came from, else the first", () => {
    expect(ids(chainOf(nodes, "t3", "t2"))).toEqual(["president", "pm", "t2"]);
    expect(ids(chainOf(nodes, "t3"))).toEqual(["president", "pm", "t1"]);
    expect(ids(chainOf(nodes, "t3", "cag"))).toEqual(["president", "pm", "t1"]);
  });
  it("stops on a loop in the data", () => {
    const loop = [n("a", "A", "x", [["b", "council-pm"]]), n("b", "B", "x", [["a", "council-pm"]])];
    expect(ids(chainOf(loop, "a"))).toEqual(["b"]);
  });
});

describe("underOf", () => {
  it("groups the people below by the reason, and shows one with two ministries under both", () => {
    expect(underOf(nodes, "pm").map((g) => [g.link, ids(g.nodes)])).toEqual([["council-pm", ["t1", "t2"]], ["same-ministry", ["t4"]]]);
    expect(ids(underOf(nodes, "t1")[0].nodes)).toEqual(["t3"]);
    expect(ids(underOf(nodes, "t2")[0].nodes)).toEqual(["t3"]);
    expect(underOf(nodes, "t3")).toEqual([]);
  });
  it("reaches everybody from the top", () => {
    const seen = new Set<string>(["president"]);
    const walk = (id: string) => underOf(nodes, id).forEach((g) => g.nodes.forEach((x) => { if (!seen.has(x.id)) { seen.add(x.id); walk(x.id); } }));
    walk("president");
    expect(seen.size).toBe(nodes.length);
  });
});

describe("parseAt", () => {
  it("opens at the top, and says so for somebody who is not there", () => {
    expect(parseAt({}, nodes)).toEqual({ at: "president", via: null, notice: null });
    expect(parseAt({ at: "gone", via: "pm" }, nodes)).toEqual({ at: "president", via: null, notice: "unknown" });
    expect(parseAt({ at: "t3", via: "t2" }, nodes)).toEqual({ at: "t3", via: "t2", notice: null });
    expect(parseAt({ at: "t3", via: "cag" }, nodes)).toEqual({ at: "t3", via: null, notice: null });
    expect(parseAt({ at: ["pm", "t1"] }, nodes).at).toBe("pm");
    expect(parseAt({ at: "pm" }, [])).toEqual({ at: "", via: null, notice: null });
  });
});

it("writes the shortest address", () => {
  expect(hierarchyHref({ chart: "union" })).toBe("/power/hierarchy");
  expect(hierarchyHref({ chart: "union", at: "t3", via: "t2" })).toBe("/power/hierarchy?at=t3&via=t2");
  expect(hierarchyHref({ chart: "state", code: "IN-TN", at: "governor" })).toBe("/power/hierarchy?chart=state&code=IN-TN&at=governor");
});

it("finds people by name, office and ministry, names first; two of one name stay two", () => {
  expect(ids(findPeople("ajay", nodes))).toEqual(["t1", "t2"]);
  expect(ids(findPeople("  MODI ", nodes))).toEqual(["pm"]);
  expect(ids(findPeople("space", nodes))).toEqual(["t4", "pm"]);
  expect(ids(findPeople("auditor", nodes))).toEqual(["cag"]);
  expect(ids(findPeople("kumar steel", nodes))).toEqual(["t2"]);
  expect(findPeople(" ", nodes)).toEqual([]);
});
