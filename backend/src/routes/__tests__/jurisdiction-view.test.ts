import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ offices: vi.fn(), jurisdiction: vi.fn(), positions: vi.fn(), tenures: vi.fn(), sources: vi.fn(), suppressions: vi.fn(), candidates: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  jurisdiction: { findUnique: db.jurisdiction }, position: { findMany: (a: { where: { seatNo?: unknown } }) => (a.where.seatNo ? db.positions(a) : db.offices(a)) }, tenure: { findMany: db.tenures },
  source: { findMany: db.sources }, suppression: { findMany: db.suppressions }, candidateRecord: { findMany: db.candidates },
} }));

import { SHARED_HIGH_COURT } from "@/lib/data/high-courts";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import { officeCatalogue } from "../../../prisma/data/office-catalogue";
import { sessionCookie, testApp } from "./helpers";

const NOW = new Date("2026-12-17T12:00:00Z");
const src = { id: "s1", name: "sansad-ls", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: null, permissionStatus: "unknown" };
const KL = {
  id: "kl", code: "IN-KL", name: "Kerala", kind: "STATE", reservation: null, parent: { id: "in", code: "IN", name: "India" },
  children: [{ id: "pc2", code: "PC-IN-KL-2", name: "Wayanad", kind: "PC" }, { id: "pc10", code: "PC-IN-KL-10", name: "Alathur", kind: "PC" }, { id: "pc3", code: "PC-IN-KL-3", name: "Kannur", kind: "PC" }],
};
const pc = (id: string, name: string) => ({ id, code: `PC-IN-KL-${id}`, name, reservation: id === "pc10" ? "SC" : "GEN" });
type Vac = { startsOn: Date; sourceId: string | null; sourceUpdatedAt: Date | null; lastCheckedAt: Date | null };
const seat = (id: string, house: string, jurisdiction: object, vacancies: Vac[] = [], layer = "PARLIAMENT") =>
  ({ id, layer, tier: "A", institution: { id: house, slug: house }, jurisdiction, vacancies });
