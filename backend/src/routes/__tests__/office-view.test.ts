import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ position: vi.fn(), tenures: vi.fn(), source: vi.fn(), suppressions: vi.fn(), draws: vi.fn(), parties: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  position: { findUnique: db.position }, tenure: { findMany: db.tenures }, source: { findUnique: db.source }, suppression: { findMany: db.suppressions }, auditSample: { groupBy: db.draws }, politicalParty: { findMany: db.parties },
} }));

import { getOfficeView, officeHolders, PAST_LIMIT } from "@/lib/data/office";
import { suppressionsOf } from "@/lib/data/suppression";
import { setRoleLookup } from "@/lib/auth/guard";
import { sessionCookie, testApp } from "./helpers";

// Story 9.11: GET /api/views/office/:id.
const NOW = new Date("2026-12-20T12:00:00Z");
const src = { id: "s1", name: "wikidata-offices", publisher: "Wikidata", url: "https://www.wikidata.org", licence: "CC0", permissionStatus: "open" };
const statement = (text: string) => ({ text, articles: ["53"], basis: "constitution", source: null });
const position = (o = {}) => ({
  id: "pos", title: "President of India", layer: "UNION", tier: "A", seatNo: null, historyFrom: 1950, multiHolder: false,
  constitutionalBasis: null, powerStatements: [], appointedBy: null, removableBy: "Parliament, by impeachment",
  institution: { id: "inst", slug: "president", name: "President of India", constitutionalBasis: "Art. 52-62", powerStatements: [statement("Holds the executive power of the Union")] },
  jurisdiction: { id: "j", code: "IN", name: "India" }, vacancies: [], ...o,
});
const ten = (id: string, person: string, start: string, end: string | null, o = {}) => ({
  id, startDate: new Date(start), endDate: end ? new Date(end) : null, startDateApproximate: false, partyName: null,
  sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-19"), sourceUrl: null, source: src, person: { id: person, name: person.toUpperCase() }, ...o,
});
const rows = (current: unknown[], past: unknown[] = []) => {
  db.tenures.mockImplementation(async (a: { where: { endDate?: unknown } }) => ("endDate" in a.where ? past : current));
};
const view = async (o = {}) => { db.position.mockResolvedValue(position(o)); return (await getOfficeView("pos", NOW))!; };
beforeEach(() => {
  vi.clearAllMocks();
  db.position.mockResolvedValue(position()); db.source.mockResolvedValue(src); db.suppressions.mockResolvedValue([]);
  rows([ten("t2", "p2", "2022-07-25", null, { portfolios: [] })], [ten("t1", "p1", "2017-07-25", "2022-07-24")]);
});
afterEach(() => { vi.unstubAllEnvs(); setRoleLookup(async (u) => u.role); });

