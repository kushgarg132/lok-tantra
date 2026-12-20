import { describe, expect, it } from "vitest";
import { draftProblem, factRef, failureKey, reportBody } from "../report-model";

const draft = { ref: "Tenure.startDate#t1", value: "", link: "", note: "", website: "" };

describe("report-model (Story 13.5)", () => {
  it("builds P5 references", () => {
    expect(factRef("Tenure", "partyName", "clx1")).toBe("Tenure.partyName#clx1");
    expect(factRef("Position", "*", "p1")).toBe("Position.*#p1");
  });

  it("asks for a value or a note, and an http(s) link only", () => {
    expect(draftProblem(draft)).toBe("report.needValueOrNote");
    expect(draftProblem({ ...draft, value: "  " })).toBe("report.needValueOrNote");
    expect(draftProblem({ ...draft, note: "wrong date" })).toBeNull();
    expect(draftProblem({ ...draft, value: "2024-06-05", link: "javascript:alert(1)" })).toBe("report.badLink");
    expect(draftProblem({ ...draft, value: "2024-06-05", link: "not a url" })).toBe("report.badLink");
    expect(draftProblem({ ...draft, value: "2024-06-05", link: "https://sansad.in/ls" })).toBeNull();
  });

  it("sends trimmed fields only, never an empty link, and the honeypot as typed", () => {
    expect(reportBody({ ...draft, value: " 5 Jun 2024 ", link: " " })).toEqual({ ref: "Tenure.startDate#t1", value: "5 Jun 2024" });
    expect(reportBody({ ...draft, note: "n", link: "https://x.in", website: "spam" })).toEqual({ ref: "Tenure.startDate#t1", note: "n", link: "https://x.in", website: "spam" });
  });

  it("maps every refusal of POST /api/reports to its own message", () => {
    expect([400, 404, 409, 429, 503, 500, 0].map(failureKey)).toEqual([
      "report.failed.invalid", "report.failed.gone", "report.failed.cap", "report.failed.rate", "report.failed.paused", "report.failed.other", "report.failed.other",
    ]);
  });
});
