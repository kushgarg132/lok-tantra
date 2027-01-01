import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import council from "@/lib/data/__tests__/fixtures/union-council.json";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

const prisma = vi.hoisted(() => ({ suppression: { findMany: vi.fn() }, position: { findMany: vi.fn() }, jurisdiction: { findUnique: vi.fn() }, mediaAsset: { findMany: vi.fn() }, auditSample: { groupBy: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));
import { ministryOf, ministryOfDepartment } from "@/lib/data/hierarchy";
import { sessionCookie, testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { vi.unstubAllEnvs(); await app.close(); });

const TITLES: Record<string, string> = { "union.prime-minister": "Prime Minister of India", "union.cabinet-minister": "Cabinet Minister", "union.minister-of-state-ic": "Minister of State (Independent Charge)", "union.minister-of-state": "Minister of State" };
const seen: string[] = [];
/** A Tenure id that does not carry the name. */
const id = (name: string) => `t-${seen.includes(name) ? seen.indexOf(name) : seen.push(name) - 1}`;
const term = (name: string, ministries: string[] = []) => ({
  id: id(name), startDate: new Date("2024-06-09"), sourceUrl: null, source: { url: "https://cabsec.gov.in/list" },
  person: { id: `p-${name}`, name, photoUrl: null }, portfolios: ministries.map((ministry) => ({ ministry })),
});
const pos = (catalogueKey: string, title: string, tenures: unknown[] = []) => ({ id: `pos-${catalogueKey}`, institutionId: "i", catalogueKey, title, tenures });
const union = () => [
  pos("union.president", "President of India", [term("Droupadi Murmu")]),
  ...Object.entries(TITLES).map(([key, title]) => pos(key, title, council.filter((m) => m.key === key).map((m) => term(m.name, m.ministries)))),
  pos("union.chief-justice", "Chief Justice of India", [term("Surya Kant")]), pos("union.attorney-general", "Attorney General for India"),
  pos("union.cag", "Comptroller and Auditor General of India"), pos("union.chief-election-commissioner", "Chief Election Commissioner of India"),
  pos("union.upsc-chairman", "Chairman of the Union Public Service Commission"),
];
let rows: ReturnType<typeof pos>[] = [];
beforeEach(() => {
  vi.unstubAllEnvs();
  rows = union();
  prisma.suppression.findMany.mockResolvedValue([]);
  prisma.mediaAsset.findMany.mockResolvedValue([]);
  prisma.auditSample.groupBy.mockResolvedValue([]);
  prisma.position.findMany.mockImplementation(async () => rows);
});
const get = (url: string, cookie?: string) => app.inject({ url: `/api/views/hierarchy${url}`, headers: cookie ? { cookie } : {} });
const nodes = async (url = "?chart=union", cookie?: string) => (await get(url, cookie)).json<HierarchyView>().nodes;
const named = (list: HierarchyNode[], name: string) => list.find((n) => n.name === name)!;
const ups = (n: HierarchyNode) => n.up.map((u) => [u.id, u.link]);

describe("ministryOf", () => {
  it.each([
    ["Minister of Education", "Education"], ["Minister of State in the Ministry of Education", "Education"],
    ["Minister of State (Independent Charge) of the Ministry of Education", "Education"], ["Ministry of Education", "Education"],
    ["Department of Space", "Space"], ["Minister of State in the Department of Space", "Space"],
    ["Minister of State in the Prime Minister's Office", "Prime Minister's Office"], ["All important policy issues", null],
  ])("%s is %s", (text, ministry) => expect(ministryOf(text)).toBe(ministry));
});

describe("GET /api/views/hierarchy", () => {
  it("puts every minister under somebody, for the reason on the line", async () => {
    const all = await nodes();
    const ids = new Set(all.map((n) => n.id));
    expect(council).toHaveLength(67);
    for (const m of council) {
      const n = named(all, m.name);
      expect(n.up.length, m.name).toBeGreaterThan(0);
      for (const u of n.up) expect(ids.has(u.id), m.name).toBe(true);
      expect(new Set(n.up.map((u) => u.id)).size, m.name).toBe(n.up.length);
    }
    expect(all.filter((n) => !n.up.length).map((n) => n.id)).toEqual(["president"]);
    expect(ups(named(all, "Narendra Modi"))).toEqual([["president", "appointed-president"]]);
    expect(ups(named(all, "Amit Shah"))).toEqual([["pm", "council-pm"]]);
  });

  it("puts a Minister of State under the minister of each ministry", async () => {
    const all = await nodes();
    expect(ups(named(all, "Sukanta Majumdar"))).toEqual([[id("Jyotiraditya Scindia"), "same-ministry"], [id("Pralhad Joshi"), "same-ministry"]]);
    // Independent Charge: under the Prime Minister first, and beside the Cabinet Minister they also assist.
    expect(ups(named(all, "Arjun Ram Meghwal"))).toEqual([["pm", "council-pm"], [id("Kiren Rijiju"), "same-ministry"]]);
    // Personnel, Space, Atomic Energy and the PMO are the Prime Minister's own: one line, not five.
    expect(ups(named(all, "Jitendra Singh"))).toEqual([["pm", "council-pm"]]);
  });

  it("puts a Minister of State in the Prime Minister's own ministry, or with no minister on record, under the Prime Minister", async () => {
    rows.find((r) => r.catalogueKey === "union.minister-of-state")!.tenures.push(
      term("Own", ["Minister of State in the Ministry of Personnel, Public Grievances and Pensions"]), term("Office", ["Minister of State in the Prime Minister's Office"]),
      term("Orphan", ["Minister of State in the Ministry of Nowhere"]), term("Bare"));
    const all = await nodes();
    expect(ups(named(all, "Own"))).toEqual([["pm", "same-ministry"]]);
    expect(ups(named(all, "Office"))).toEqual([["pm", "same-ministry"]]);
    expect(ups(named(all, "Orphan"))).toEqual([["pm", "council-pm"]]);
    expect(ups(named(all, "Bare"))).toEqual([["pm", "council-pm"]]);
  });

  it("keeps an office without a holder on record, and one whose holder is hidden", async () => {
    prisma.suppression.findMany.mockResolvedValue([{ entityType: "Person", entityId: "p-Amit Shah", field: "*" }, { entityType: "Tenure", entityId: id("Nitin Gadkari"), field: "*" }, { entityType: "Person", entityId: "p-Surya Kant", field: "*" }]);
    const body = (await get("?chart=union")).body;
    expect(body).not.toMatch(/Amit Shah|Nitin Gadkari|Surya Kant/);
    const all = (JSON.parse(body) as HierarchyView).nodes;
    expect(all.find((n) => n.id === "attorney-general")).toMatchObject({ office: "Attorney General for India", name: null, since: null, up: [{ id: "president", link: "appointed-president", basis: "attorney-general" }] });
    expect(all.find((n) => n.id === "supreme-court")).toMatchObject({ name: null, slug: null, since: null, sourceUrl: null });
    // The ministry stays with its Ministers of State; only the person is left out.
    expect(all.find((n) => n.name === null && n.ministries.includes("Home Affairs"))).toMatchObject({ office: "Cabinet Minister", slug: null });
    expect(ups(named(all, "Ajay Tamta"))).toEqual([["pm", "council-pm"]]);
  });

  it("is small enough for a phone", async () => {
    expect((await get("?chart=union")).body.length).toBeLessThan(60_000);
    expect((await get("?chart=everything")).statusCode).toBe(400);
  });

  it("All India: the bench, the Cabinet Secretary and every State's head, closed before launch", async () => {
    const place = (code: string, name: string) => ({ jurisdiction: { id: `j-${code}`, code, name } });
    rows = [...union(), pos("union.cabinet-secretary", "Cabinet Secretary of India", [term("Cab Sec")]),
      pos("union.supreme-court-judge", "Judge of the Supreme Court of India", [term("Surya Kant"), term("Vikram Nath")]),
      { ...pos("state.IN-TN.governor", "Governor of Tamil Nadu", [term("Gov")]), ...place("IN-TN", "Tamil Nadu") },
      { ...pos("state.IN-DL.lieutenant-governor", "Lieutenant Governor of Delhi", [term("LG")]), ...place("IN-DL", "Delhi") }];
    expect((await get("?chart=india")).statusCode).toBe(404);
    const all = await nodes("?chart=india", await sessionCookie("ADMIN"));
    expect(ups(named(all, "Cab Sec"))).toEqual([["pm", "under-pm"]]);
    expect(ups(named(all, "Vikram Nath"))).toEqual([["supreme-court", "same-court"]]);
    expect(all.filter((n) => n.name === "Surya Kant")).toHaveLength(1);
    expect(named(all, "Gov")).toMatchObject({ place: { code: "IN-TN", name: "Tamil Nadu" }, up: [{ id: "president", link: "state-head", basis: "governor" }] });
    expect(named(all, "LG").up[0].basis).toBe("administrator");
    expect((await get("?chart=union")).body).not.toContain("Vikram Nath");
  });

  it("All India: a Secretary stands under the minister of the ministry, and only there", async () => {
    rows = [...union(), pos("union.cabinet-secretary", "Cabinet Secretary of India", [term("Cab Sec")]), pos("union.secretary", "Secretary to the Government of India", [
      term("Revenue Sec", ["Department of Revenue"]), term("Home Sec", ["Ministry of Home Affairs (Home Secretary)"]), term("Coord Sec", ["Cabinet Secretariat (Coordination)"]),
      term("Two Posts", ["Department of Administrative Reforms and Public Grievances", "Department of Pension and Pensioners’ Welfare (additional charge)"]),
      term("Space Sec", ["Department of Space"]), term("Lost Sec", ["Department of Nowhere"]), term("Bare Sec")])];
    const all = await nodes("?chart=india", await sessionCookie("ADMIN"));
    const under = (name: string) => ups(named(all, name));
    expect(under("Revenue Sec")).toEqual([[id("Nirmala Sitharaman"), "department-secretary"]]);
    expect(named(all, "Revenue Sec").ministries).toEqual(["Department of Revenue"]);
    expect(under("Home Sec")).toEqual([[id("Amit Shah"), "department-secretary"]]);
    expect(under("Coord Sec")).toEqual([["cabinet-secretary", "under-cabinet-secretary"]]);
    for (const name of ["Two Posts", "Space Sec", "Lost Sec", "Bare Sec"]) expect(under(name), name).toEqual([["pm", "department-secretary"]]);
    expect((await get("?chart=union")).body).not.toContain("Revenue Sec");
  });
  it("knows the ministry of each department", () => {
    const heads = new Set(council.flatMap((m) => m.ministries).map(ministryOf));
    for (const d of ["Department of Commerce", "Department of Posts", "Department of Justice", "NITI Aayog (Chief Executive Officer)", "Inter-State Council Secretariat", "Department of Sports",
      "Department of Water Resources, River Development and Ganga Rejuvenation", "Ministry of Coal"]) expect(heads.has(ministryOfDepartment(d)), d).toBe(true);
  });

  const courts = () => [
    pos("union.chief-justice", "Chief Justice of India", [term("Surya Kant")]), pos("hc.delhi.chief-justice", "Chief Justice of the High Court of Delhi"),
    pos("hc.delhi.judges", "Judge of the High Court of Delhi", [term("Judge One")]),
  ];
  it("leaves a High Court's card empty when its Chief Justice is no longer among its judges", async () => {
    rows = [...courts().filter((p) => p.catalogueKey !== "hc.delhi.chief-justice"), pos("hc.delhi.chief-justice", "Chief Justice of the High Court of Delhi", [term("Left The Court")])];
    expect((await get("?chart=courts")).body).not.toContain("Left The Court");
  });
  it("shows High Court judges only to those who may see coverage", async () => {
    rows = courts();
    const open = await get("?chart=courts");
    expect(open.body).not.toContain("Judge One");
    expect(open.headers["cache-control"]).toContain("no-store");
    expect(open.json<HierarchyView>().nodes.map((n) => [n.id, ...n.up.map((u) => u.link)])).toEqual([["supreme-court"], ["hc.delhi", "appeals"]]);
    const admin = await nodes("?chart=courts", await sessionCookie("ADMIN"));
    expect(ups(named(admin, "Judge One"))).toEqual([["hc.delhi", "same-court"]]);
  });
});

describe("GET /api/views/hierarchy/state/:code", () => {
  const state = (code: string, head: string) => [
    pos("union.president", "President of India", [term("Droupadi Murmu")]), pos(`state.${code}.${head}`, head, [term("Head")]),
    pos(`state.${code}.chief-minister`, "Chief Minister", [term("CM", ["Home"])]), pos(`state.${code}.minister`, "Minister", [term("Min", ["Health"])]),
  ];
  beforeEach(() => { vi.stubEnv("COVERAGE_PUBLIC", "true"); prisma.jurisdiction.findUnique.mockImplementation(async ({ where }: { where: { code: string } }) => ({ id: "j", code: where.code, name: "Place", kind: "STATE" })); });

  it.each([
    ["IN-TN", "governor", "governor", "governor", "appointed-governor", "chief-minister", "state-council"],
    ["IN-DL", "lieutenant-governor", "administrator", "president", "appointed-president", "chief-minister-IN-DL", "state-council-IN-DL"],
    ["IN-PY", "lieutenant-governor", "administrator", "president", "appointed-president", "chief-minister-IN-PY", "state-council-IN-PY"],
    ["IN-JK", "lieutenant-governor", "administrator", "governor", "appointed-lt-governor", "chief-minister-IN-JK", "state-council-IN-JK"],
  ])("%s: who appoints its Chief Minister", async (code, head, headBasis, cmUp, cmLink, cmBasis, councilBasis) => {
    rows = state(code, head);
    const all = await nodes(`/state/${code}`);
    expect(named(all, "Head")).toMatchObject({ id: "governor", up: [{ id: "president", link: "appointed-president", basis: headBasis }] });
    expect(named(all, "CM")).toMatchObject({ id: "chief-minister", ministries: ["Home"], up: [{ id: cmUp, link: cmLink, basis: cmBasis }] });
    expect(named(all, "Min").up).toEqual([{ id: "chief-minister", link: "council-cm", basis: councilBasis }]);
  });

  it("shows the chief officers and the Districts; District officers only after the State's sample check", async () => {
    const district = (role: string, tenures: unknown[] = []) => ({ ...pos(`district.LGD-1.${role}`, `${role}, Ajmer`, tenures), jurisdiction: { id: "d1", code: "LGD-1", name: "Ajmer" } });
    rows = [...state("IN-RJ", "governor"), pos("state.IN-RJ.chief-secretary", "Chief Secretary", [term("CS")]), pos("state.IN-RJ.police-head", "DGP", [term("DGP")]),
      district("collector", [term("Coll")]), district("police-head", [term("SP")]), district("principal-judge")];
    const closed = (await get("/state/IN-RJ")).json<HierarchyView>();
    expect(closed.districtsGated).toBe(true);
    expect(JSON.stringify(closed)).not.toMatch(/"(Coll|SP)"/);
    expect(closed.nodes.find((n) => n.id === "district.LGD-1.collector")).toMatchObject({ name: null, withheld: true, place: { code: "LGD-1", name: "Ajmer" }, up: [{ id: "governor", link: "district-head", basis: "state-officers" }] });
    expect(ups(named(closed.nodes, "CS"))).toEqual([["governor", "state-officer"]]);

    prisma.auditSample.groupBy.mockResolvedValue([{ jurisdictionId: "j", drawnAt: new Date(), verdict: "CORRECT", _count: { _all: 30 } }]);
    const open = (await get("/state/IN-RJ")).json<HierarchyView>();
    expect(open.districtsGated).toBeUndefined();
    expect(ups(named(open.nodes, "Coll"))).toEqual([["governor", "district-head"]]);
    expect(ups(named(open.nodes, "SP"))).toEqual([["police-head", "state-police"]]);
    expect(open.nodes.some((n) => n.id === "district.LGD-1.principal-judge")).toBe(false);
  });

  it("is closed to visitors before launch, and unknown for a place that is no State", async () => {
    rows = state("IN-TN", "governor");
    prisma.jurisdiction.findUnique.mockResolvedValueOnce({ id: "j", code: "IN-ZZ", name: "Seat", kind: "PC" });
    expect((await get("/state/IN-ZZ")).statusCode).toBe(404);
    vi.stubEnv("COVERAGE_PUBLIC", "");
    expect((await get("/state/IN-TN")).statusCode).toBe(404);
    expect((await get("/state/IN-TN", await sessionCookie("ADMIN"))).statusCode).toBe(200);
  });
});
