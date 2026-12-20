import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/search/drop", () => ({ dropSearchDocs: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import {
  factRefError, fileReport, reportCountsByParty, hashToken, reportRunId, reportStatus, MAX_OPEN_PER_FACT, MAX_REPORTS_PER_DAY, ReportCapReached, ReportFactNotFound, ReportsPaused,
} from "../report";
import { approve, openReviewCount, pickCandidate, reject, undoProposal } from "../review";
import { ReviewInvalid, ReviewRejected } from "../review-errors";

const NOW = new Date("2026-12-18T10:00:00Z");
const REF = "Person.constituency#p1";
const rows = (n: string) => fake.current.rows(n);

beforeEach(() => {
  fake.current = fakePrisma({
    person: [{ id: "p1", name: "A Person", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: "X", assets: null, criminalCases: null }],
  } as never);
});

describe("factRefError (P5 Entity.field#id)", () => {
  it.each([REF, "Tenure.endDate#t1", "Person.*#p1"])("accepts %s", (ref) => expect(factRefError(ref)).toBeNull());
  it.each(["Person.constituency", "person.name#p1", "User.email#u1", "Person.nope#p1", "Person.tenures#p1", "Person.name#a b"])(
    "refuses %s", (ref) => expect(factRefError(ref)).toEqual(expect.any(String)));
});

describe("reportRunId", () => {
  it("is one run per IST day", () => {
    expect(reportRunId(new Date("2026-12-18T18:29:00Z"))).toBe("error-reports-2026-12-18");
    expect(reportRunId(new Date("2026-12-18T18:30:00Z"))).toBe("error-reports-2026-12-19");
  });
});

describe("fileReport", () => {
  it("holds a ChangeProposal of kind error_report on the day's run, token stored hashed", async () => {
    const { token } = await fileReport({ ref: REF, value: "Y", link: "https://eci.gov.in/x", note: "moved seat" }, NOW);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rows("updateRun")).toEqual([expect.objectContaining({ id: "error-reports-2026-12-18", source: "error-reports", trigger: "report", status: "running" })]);
    const [p] = rows("changeProposal");
    expect(p).toMatchObject({
      runId: "error-reports-2026-12-18", kind: "error_report", source: "error-reports", entityType: "Person", entityId: "p1",
      matchKey: REF, op: "update", status: "NEEDS_REVIEW", failedChecks: ["error_report"], sourceUrl: "https://eci.gov.in/x",
      after: { field: "constituency", value: "Y", link: "https://eci.gov.in/x", note: "moved seat" }, reportTokenHash: hashToken(token),
    });
    expect(JSON.stringify(rows("changeProposal"))).not.toContain(token);
  });

  it("reuses the day's run and keeps the reported field of a whole-row ref", async () => {
    await fileReport({ ref: REF, note: "a" }, NOW);
    await fileReport({ ref: "Person.name#p1", note: "b" }, NOW);
    expect(rows("updateRun")).toHaveLength(1);
    expect(rows("changeProposal")[1]).toMatchObject({ sourceUrl: "", after: { field: "name", value: null, link: null, note: "b" } });
  });

  it("refuses a Fact that does not exist", async () => {
    await expect(fileReport({ ref: "Person.name#nope", note: "x" }, NOW)).rejects.toBeInstanceOf(ReportFactNotFound);
    expect(rows("changeProposal")).toHaveLength(0);
  });

  it(`refuses the ${MAX_OPEN_PER_FACT + 1}st open report on one Fact; closed ones do not count`, async () => {
    for (let i = 0; i < MAX_OPEN_PER_FACT; i++) await fileReport({ ref: REF, note: `n${i}` }, NOW);
    await expect(fileReport({ ref: REF, note: "one more" }, NOW)).rejects.toBeInstanceOf(ReportCapReached);
    expect(rows("changeProposal")).toHaveLength(MAX_OPEN_PER_FACT);
    await fileReport({ ref: "Person.name#p1", note: "other field" }, NOW); // another Fact
    rows("changeProposal")[0].status = "REJECTED";
    await fileReport({ ref: REF, note: "after a reject" }, NOW);
  });

  it("counts every whole-row spelling of one Fact against one cap (review)", async () => {
    const spellings = ["Person.name#p1", "Person.*#p1", "Person.id#p1"];
    for (let i = 0; i < MAX_OPEN_PER_FACT; i++) await fileReport({ ref: spellings[i % 3], note: `n${i}` }, NOW);
    for (const ref of spellings) await expect(fileReport({ ref, note: "more" }, NOW)).rejects.toBeInstanceOf(ReportCapReached);
    expect(new Set(rows("changeProposal").map((p) => p.matchKey))).toEqual(new Set(["Person.*#p1"]));
  });

  it("answers a row hidden whole as missing (review)", async () => {
    rows("suppression").push({ id: "s1", entityType: "Person", entityId: "p1", field: "*" });
    await expect(fileReport({ ref: REF, note: "x" }, NOW)).rejects.toBeInstanceOf(ReportFactNotFound);
    expect(rows("changeProposal")).toHaveLength(0);
  });

  it(`pauses intake after ${MAX_REPORTS_PER_DAY} reports in one IST day (review)`, async () => {
    await fileReport({ ref: REF, note: "first" }, NOW);
    const [p] = rows("changeProposal");
    for (let i = 1; i < MAX_REPORTS_PER_DAY; i++) rows("changeProposal").push({ ...p, id: `x${i}`, status: "REJECTED" });
    await expect(fileReport({ ref: REF, note: "flood" }, NOW)).rejects.toBeInstanceOf(ReportsPaused);
    await fileReport({ ref: REF, note: "next day" }, new Date("2026-12-19T10:00:00Z"));
  });
});

