import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { applyProposals } from "../../apply/apply";
import { prepareRules, validate } from "../../rules";
import { runAdapter } from "../../run";
import type { RawDoc } from "../../types";
import { candidateUrl, listUrl, LISTS, myneta, pageOf, rupees, winnersOf } from "../myneta";

// Fixtures are hand-written (no permission to fetch myneta.info): see __fixtures__/myneta/README.md.
type Row = Record<string, unknown>;
const NOW = new Date("2026-12-18T00:00:00Z");
const html = (f: string) => readFileSync(join(__dirname, "../__fixtures__/myneta", f), "utf8");
const LS = "LokSabha2024";
const winnersDoc = (f = "winners-ls.html", slug = LS): RawDoc => ({ key: `winners:${slug}`, url: listUrl(LISTS.find((l) => l.slug === slug)!), contentType: "application/json", body: JSON.stringify({ rows: winnersOf(html(f)) }) });
const pageDoc = (f: string, id: string): RawDoc => ({ key: `candidate:${LS}:${id}`, url: candidateUrl(LS, id), contentType: "application/json", body: JSON.stringify(pageOf(html(f))) });
const ext = (entityId: string, value: string) => ({ id: `x-${value}`, entityType: "person", entityId, system: "myneta", value });
const PEOPLE = [
  { id: "p1", name: "Asha Verma", constituency: "Wayanad", stateCode: "KL" },
  { id: "p2", name: "Ravi Kumar", constituency: "Bansgaon", stateCode: "UP" },
  { id: "p3", name: "Meena Das", constituency: "Kannur", stateCode: "KL" },
  { id: "p4", name: "Kiran Rao", constituency: null, stateCode: "KL" },
];
const seed = (o: Record<string, Row[]> = {}) => {
  fake.current = fakePrisma({ person: PEOPLE, stateUT: [{ id: "kl", name: "Kerala", code: "KL" }], ...o } as never);
};
const rows = (n: string) => fake.current.rows(n);
const year = new Date().toISOString().slice(0, 10);
beforeEach(() => { seed(); http.get.mockReset(); });

describe("page readers", () => {
  it("winnersOf reads the rows by header, strips (SC)/(ST) and keeps no party or education", () => {
    const ws = winnersOf(html("winners-ls.html"));
    expect(ws.map((w) => [w.id, w.name, w.seat, w.cases])).toEqual([["101", "Asha Verma", "WAYANAD", "2"], ["102", "Ravi Kumar", "BANSGAON", "0"], ["103", "Meena Das", "KANNUR", "1"], ["104", "Nil Asset Singh", "ALAPPUZHA", "0"]]);
    expect(Object.keys(ws[0]).sort()).toEqual(["assets", "cases", "id", "name", "seat"]);
    expect(winnersOf(html("winners-rs.html")).map((w) => w.seat)).toEqual(["Kerala", "Atlantis"]);
  });

  it("winnersOf fails on a page without the winners table (layout change), not with zero rows", () => {
    expect(() => winnersOf("<html><table><tr><th>Sno</th></tr></table></html>")).toThrow(/no winners table/);
  });

  it("pageOf keeps the figures and case columns only: no relative, age, address, PAN or ADR tag", () => {
    const p = pageOf(html("candidate-full.html"));
    expect(p).toMatchObject({ name: "Asha Verma", assets: "Rs 1,23,45,678 ~ 1 Crore+", count: "2" });
    expect(p.cases).toEqual([
      { ipc: "143, 147, 149, 283", other: "Kerala Police Act s.120(b)", charged: "No", convicted: false },
      { ipc: "420, 120B", other: "Complainant phone 98765 43210", charged: "Yes", convicted: false },
    ]);
    const body = JSON.stringify(p);
    for (const s of ["Ram Prasad", "673121", "Hill Road", "ABCDE1234F", "54", "Serious", "Agriculture", "University"]) expect(body).not.toContain(s);
  });

  it("rupees: Indian grouping, Nil as 0, anything else null", () => {
    expect([rupees("Rs 1,23,45,678 ~ 1 Crore+"), rupees("Rs 45,00,000"), rupees("Nil"), rupees("Rs 12,3x,000 ~ 12 Lacs+"), rupees(""), rupees(null), rupees("12,000")])
      .toEqual([12345678, 4500000, 0, null, null, null, null]);
  });
});

