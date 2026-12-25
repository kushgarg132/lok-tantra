import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BatchRow, GroupRow, HeldRunCard, ProposalCard, ReportCountsPanel } from "../UpdateReview";
import type { HeldRun, ReviewGroup, ReviewProposal } from "@/types/updater";

const p: ReviewProposal = {
  id: "c1", runId: "r1", source: "s", entityType: "person", op: "create", matchKey: "k:1", entityId: null, before: null, after: { name: "Sampled Person" },
  status: "NEEDS_REVIEW", failedChecks: [], candidates: null, person: null, aiGenerated: false, aiPending: false, aiInput: null, afterHash: "h", sourceUrl: "https://example.org", reviewedBy: null, reviewNote: null, createdAt: "2026-12-17T00:00:00Z", appliedAt: null,
};
const g = (batch: ReviewGroup["batch"] = null): ReviewGroup => ({ entityType: "person", op: "create", reviewGroup: "IN-RJ", open: 15, batch });
const row = (batch: ReviewGroup["batch"]) => renderToStaticMarkup(<GroupRow runId="r1" g={g(batch)} onDone={() => {}} />);
const run = (o: Partial<HeldRun>): HeldRun => ({ id: "r1", source: "s", heldReason: "x", startedAt: "2026-12-17T00:00:00Z", counts: {}, proposals: [], groups: [], ...o });

describe("bulk approval (Story 8.10)", () => {
  it("offers the bulk button only after the spot-check passed", () => {
    expect(row(null)).toContain("Start spot-check");
    const checking = row({ id: "b", state: "checking", size: 10, pending: [p] });
    expect(checking).toContain("9 of 10 approved");
    expect(checking).toContain("Sampled Person");
    const blocked = row({ id: "b", state: "blocked", size: 10, pending: [] });
    expect(blocked).toContain("Spot-check failed");
    for (const html of [row(null), checking, blocked]) expect(html).not.toContain("Approve the other");
    expect(row({ id: "b", state: "passed", size: 10, pending: [] })).toContain("Approve the other 15");
  });

  it("a held run with changes has no approve-all; one without can be accepted", () => {
    const withChanges = renderToStaticMarkup(<HeldRunCard r={run({ counts: { create: 15 }, groups: [g()] })} onDone={() => {}} />);
    expect(withChanges).toContain("person.create · IN-RJ");
    expect(withChanges).not.toContain("Accept run");
    expect(renderToStaticMarkup(<HeldRunCard r={run({})} onDone={() => {}} />)).toContain("Accept run");
  });

  it("shows an applied batch with its undo", () => {
    const html = renderToStaticMarkup(<BatchRow b={{ id: "b", source: "s", entityType: "person", op: "create", reviewGroup: "", approvedBy: "u", approvedAt: null, changes: 390 }} onDone={() => {}} />);
    expect(html).toContain("390 change(s)");
    expect(html).toContain("Undo batch");
  });
});

describe("AI proposals (Story 5.7)", () => {
  const card = (o: Partial<ReviewProposal>) => renderToStaticMarkup(<ProposalCard p={{ ...p, ...o }} view="review" onDone={() => {}} />);
  it("shows the pending badge, what the model read, and only approve-without-AI while pending", () => {
    const html = card({ aiPending: true, failedChecks: ["ai_review"], aiInput: [{ kind: "bill", text: "The Bill amends section 2.", truncated: true, done: false, gaveUp: false }] });
    expect(html).toContain("AI summary pending");
    expect(html).toContain("What the model read");
    expect(html).toContain("The Bill amends section 2. …");
    expect(html).toContain("AI output: check it against the source");
    expect(html).toContain("Approve without AI field");
    expect(html).not.toContain(">Approve<");
  });
  it("a filled one has the normal approve", () => {
    const html = card({ aiGenerated: true, aiInput: [{ kind: "bill", text: "t", truncated: false, done: true, gaveUp: false }] });
    expect(html).toContain("AI-generated");
    expect(html).not.toContain("AI summary pending");
    expect(html).toContain(">Approve<");
    expect(html).not.toContain("read by AI");
  });

  it("Story 5.11: a bench or date the model read says so", () => {
    const html = card({ entityType: "case", aiGenerated: true, failedChecks: ["ai_review"], after: { name: "A vs B", benchSize: 5 },
      aiInput: [{ kind: "case", text: "t", truncated: false, done: true, gaveUp: false }, { kind: "judgment", text: "t", truncated: false, done: true, gaveUp: false }] });
    expect(html).toContain("Bench or date read by AI: check the PDF");
  });
});

describe("error reports by party (Story 13.6)", () => {
  it("lists open reports per party, no-party and not-a-person rows", () => {
    const html = renderToStaticMarkup(<ReportCountsPanel c={{ data: [{ party: "Party One", open: 3 }, { party: null, open: 1 }], notAboutPerson: 2, total: 6 }} />);
    expect(html).toContain("Open error reports by party (6)");
    expect(html).toMatch(/Party One<\/td><td[^>]*>3</);
    expect(html).toMatch(/No party recorded<\/td><td[^>]*>1</);
    expect(html).toMatch(/Not about a person<\/td><td[^>]*>2</);
  });
  it("shows nothing when no report is open", () => {
    expect(renderToStaticMarkup(<ReportCountsPanel c={{ data: [], notAboutPerson: 0, total: 0 }} />)).toBe("");
  });
});
