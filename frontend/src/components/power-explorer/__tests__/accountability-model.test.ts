import { describe, it, expect } from "vitest";
import { accountabilityGroups, formatRupees } from "../accountability-model";
import { FULL, PARTIAL, MISSING, ZERO_CASES } from "./accountability-fixtures";

describe("accountabilityGroups", () => {
  it("same three groups, order and headings for full, partial and missing data", () => {
    const shapes = [FULL, PARTIAL, MISSING].map((d) => accountabilityGroups(d).map((g) => [g.id, g.heading, Object.keys(g).sort()]));
    expect(shapes[0].map(([id]) => id)).toEqual(["assets", "cases", "elections"]);
    expect(shapes[1]).toEqual(shapes[0]);
    expect(shapes[2]).toEqual(shapes[0]);
  });

  it("full: exact rupees, affidavit year, case summaries, elections, dated footers", () => {
    const [a, c, e] = accountabilityGroups(FULL);
    expect(a.figure).toEqual({ figure: "₹1,23,45,678", text: "Affidavit 2024" });
    expect(c.figure?.figure).toBe("2");
    expect(c.rows.map((r) => r.text)).toEqual(["IPC 147, 148", "IPC 506"].map((x) => `${x} · Declared in affidavit of 2024; later outcome not tracked by LokTantra`));
    expect(e.rows).toEqual([{ figure: "2024", text: "Varanasi · Won" }, { figure: "2009", text: "Vadodara · Lost" }]);
    expect(a.footer).toBe("Source: ADR/MyNeta · Last updated 2026-12-01");
    expect(e.footer).toBe("Source: Election Commission of India · Last updated 2026-11-05");
    expect([a, c, e].every((g) => g.missing === null)).toBe(true);
  });

  it("partial: present and missing groups side by side; elections without a date name only the source", () => {
    const [a, c, e] = accountabilityGroups(PARTIAL);
    expect(a.figure?.figure).toBe("₹9,50,000");
    expect(c.missing).toBe("Data not available from ADR/MyNeta.");
    expect(c.figure).toBeNull();
    expect(e.footer).toBe("Source: Election Commission of India");
  });

  it("zero declared cases is data, not missing", () => {
    const [, c] = accountabilityGroups(ZERO_CASES);
    expect(c.figure?.figure).toBe("0");
    expect(c.missing).toBeNull();
    expect(c.rows).toEqual([]);
  });

  it("missing: every group says where data is not available, no figures or footers", () => {
    const gs = accountabilityGroups(MISSING);
    expect(gs.map((g) => g.missing)).toEqual([
      "Data not available from ADR/MyNeta.", "Data not available from ADR/MyNeta.", "Data not available from Election Commission of India.",
    ]);
    expect(gs.every((g) => g.figure === null && g.rows.length === 0 && g.footer === null)).toBe(true);
  });

  it("formatRupees uses Indian grouping, no decimals", () => {
    expect(formatRupees(0)).toBe("₹0");
    expect(formatRupees(100000)).toBe("₹1,00,000");
  });
});
