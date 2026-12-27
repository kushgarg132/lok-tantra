import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { fakePrisma } from "./fake-prisma";
import { doc, testAdapter } from "./test-adapter";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { applyProposals } from "../apply/apply";
import { guardElection } from "../guard";
import { fieldKey, POLICY, reviewFields } from "../rules/policy";
import { runAdapter } from "../run";
import type { Proposal } from "../types";

// Story 10.5: per-field policy (D20) and election mode (D35).
type Row = Record<string, unknown> & { id: string };
const rows = (n: string) => fake.current.rows(n);
const T1 = new Date("2026-12-01T00:00:00Z"), T2 = new Date("2026-12-02T00:00:00Z");

describe("policy table", () => {
  it("every key names a model and a field of it (P5)", () => {
    for (const k of Object.keys(POLICY)) {
      const [entity, field] = k.split(".");
      const model = Prisma.dmmf.datamodel.models.find((m) => m.name === entity);
      expect(model, k).toBeDefined();
      if (field !== "*") expect(model!.fields.map((f) => f.name), k).toContain(field);
    }
    expect([fieldKey("affidavit", "cases"), fieldKey("affidavit", "totalAssets"), fieldKey("person", "name")]).toEqual(["AffidavitCase.*", "Affidavit.totalAssets", "Person.name"]);
  });

  const now = { totalAssets: 100, caseCount: 1, cases: [{ text: "A" }], filingUrl: "https://e.org/1" };
  const none = { totalAssets: null, caseCount: null, cases: null, filingUrl: null };
  const of = (after: object, current: Record<string, unknown> | null, op = "update") => reviewFields({ entityType: "affidavit", op, after } as never, current);
  it("the first value waits, a declared 0 too; a change of a stored value does not; a case not seen before does", () => {
    expect(of(now, none)).toEqual(["Affidavit.totalAssets", "Affidavit.caseCount", "AffidavitCase.*"]);
    expect(of({ totalAssets: 0, caseCount: 0, cases: [] }, none)).toEqual(["Affidavit.totalAssets", "Affidavit.caseCount", "AffidavitCase.*"]);
    expect(of({ ...now, totalAssets: 200 }, now)).toEqual([]);
    expect(of({ ...now, caseCount: 0, cases: [] }, now)).toEqual([]);
    expect(of({ ...now, caseCount: 2, cases: [{ text: "A" }, { text: "B" }] }, now)).toEqual(["AffidavitCase.*"]);
    expect(of({ filingUrl: "https://e.org/2" }, none)).toEqual([]);
    expect(reviewFields({ entityType: "person", op: "create", after: { name: "X" } }, null)).toEqual([]);
  });
});

describe("guardElection", () => {
  const e = (items: number, n = 0, entityType = "tenure", op = "create") => guardElection({ label: "IN-BR assembly 2025", seats: 243, items, proposals: Array.from({ length: n }, () => ({ entityType, op })) });
  it("holds for zero items or more Tenures of one op than seats, and for nothing else", () => {
    expect(e(0)).toBe("IN-BR assembly 2025: zero items");
    for (const op of ["create", "close", "update"]) { expect(e(1, 243, "tenure", op)).toBeNull(); expect(e(1, 244, "tenure", op)).toBe(`IN-BR assembly 2025: ${op} 244 > 243 seats`); }
    expect(e(1, 2600, "candidateRecord", "update")).toBeNull();
  });
});

