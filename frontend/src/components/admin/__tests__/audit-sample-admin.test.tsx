import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuditSampleRow } from "@/types/audit-sample";
import { AuditSampleItem } from "../AuditSampleAdmin";

const row: AuditSampleRow = {
  id: "a1", month: "2026-12", layer: "UNION", tier: "A", verdict: null, checkedAt: null,
  claim: { holderName: "Asha Rao", office: "Speaker", officeId: "o1", startDate: "2024-06-09", startDateApproximate: true, sourceUrl: "https://src.in/1", secondSourceUrl: null, note: null },
};
const html = (r: AuditSampleRow) => renderToStaticMarkup(<AuditSampleItem row={r} onSave={async () => undefined} />);

it("shows the claim as drawn and asks for a verdict and a second source", () => {
  const h = html(row);
  for (const s of ["Asha Rao", 'href="/o/o1"', "since 9 Jun 2024 (approximate)", 'href="https://src.in/1"', "Not checked", "Could not verify"]) expect(h).toContain(s);
  expect(h).toMatch(/type="url"[^>]*required/);
});

it("a claim that could not be verified needs no link", () => {
  expect(html({ ...row, verdict: "UNVERIFIED", checkedAt: "2026-12-26T10:00:00.000Z" })).not.toMatch(/type="url"[^>]*required/);
});

it("a sample hidden since the draw offers only 'could not verify', once", () => {
  const h = html({ ...row, claim: null });
  expect(h).toContain("Mark as could not verify");
  expect(h).not.toContain("<form");
  expect(html({ ...row, claim: null, verdict: "WRONG", checkedAt: "2026-12-26T10:00:00.000Z" })).not.toContain("<button");
});
