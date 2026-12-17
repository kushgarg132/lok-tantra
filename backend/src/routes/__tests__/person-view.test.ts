import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ person: vi.fn(), sources: vi.fn(), suppressions: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  person: { findUnique: db.person }, source: { findMany: db.sources }, suppression: { findMany: db.suppressions },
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
beforeEach(() => { vi.clearAllMocks(); db.person.mockResolvedValue(row()); db.sources.mockResolvedValue([src]); db.suppressions.mockResolvedValue([]); });
afterEach(() => { vi.unstubAllEnvs(); setRoleLookup(async (u) => u.role); });

it.each([["Dr. José Núñez-Rao", "p1-dr-jose-nunez-rao"], ["आशा", "p1"], ["-- A --", "p1-a"]])("personSlug %s", (name, slug) => expect(personSlug("p1", name)).toBe(slug));

describe("getPersonView", () => {
  it("gives each field its own Source, null where nobody checked it", async () => {
    const p = await view();
    expect(p.name).toEqual({ value: "Asha Verma", provenance: {
      source: { id: "s1", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" } });
    expect(p).toMatchObject({ slug: "p1-asha-verma", dateOfBirth: { value: "1960-02-03", provenance: null }, lokSabhaTerms: { value: [18, 16] }, aliases: [{ name: "आशा वर्मा", lang: "hi" }], rank: null, partyHistory: [] });
  });

  it("shows a photo only with a known licence", async () => {
    const photo = (licence: string) => ({ fieldProvenance: { photo: { sourceId: "s1", sourceUpdated: null, lastChecked: "2026-12-16", licence, author: "A. Photographer", url: "https://commons/x" } } });
    expect([(await view()).photo, (await view(photo("unknown"))).photo, (await view(photo(""))).photo]).toEqual([null, null, null]);
    expect((await view(photo("CC BY-SA 4.0"))).photo).toEqual({ url: "https://img/x.jpg", licence: "CC BY-SA 4.0", author: "A. Photographer", page: "https://commons/x" });
  });

  it("flags an Office not confirmed in time, never an ended one; hides our seat number", async () => {
    const old = { lastCheckedAt: new Date("2026-11-01") };
    const p = await view({ tenures: [ten("a", "2022-01-01", null, old), ten("b", "2016-01-01", "2021-12-31", old)] });
    expect(p.tenures.map((t) => [t.title, t.stale])).toEqual([["Member of Rajya Sabha, Kerala", true], ["Member of Rajya Sabha, Kerala", false]]);
    expect(p.rank).toBe("PARLIAMENT");
  });

  it("drops a current District officer nobody confirmed for 180 days", async () => {
    const position = { ...seat, layer: "DISTRICT" };
    expect((await view({ tenures: [ten("a", "2022-01-01", null, { position, lastCheckedAt: new Date("2026-01-01") })] })).tenures).toEqual([]);
  });

  it("joins consecutive terms with one party, keeps a return to an old party apart", async () => {
    const p = await view({ tenures: [
      ten("e", "2024-01-01", null), ten("d", "2019-01-01", "2023-12-31", { partyName: "Party B" }), ten("c", "2014-06-01", "2018-01-01", { partyName: null }),
      ten("b", "2014-01-01", "2018-12-31"), ten("a", "2009-01-01", "2013-12-31"),
    ] });
    expect(p.partyHistory.map((x) => [x.party, x.from, x.to])).toEqual([["Party A", "2024-01-01", null], ["Party B", "2019-01-01", "2023-12-31"], ["Party A", "2009-01-01", "2018-12-31"]]);
  });

  it("falls back to the party table, without a Source", async () => {
    const p = await view({ partyHistory: [{ id: "h", validFrom: new Date("2000-01-01"), validTo: null, party: { id: "x", name: "Party X" } }] });
    expect(p.partyHistory).toEqual([{ id: "h", party: "Party X", from: "2000-01-01", fromApproximate: false, to: null, provenance: null }]);
  });

  it.each(["dateOfBirth", "lokSabhaTerms", "photoUrl", "aliases", "fieldProvenance"])("a hidden %s leaves the page standing", async (field) => {
    db.suppressions.mockResolvedValue([{ entityType: "Person", entityId: "p1", field }]);
    const p = await view();
    expect(p.name.value).toBe("Asha Verma");
    if (field === "dateOfBirth" || field === "lokSabhaTerms") expect(p[field]).toBeNull();
    if (field === "aliases") expect(p.aliases).toEqual([]);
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
