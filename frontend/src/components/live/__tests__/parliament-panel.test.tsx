import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BillsViewItem } from "@/types/views/bills";
import { ParliamentPanel } from "../ParliamentPanel";

const bill: BillsViewItem = {
  id: "b1", title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: "2026-08-10", status: "passed",
  summary: null, ministry: "Law and Justice",
  source: { publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack/the-tribunals-reforms-bill-2026" }, lastUpdated: "2026-12-18T05:15:00.000Z",
};

describe("ParliamentPanel bills (Story 5.8, AC 5)", () => {
  it("shows each stored bill with its source link and last-updated date", () => {
    const html = renderToStaticMarkup(<ParliamentPanel bills={[bill, { ...bill, id: "b2", title: "The Hand Bill, 2026", status: "committee", source: null, lastUpdated: null }]} />);
    expect(html).toContain("The Tribunals Reforms Bill, 2026");
    expect(html).toContain("Passed both Houses");
    expect(html).toContain('href="https://prsindia.org/billtrack/the-tribunals-reforms-bill-2026"');
    expect(html).toContain("Updated: 18 Dec 2026");
    expect(html).toContain("Source: not available · Updated: not available");
    expect(html).not.toContain("Sample list");
  });

  it("a stored javascript: URL is never a link", () => {
    const html = renderToStaticMarkup(<ParliamentPanel bills={[{ ...bill, source: { publisher: "X", url: "javascript:alert(1)" } }]} />);
    expect(html).not.toContain("javascript:");
  });

  it("with no stored bills, keeps the sample list and says so", () => {
    expect(renderToStaticMarkup(<ParliamentPanel />)).toContain("Sample list: no bills from the source are stored yet.");
  });
});
