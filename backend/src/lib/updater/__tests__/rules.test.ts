import { describe, it, expect } from "vitest";
import { validate } from "../rules";
import type { Proposal } from "../types";

const now = new Date("2026-12-16T00:00:00Z");
const prop = (after: Record<string, unknown>, entityType = "person"): Proposal =>
  ({ entityType, op: "update", matchKey: "k", after, sourceUrl: "https://example.org" });

describe("affidavit rules (Stories 5.6, 10.4)", () => {
  const ok = { totalAssets: 100, caseCount: 1, cases: [{ text: "IPC 420" }], filingUrl: "https://example.org/a" };
  const check = (o: Record<string, unknown>) => validate(prop({ ...ok, ...o }, "affidavit"), { now });
  it("passes valid figures; a declared 0 is valid", () => { expect(check({})).toEqual([]); expect(check({ totalAssets: 0, caseCount: 0, cases: [] })).toEqual([]); });
  it("names each malformed figure", () => {
    for (const totalAssets of [-1, 1.5, null, "5"]) expect(check({ totalAssets })).toEqual(["assets_invalid"]);
    expect(check({ caseCount: null })).toEqual(["cases_invalid"]);
    expect(check({ cases: [{ text: " " }] })).toEqual(["cases_invalid"]);
    expect(check({ caseCount: 0 })).toEqual(["cases_invalid", "cases_mismatch"]);
    expect(check({ caseCount: 2 })).toEqual(["cases_mismatch"]);
    expect(check({ totalLiabilities: -1, education: " " })).toEqual(["liabilities_invalid", "education_invalid"]);
    expect(check({ totalLiabilities: null, education: null })).toEqual([]);
    expect(check({ filingUrl: "javascript:alert(1)" })).toEqual(["filing_url_invalid"]);
  });
});

describe("person rules", () => {
  it("passes valid fields", () => {
    expect(validate(prop({ name: "A B", dateOfBirth: "1950-09-17" }), { now })).toEqual([]);
  });

  it("returns every failed code in rule order", () => {
    expect(validate(prop({ name: " ", dateOfBirth: "2027-01-01" }), { now }))
      .toEqual(["name_empty", "dob_invalid"]);
    expect(validate(prop({ dateOfBirth: "1950-02-30" }), { now })).toEqual(["dob_invalid"]);
    expect(validate(prop({ dateOfBirth: "1800-01-01" }), { now })).toEqual(["dob_invalid"]);
    expect(validate(prop({ dateOfBirth: "1889-11-14" }), { now })).toEqual([]);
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