const SEATS = [
  seat("ls-w", "lok-sabha", pc("pc2", "Wayanad")), seat("ls-a", "lok-sabha", pc("pc10", "Alathur"), [{ startsOn: new Date("2026-11-22"), sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-16") }]),
  seat("ls-k", "lok-sabha", pc("pc3", "Kannur")),
  seat("rs-1", "rajya-sabha", { id: "kl" }), seat("rs-2", "rajya-sabha", { id: "kl" }), seat("rs-3", "rajya-sabha", { id: "kl" }, [{ startsOn: new Date("2026-07-02"), sourceId: null, sourceUpdatedAt: null, lastCheckedAt: null }]),
];
const person = (id: string, name: string) => ({ id, name, party: null });
const tenure = (positionId: string, p: { id: string; name: string }, o = {}) => ({
  id: `t-${positionId}`, positionId, personId: p.id, startDate: new Date("2024-06-04"), endDate: null, partyName: "Party A",
  sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-16"), person: person(p.id, p.name), ...o,
});
const TENURES = [
  tenure("ls-w", { id: "pw", name: "Asha Verma" }, { startDateApproximate: true }), tenure("rs-1", { id: "pz", name: "Zoya Khan" }),
  tenure("rs-2", { id: "pb", name: "Bina Rao" }, { lastCheckedAt: new Date("2026-10-01"), partyName: null }),
];

beforeEach(() => {
  vi.clearAllMocks();
  db.jurisdiction.mockResolvedValue(KL); db.positions.mockResolvedValue(SEATS); db.offices.mockResolvedValue([]); db.tenures.mockResolvedValue(TENURES);
  db.sources.mockResolvedValue([src]); db.suppressions.mockResolvedValue([]); db.candidates.mockResolvedValue([]);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("getJurisdictionView", () => {
  it("a State: its PCs by name, each Lok Sabha seat held, vacant or unknown; Rajya Sabha members by name, no seat numbers", async () => {
    const v = (await getJurisdictionView("IN-KL", NOW))!;
    expect([v.code, v.name, v.parent, v.children.map((c) => c.name)]).toEqual(["IN-KL", "Kerala", { code: "IN", name: "India" }, ["Alathur", "Kannur", "Wayanad"]]);
    expect(v.lokSabha.map((x) => [x.constituency!.name, x.state])).toEqual([["Alathur", "vacant"], ["Kannur", "unknown"], ["Wayanad", "held"]]);
    expect(v.lokSabha[0]).toMatchObject({ constituency: { code: "PC-IN-KL-pc10", reservation: "SC" }, since: "2026-11-22", stale: false, provenance: { source: { publisher: "Lok Sabha Secretariat" } } });
    expect(v.rajyaSabha[2]).toMatchObject({ state: "vacant", stale: true, provenance: null }); // never checked
    expect(v.lokSabha[2]).toMatchObject({ state: "held", holder: {
      tenureId: "t-ls-w", // Story 13.5: the reported Fact
      person: { id: "pw", name: "Asha Verma", slug: "pw-asha-verma" }, party: "Party A", since: "2024-06-04", sinceApproximate: true, stale: false,
      provenance: { source: { publisher: "Lok Sabha Secretariat" }, lastChecked: "2026-12-16T00:00:00.000Z" },
    } });
    expect(v.rajyaSabha.map((x) => (x.state === "held" ? x.holder.person.name : x.state))).toEqual(["Bina Rao", "Zoya Khan", "vacant"]);
    expect(v.rajyaSabha[0]).toMatchObject({ constituency: null, holder: { stale: true, party: null } });
    expect(JSON.stringify(v)).not.toMatch(/seatNo|seat \d/);
  });

  it("asks for the State's own seats and its PCs' Lok Sabha seats, open constituencies only; a PC or India only for their own", async () => {
    await getJurisdictionView("IN-KL", NOW);
    const open = { AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: NOW } }] }, { OR: [{ validTo: null }, { validTo: { gt: NOW } }] }] };
    expect(db.positions.mock.calls[0][0].where.jurisdiction).toEqual(open);
    expect(db.jurisdiction.mock.calls[0][0].select.children.where).toEqual({ ...open, kind: { not: "DISTRICT" } });
    expect(db.positions.mock.calls[0][0].where.OR).toEqual([{ jurisdictionId: "kl" }, { institution: { slug: "lok-sabha" }, jurisdiction: { parentId: "kl" } }]);
    db.jurisdiction.mockResolvedValue({ ...KL, id: "pc2", code: "PC-IN-KL-2", kind: "PC", children: [] });
    await getJurisdictionView("PC-IN-KL-2", NOW);
    expect(db.positions.mock.calls[1][0].where.OR).toEqual([{ jurisdictionId: "pc2" }]);
  });

  it("a PC: its MP, or Vacant since the date", async () => {
    db.jurisdiction.mockResolvedValue({ ...KL, id: "pc10", code: "PC-IN-KL-10", name: "Alathur", kind: "PC", reservation: "SC", children: [], parent: { id: "kl", code: "IN-KL", name: "Kerala" } });
    db.positions.mockResolvedValue([SEATS[1]]);
    const v = (await getJurisdictionView("PC-IN-KL-10", NOW))!;
    expect([v.reservation, v.parent, v.lokSabha, v.rajyaSabha]).toEqual(["SC", { code: "IN-KL", name: "Kerala" }, [expect.objectContaining({ id: "ls-a", constituency: { code: "PC-IN-KL-pc10", name: "Alathur", reservation: "SC" }, state: "vacant", since: "2026-11-22" })], []]);
  });

  it("an Assembly Constituency (Story 10.2): its own seat, unknown until an MLA is on record; hidden with its place", async () => {
    const ac = { ...KL, id: "ac1", code: "AC-IN-KL-1", name: "Manjeshwar", kind: "AC", reservation: "GEN", children: [], parent: { id: "kl", code: "IN-KL", name: "Kerala" } };
    db.jurisdiction.mockResolvedValue(ac);
    db.positions.mockResolvedValue([seat("mla-1", "state-legislative-assembly", { id: "ac1", code: ac.code, name: ac.name, reservation: "GEN" }, [], "STATE")]);
    const v = (await getJurisdictionView("AC-IN-KL-1", NOW))!;
    expect([v.lokSabha, v.rajyaSabha, v.assembly]).toEqual([[], [], [{ id: "mla-1", constituency: { code: "AC-IN-KL-1", name: "Manjeshwar", reservation: "GEN" }, state: "unknown" }]]);
    db.suppressions.mockResolvedValue([{ entityType: "Jurisdiction", entityId: "ac1", field: "*" }]);
    expect(await getJurisdictionView("AC-IN-KL-1", NOW)).toBeNull();
  });

  it("the candidates of an Assembly Constituency (Story 10.11): the latest election only, by votes then name", async () => {
    db.jurisdiction.mockResolvedValue({ ...KL, id: "ac1", code: "AC-IN-KL-1", name: "Manjeshwar", kind: "AC", children: [] });
    db.positions.mockResolvedValue([]);
    const e = (id: string, year: number, status = "declared") => ({ id, year, type: "assembly", kind: "general", status });
    const row = (id: string, name: string | null, votes: number | null, election: object, o = {}) => ({ id, partyName: "Party A", votes, voteShare: "41.50", result: "lost", sourceUpdatedAt: null, lastCheckedAt: NOW, sourceUrl: null, source: src, election, person: name && { id: `p${id}`, name }, ...o });
    const now = e("e2", 2026, "counting");
    db.candidates.mockResolvedValue([row("1", "Zoya", null, now), row("2", "Bina", 10, now, { result: "withdrawn" }), row("3", "Asha", null, now), row("4", null, 25, now), row("5", "Old", 99, e("e1", 2021))]);
    const v = (await getJurisdictionView("AC-IN-KL-1", new Date("2021-12-31")))!;
    expect(v.candidates).toMatchObject({ year: 2026, type: "assembly", kind: "general", declared: false });
    expect(v.candidates!.candidates.map((c) => [c.id, c.person?.name ?? null, c.votes, c.result])).toEqual([["4", null, 25, "lost"], ["2", "Bina", 10, "withdrawn"], ["3", "Asha", null, "lost"], ["1", "Zoya", null, "lost"]]);
    expect(v.candidates!.candidates[1]).toMatchObject({ voteShare: 41.5, person: { slug: "p2-bina" }, provenance: { source: { publisher: "Lok Sabha Secretariat" } } });
    expect(db.candidates.mock.calls[0][0].where).toEqual({ status: "contested", jurisdictionId: "ac1", election: { year: { lte: 2021 } } });
    db.candidates.mockClear(); db.jurisdiction.mockResolvedValue(KL);
    expect((await getJurisdictionView("IN-KL", NOW))!.candidates).toBeNull();
    expect(db.candidates).not.toHaveBeenCalled();
  });

  it("a hidden field of a PC is null on the State page too; ties keep one order", async () => {
    db.suppressions.mockResolvedValue([{ entityType: "Jurisdiction", entityId: "pc10", field: "reservation" }]);
    db.positions.mockResolvedValue([...SEATS, seat("rs-0", "rajya-sabha", { id: "kl" })].reverse());
    const v = (await getJurisdictionView("IN-KL", NOW))!;
    expect(v.lokSabha.find((x) => x.id === "ls-a")!.constituency!.reservation).toBeNull();
    expect(v.rajyaSabha.map((x) => x.id)).toEqual(["rs-2", "rs-1", "rs-3", "rs-0"]);
  });

  it("an ended term leaves the seat without a member", async () => {
    db.tenures.mockResolvedValue([tenure("ls-w", { id: "pw", name: "Asha Verma" }, { endDate: new Date("2026-12-01") })]);
    expect((await getJurisdictionView("IN-KL", NOW))!.lokSabha.find((x) => x.id === "ls-w")!.state).toBe("unknown");
  });

  it("unknown or hidden code: null", async () => {
    db.jurisdiction.mockResolvedValue(null);
    expect(await getJurisdictionView("IN-XX", NOW)).toBeNull();
    db.jurisdiction.mockResolvedValue(KL);
    db.suppressions.mockResolvedValue([{ entityType: "Jurisdiction", entityId: "kl", field: "*" }]);
    expect(await getJurisdictionView("IN-KL", NOW)).toBeNull();
  });

  it("hides: a hidden member leaves the seat unknown (not vacant); a hidden Position, House or PC drops the seat and child", async () => {
    db.suppressions.mockResolvedValue([
      { entityType: "Person", entityId: "pw", field: "*" }, { entityType: "Position", entityId: "rs-1", field: "*" },
      { entityType: "Jurisdiction", entityId: "pc3", field: "*" },
    ]);
    const v = (await getJurisdictionView("IN-KL", NOW))!;
    expect(v.lokSabha.map((x) => [x.id, x.state])).toEqual([["ls-a", "vacant"], ["ls-w", "unknown"]]);
    expect(v.rajyaSabha.map((x) => x.id)).toEqual(["rs-2", "rs-3"]);
    expect(v.children.map((c) => c.name)).toEqual(["Alathur", "Wayanad"]);
    db.suppressions.mockResolvedValue([{ entityType: "Institution", entityId: "rajya-sabha", field: "*" }]);
    expect((await getJurisdictionView("IN-KL", NOW))!.rajyaSabha).toEqual([]);
  });
});

