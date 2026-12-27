import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ person: vi.fn(), sources: vi.fn(), suppressions: vi.fn(), candidacies: vi.fn(), draws: vi.fn(), gated: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  person: { findUnique: db.person, findMany: db.gated }, auditSample: { groupBy: db.draws }, source: { findMany: db.sources }, suppression: { findMany: db.suppressions }, candidateRecord: { findMany: db.candidacies },
} }));

import { getPersonView, personSlug } from "@/lib/data/person";
import { setRoleLookup } from "@/lib/auth/guard";
import { sessionCookie, testApp } from "./helpers";

const NOW = new Date("2026-12-17T12:00:00Z");
const src = { id: "s1", name: "sansad-ls", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: null, permissionStatus: "unknown" };
const seat = { id: "pos", title: "Member of Rajya Sabha, Kerala (seat 3)", layer: "PARLIAMENT", tier: "A", institution: { id: "rs", name: "Rajya Sabha" } };
const ten = (id: string, start: string, end: string | null, o = {}) => ({
  id, startDate: new Date(start), endDate: end ? new Date(end) : null, startDateApproximate: false, partyName: "Party A", termNo: null,
  sourceUpdatedAt: null, lastCheckedAt: new Date("2026-12-16"), source: src, position: seat, ...o,
});
const row = (o = {}) => ({
  id: "p1", name: "Asha Verma", dateOfBirth: new Date("1960-02-03"), photoUrl: "https://img/x.jpg", lokSabhaTerms: [16, 18], partyHistory: [], tenures: [],
  fieldProvenance: { name: { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" } },
  aliases: [{ name: "आशा वर्मा", lang: "hi" }, { name: "Asha Verma", lang: "en" }], ...o,
});
const view = async (o = {}) => { db.person.mockResolvedValue(row(o)); return (await getPersonView("p1", NOW))!; };
beforeEach(() => { vi.clearAllMocks(); db.person.mockResolvedValue(row()); db.sources.mockResolvedValue([src]); db.suppressions.mockResolvedValue([]); db.candidacies.mockResolvedValue([]); });
afterEach(() => { vi.unstubAllEnvs(); setRoleLookup(async (u) => u.role); });

it.each([["Dr. José Núñez-Rao", "p1-dr-jose-nunez-rao"], ["आशा", "p1"], ["-- A --", "p1-a"]])("personSlug %s", (name, slug) => expect(personSlug("p1", name)).toBe(slug));

describe("getPersonView", () => {
  it("gives each field its own Source, null where nobody checked it", async () => {
    const p = await view();
    expect(p.name).toEqual({ value: "Asha Verma", provenance: {
      source: { id: "s1", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" } });
    expect(p).toMatchObject({ slug: "p1-asha-verma", dateOfBirth: null, lokSabhaTerms: { value: [18, 16] }, aliases: [{ name: "आशा वर्मा", lang: "hi" }], rank: null, partyHistory: [] });
  });

  it("shows a date of birth only with its Source", async () => {
    const f = { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
    expect((await view({ fieldProvenance: { dateOfBirth: f } })).dateOfBirth).toMatchObject({ value: "1960-02-03", provenance: { lastChecked: f.lastChecked } });
    expect((await view({ fieldProvenance: { dateOfBirth: { ...f, sourceId: "gone" } } })).dateOfBirth).toBeNull();
  });

  it("Story 9.8: a sitting judge's retirement is computed from a sourced date of birth only", async () => {
    const f = { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
    const bench = { ...seat, title: "Judge of the Supreme Court of India", layer: "UNION", catalogueKey: "union.supreme-court-judge" };
    const tenures = [ten("t1", "2023-01-01", null, { position: bench }), ten("t0", "2010-01-01", "2012-01-01", { position: { ...bench, catalogueKey: "union.chief-justice" } }), ten("t2", "2020-01-01", null)];
    const p = await view({ tenures, fieldProvenance: { dateOfBirth: f } });
    expect(p.tenures.map((t) => [t.id, t.retiresOn, t.retirementAge])).toEqual([["t1", "2025-02-02", 65], ["t0", null, null], ["t2", null, null]]);
    const hc = await view({ tenures: [ten("t3", "2023-01-01", null, { position: { ...bench, catalogueKey: "hc.delhi.judges" } })], fieldProvenance: { dateOfBirth: f } });
    expect(hc.tenures.map((t) => [t.retiresOn, t.retirementAge])).toEqual([["2022-02-02", 62]]); // Story 9.9: the 62-year rule
    expect((await view({ tenures })).tenures.map((t) => t.retiresOn)).toEqual([null, null, null]); // the DOB has no Source
  });

  it("Story 10.11: candidacies with their affidavits; 0 declared cases, an unknown count and no affidavit differ", async () => {
    const aff = (id: string, o = {}) => ({ id, totalAssets: BigInt(12345678), totalLiabilities: null, education: "Graduate", caseCount: 0, filingUrl: `https://f.example/${id}`, sourceUpdatedAt: null, lastCheckedAt: NOW, source: src, cases: [], ...o });
    const cand = (id: string, year: number, affidavit: object | null) => ({ id, partyName: "Party A", votes: 52310, voteShare: "48.25", result: "won", sourceUpdatedAt: null, lastCheckedAt: NOW, sourceUrl: null, source: src,
      election: { year, type: "assembly", kind: "general" }, jurisdiction: { id: "ac", code: "AC-IN-KL-1", name: "Manjeshwar" }, affidavit });
    db.candidacies.mockResolvedValue([cand("c3", 2026, null), cand("c2", 2021, aff("a2")), cand("c1", 2016, aff("a1", { caseCount: null }))]);
    const { candidacies: [none, zero, unknown] } = await view();
    expect(none).toEqual({ id: "c3", election: { year: 2026, type: "assembly", kind: "general" }, constituency: { code: "AC-IN-KL-1", name: "Manjeshwar" }, party: "Party A", votes: 52310, voteShare: 48.25, result: "won",
      provenance: expect.objectContaining({ lastChecked: NOW.toISOString() }), affidavit: null });
    expect(zero.affidavit).toMatchObject({ totalAssets: 12345678, totalLiabilities: null, education: "Graduate", declaredCases: { count: 0, cases: [] }, provenance: { source: { url: "https://f.example/a2" } } });
    expect(unknown.affidavit!.declaredCases).toBeNull();
  });

  it("an unreadable date in fieldProvenance means no provenance, not a 500", async () => {
    const p = await view({ fieldProvenance: { name: { sourceId: "s1", sourceUpdated: "soon", lastChecked: "garbage" } } });
    expect(p.name).toEqual({ value: "Asha Verma", provenance: null });
  });

  it("shows a photo only with a known licence", async () => {
    const photo = (licence: string) => ({ fieldProvenance: { photo: { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16", licence, author: "A. Photographer", url: "https://commons/x" } } });
    expect([(await view()).photo, (await view(photo("unknown"))).photo, (await view(photo(""))).photo]).toEqual([null, null, null]);
    expect((await view(photo("CC BY-SA 4.0"))).photo).toEqual({ url: "https://img/x.jpg", licence: "CC BY-SA 4.0", author: "A. Photographer", page: "https://commons/x" });
    expect((await view({ ...photo("CC BY-SA 4.0"), photoUrl: "http://img/x.jpg" })).photo).toBeNull();
    const js = photo("CC BY-SA 4.0");
    js.fieldProvenance.photo.url = "javascript:alert(1)";
    expect((await view(js)).photo).toBeNull();
  });

  it("flags an Office not confirmed in time, never an ended one; hides our seat number", async () => {
    const old = { lastCheckedAt: new Date("2026-11-01") };
    const p = await view({ tenures: [ten("a", "2022-01-01", null, old), ten("b", "2016-01-01", "2021-12-31", old)] });
    expect(p.tenures.map((t) => [t.title, t.stale])).toEqual([["Member of Rajya Sabha, Kerala", true], ["Member of Rajya Sabha, Kerala", false]]);
    expect(p.rank).toBe("PARLIAMENT");
  });

  it("drops a current District officer nobody confirmed for 180 days", async () => {
    const position = { ...seat, layer: "DISTRICT", jurisdiction: { parentId: "state" } };
    db.draws.mockResolvedValue([{ jurisdictionId: "state", drawnAt: NOW, verdict: "CORRECT", _count: { _all: 3 } }]);
    expect((await view({ tenures: [ten("a", "2022-01-01", null, { position, lastCheckedAt: new Date("2026-01-01") })] })).tenures).toEqual([]);
  });

  it("Story 11.3: no District term before the State's sample passes; someone known only by such terms has no page", async () => {
    const tenures = [ten("d", "2025-01-01", null, { position: { ...seat, layer: "DISTRICT", jurisdiction: { parentId: "state" } } }), ten("a", "2022-01-01", null)];
    db.draws.mockResolvedValue([]); db.gated.mockResolvedValue([]);
    expect((await view({ tenures })).tenures.map((t) => t.id)).toEqual(["a"]);
    db.gated.mockResolvedValue([{ id: "p1" }]);
    expect(await view({ tenures: tenures.slice(0, 1) })).toBeNull();
    db.draws.mockResolvedValue([{ jurisdictionId: "state", drawnAt: NOW, verdict: "CORRECT", _count: { _all: 3 } }]);
    expect((await view({ tenures })).tenures.map((t) => [t.id, t.layer])).toEqual([["d", "DISTRICT"], ["a", "PARLIAMENT"]]);
  });

  it("leaves out an Office whose Position or Institution, or a field it needs, is hidden", async () => {
    const tenures = [ten("a", "2022-01-01", null)];
    for (const [entityType, entityId, field] of [["Position", "pos", "*"], ["Position", "pos", "title"], ["Institution", "rs", "name"]]) {
      db.suppressions.mockResolvedValue([{ entityType, entityId, field }]);
      expect((await view({ tenures })).tenures, `${entityType}.${field}`).toEqual([]);
    }
  });

  it("joins consecutive terms with one party, keeps a return to an old party apart", async () => {
    const p = await view({ tenures: [
      ten("e", "2024-01-01", null), ten("d", "2019-01-01", "2023-12-31", { partyName: "Party B" }), ten("c", "2014-06-01", "2018-01-01", { partyName: null }),
      ten("b", "2014-01-01", "2018-12-31"), ten("a", "2009-01-01", "2013-12-31"),
    ] });
    expect(p.partyHistory.map((x) => [x.party, x.from, x.to])).toEqual([["Party A", "2024-01-01", null], ["Party B", "2019-01-01", "2023-12-31"], ["Party A", "2009-01-01", "2018-12-31"]]);
  });

  it("a gap starts a new spell; another party's term in between does not split one; every Source is listed", async () => {
    const other = { ...src, id: "s2", publisher: "Rajya Sabha Secretariat" };
    const p = await view({ tenures: [
      ten("d", "2020-01-01", "2024-12-31"), ten("c", "2016-01-01", "2017-01-01", { partyName: "Alliance" }),
      ten("b", "2014-06-20", "2019-06-01", { source: other }), ten("a", "2009-06-01", "2014-06-01"),
    ] });
    expect(p.partyHistory.map((x) => [x.party, x.from, x.to, x.sources.map((s) => s.source.id)])).toEqual([
      ["Party A", "2020-01-01", "2024-12-31", ["s1"]], ["Alliance", "2016-01-01", "2017-01-01", ["s1"]], ["Party A", "2009-06-01", "2019-06-01", ["s1", "s2"]],
    ]);
  });

  it("falls back to the party table, without a Source", async () => {
    const p = await view({ partyHistory: [{ id: "h", validFrom: new Date("2000-01-01"), validTo: null, party: { id: "x", name: "Party X" } }] });
    expect(p.partyHistory).toEqual([{ id: "h", party: "Party X", from: "2000-01-01", fromApproximate: false, to: null, sources: [] }]);
  });

  it.each(["dateOfBirth", "lokSabhaTerms", "photoUrl", "aliases", "fieldProvenance"])("a hidden %s is left out and the page stands", async (field) => {
    // Every field shows before the hide: a licensed photo and a sourced birth date.
    const f = { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
    const full = { fieldProvenance: { name: f, dateOfBirth: f, photo: { ...f, licence: "CC BY-SA 4.0", author: null, url: "https://commons/x" } } };
    const before = await view(full);
    expect([before.dateOfBirth, before.lokSabhaTerms, before.photo, before.name.provenance].every(Boolean)).toBe(true);
    db.suppressions.mockResolvedValue([{ entityType: "Person", entityId: "p1", field }]);
    const p = await view(full);
    expect(p.name.value).toBe("Asha Verma");
    if (field === "dateOfBirth" || field === "lokSabhaTerms") expect(p[field]).toBeNull();
    if (field === "aliases") expect(p.aliases).toEqual([]);
    if (field === "photoUrl") expect(p.photo).toBeNull();
    if (field === "fieldProvenance") expect([p.name.provenance, p.dateOfBirth, p.photo]).toEqual([null, null, null]);
  });
});

describe("GET /api/views/person/:id and COVERAGE_PUBLIC", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await testApp(); });
  afterAll(async () => { await app.close(); });
  const get = async (cookie?: string, id = "p1") => app.inject({ method: "GET", url: `/api/views/person/${id}`, headers: cookie ? { cookie } : {} });

  it("off: 404 for everyone but an ADMIN, never indexed or cached", async () => {
    for (const cookie of [undefined, "lt_session=forged", await sessionCookie("USER"), await sessionCookie("MODERATOR")]) {
      const r = await get(cookie);
      expect([r.statusCode, r.json(), r.headers["x-robots-tag"]]).toEqual([404, { error: "Not found" }, "noindex"]);
    }
    expect(db.person).not.toHaveBeenCalled();
    const r = await get(await sessionCookie("ADMIN"));
    expect([r.statusCode, r.headers["x-robots-tag"], r.headers["cache-control"]]).toEqual([200, "noindex", "private, no-store"]);
  });

  it("off: a demoted admin loses the page at once", async () => {
    setRoleLookup(async () => "USER");
    expect((await get(await sessionCookie("ADMIN"))).statusCode).toBe(404);
  });

  it("on: open to everyone; an unknown person is still 404", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    const r = await get();
    expect([r.statusCode, r.headers["x-robots-tag"]]).toEqual([200, undefined]);
    db.person.mockResolvedValue(null);
    expect((await get()).statusCode).toBe(404);
    expect((await get(undefined, "x".repeat(65))).statusCode).toBe(400);
  });
});
