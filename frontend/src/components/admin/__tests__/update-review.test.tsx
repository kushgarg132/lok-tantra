import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BatchRow, GroupRow, HeldRunCard } from "../UpdateReview";
import type { HeldRun, ReviewGroup, ReviewProposal } from "@/types/updater";

const p: ReviewProposal = {
  id: "c1", runId: "r1", source: "s", entityType: "person", op: "create", matchKey: "k:1", entityId: null, before: null, after: { name: "Sampled Person" },
  status: "NEEDS_REVIEW", failedChecks: [], candidates: null, person: null, aiGenerated: false, sourceUrl: "https://example.org", reviewedBy: null, reviewNote: null, createdAt: "2026-12-17T00:00:00Z", appliedAt: null,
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