describe("getOfficeView", () => {
  it("powers and citation from the Institution when the Office has none; current and past holders with Sources", async () => {
    const o = await view();
    expect(o).toMatchObject({
      title: "President of India", citation: "Art. 52-62", powersOf: "institution", powers: [{ text: "Holds the executive power of the Union" }],
      jurisdiction: { code: "IN", name: "India" }, vacancy: null, historyFrom: 1950, pastTruncated: false,
      current: [{ tenureId: "t2", person: { id: "p2", slug: "p2-p2" }, startDate: "2022-07-25", endDate: null, stale: false }],
      past: [{ tenureId: "t1", endDate: "2022-07-24", stale: false }],
    });
    expect(o.current[0].provenance).toEqual({ source: { id: "s1", publisher: "Wikidata", url: "https://www.wikidata.org", licence: "CC0" }, sourceUpdated: null, lastChecked: "2026-12-19T00:00:00.000Z" });
    // Current: started by today and not ended; past: ended by today. Both latest first.
    const [cur, past] = db.tenures.mock.calls.map((c) => c[0]);
    expect(cur.where).toMatchObject({ positionId: "pos", startDate: { lte: NOW } });
    expect(past).toMatchObject({ where: { positionId: "pos", endDate: { lte: NOW } }, take: PAST_LIMIT + 1 });
  });

  it("the Office's own powers and citation win", async () => {
    const o = await view({ constitutionalBasis: " Art. 53 ", powerStatements: [statement("Own power")] });
    expect([o.citation, o.powersOf, o.powers.map((p) => p.text)]).toEqual(["Art. 53", "office", ["Own power"]]);
  });

  it("a field hidden on the Office is not filled from the Institution", async () => {
    db.suppressions.mockResolvedValue([
      { entityType: "Position", entityId: "pos", field: "constitutionalBasis" }, { entityType: "Position", entityId: "pos", field: "powerStatements" },
    ]);
    const o = await view({ constitutionalBasis: "Art. 53", powerStatements: [statement("Own power")] });
    expect([o.citation, o.powers]).toEqual([null, []]);
  });

  it("a hidden party is not named beside a holder, now or before; the holders and other parties stay", async () => {
    db.suppressions.mockResolvedValue([{ entityType: "PoliticalParty", entityId: "pp", field: "*" }]);
    db.parties.mockResolvedValue([{ name: "Hidden Party", abbreviation: "HP" }]);
    rows([ten("t2", "p2", "2022-07-25", null, { portfolios: [], partyName: "HIDDEN PARTY" })], [ten("t1", "p1", "2017-07-25", "2022-07-24", { partyName: "HP" }), ten("t0", "p0", "2012-07-25", "2017-07-24", { partyName: "Other Party" })]);
    const o = await view();
    expect([...o.current, ...o.past].map((h) => [h.person.id, h.party])).toEqual([["p2", null], ["p1", null], ["p0", "Other Party"]]);
  });

  it("a past date asked about: freshness is measured by the clock, and an ended term does not go stale", async () => {
    const stale = async () => (await getOfficeView("pos", NOW, new Date("2028-01-01")))!.current.map((h) => h.stale);
    expect(await stale()).toEqual([true]);
    rows([ten("t2", "p2", "2022-07-25", "2027-07-25", { portfolios: [] })]);
    expect(await stale()).toEqual([false]);
  });

  it("lists every current holder of a multi-holder Office, with open portfolios", async () => {
    rows([
      ten("a", "p1", "2024-06-09", null, { portfolios: [{ ministry: "Defence" }, { ministry: "Defence" }] }),
      ten("b", "p2", "2024-06-09", null, { portfolios: [{ ministry: "Finance" }, { ministry: "Corporate Affairs" }] }),
    ]);
    const o = await view({ multiHolder: true, title: "Union Cabinet Minister" });
    expect(o.current.map((h) => [h.person.id, h.portfolios])).toEqual([["p1", ["Defence"]], ["p2", ["Finance", "Corporate Affairs"]]]);
  });

  it("vacant since an open Vacancy row, with its Source; never while someone holds it", async () => {
    const vacancies = [{ id: "v", startsOn: new Date("2026-11-22"), sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-11-01"), sourceUrl: "https://x/order" }];
    rows([]);
    const o = await view({ vacancies });
    expect(o.vacancy).toMatchObject({ since: "2026-11-22", stale: true, provenance: { source: { url: "https://x/order" } } });
    rows([ten("t2", "p2", "2022-07-25", null)]);
    expect((await view({ vacancies })).vacancy).toBeNull();
    rows([]);
    expect((await view()).vacancy).toBeNull(); // no holder, no Vacancy row: not available, not "vacant"
  });

  it("flags a holder not confirmed in time; drops a District officer past 180 days", async () => {
    rows([ten("t", "p", "2020-01-01", null, { lastCheckedAt: new Date("2026-11-01") })]);
    expect((await view()).current[0].stale).toBe(true);
    const district = { layer: "DISTRICT", tier: "B" } as const, s = suppressionsOf([]);
    expect(officeHolders(s, [ten("t", "p", "2020-01-01", null, { lastCheckedAt: new Date("2026-01-01") })] as never, district, NOW, true)).toEqual([]);
    expect(officeHolders(s, [ten("o", "q", "2015-01-01", "2019-12-31", { lastCheckedAt: null })] as never, district, NOW, false).map((h) => [h.tenureId, h.stale])).toEqual([["o", false]]);
  });

  it("a District Office (Story 11.3) names nobody and no Vacancy until its State's sample passes; it goes with a hidden District", async () => {
    const vacancy = { id: "v", startsOn: new Date("2026-12-01"), sourceId: "s1", sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-19"), sourceUrl: null };
    const o = { layer: "DISTRICT", tier: "B", jurisdiction: { id: "d", code: "LGD-1", name: "Examplepur", parentId: "state" }, vacancies: [vacancy] };
    const verdicts = (correct: number, other: object[] = []) => db.draws.mockResolvedValue([{ jurisdictionId: "state", drawnAt: NOW, verdict: "CORRECT", _count: { _all: correct } }, ...other]);
    const rest = (verdict: string | null, n: number, drawnAt = NOW) => ({ jurisdictionId: "state", drawnAt, verdict, _count: { _all: n } });
    for (const [correct, other] of [[0, []], [26, [rest("WRONG", 4)]], [26, [rest("UNVERIFIED", 4)]], [29, [rest(null, 1)]]] as [number, object[]][]) {
      verdicts(correct, other);
      expect(await view(o)).toMatchObject({ title: "President of India", jurisdiction: { code: "LGD-1", name: "Examplepur" }, current: [], past: [], vacancy: null });
    }
    expect(db.tenures).not.toHaveBeenCalled();
    verdicts(27, [rest("WRONG", 2), rest("UNVERIFIED", 1)]);
    const shown = await view(o);
    expect([shown.current.length, shown.past.length]).toEqual([1, 1]);
    expect(shown.jurisdiction).toEqual({ code: "LGD-1", name: "Examplepur" }); // no internal id
    rows([]);
    expect((await view(o)).vacancy).toMatchObject({ since: "2026-12-01" });
    // A new sample decides nothing until it is checked; the last finished one stands.
    db.draws.mockResolvedValue([rest(null, 30, new Date("2027-01-01")), rest("CORRECT", 30)]);
    expect((await view(o)).vacancy).not.toBeNull();
    db.suppressions.mockResolvedValue([{ entityType: "Jurisdiction", entityId: "d", field: "*" }]);
    expect(await view(o)).toBeNull();
  });

  it("drops hidden Tenures and hidden holders; hidden Office, Institution or seat constituency is not found", async () => {
    rows([ten("t2", "p2", "2022-07-25", null)], [ten("t1", "p1", "2017-07-25", "2022-07-24"), ten("t0", "p0", "2012-07-25", "2017-07-24")]);
    db.suppressions.mockResolvedValue([{ entityType: "Tenure", entityId: "t2", field: "*" }, { entityType: "Person", entityId: "p1", field: "name" }]);
    const o = await view();
    expect([o.current, o.past.map((h) => h.tenureId)]).toEqual([[], ["t0"]]);
    for (const [entityType, entityId, field] of [["Position", "pos", "*"], ["Position", "pos", "title"], ["Institution", "inst", "*"], ["Jurisdiction", "j", "*"]]) {
      db.suppressions.mockResolvedValue([{ entityType, entityId, field }]);
      const r = await getOfficeView("pos", NOW);
      if (entityType === "Jurisdiction") {
        expect(r?.jurisdiction, "an Office's hidden place is left out").toBeNull();
        db.position.mockResolvedValue(position({ seatNo: 3 }));
        expect(await getOfficeView("pos", NOW), "a seat goes with its constituency").toBeNull();
      } else expect(r, `${entityType}.${field}`).toBeNull();
    }
  });

  it("caps past holders and says so; strips our Rajya Sabha seat number", async () => {
    rows([], Array.from({ length: PAST_LIMIT + 1 }, (_, i) => ten(`t${i}`, `p${i}`, "2000-01-01", "2001-01-01")));
    const o = await view({ title: "Member of Rajya Sabha, Kerala (seat 3)", seatNo: 3 });
    expect([o.past.length, o.pastTruncated, o.title]).toEqual([PAST_LIMIT, true, "Member of Rajya Sabha, Kerala"]);
  });

  it("unknown id: null", async () => {
    db.position.mockResolvedValue(null);
    expect(await getOfficeView("x", NOW)).toBeNull();
  });
});

describe("GET /api/views/office/:id and COVERAGE_PUBLIC", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await testApp(); });
  afterAll(async () => { await app.close(); });
  const get = async (cookie?: string, id = "pos") => app.inject({ method: "GET", url: `/api/views/office/${id}`, headers: cookie ? { cookie } : {} });

  it("off: 404 for everyone but an ADMIN, never indexed or cached", async () => {
    for (const cookie of [undefined, "lt_session=forged", await sessionCookie("USER")]) {
      const r = await get(cookie);
      expect([r.statusCode, r.json(), r.headers["x-robots-tag"]]).toEqual([404, { error: "Not found" }, "noindex"]);
    }
    expect(db.position).not.toHaveBeenCalled();
    const r = await get(await sessionCookie("ADMIN"));
    expect([r.statusCode, r.headers["x-robots-tag"], r.headers["cache-control"]]).toEqual([200, "noindex", "private, no-store"]);
    expect(r.json()).toMatchObject({ id: "pos", current: [{ tenureId: "t2" }] });
  });

  it("on: open to everyone; unknown is 404, a bad id 400", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect((await get()).statusCode).toBe(200);
    db.position.mockResolvedValue(null);
    expect((await get()).statusCode).toBe(404);
    for (const id of ["x".repeat(65), "a.b", "a%20b"]) expect((await get(undefined, id)).statusCode, id).toBe(400);
  });
});
