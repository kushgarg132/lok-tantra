import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ positions: vi.fn(), place: vi.fn(), suppressions: vi.fn(), sources: vi.fn(), parties: vi.fn(), terms: vi.fn(), raw: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: db.raw,
  position: { findMany: db.positions }, jurisdiction: { findUnique: db.place }, suppression: { findMany: db.suppressions }, source: { findMany: db.sources },
  politicalParty: { findMany: db.parties }, tenure: { findMany: db.terms },
} }));

import { MP_AFFIDAVITS } from "@/data/funding";
import { findParties, getGroup } from "@/lib/data/group";
import { csvCell, groupCsv } from "@/lib/data/group-csv";
import { GROUP_SORT_KEYS, type GroupKind, type GroupSort } from "@/types/views/group";
import { sessionCookie, testApp } from "./helpers";

// Story 12.8: GET /api/groups/:kind/:id.
const NOW = new Date("2026-12-26T12:00:00Z");
const src = { id: "s1", name: "x", publisher: "Digital Sansad", url: "https://sansad.in", licence: "open", permissionStatus: "open" };
const window = { establishedOn: null, abolishedOn: null };
const ten = (id: string, name: string, start: string, o: object = {}, person: object = {}) => ({
  id, positionId: "", startDate: new Date(start), endDate: null, startDateApproximate: false, partyName: null, portfolios: [], sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-25"), sourceUrl: null, source: src,
  person: { id: `p-${id}`, name, activity: [], ...person }, ...o,
});
const BR = { id: "j-br", code: "IN-BR", name: "Bihar", parent: { id: "in", name: "India" } };
const pos = (id: string, key: string | null, title: string, tenures: ReturnType<typeof ten>[], o: object = {}) => ({
  id, title, layer: "STATE", tier: "A", multiHolder: false, catalogueKey: key, seatNo: null, institution: { id: "i", name: "Gov", ...window }, vacancies: [], jurisdiction: BR,
  tenures: tenures.map((t) => ({ ...t, positionId: id })), ...o,
});
const council = () => [
  pos("min", "state.IN-BR.minister", "Minister, Government of Bihar", [ten("t2", "Zed Rai", "2025-02-01", { partyName: "B Party", portfolios: [{ ministry: "Health" }] }), ten("t3", "Anu Das", "2024-01-01", { partyName: "A Party" }), ten("t4", "No Source", "2024-01-01", { source: null })], { multiHolder: true }),
  pos("cm", "state.IN-BR.chief-minister", "Chief Minister of Bihar", [ten("t1", "Mina Roy", "2026-04-15")]),
];
const get = (sort?: GroupSort, kind: GroupKind = "council", id = "IN-BR", limit = 50, offset = 0) => getGroup(kind, id, { sort, limit, offset }, NOW);
const names = async (...a: Parameters<typeof get>) => (await get(...a))!.data.map((r) => r.holder?.person.name ?? null);
beforeEach(() => { vi.resetAllMocks(); db.place.mockResolvedValue(BR); db.positions.mockResolvedValue(council()); for (const f of [db.suppressions, db.sources, db.parties, db.terms, db.raw]) f.mockResolvedValue([]); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("getGroup", () => {
  it("a council is in protocol order, then by name; a term without a Source is left out", async () => {
    const g = (await get())!;
    expect(g).toMatchObject({ title: "Council of Ministers of Bihar", order: "protocol", sort: null, held: 3, total: 3, sortKeys: ["name", "party", "tenure"], missing: [] });
    expect(g.data.map((r) => r.holder?.person.name)).toEqual(["Mina Roy", "Anu Das", "Zed Rai"]);
    expect(g.data[2].holder).toMatchObject({ portfolios: ["Health"], provenance: { source: { publisher: "Digital Sansad" } } });
  });
  it("sorts by an allowed key both ways, a missing value last; pages do not overlap", async () => {
    expect(await names("-name")).toEqual(["Zed Rai", "Mina Roy", "Anu Das"]);
    expect(await names("party")).toEqual(["Anu Das", "Zed Rai", "Mina Roy"]);
    expect(await names("-party")).toEqual(["Zed Rai", "Anu Das", "Mina Roy"]);
    expect(await names("-tenure")).toEqual(["Anu Das", "Zed Rai", "Mina Roy"]); // longest first
    expect([...(await names("name", "council", "IN-BR", 2, 0)), ...(await names("name", "council", "IN-BR", 2, 2))]).toEqual(["Anu Das", "Mina Roy", "Zed Rai"]);
  });
  it("declared assets and attendance with their own Sources; a hidden field is not available", async () => {
    const aff = (year: number, totalAssets: number | null) => ({ personId: "p-t1", candidateRecordId: `c${year}`, jurisdictionId: "pc", year, affidavitId: `a${year}`, totalAssets: totalAssets === null ? null : BigInt(totalAssets), filingUrl: "https://affidavit.example/1" });
    db.raw.mockResolvedValue([aff(2024, 500), aff(2019, 300)]);
    const person = { activity: [{ id: "a1", legislature: "LS-18", value: "87.5", sourceUpdatedAt: null, lastCheckedAt: NOW, source: src }] };
    db.positions.mockResolvedValue([pos("s1", null, "Member of Lok Sabha, Gaya (Bihar)", [ten("t1", "Mina Roy", "2024-06-04", {}, person)], { seatNo: 1 }), pos("s2", null, "Member of Lok Sabha, Arrah (Bihar)", [], { seatNo: 1 })]);
    const g = (await get("-assets", "mps"))!;
    expect(g).toMatchObject({ held: 1, total: 2, order: "name", data: [{ assets: { total: 500, year: 2024 }, attendance: { percent: 87.5, legislature: "LS-18" } }, { holder: null, vacancy: null }] });
    expect(g.sortKeys).toEqual(expect.arrayContaining(["assets", "attendance"]));
    db.suppressions.mockResolvedValue([{ entityType: "Affidavit", entityId: "a2024", field: "totalAssets" }, { entityType: "ActivityRecord", entityId: "a1", field: "*" }]);
    expect((await get(undefined, "mps"))!.data[0]).toMatchObject({ assets: null, attendance: null }); // not the older figure
    db.suppressions.mockResolvedValue([{ entityType: "CandidateRecord", entityId: "c2024", field: "*" }]);
    expect((await get(undefined, "mps"))!.data[0].assets).toMatchObject({ total: 300, year: 2019 });
  });
  it("only an open Vacancy row makes an Office vacant", async () => {
    const v = { startsOn: new Date("2026-10-01"), sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: NOW, sourceUrl: null };
    db.sources.mockResolvedValue([src]);
    db.positions.mockResolvedValue([pos("a", "state.IN-BR.governor", "Governor of Bihar", [], { vacancies: [v] }), pos("b", "state.IN-GA.governor", "Governor of Goa", [ten("t9", "X", "2024-01-01", { source: null })], { vacancies: [v], jurisdiction: { ...BR, id: "g", name: "Goa" } })]);
    const g = (await get(undefined, "offices", "governor"))!;
    expect(g).toMatchObject({ order: "place", held: 0, data: [{ vacancy: { since: "2026-10-01", provenance: { source: { id: "s1" } } } }, { holder: null, vacancy: null }] });
  });
  it.each([["Person", "p-t3"], ["Tenure", "t3"]])("a hidden %s is not in the table", async (entityType, entityId) => {
    db.suppressions.mockResolvedValue([{ entityType, entityId, field: "*" }]);
    expect(JSON.stringify(await get())).not.toContain("Anu Das");
  });
  it.each([["Position", "min"], ["Institution", "i"], ["Jurisdiction", "j-br"]])("nor anything of a hidden %s", async (entityType, entityId) => {
    db.suppressions.mockResolvedValue([{ entityType, entityId, field: "*" }]);
    expect(JSON.stringify(await get())).not.toContain("Anu Das");
  });
  it("a party's MPs, whatever way the feed spells it; a hidden party has no page", async () => {
    const seat = (id: string, name: string, partyName: string) => pos(id, null, "Member of Lok Sabha", [ten(id, name, "2024-06-04", { partyName })], { seatNo: 1 });
    db.positions.mockResolvedValue([seat("a", "B One", "N Party - Sharadchandra Pawar"), seat("b", "A Two", "N Party-SHARADCHANDRA PAWAR"), seat("c", "C Three", "Other")]);
    expect(await names(undefined, "party", "n-party-sharadchandra-pawar")).toEqual(["A Two", "B One"]);
    expect(await get(undefined, "party", "nobody")).toBeNull();
    db.suppressions.mockResolvedValue([{ entityType: "PoliticalParty", entityId: "x", field: "*" }]); db.parties.mockResolvedValue([{ id: "x", name: "Other", abbreviation: "O" }]);
    expect(await get(undefined, "party", "other")).toBeNull();
  });
  it.each([["council", "constructor"], ["offices", "constructor"], ["offices", "nope"], ["mps", "toString"], ["council", "lok-sabha"]] as [GroupKind, string][])("unknown group %s/%s", async (kind, id) => {
    expect(await get(undefined, kind, id)).toBeNull(); expect(db.positions).not.toHaveBeenCalled();
  });
  it("P6: no declared case in a row, a column or a sort key", async () => {
    const g = await get();
    expect(JSON.stringify(g)).not.toMatch(/case|criminal/i);
    expect(GROUP_SORT_KEYS.join()).not.toMatch(/case|criminal/i);
    expect(JSON.stringify([db.positions.mock.calls, db.raw.mock.calls])).not.toMatch(/case|criminal/i); // not even read
    expect(Object.keys(MP_AFFIDAVITS[0]).join()).not.toMatch(/case|criminal/i); // the funding page's illustrative table
  });
  it("P6: the group view has no column about cases, and only lib/data/affidavit.ts reads them (Story 10.4)", () => {
    const root = join(__dirname, "../../..");
    const sql = readdirSync(join(root, "prisma/migrations")).filter((d) => !d.includes(".")).map((d) => readFileSync(join(root, "prisma/migrations", d, "migration.sql"), "utf8")).join("\n");
    const views = sql.match(/CREATE (OR REPLACE )?VIEW "GroupCandidate"[^;]*;/g);
    expect(views).not.toBeNull();
    for (const v of views!) expect(v).not.toMatch(/case|criminal/i);
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "__tests__" ? [] : e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : []));
    const readers = walk(join(root, "src")).filter((f) => /caseCount|affidavitCase\b/.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length + 5));
    // The updater writes and checks them, and counts error reports about them; it serves no page.
    expect(readers.sort()).toEqual(["lib/data/affidavit.ts", "lib/updater/adapters/affidavits.ts", "lib/updater/adapters/myneta.ts", "lib/updater/apply/affidavit.ts", "lib/updater/report.ts", "lib/updater/rules/affidavit.ts", "lib/updater/rules/policy.ts", "lib/updater/run.ts"]);
  });
});