describe("permission lock (CV-NFR-13)", () => {
  it("fetch() sends no request while the Source is missing or pending", async () => {
    await expect(myneta.fetch()).rejects.toThrow('myneta: permission not registered in the Source register; bulk use needs "granted"');
    seed({ source: [{ id: "s", name: "myneta", url: "https://myneta.info", permissionStatus: "pending" }] });
    await expect(myneta.fetch()).rejects.toThrow('permission "pending"');
    expect(http.get).not.toHaveBeenCalled();
    expect(myneta.requiresPermission).toBe(true);
    expect(myneta.importTypes).toBeUndefined(); // an uploaded page is bulk use too
  });

  it("once granted: both winners lists, then only the candidate pages of mapped winners, reduced to the kept fields", async () => {
    seed({ source: [{ id: "s", name: "myneta", url: "https://myneta.info", permissionStatus: "granted" }], externalId: [ext("p1", `${LS}:101`)] });
    http.get.mockImplementation(async (url: string) => ({ body: url.includes("candidate.php") ? html("candidate-full.html") : url.includes("RajyaSabha") ? html("winners-rs.html") : html("winners-ls.html") }));
    const docs = await myneta.fetch();
    expect(docs.map((d) => d.key)).toEqual([`winners:${LS}`, `candidate:${LS}:101`, "winners:RajyaSabha2024"]);
    expect(http.get.mock.calls.map((c) => c[0])).toEqual([listUrl(LISTS[0]), candidateUrl(LS, "101"), listUrl(LISTS[1])]);
    expect(docs[1].body).not.toContain("Ram Prasad");
  });
});

describe("winners lists (AC 1, 4)", () => {
  it("proposes each unmapped winner with a hint (Lok Sabha: Constituency; Rajya Sabha: State code) and the list's figures", async () => {
    seed({ externalId: [ext("p2", `${LS}:102`)] });
    const ps = await myneta.parse(winnersDoc());
    expect(ps.map((p) => p.matchKey)).toEqual(["myneta:LokSabha2024:101", "myneta:LokSabha2024:103", "myneta:LokSabha2024:104"]); // 102 is mapped
    expect(ps[0]).toMatchObject({ entityType: "person", op: "update", group: LS, person: { system: "myneta", value: `${LS}:101`, name: "Asha Verma", constituency: "WAYANAD" }, sourceUrl: candidateUrl(LS, "101") });
    expect(ps[0].entityId).toBeUndefined();
    expect(ps[0].after).toEqual({
      assets: { total: 12345678, affidavitYear: 2024, sourceUrl: candidateUrl(LS, "101"), fetchedAt: year },
      criminalCases: { count: 2, cases: [], affidavitYear: 2024, sourceUrl: candidateUrl(LS, "101"), fetchedAt: year },
    });
    expect([(ps[1].after.assets as Row).total, (ps[2].after.assets as Row).total]).toEqual([null, 0]);
    expect(myneta.countItems!(winnersDoc())).toBe(4);
    const rs = await myneta.parse(winnersDoc("winners-rs.html", "RajyaSabha2024"));
    expect(rs.map((p) => p.person)).toEqual([
      { system: "myneta", value: "RajyaSabha2024:7", name: "Kiran Rao", stateCode: "KL" },
      { system: "myneta", value: "RajyaSabha2024:8", name: "Somebody Else" }, // unknown State: no code, so review
    ]);
  });

  it("a run matches by exact rules, sends the unknown and the malformed to review, and holds the first run", async () => {
    const res = await runAdapter(myneta, { now: NOW, docs: [winnersDoc()] });
    expect(res.status).toBe("held"); // nobody mapped yet: every update is over the guard
    const by = new Map(rows("changeProposal").map((p) => [String(p.matchKey).split(":").pop(), p]));
    expect(by.get("101")).toMatchObject({ entityId: "p1", failedChecks: [] });
    expect(by.get("102")).toMatchObject({ entityId: "p2", failedChecks: [] }); // "BANSGAON (SC)" agrees with "Bansgaon"
    expect(by.get("103")).toMatchObject({ entityId: "p3", failedChecks: ["assets_invalid"] });
    expect(by.get("104")).toMatchObject({ entityId: null, failedChecks: ["unmatched"] });
    expect((by.get("104")!.candidates as unknown[]).length).toBe(3);

    // Approving saves the MyNeta id: the next run reads the candidate page instead of the list row.
    const { applied } = await applyProposals([String(by.get("101")!.id)], { status: "APPROVED" });
    expect(applied).toHaveLength(1);
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "person", entityId: "p1", system: "myneta", value: `${LS}:101` })]);
    expect(rows("person").find((p) => p.id === "p1")!.assets).toMatchObject({ total: 12345678, affidavitYear: 2024 });
    expect((await myneta.parse(winnersDoc())).map((p) => p.matchKey)).not.toContain("myneta:LokSabha2024:101");
  });
});

