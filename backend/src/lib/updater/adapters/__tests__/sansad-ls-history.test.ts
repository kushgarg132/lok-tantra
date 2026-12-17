import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { approve, undoProposal } from "../../review";
import { runAdapter } from "../../run";
import { sansadLsHistory, type Former, type History } from "../sansad-ls-history";

const NOW = new Date("2026-12-20T00:00:00Z");
const ext = (value: string, entityId: string) => ({ id: `e${value}`, entityType: "person", entityId, system: "sansad-ls", value });
const person = (id: string, name: string, o = {}) => ({ id, name, dateOfBirth: null, stateCode: null, constituency: null, lokSabhaTerms: [], ...o });
const m = (id: string, name: string, terms: number[], o: Partial<Former> = {}): Former => ({ id, name, nameHi: null, dob: null, state: "Uttar Pradesh", seat: `Seat ${id}`, terms, ...o });
const run = (members: Former[], pending: string[] = []) => runAdapter(sansadLsHistory, { now: NOW, docs: [{
  key: "ls-1-18", url: "https://sansad.in/ls/members", contentType: "application/json", body: JSON.stringify({ members, pending } satisfies History),
}] });
const rows = (n: string) => fake.current.rows(n);
const seed = (people: ReturnType<typeof person>[] = [], ids: ReturnType<typeof ext>[] = []) => { fake.current = fakePrisma({
  stateUT: [{ id: "up", name: "Uttar Pradesh", code: "UP" }], person: people, externalId: ids } as never); };
beforeEach(() => { seed(); http.get.mockReset(); });

describe("sansad-ls-history", () => {
  it("stores the Houses of a former member, never the seat, party or State of the latest one", async () => {
    await run([m("499", "Atal Example", [2, 4, 5], { nameHi: "अटल", dob: "1924-12-25", seat: "Lucknow" })]);
    expect(rows("person")).toEqual([expect.objectContaining({ name: "Atal Example", lokSabhaTerms: [2, 4, 5], constituency: null, stateCode: null })]);
    expect((rows("person")[0].fieldProvenance as Record<string, unknown>).lokSabhaTerms).toMatchObject({ lastChecked: NOW.toISOString() });
    expect(rows("tenure")).toEqual([]);
    expect(rows("changeProposal")[0].reviewGroup).toBe("Last sat in the 1st-6th Lok Sabha");
  });

  it("the first import is held by its updates of people on record; undo restores them", async () => {
    seed([person("p1", "Asha Verma"), person("p2", "Indu Example", { stateCode: "UP", constituency: "Seat 2" })], [ext("1", "p1")]);
    const r = await run([m("1", "Asha Verma", [17, 18]), m("2", "Indu Example", [4, 5]), m("3", "New Former", [9])]);
    expect(r.status).toBe("held");
    const by = (k: string) => rows("changeProposal").find((p) => p.matchKey === `sansad-ls:${k}`)!;
    expect([by("1"), by("2"), by("3")].map((p) => [p.op, p.entityId, p.failedChecks])).toEqual([["update", "p1", []], ["update", "p2", []], ["create", null, []]]);
    await approve(by("1").id, "kush");
    expect(rows("person")[0].lokSabhaTerms).toEqual([17, 18]);
    await undoProposal(by("1").id, "kush");
    expect(rows("person")[0].lokSabhaTerms).toEqual([]);
  });

  it("a match by name and State only waits for review", async () => {
    seed([person("p1", "Ram Singh", { stateCode: "UP" })]);
    await run([m("10", "Ram Singh", [3])]);
    expect(rows("changeProposal")).toEqual([expect.objectContaining({ op: "create", failedChecks: ["exists"], candidates: [expect.objectContaining({ personId: "p1" })] })]);
  });

  it("leaves current members to sansad-ls until they are stored", async () => {
    seed([person("p9", "Later Member", { stateCode: "UP" })]);
    await run([m("7", "Fresh Member", [18]), m("8", "Later Member", [16, 18])], ["7", "8"]);
    expect(rows("changeProposal")).toEqual([]);
  });

  it("two members with one name: the second waits for a human", async () => {
    await run([m("10", "Ram Singh", [3]), m("11", "Ram Singh", [8, 10])]);
    expect(rows("changeProposal").map((p) => p.failedChecks)).toEqual([[], ["possible_duplicate"]]);
  });

  it("two Parliament ids never share one stored person", async () => {
    seed([person("p1", "Ram Singh", { dateOfBirth: new Date("1920-01-01") })]);
    await run([m("10", "Ram Singh", [3], { dob: "1920-01-01" }), m("11", "Ram Singh", [8], { dob: "1920-01-01" })]);
    expect(rows("changeProposal").map((p) => [p.entityId, p.failedChecks])).toEqual([["p1", []], [null, ["possible_duplicate"]]]);
    seed([person("p1", "Ram Singh", { stateCode: "UP", lokSabhaTerms: [3] })], [ext("10", "p1")]);
    await run([m("10", "Ram Singh", [3], { seat: "" }), m("11", "Ram Singh", [8], { seat: "" })]);
    expect(rows("changeProposal")).toEqual([expect.objectContaining({ op: "create", matchKey: "sansad-ls:11", failedChecks: ["possible_duplicate"] })]);
  });

  it("proposes nothing when the stored Houses are the same", async () => {
    await run([m("10", "Ram Singh", [3])]);
    const r = await run([m("10", "Ram Singh", [3])], ["99"]); // a changed document
    expect(r.counts).toMatchObject({ skipped: 0, proposals: 0 });
  });

  const raw = (id: number, o = {}) => ({ mpsno: id, mpFirstLastName: `Member ${id}`, stateName: "Madras", constName: "X", dob: null, partyFname: "P", personalPhone: "9800000001", presentFaddr: "1 Test Marg", ...o });
  const serve = (byHouse: Record<number, object[]>) => http.get.mockImplementation(async (url: string) => {
    const list = byHouse[Number(/loksabha=(\d+)/.exec(url)![1])] ?? [];
    return { body: JSON.stringify({ metaDatasDto: { totalElements: list.length }, membersDtoList: list }) };
  });

  it("fetch joins the rosters per member and keeps no contact detail", async () => {
    seed([], [ext("2", "p2")]);
    serve({ 1: [raw(1)], 3: [raw(1), raw(2)], 18: [raw(2)] });
    const [d] = await sansadLsHistory.fetch();
    const body = JSON.parse(d.body) as History;
    expect(body.members.map((x) => [x.id, x.terms])).toEqual([["1", [1, 3]], ["2", [3, 18]]]);
    expect(Object.keys(body.members[0]).sort()).toEqual(["dob", "id", "name", "nameHi", "seat", "state", "terms"]);
    expect(d.body).not.toMatch(/98000|Marg/);
  });

  it("waits until the current members are approved", async () => {
    serve({ 1: [raw(1)], 18: [raw(2)] });
    expect(await sansadLsHistory.fetch()).toEqual([]);
    expect(http.get).toHaveBeenCalledTimes(1);
  });
});
