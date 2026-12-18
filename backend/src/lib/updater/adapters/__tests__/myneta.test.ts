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
import { RobotsDisallowedError } from "../../fetch";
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
  it("winnersOf keeps id, name and seat only ((SC)/(ST) stripped): no party, education or figures", () => {
    const ws = winnersOf(html("winners-ls.html"));
    expect(ws).toEqual([{ id: "101", name: "Asha Verma", seat: "WAYANAD" }, { id: "102", name: "Ravi Kumar", seat: "BANSGAON" }, { id: "103", name: "Meena Das", seat: "KANNUR" }, { id: "104", name: "Nil Asset Singh", seat: "ALAPPUZHA" }]);
    expect(winnersOf(html("winners-rs.html")).map((w) => w.seat)).toEqual(["Kerala", "Atlantis"]);
  });

  it("winnersOf fails on a page without the winners table (layout change), not with zero rows", () => {
    expect(() => winnersOf("<html><table><tr><th>Sno</th></tr></table></html>")).toThrow(/no winners table/);
  });

  it("pageOf keeps the figures, section numbers and charge status only", () => {
    const p = pageOf(html("candidate-full.html"));
    expect(p).toEqual({ name: "Asha Verma", assets: "Rs 1,23,45,678 ~ 1 Crore+", count: "2", cases: [
      { ipc: "143, 147, 149, 283", bns: "", charged: "No", convicted: false },
      { ipc: "420, 120B", bns: "", charged: "Yes", convicted: false },
    ] });
  });

  it("the doc bodies (what a snapshot and parse() see) hold no free text or personal data", () => {
    const bodies = [JSON.stringify(pageOf(html("candidate-full.html"))), JSON.stringify({ rows: winnersOf(html("winners-ls.html")) })].join("\n");
    for (const s of ["Ram Prasad", "673121", "Hill Road", "ABCDE1234F", "54", "Serious", "Agriculture", "University", "Complainant", "98765", "Kerala Police Act",
      "Police Station", "CC 45", "Magistrate", "Sessions Court", "2022-03-01", "Graduate", "Party A", "Lacs"]) expect(bodies).not.toContain(s);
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

  const granted = (o: Record<string, Row[]> = {}) => seed({ source: [{ id: "s", name: "myneta", url: "https://myneta.info", permissionStatus: "granted" }], externalId: [ext("p1", `${LS}:101`), ext("p2", `${LS}:102`)], ...o });
  const lists = (url: string) => (url.includes("RajyaSabha") ? html("winners-rs.html") : html("winners-ls.html"));

  it("a failing candidate page (404, 5xx, too large) is skipped; the rest of the run goes on", async () => {
    granted();
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith("=101")) throw Object.assign(new Error("GET x failed: HTTP 404"), { httpStatus: 404 });
      return { body: url.includes("candidate.php") ? html("candidate-no-cases.html") : lists(url) };
    });
    expect((await myneta.fetch()).map((d) => d.key)).toEqual([`winners:${LS}`, `candidate:${LS}:102`, "winners:RajyaSabha2024"]);
  });

  it("throttling with Retry-After and a robots refusal stop the run (the queue retries)", async () => {
    granted();
    http.get.mockImplementation(async (url: string) => {
      if (url.includes("candidate.php")) throw Object.assign(new Error("GET x failed: HTTP 429"), { httpStatus: 429, retryAfterSec: 60 });
      return { body: lists(url) };
    });
    await expect(myneta.fetch()).rejects.toThrow("HTTP 429");
    http.get.mockImplementation(async (url: string) => { if (url.includes("candidate.php")) throw new RobotsDisallowedError(url); return { body: lists(url) }; });
    await expect(myneta.fetch()).rejects.toBeInstanceOf(RobotsDisallowedError);
  });

  it("permission withdrawn between lists: the run stops and uses nothing", async () => {
    granted();
    http.get.mockImplementation(async (url: string) => {
      if (!url.includes("candidate.php")) await (fake.current.prisma as unknown as { source: { updateMany(a: unknown): Promise<unknown> } }).source.updateMany({ where: { name: "myneta" }, data: { permissionStatus: "pending" } });
      return { body: url.includes("candidate.php") ? html("candidate-no-cases.html") : lists(url) };
    });
    expect(await myneta.fetch()).toEqual([]);
    expect(http.get.mock.calls.map((c) => c[0])).not.toContain(listUrl(LISTS[1]));
  });
});

