import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ person: vi.fn(), sources: vi.fn(), suppressions: vi.fn(), candidacies: vi.fn(), assets: vi.fn(async () => [] as unknown[]), draws: vi.fn(), gated: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  person: { findUnique: db.person, findMany: db.gated }, auditSample: { groupBy: db.draws }, source: { findMany: db.sources }, suppression: { findMany: db.suppressions }, candidateRecord: { findMany: db.candidacies }, mediaAsset: { findMany: db.assets },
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
const PHOTO = { photoUrl: "https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=400" };
const ASSET = { entityId: "p1", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", variants: { avatar: "/api/media/photo/s.webp", card: "/api/media/photo/l.webp", licence: "CC BY-SA 4.0", author: "A. Photographer" } };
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

  it("shows a photo only from our stored copy, with its licence and author", async () => {
    expect((await view(PHOTO)).photo).toBeNull(); // named, not stored
    db.assets.mockResolvedValue([ASSET]);
    expect((await view(PHOTO)).photo).toEqual({ small: "/api/media/photo/s.webp", large: "/api/media/photo/l.webp", licence: "CC BY-SA 4.0", author: "A. Photographer", page: "https://commons.wikimedia.org/wiki/File:A.jpg" });
    db.assets.mockResolvedValue([]);
  });

  it.each(["dateOfBirth", "lokSabhaTerms", "photoUrl", "aliases", "fieldProvenance"])("a hidden %s is left out and the page stands", async (field) => {
    // Every field shows before the hide: a licensed photo and a sourced birth date.
    const f = { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
    const full = { ...PHOTO, fieldProvenance: { name: f, dateOfBirth: f } };
    db.assets.mockResolvedValue([ASSET]);
    const before = await view(full);
    expect([before.dateOfBirth, before.lokSabhaTerms, before.photo, before.name.provenance].every(Boolean)).toBe(true);
    db.suppressions.mockResolvedValue([{ entityType: "Person", entityId: "p1", field }]);
    const p = await view(full);
    expect(p.name.value).toBe("Asha Verma");
    if (field === "dateOfBirth" || field === "lokSabhaTerms") expect(p[field]).toBeNull();
    if (field === "aliases") expect(p.aliases).toEqual([]);
    if (field === "photoUrl") expect(p.photo).toBeNull();
    if (field === "fieldProvenance") expect([p.name.provenance, p.dateOfBirth]).toEqual([null, null]);
    db.assets.mockResolvedValue([]);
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