describe("runner", () => {
  const affidavit = (id: string, after: object): Proposal => ({ entityType: "affidavit", op: "update", matchKey: `m:${id}`, entityId: id, sourceUrl: "https://e.org/1", group: "LS", after: { totalAssets: 100, caseCount: 0, cases: [], filingUrl: "https://e.org/1", ...after } });
  const seat = (id: string): Proposal => ({ entityType: "person", op: "update", matchKey: `p:${id}`, entityId: id, sourceUrl: "https://e.org/1", after: { constituency: "New" } });
  const person = (id: string): Row => ({ id, name: id, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null });

  describe("first import", () => {
    beforeEach(() => { fake.current = fakePrisma({ person: [person("p1")], candidateRecord: ["c1", "c2"].map((id) => ({ id })) } as never); });

    it("waits on the held run without a failed check while the rest of the run applies", async () => {
      const r = await runAdapter(testAdapter([doc("a", [affidavit("c1", {}), affidavit("c2", { totalAssets: -1 }), seat("p1")])]), { now: T1 });
      expect(r).toMatchObject({ status: "held", heldReason: "first import: 1 to review", counts: { applied: 1, review: 2 } });
      expect(rows("changeProposal").map((p) => [p.matchKey, p.status, p.failedChecks])).toEqual([["m:c1", "NEEDS_REVIEW", []], ["m:c2", "NEEDS_REVIEW", ["assets_invalid"]], ["p:p1", "AUTO_APPLIED", []]]);
      expect(rows("affidavit")).toEqual([]);
    });

    it("once stored, a correction applies on its own and an identical re-fetch only moves lastCheckedAt", async () => {
      const cases = [{ text: "A" }];
      await runAdapter(testAdapter([doc("a", [affidavit("c1", { caseCount: 1, cases })])]), { now: T1 });
      await applyProposals([rows("changeProposal")[0].id], { status: "APPROVED" });
      const fix = await runAdapter(testAdapter([doc("a", [affidavit("c1", { caseCount: 1, cases, totalAssets: 200 })])]), { now: T1 });
      expect(fix).toMatchObject({ status: "applied", counts: { applied: 1 } });

      const same = testAdapter([doc("a", [affidavit("c1", { caseCount: 1, cases, totalAssets: 200 })])]);
      same.checkedScope = async () => ({ entityType: "affidavit", rows: [{ id: "c1", matchKey: "m:c1" }] });
      const events = rows("entityEvent").length, before = structuredClone(rows("affidavit")[0]);
      expect(await runAdapter(same, { now: T2 })).toMatchObject({ status: "applied", counts: { applied: 0, checked: 1 } });
      expect(rows("affidavit")[0]).toEqual({ ...before, lastCheckedAt: T2 });
      expect(rows("affidavitCase")[0].lastCheckedAt).toEqual(T2);
      expect(rows("entityEvent")).toHaveLength(events);
    });
  });

  describe("election mode", () => {
    const N = 10;
    // The fake has no relations: the State's code sits on the election row.
    const election = (status: string, code = "IN-BR", totalSeats = N) => ({ id: `e-${code}`, type: "assembly", year: 2025, kind: "general", status, code, totalSeats });
    const close = (i: number): Proposal => ({ entityType: "tenure", op: "close", matchKey: `t:${i}`, entityId: `t${i}`, sourceUrl: "https://e.org/1", after: { endDate: "2025-11-14" } });
    const closes = (n: number, from = 0) => Array.from({ length: n }, (_, i) => close(from + i));
    const seed = (elections: Row[]) => { fake.current = fakePrisma({
      election: elections, person: Array.from({ length: 30 }, (_, i) => person(`p${i}`)),
      tenure: Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, personId: `p${i}`, positionId: `s${i}`, startDate: new Date("2020-11-10T00:00:00Z"), endDate: null, sourceId: null, sourceUpdatedAt: null, lastCheckedAt: null })),
      position: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, multiHolder: false })),
    } as never); };
    // The doc key names the State, as a results feed's would.
    const results = (docs: ReturnType<typeof doc>[]) => Object.assign(testAdapter(docs, { active: N, total: N }), {
      electionOf: (d: { key: string }) => ({ jurisdiction: d.key.split(":")[0], type: "assembly", year: 2025, kind: "general" as const }) });

    it.each(["counting", "declared"])("%s: every seat may change hands", async (status) => {
      seed([election(status)]);
      expect(await runAdapter(results([doc("IN-BR:1", closes(N))]), { now: T1 })).toMatchObject({ status: "applied", counts: { applied: N } });
    });

    it("scheduled, no such Election, or an adapter that is not a results Source: the normal guard holds", async () => {
      for (const [e, a] of [
        [[election("scheduled")], results], [[], results], [[election("declared")], (d) => testAdapter(d, { active: N, total: N })],
      ] as [Row[], (d: ReturnType<typeof doc>[]) => ReturnType<typeof testAdapter>][]) {
        seed(e);
        expect(await runAdapter(a([doc("IN-BR:1", closes(N))]), { now: T1 })).toMatchObject({ status: "held", heldReason: "close 10 > max(3, 10% of 10)", counts: { applied: 0 } });
      }
    });

    it("more than the seats holds the run, counted per Election over its docs", async () => {
      seed([election("counting"), election("counting", "IN-GA", 2)]);
      expect(await runAdapter(results([doc("IN-BR:1", closes(3)), doc("IN-GA:1", closes(2, 10)), doc("IN-GA:2", closes(1, 12))]), { now: T1 }))
        .toMatchObject({ status: "held", heldReason: "IN-GA assembly 2025: close 3 > 2 seats", counts: { applied: 0, review: 6 } });
    });

    it("zero items hold; fewer rows than last time do not", async () => {
      seed([election("counting")]);
      expect(await runAdapter(results([doc("IN-BR:1", [])]), { now: T1 })).toMatchObject({ status: "held", heldReason: "IN-BR assembly 2025: zero items" });
      seed([election("counting")]);
      await runAdapter(results([doc("IN-BR:1", closes(9))]), { now: T1 });
      expect(await runAdapter(results([doc("IN-BR:1", closes(1, 9))]), { now: T2 })).toMatchObject({ status: "applied", counts: { applied: 1 } });
    });
  });
});