describe("reportStatus", () => {
  it("maps the review state and never returns the report text", async () => {
    const { token } = await fileReport({ ref: REF, value: "secret value", note: "secret note" }, NOW);
    const s = await reportStatus(token);
    expect(s).toEqual({ ref: REF, status: "open", createdAt: expect.any(String) });
    rows("changeProposal")[0].status = "APPROVED";
    expect((await reportStatus(token))?.status).toBe("accepted");
    rows("changeProposal")[0].status = "REJECTED";
    expect((await reportStatus(token))?.status).toBe("rejected");
    expect(JSON.stringify(s)).not.toContain("secret");
  });
  it("is null for an unknown token", async () => {
    expect(await reportStatus("x".repeat(43))).toBeNull();
  });
});

describe("Review Queue on an error report", () => {
  beforeEach(async () => { await fileReport({ ref: REF, value: "Y" }, NOW); });
  const id = () => rows("changeProposal")[0].id;

  it("approve accepts it without touching data", async () => {
    await approve(id(), "admin-1", {}, "fixed by hand entry");
    expect(rows("changeProposal")[0]).toMatchObject({ status: "APPROVED", reviewedBy: "admin-1", reviewNote: "note: fixed by hand entry", appliedAt: null });
    expect(rows("person")[0].constituency).toBe("X");
    expect(rows("dataProvenance")).toHaveLength(0);
  });
  it("refuses edits, pick and undo", async () => {
    await expect(approve(id(), "admin-1", { value: "Z" })).rejects.toBeInstanceOf(ReviewInvalid);
    await expect(pickCandidate(id(), "p1", "admin-1")).rejects.toBeInstanceOf(ReviewInvalid);
    await approve(id(), "admin-1");
    await expect(undoProposal(id(), "admin-1")).rejects.toBeInstanceOf(ReviewRejected);
  });
  it("reject closes it", async () => {
    await reject(id(), "admin-1");
    expect(rows("changeProposal")[0].status).toBe("REJECTED");
  });
  it("does not count toward the expansion pause", async () => {
    expect(await openReviewCount()).toBe(0);
  });
});

describe("reportCountsByParty (Story 13.6)", () => {
  beforeEach(() => {
    fake.current = fakePrisma({
      politicalParty: [{ id: "pp1", name: "Party One" }, { id: "pp2", name: "Party Two" }],
      person: [
        { id: "p1", name: "A", partyId: "pp1" }, { id: "p2", name: "B", partyId: "pp1" }, { id: "p3", name: "C", partyId: "pp2" }, { id: "p4", name: "D", partyId: null },
      ],
      tenure: [{ id: "t1", personId: "p3", positionId: "x", startDate: NOW }],
      activityRecord: [{ id: "a1", personId: "p2" }],
      changeProposal: [
        ["Person", "p1"], ["Person", "p1"], ["ActivityRecord", "a1"], ["Tenure", "t1"], ["Person", "p4"], ["Bill", "b1"], ["Person", "gone"],
      ].map(([entityType, entityId], i) => ({ id: `c${i}`, kind: "error_report", status: "NEEDS_REVIEW", entityType, entityId }))
        .concat([
          { id: "closed", kind: "error_report", status: "REJECTED", entityType: "Person", entityId: "p3" },
          { id: "feed", kind: "source", status: "NEEDS_REVIEW", entityType: "person", entityId: "p3" },
        ]),
    } as never);
  });

  it("groups open reports by the reported Person's party, through a Tenure or an ActivityRecord too", async () => {
    expect(await reportCountsByParty()).toEqual({
      data: [{ party: "Party One", open: 3 }, { party: "Party Two", open: 1 }, { party: null, open: 1 }],
      notAboutPerson: 2, total: 7,
    });
  });
});