describe("winners lists (AC 1, 4)", () => {
  it("proposes each unmapped winner as a mapping only: a hint (Lok Sabha: Constituency; Rajya Sabha: State code), no record", async () => {
    seed({ externalId: [ext("p2", `${LS}:102`)] });
    const ps = await myneta.parse(winnersDoc());
    expect(ps.map((p) => p.matchKey)).toEqual(["myneta:LokSabha2024:101", "myneta:LokSabha2024:103", "myneta:LokSabha2024:104"]); // 102 is mapped
    expect(ps[0]).toMatchObject({ entityType: "person", op: "update", group: LS, person: { system: "myneta", value: `${LS}:101`, name: "Asha Verma", constituency: "WAYANAD" }, sourceUrl: candidateUrl(LS, "101") });
    expect(ps[0].entityId).toBeUndefined();
    expect(ps.map((p) => p.after)).toEqual([{}, {}, {}]);
    expect(myneta.countItems!(winnersDoc())).toBe(4);
    const rs = await myneta.parse(winnersDoc("winners-rs.html", "RajyaSabha2024"));
    expect(rs.map((p) => p.person)).toEqual([
      { system: "myneta", value: "RajyaSabha2024:7", name: "Kiran Rao", stateCode: "KL" },
      { system: "myneta", value: "RajyaSabha2024:8", name: "Somebody Else" }, // unknown State: name only, so unmatched
    ]);
  });

  it("every new mapping waits for review, matched (new_mapping) or not (unmatched with candidates); nothing applies", async () => {
    const res = await runAdapter(myneta, { now: NOW, docs: [winnersDoc(), winnersDoc("winners-rs.html", "RajyaSabha2024")] });
    expect(res.counts.applied).toBe(0);
    const by = new Map(rows("changeProposal").map((p) => [String(p.matchKey).split(":").pop(), p]));
    for (const [id, person] of [["101", "p1"], ["102", "p2"], ["103", "p3"], ["7", "p4"]]) { // "BANSGAON (SC)" agrees with "Bansgaon"
      expect(by.get(id), id).toMatchObject({ entityId: person, status: "NEEDS_REVIEW", failedChecks: ["new_mapping"] });
    }
    for (const id of ["104", "8"]) expect(by.get(id), id).toMatchObject({ entityId: null, status: "NEEDS_REVIEW", failedChecks: ["unmatched"] });
    expect((by.get("104")!.candidates as unknown[]).length).toBe(3);

    // The same lists again (a changed page): the open proposals are not repeated.
    await runAdapter(myneta, { now: NOW, docs: [{ ...winnersDoc(), body: `${winnersDoc().body} ` }] });
    expect(rows("changeProposal")).toHaveLength(6);

    // Approving saves the MyNeta id and writes no record: the next run reads the candidate page instead of the list row.
    const { applied } = await applyProposals([String(by.get("101")!.id)], { status: "APPROVED" });
    expect(applied).toHaveLength(1);
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "person", entityId: "p1", system: "myneta", value: `${LS}:101` })]);
    expect(rows("person").find((p) => p.id === "p1")!.assets ?? null).toBeNull();
    expect((await myneta.parse(winnersDoc())).map((p) => p.matchKey)).not.toContain("myneta:LokSabha2024:101");
  });

  it("a mapped person's stored record is never touched by a list row", async () => {
    const stored = { total: 5, affidavitYear: 2024, sourceUrl: null, fetchedAt: "2026-01-01" };
    seed({ person: PEOPLE.map((p) => (p.id === "p1" ? { ...p, assets: stored } : p)) });
    const [p] = await myneta.parse(winnersDoc());
    expect(p.after).toEqual({});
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
        cases: [{ summary: "IPC 143, 147, 149, 283; charges framed: No" }, { summary: "IPC 420, 120B; charges framed: Yes" }],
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

  it("a case list that does not add up to the declared count waits for review (cases_mismatch)", async () => {
    mapped();
    const doc = pageDoc("candidate-full.html", "101");
    const [p] = await myneta.parse({ ...doc, body: JSON.stringify({ ...JSON.parse(doc.body), count: "3" }) });
    expect(validate(p, { now: NOW })).toEqual(["cases_mismatch"]);
  });

  it("a rejected record is not proposed again when only the read date changed; an open one is not repeated", async () => {
    mapped();
    const doc = pageDoc("candidate-no-cases.html", "102");
    await runAdapter(myneta, { now: NOW, docs: [doc] });
    expect(rows("changeProposal")).toHaveLength(1);
    const cp = rows("changeProposal")[0];
    const lastWeek = (v: unknown) => ({ ...(v as Row), fetchedAt: "2026-12-11" });
    cp.after = { assets: lastWeek((cp.after as Row).assets), criminalCases: lastWeek((cp.after as Row).criminalCases) }; // proposed a week ago
    cp.status = "NEEDS_REVIEW";
    cp.failedChecks = ["new_mapping"]; // not a re-checkable hold: an open duplicate would show up as a second row
    await runAdapter(myneta, { now: NOW, docs: [{ ...doc, body: `${doc.body} ` }] });
    expect(rows("changeProposal")).toHaveLength(1);
    cp.status = "REJECTED";
    await runAdapter(myneta, { now: NOW, docs: [{ ...doc, body: `${doc.body}  ` }] });
    expect(rows("changeProposal")).toHaveLength(1);
  });

  it("the applier refuses an older affidavit than the stored one, whatever matched the person; undo is exempt", async () => {
    const stored = { total: 1, affidavitYear: 2026, sourceUrl: null, fetchedAt: "2026-12-01" };
    mapped({ person: PEOPLE.map((p) => (p.id === "p2" ? { ...p, assets: stored } : p)) });
    await runAdapter(myneta, { now: NOW, docs: [pageDoc("candidate-no-cases.html", "102")] });
    const [cp] = rows("changeProposal");
    expect(cp.failedChecks).toEqual(["affidavit_older"]);
    const { failed } = await applyProposals([String(cp.id)], { status: "APPROVED" });
    expect(failed).toEqual([cp.id]);
    expect(rows("person").find((p) => p.id === "p2")!.assets).toEqual(stored);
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
