import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Story 13.5 AC 2: status only; the report text is never on the page (the backend never sends it either).
const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ loadReport: m.load }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

import ReportStatusPage, { metadata } from "../page";

const params = (token: string) => ({ params: Promise.resolve({ token }) });

describe("/report/[token]", () => {
  it("shows the status and date, never indexed, no Referer", async () => {
    m.load.mockResolvedValue({ ref: "Tenure.startDate#t1", status: "accepted", createdAt: "2026-12-20T05:00:00.000Z" });
    const html = renderToStaticMarkup(await ReportStatusPage(params("tok")));
    expect(m.load).toHaveBeenCalledWith("tok");
    expect(html).toContain("Accepted.");
    expect(html).toContain("Sent on 20 Dec 2026");
    expect(html).toContain("never published");
    expect(metadata).toMatchObject({ robots: { index: false }, referrer: "no-referrer" });
  });

  it("is a 404 for an unknown or malformed token", async () => {
    m.load.mockResolvedValue(null);
    await expect(ReportStatusPage(params("x"))).rejects.toThrow("NOT_FOUND");
  });
});
