import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BillsViewItem } from "@/types/views/bills";
import { BillsList } from "../BillsList";

const bill: BillsViewItem = {
  id: "b1", title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: "2026-08-10", status: "passed",
  summary: null, summaryAi: false, ministry: "Law and Justice",
  source: { publisher: "PRS Legislative Research", url: "https://prsindia.org/billtrack/the-tribunals-reforms-bill-2026" }, lastUpdated: "2026-12-18T05:15:00.000Z",
};

describe("BillsList (Story 5.8, AC 5)", () => {
  it("shows each stored bill with its source link and last-updated date", () => {
    const html = renderToStaticMarkup(<BillsList bills={[bill, { ...bill, id: "b2", title: "The Hand Bill, 2026", status: "committee", source: null, lastUpdated: null }]} />);
    expect(html).toContain("The Tribunals Reforms Bill, 2026");
    expect(html).toContain("Passed by both Houses");
    expect(html).toContain('href="https://prsindia.org/billtrack/the-tribunals-reforms-bill-2026"');
    expect(html).toContain("Updated: 18 Dec 2026");
    expect(html).toContain("Source: not available · Updated: not available");
  });

  it("leaves out hidden (null) fields and labels only feed summaries as AI-assisted", () => {
    const html = renderToStaticMarkup(<BillsList bills={[
      { ...bill, status: null, type: null, introducedIn: null, summary: "Seeded text." },
      { ...bill, id: "b2", summary: "Fed text.", summaryAi: true },
    ]} />);
    expect(html).not.toContain("null");
    expect(html).toContain("Law and Justice · Introduced on 10 Aug 2026");
    expect(html.match(/AI-assisted and reviewed/g)).toHaveLength(1);
    expect(html.indexOf("AI-assisted")).toBeGreaterThan(html.indexOf("Fed text."));
  });

  it("a stored javascript: URL is never a link", () => {
    const html = renderToStaticMarkup(<BillsList bills={[{ ...bill, source: { publisher: "X", url: "javascript:alert(1)" } }]} />);
    expect(html).not.toContain("javascript:");
  });

  it("shows every status in words, and one we have no words for as it is", () => {
    const html = renderToStaticMarkup(<BillsList bills={["introduced", "committee", "passed-ls", "passed-rs", "passed", "enacted", "lapsed", "withdrawn", "negatived", "on_hold"].map((status, i) => ({ ...bill, id: `s${i}`, status }))} />);
    for (const words of ["Introduced", "In committee", "Passed by the Lok Sabha", "Passed by the Rajya Sabha", "Passed by both Houses", "Enacted", "Lapsed", "Withdrawn", "Rejected", "on hold"]) expect(html).toContain(`>${words}<`);
  });

  it("with no stored bills, or no answer from the backend, says which; it never shows examples", () => {
    expect(renderToStaticMarkup(<BillsList bills={[]} />)).toContain("No bills on our record yet.");
    expect(renderToStaticMarkup(<BillsList bills={null} />)).toContain("We could not load the bills. Try again in a few minutes.");
  });
});
