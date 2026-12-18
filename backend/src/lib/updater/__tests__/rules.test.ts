import { describe, it, expect } from "vitest";
import { validate } from "../rules";
import type { Proposal } from "../types";

const now = new Date("2026-12-16T00:00:00Z");
const prop = (after: Record<string, unknown>, entityType = "person"): Proposal =>
  ({ entityType, op: "update", matchKey: "k", after, sourceUrl: "https://example.org" });
const assets = { total: 100, affidavitYear: 2024, sourceUrl: null, fetchedAt: "2026-12-01" };

describe("person rules", () => {
  it("passes valid fields", () => {
    expect(validate(prop({ name: "A B", dateOfBirth: "1950-09-17", assets }), { now })).toEqual([]);
  });

  it("returns every failed code in rule order", () => {
    expect(validate(prop({ name: " ", dateOfBirth: "2027-01-01", assets: { total: -1 }, criminalCases: [{ count: 1 }] }), { now }))
      .toEqual(["name_empty", "dob_invalid", "assets_invalid", "cases_invalid"]);
    expect(validate(prop({ dateOfBirth: "1950-02-30" }), { now })).toEqual(["dob_invalid"]);
    expect(validate(prop({ dateOfBirth: "1800-01-01" }), { now })).toEqual(["dob_invalid"]);
    expect(validate(prop({ dateOfBirth: "1889-11-14" }), { now })).toEqual([]);
  });

  it("affidavit_older: an assets or cases year below the stored one (Story 5.6)", () => {
    const extra = { person: new Map([["p1", { assets: 2024, criminalCases: 2024 }]]) };
    const cases = { count: 0, cases: [], affidavitYear: 2019, sourceUrl: null, fetchedAt: "2026-12-01" };
    const check = (after: Record<string, unknown>, entityId = "p1") => validate({ ...prop(after), entityId }, { now, extra });
    expect(check({ assets })).toEqual([]);
    expect(check({ assets: { ...assets, affidavitYear: 2025 } })).toEqual([]);
    expect(check({ criminalCases: cases })).toEqual(["affidavit_older"]);
    expect(check({ assets: { ...assets, affidavitYear: 2019 } })).toEqual(["affidavit_older"]);
    expect(check({ criminalCases: cases }, "p2")).toEqual([]); // nothing stored
    expect(validate(prop({ criminalCases: cases }), { now, extra })).toEqual([]); // no id yet: run.ts matches it later
  });

  it("Lok Sabha numbers are whole, in range, sorted and not repeated", () => {
    const check = (lokSabhaTerms: unknown) => validate(prop({ lokSabhaTerms }), { now });
    expect([check([1, 5, 18]), check([0]), check([5, 5]), check([5, 1]), check(["5"]), check("5")])
      .toEqual([[], ...Array(5).fill(["terms_invalid"])]);
  });

  it("rejects a non-object after and an adapter delete", () => {
    expect(validate({ ...prop({}), after: null as never }, { now })).toEqual(["after_invalid"]);
    expect(validate({ ...prop({}), after: [] as never }, { now })).toEqual(["after_invalid"]);
    expect(validate({ ...prop({}), op: "delete" }, { now })).toEqual(["op_not_allowed"]);
  });

  it("unknown entity types have no rules", () => {
    expect(validate(prop({ anything: 1 }, "widget"), { now })).toEqual([]);
  });
});