describe("leadership (Story 9.12)", () => {
  const term = (id: string, who: string, start: string, end: string | null, o = {}) => ({
    id, positionId: id.split(".")[0], startDate: new Date(start), endDate: end && new Date(end), startDateApproximate: false, partyName: null,
    source: src, sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-16"), sourceUrl: null, person: { id: who, name: who }, portfolios: [], ...o,
  });
  const office = (id: string, catalogueKey: string, tenures: object[] = [], o = {}) => ({
    id, title: id, layer: "STATE", tier: "A", multiHolder: false, catalogueKey, vacancies: [], tenures, institution: { id: "inst", establishedOn: null, abolishedOn: null }, ...o,
  });
  const at = async (offices: object[], now = NOW) => { db.offices.mockResolvedValue(offices); return (await getJurisdictionView("IN-KL", now))!.leadership; };
  const names = (o: { holders: { person: { name: string } }[] }) => o.holders.map((h) => h.person.name);

  it("Story 9.10: Deputy Speaker and State Election Commissioner are listed too; without a holder they are not vacant", async () => {
    const v = await at([office("sec", "state.IN-KL.state-election-commissioner"), office("ds", "state.IN-KL.deputy-speaker"), office("sp", "state.IN-KL.speaker", [term("sp.1", "Asha", "2026-05-20", null)])]);
    expect(v.map((o) => [o.role, names(o), o.vacancy])).toEqual([["speaker", ["Asha"], null], ["deputy-speaker", [], null], ["state-election-commissioner", [], null]]);
  });

  it("lists the Offices in page order; an unheld or unsourced one has no holders, never vacant without a Vacancy", async () => {
    const v = await at([
      office("dgp", "state.IN-KL.police-head"), office("cs", "state.IN-KL.chief-secretary", [], { vacancies: [{ startsOn: new Date("2026-12-01"), sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-16"), sourceUrl: null }] }),
      office("cj", "hc.kerala.chief-justice"), office("cm", "state.IN-KL.chief-minister", [term("cm.1", "Asha", "2021-05-20", null)]),
      office("gov", "state.IN-KL.lieutenant-governor", [term("gov.1", "Unsourced", "2021-05-20", null, { source: null })]),
    ]);
    expect(v.map((o) => [o.role, names(o), o.vacancy?.since ?? null])).toEqual([
      ["governor", [], null], ["chief-minister", ["Asha"], null], ["chief-justice", [], null], ["chief-secretary", [], "2026-12-01"], ["dgp", [], null],
    ]);
    expect(v[1].holders[0]).toMatchObject({ tenureId: "cm.1", startDate: "2021-05-20", endDate: null, stale: false, provenance: { source: { publisher: "Lok Sabha Secretariat" } } });
    expect(v[3].vacancy!.provenance).toMatchObject({ source: { publisher: "Lok Sabha Secretariat" } });
  });

  it("a past date by the tenure rules: both ends inclusive, the later start wins a handover; ministers all listed, once each", async () => {
    const cm = office("cm", "state.IN-KL.chief-minister", [term("cm.2", "New", "2019-06-01", null), term("cm.1", "Old", "2014-10-31", "2019-06-01")]);
    expect(names((await at([cm], new Date("2019-06-01")))[0])).toEqual(["New"]);
    expect(names((await at([cm], new Date("2019-05-31")))[0])).toEqual(["Old"]);
    expect(names((await at([cm], new Date("2010-01-01")))[0])).toEqual([]);
    const min = office("min", "state.IN-KL.minister", [term("min.3", "Asha", "2019-06-01", null, { portfolios: [{ ministry: "Law" }] }), term("min.2", "Bina", "2014-10-31", null, { startDateApproximate: true }), term("min.1", "Asha", "2014-10-31", "2019-06-01")], { multiHolder: true });
    const [o] = await at([min], new Date("2019-06-01"));
    expect(o.holders.map((h) => [h.tenureId, h.portfolios, h.startDateApproximate])).toEqual([["min.3", ["Law"], false], ["min.2", [], true]]);
  });

  it("a past date: freshness is measured today, and a term that has ended since does not go out of date", async () => {
    const old = { lastCheckedAt: new Date("2026-10-01") };
    db.offices.mockResolvedValue([office("gov", "state.IN-KL.governor", [term("gov.1", "Asha", "2014-01-01", "2020-01-01", old)]), office("cm", "state.IN-KL.chief-minister", [term("cm.1", "Bina", "2014-01-01", null, old)])]);
    const v = (await getJurisdictionView("IN-KL", new Date("2019-06-01"), NOW))!.leadership;
    expect(v.map((o) => o.holders[0].stale)).toEqual([false, true]);
  });

  it("asks for the State's own keys and the High Court it shares, in one query; nothing for a PC or India", async () => {
    await getJurisdictionView("IN-KL", NOW);
    expect(db.offices).toHaveBeenCalledTimes(1);
    expect(db.offices.mock.calls[0][0].where.OR[0].catalogueKey.in).not.toContain("hc.bombay.chief-justice");
    db.jurisdiction.mockResolvedValue({ ...KL, id: "ga", code: "IN-GA", name: "Goa" });
    await getJurisdictionView("IN-GA", NOW);
    expect(db.offices.mock.calls[1][0].where.OR[0].catalogueKey.in).toEqual(expect.arrayContaining(["state.IN-GA.governor", "hc.bombay.chief-justice"]));
    db.offices.mockClear();
    for (const kind of ["PC", "INDIA"]) {
      db.jurisdiction.mockResolvedValue({ ...KL, kind });
      expect((await getJurisdictionView("IN-KL", NOW))!.leadership).toEqual([]);
    }
    expect(db.offices).not.toHaveBeenCalled();
  });

  it("every State has exactly one High Court: its own in the catalogue, or a shared one that is there", () => {
    const cjs = officeCatalogue.offices.filter((o) => /^hc\..*\.chief-justice$/.test(o.key));
    const states = new Set(officeCatalogue.offices.map((o) => o.jurisdiction).filter((c) => c !== "IN"));
    expect(states.size).toBe(36);
    for (const code of Array.from(states)) {
      const own = cjs.filter((o) => o.jurisdiction === code).length;
      const shared = cjs.filter((o) => o.key === `hc.${SHARED_HIGH_COURT[code]}.chief-justice`).length;
      expect(own + shared, code).toBe(1);
    }
    expect(Object.keys(SHARED_HIGH_COURT).every((c) => states.has(c))).toBe(true);
  });
});

describe("GET /api/views/jurisdiction/:code and COVERAGE_PUBLIC", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await testApp(); });
  afterAll(async () => { await app.close(); });
  const get = async (cookie?: string, code = "IN-KL") => app.inject({ method: "GET", url: `/api/views/jurisdiction/${code}`, headers: cookie ? { cookie } : {} });

  it("off: 404 for everyone but an ADMIN, never indexed or cached", async () => {
    for (const cookie of [undefined, await sessionCookie("USER"), await sessionCookie("MODERATOR")]) {
      const r = await get(cookie);
      expect([r.statusCode, r.headers["x-robots-tag"]]).toEqual([404, "noindex"]);
    }
    expect((await get(undefined, "bad code")).statusCode).toBe(404); // the guard runs before validation
    expect(db.jurisdiction).not.toHaveBeenCalled();
    const r = await get(await sessionCookie("ADMIN"));
    expect([r.statusCode, r.headers["x-robots-tag"], r.headers["cache-control"], r.json().name]).toEqual([200, "noindex", "private, no-store", "Kerala"]);
  });

  it("?on= (Story 9.12): that day's view; an impossible or future date is a 400", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect((await get(undefined, "IN-KL?on=2019-06-01")).statusCode).toBe(200);
    expect(db.offices.mock.calls[0][0].select.tenures.where.startDate).toEqual({ lte: new Date("2019-06-01") });
    for (const on of ["2019-02-30", "9999-01-01", "soon", ""]) expect((await get(undefined, `IN-KL?on=${on}`)).statusCode, on).toBe(400);
  });

  it("on: open; unknown code 404; a malformed code 400", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    const r = await get();
    expect([r.statusCode, r.headers["x-robots-tag"]]).toEqual([200, undefined]);
    db.jurisdiction.mockResolvedValue(null);
    expect((await get(undefined, "IN-XX")).statusCode).toBe(404);
    for (const code of ["in-kl", "IN_KL", "X".repeat(33)]) expect((await get(undefined, code)).statusCode, code).toBe(400);
  });
});