describe("findParties", () => {
  beforeEach(() => { db.terms.mockResolvedValue(["Indian National Congress", "All India Trinamool Congress", "Bharatiya Janata Party"].map((partyName) => ({ partyName }))); db.parties.mockResolvedValue([{ id: "b", name: "Bharatiya Janata Party", abbreviation: "BJP" }]); });
  it("by abbreviation, full name, or every word asked", async () => {
    expect((await findParties("bjp")).map((p) => p.id)).toEqual(["bharatiya-janata-party"]);
    expect(await findParties("Indian National Congress")).toHaveLength(1);
    expect(await findParties("congress party")).toHaveLength(2);
    expect(await findParties("how do")).toEqual([]);
  });
});

describe("GET /api/groups/:kind/:id", () => {
  const url = "/api/groups/council/IN-BR";
  it("is 404 while the flag is off, except for an ADMIN", async () => {
    const app = await testApp();
    expect((await app.inject({ url })).statusCode).toBe(404); expect(db.positions).not.toHaveBeenCalled();
    expect((await app.inject({ url, headers: { cookie: await sessionCookie("ADMIN") } })).statusCode).toBe(200);
  });
  it("answers with the page and total; bad input is 400", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    const app = await testApp();
    expect((await app.inject({ url: `${url}?limit=1&offset=1&sort=-name` })).json()).toMatchObject({ total: 3, limit: 1, offset: 1, sort: "-name", data: [{ holder: { person: { name: "Mina Roy" } } }] });
    for (const q of ["sort=cases", "sort=criminalCases", "sort=--name", "limit=101", "limit=0", "offset=-1", "x=1"]) expect((await app.inject({ url: `${url}?${q}` })).statusCode, q).toBe(400);
    expect((await app.inject({ url: "/api/groups/people/IN" })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/groups/offices/nope" })).statusCode).toBe(404);
  });
});

describe("CSV (Story 12.9)", () => {
  const url = "/api/groups/council/IN-BR.csv";
  const csv = async (q = "") => { vi.stubEnv("COVERAGE_PUBLIC", "true"); return (await testApp()).inject({ url: url + q }); };
  it("a file with a byte order mark, a Source column and every row, in the order asked", async () => {
    const r = await csv("?sort=-name");
    expect(r.headers).toMatchObject({ "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="loktantra-council-IN-BR.csv"', "cache-control": "private, no-store" });
    expect(r.headers["x-truncated"]).toBeUndefined();
    expect(Array.from(r.rawPayload.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const lines = r.body.slice(1).split("\r\n");
    expect(lines[0].split(",").slice(0, 10)).toEqual(["Name", "Status", "Office", "Constituency or State", "State", "Party", "Portfolios", "In office since", "Start date approximate", "Source"]);
    expect(lines[1]).toBe('Zed Rai,in office,"Minister, Government of Bihar",Bihar,,B Party,Health,2025-02-01,no,Digital Sansad,https://sansad.in,open,,2026-12-25,,,,,,,');
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual(["Zed Rai", "Mina Roy", "Anu Das", ""]);
  });
  it.each([["=1+1", "'=1+1"], ["+91", "'+91"], ["-2", "'-2"], ["@x", "'@x"], [" =1", "' =1"], ["\t=1", "'\t=1"], ["\r=1", '"\'\r=1"'], ['=A("b",1)', '"\'=A(""b"",1)"'], ["a, b", '"a, b"'], ["a-b", "a-b"], [-5, "-5"], ["कुश", "कुश"]])(
    "cell %j", (v, out) => { expect(csvCell(v)).toBe(out); });
  it("over 5,000 rows: the first 5,000, a header and a last note row", async () => {
    db.positions.mockResolvedValue([pos("min", "state.IN-BR.minister", "Minister", Array.from({ length: 5001 }, (_, i) => ten(`t${i}`, `P ${i}`, "2025-01-01")), { multiHolder: true })]);
    const r = await csv(); const lines = r.body.trimEnd().split("\r\n");
    expect(r.headers["x-truncated"]).toBe("true"); expect(lines).toHaveLength(5002);
    expect(lines.at(-1)).toBe("Note: only the first 5000 of 5001 rows are in this file.");
  });
  it.each([["Person", "p-t3", "*"], ["Tenure", "t3", "*"]])("a hidden %s is not in the file", async (entityType, entityId, field) => {
    db.suppressions.mockResolvedValue([{ entityType, entityId, field }]);
    const r = await csv(); expect(r.body).toContain("Zed Rai"); expect(r.body).not.toContain("Anu Das");
  });
  it("P6: no declared case in the file or its header", async () => { expect((await csv()).body).not.toMatch(/case|criminal|SECRET/i); });
  it("a vacant Office and one with nobody on record are told apart", () => {
    const row = { id: "o", office: { id: "o", title: "Governor of Goa" }, place: null, holder: null, assets: null, attendance: null };
    const [, vacant, none] = Array.from(groupCsv({ total: 2, data: [{ ...row, vacancy: { since: "2026-10-01", stale: true, provenance: null } }, { ...row, vacancy: null }] }));
    expect(vacant).toMatch(/^,vacant since 2026-10-01 \(not checked recently\),/); expect(none).toMatch(/^,not available,/);
  });
  it("is 404 while the flag is off, except for an ADMIN; bad input is 400, an unknown group 404", async () => {
    const app = await testApp();
    expect((await app.inject({ url })).statusCode).toBe(404); expect(db.positions).not.toHaveBeenCalled();
    expect((await app.inject({ url, headers: { cookie: await sessionCookie("ADMIN") } })).statusCode).toBe(200);
    for (const [u, code] of [[`${url}?sort=cases`, 400], [`${url}?limit=5`, 400], ["/api/groups/offices/nope.csv", 404], ["/api/groups/people/IN.csv", 400]] as const)
      expect((await app.inject({ url: u, headers: { cookie: await sessionCookie("ADMIN") } })).statusCode, u).toBe(code);
  });
});