describe("candidate pages (AC 2, 3, 5)", () => {
  const mapped = (o: Record<string, Row[]> = {}) => seed({ externalId: [ext("p1", `${LS}:101`), ext("p2", `${LS}:102`), ext("p3", `${LS}:103`)], ...o });

  it("full record: total, count, one redacted summary per case, affidavit year and source URL", async () => {
    mapped();
    const [p] = await myneta.parse(pageDoc("candidate-full.html", "101"));
    expect(p).toMatchObject({ entityId: "p1", matchKey: `myneta:${LS}:101`, sourceUrl: candidateUrl(LS, "101") });
    expect(p.after).toEqual({
      assets: { total: 12345678, affidavitYear: 2024, sourceUrl: candidateUrl(LS, "101"), fetchedAt: year },
      criminalCases: {
        count: 2, affidavitYear: 2024, sourceUrl: candidateUrl(LS, "101"), fetchedAt: year,
        cases: [{ summary: "IPC 143, 147, 149, 283; Kerala Police Act s.120(b); charges framed: No" }, { summary: "IPC 420, 120B; Complainant phone [redacted]; charges framed: Yes" }],
      },
    });
    expect(validate(p, { now: NOW })).toEqual([]);
  });

  it("record with no cases: count 0 and no summaries, which is data, not missing", async () => {
    mapped();
    const [p] = await myneta.parse(pageDoc("candidate-no-cases.html", "102"));
    expect(p.after.criminalCases).toMatchObject({ count: 0, cases: [] });
    expect((p.after.assets as Row).total).toBe(4500000);
    expect(validate(p, { now: NOW })).toEqual([]);
  });

  it("malformed figure: rejected by the rules, and an approval cannot store it either", async () => {
    mapped();
    const res = await runAdapter(myneta, { now: NOW, docs: [pageDoc("candidate-malformed.html", "103")] });
    const [cp] = rows("changeProposal");
    expect(cp).toMatchObject({ entityId: "p3", status: "NEEDS_REVIEW", failedChecks: ["assets_invalid"] });
    expect(res.counts.applied).toBe(0);
    const { failed } = await applyProposals([String(cp.id)], { status: "APPROVED" });
    expect(failed).toEqual([cp.id]);
    expect(rows("person").find((p) => p.id === "p3")!.assets ?? null).toBeNull();
  });

  it("an older affidavit than the stored one waits for review", async () => {
    const stored = { total: 1, affidavitYear: 2026, sourceUrl: null, fetchedAt: "2026-12-01" };
    mapped({ person: PEOPLE.map((p) => (p.id === "p2" ? { ...p, assets: stored } : p)) });
    const p = (await myneta.parse(pageDoc("candidate-no-cases.html", "102")))[0];
    const extra = await prepareRules([p], { now: NOW });
    expect(validate(p, { now: NOW, extra })).toEqual(["affidavit_older"]);
  });

  it("a page equal to the stored record apart from the read date is not proposed; a page of an unmapped id neither", async () => {
    mapped();
    const [p] = await myneta.parse(pageDoc("candidate-no-cases.html", "102"));
    const old = (v: unknown) => ({ ...(v as Row), fetchedAt: "2026-01-01" });
    mapped({ person: PEOPLE.map((x) => (x.id === "p2" ? { ...x, assets: old(p.after.assets), criminalCases: old(p.after.criminalCases) } : x)) });
    expect(await myneta.parse(pageDoc("candidate-no-cases.html", "102"))).toEqual([]);
    expect(myneta.countItems!(pageDoc("candidate-no-cases.html", "102"))).toBe(1); // still an item for the zero-items check
    expect(await myneta.parse(pageDoc("candidate-full.html", "999"))).toEqual([]);
  });

  it("a page with no figure at all counts as no item (layout change)", () => {
    expect(myneta.countItems!({ ...pageDoc("candidate-full.html", "101"), body: JSON.stringify(pageOf("<html><h2>X</h2></html>")) })).toBe(0);
  });

  it("recordCounts: people with a MyNeta id", async () => {
    mapped();
    expect(await myneta.recordCounts()).toEqual({ active: 3, total: 3 });
  });
});
