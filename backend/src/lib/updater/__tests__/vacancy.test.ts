import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { applyProposals } from "../apply/apply";
import { undo } from "../apply/undo";
import { prepareRules, validate } from "../rules";
import type { Proposal } from "../types";

const NOW = new Date("2026-12-17T00:00:00Z");
const p = (op: "create" | "close", after: Record<string, unknown>, entityId?: string): Proposal => ({ entityType: "vacancy", op, matchKey: "v", after: { label: "Seat", ...after }, entityId, sourceUrl: "https://example.org" });
const check = async (x: Proposal, all = [x]) => validate(x, { now: NOW, extra: await prepareRules(all, { now: NOW }) });
const row = (id: string, x: Proposal) => ({ id, runId: "r", source: "s", status: "PENDING", failedChecks: [], appliedAt: null, entityId: null, person: null, reviewNote: null, reviewedBy: null, batchId: null, ...x, ...(x.entityId ? {} : { entityId: null }) });

beforeEach(() => { fake.current = fakePrisma({ updateRun: [{ id: "r", startedAt: NOW }], vacancy: [{ id: "v1", positionId: "a", startsOn: new Date("2026-11-03"), endsOn: null }] } as never); });

describe("vacancy rules", () => {
  it("a create needs a past start and a seat with no open vacancy", async () => {
    expect(await check(p("create", { positionId: "b", startsOn: "2026-12-01" }))).toEqual([]);
    expect(await check(p("create", { positionId: "b", startsOn: null }))).toEqual(["no_start"]);
    expect(await check(p("create", { positionId: "b", startsOn: "2027-01-01" }))).toEqual(["start_future"]);
    expect(await check(p("create", { positionId: "a", startsOn: "2026-12-01" }))).toEqual(["overlap"]);
  });

  it("a close needs an end on or after the start", async () => {
    expect(await check(p("close", { endsOn: "2026-12-15" }, "v1"))).toEqual([]);
    expect(await check(p("close", { endsOn: null }, "v1"))).toEqual(["close_without_end"]);
    expect(await check(p("close", { endsOn: "2026-10-01" }, "v1"))).toEqual(["end_before_start"]);
  });
});

describe("vacancy applier", () => {
  it("close and its undo, create and its undo", async () => {
    fake.current.rows("changeProposal").push(row("c1", p("close", { endsOn: "2026-12-15" }, "v1")) as never, row("c2", p("create", { positionId: "b", startsOn: "2026-12-01" })) as never);
    expect((await applyProposals(["c1", "c2"], { status: "AUTO_APPLIED" })).applied).toEqual(["c1", "c2"]);
    expect(fake.current.rows("vacancy").map((v) => [v.positionId, v.endsOn])).toEqual([["a", new Date("2026-12-15")], ["b", null]]);
    await undo("c1", "kush");
    await undo("c2", "kush");
    expect(fake.current.rows("vacancy").map((v) => [v.positionId, v.endsOn])).toEqual([["a", null]]);
  });

  it("refuses a second open vacancy for one Office", async () => {
    fake.current.rows("changeProposal").push(row("c1", p("create", { positionId: "a", startsOn: "2026-12-01" })) as never);
    expect((await applyProposals(["c1"], { status: "APPROVED" })).failed).toEqual(["c1"]);
  });
});
