import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuditSampleRow, DistrictGate } from "@/types/audit-sample";
import { AuditSampleItem } from "../AuditSampleAdmin";
import { DistrictGateList } from "../DistrictGateList";

const row: AuditSampleRow = {
  id: "a1", month: "2026-12", drawnAt: "2026-12-01T00:00:00.000Z", layer: "UNION", tier: "A", verdict: null, checkedAt: null,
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

it("Story 11.3: each State's result with its interval, public or not; no new draw while one is open or nobody can be drawn", () => {
  const gate = (code: string, o: Partial<DistrictGate>): DistrictGate => ({ state: { code, name: code }, holders: 40, open: null, result: null, ...o });
  const result = { drawnAt: "2026-12-20T00:00:00.000Z", total: 30, correct: 27, wrong: 2, unverified: 1, interval: [0.7438, 0.9654] as [number, number], passed: true };
  const of = (g: DistrictGate) => renderToStaticMarkup(<DistrictGateList gates={[g]} selected={null} busy={false} onDraw={() => undefined} onSelect={() => undefined} />);
  const passed = of(gate("IN-AA", { result }));
  for (const s of ["Shown to the public", "27 of 30 correct: 90% (95% interval 74.3% to 96.6%)", "2 wrong, 1 could not be verified", "Drawn 20 Dec 2026"]) expect(passed).toContain(s);
  expect(passed).not.toContain('disabled=""');
  expect(of(gate("IN-BB", { result: { ...result, correct: 26, wrong: 3, passed: false } }))).toContain("Not shown");
  const open = of(gate("IN-CC", { open: { drawnAt: "2026-12-27T00:00:00.000Z", total: 30, unchecked: 12 } }));
  expect(open).toContain("12 of 30 not checked"); expect(open).toContain("No sample checked yet"); expect(open).toContain('disabled=""');
  expect(of(gate("IN-DD", { holders: 0, result }))).toContain('disabled=""');
});
