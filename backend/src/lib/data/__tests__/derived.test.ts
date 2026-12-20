import { describe, it, expect } from "vitest";
import { RETIREMENT_AGE, retirementAgeOf, retirementDate } from "../derived";

describe("retirementDate (Story 9.8 D-4)", () => {
  it("is the day before the 65th birthday", () => {
    expect(retirementDate("1959-11-11", 65)).toBe("2024-11-10"); // CJI D. Y. Chandrachud
    expect(retirementDate("1962-02-10", 65)).toBe("2027-02-09"); // CJI Surya Kant
    expect(retirementDate("1960-01-01", 65)).toBe("2024-12-31");
  });
  it("a 29 February birthday retires on 28 February of a common year", () => {
    expect(retirementDate("1964-02-29", 65)).toBe("2029-02-28");
    expect(retirementDate("1960-02-29", 64)).toBe("2024-02-28"); // a leap anniversary year: the day before 29 Feb
  });
  it("covers the Supreme Court Offices", () => {
    expect(RETIREMENT_AGE).toEqual({ "union.chief-justice": 65, "union.supreme-court-judge": 65 });
  });
});

describe("retirementAgeOf (Story 9.9)", () => {
  it("65 for the Supreme Court, 62 for every High Court Office, none elsewhere", () => {
    expect([retirementAgeOf("union.chief-justice"), retirementAgeOf("hc.delhi.judges"), retirementAgeOf("hc.jammu-kashmir-ladakh.chief-justice"), retirementAgeOf("union.cag")]).toEqual([65, 62, 62, undefined]);
  });
  it("agrees with the Meghalaya High Court's own retirement dates (page saved 2026-12-20)", () => {
    expect(retirementDate("1965-04-17", 62)).toBe("2027-04-16"); // Revati Mohite Dere: "Date of Retirement 16/04/2027"
  });
});
