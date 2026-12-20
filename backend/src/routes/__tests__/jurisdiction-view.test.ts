import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const db = vi.hoisted(() => ({ jurisdiction: vi.fn(), positions: vi.fn(), tenures: vi.fn(), sources: vi.fn(), suppressions: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  jurisdiction: { findUnique: db.jurisdiction }, position: { findMany: db.positions }, tenure: { findMany: db.tenures },
  source: { findMany: db.sources }, suppression: { findMany: db.suppressions },
} }));

import { getJurisdictionView } from "@/lib/data/jurisdiction";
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
  tenure("ls-w", { id: "pw", name: "Asha Verma" }), tenure("rs-1", { id: "pz", name: "Zoya Khan" }),
  tenure("rs-2", { id: "pb", name: "Bina Rao" }, { lastCheckedAt: new Date("2026-10-01"), partyName: null }),
];

beforeEach(() => {
  vi.clearAllMocks();
  db.jurisdiction.mockResolvedValue(KL); db.positions.mockResolvedValue(SEATS); db.tenures.mockResolvedValue(TENURES);
  db.sources.mockResolvedValue([src]); db.suppressions.mockResolvedValue([]);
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
      person: { id: "pw", name: "Asha Verma", slug: "pw-asha-verma" }, party: "Party A", since: "2024-06-04", stale: false,
      provenance: { source: { publisher: "Lok Sabha Secretariat" }, lastChecked: "2026-12-16T00:00:00.000Z" },
    } });
    expect(v.rajyaSabha.map((x) => (x.state === "held" ? x.holder.person.name : x.state))).toEqual(["Bina Rao", "Zoya Khan", "vacant"]);
    expect(v.rajyaSabha[0]).toMatchObject({ constituency: null, holder: { stale: true, party: null } });
    expect(JSON.stringify(v)).not.toMatch(/seatNo|seat \d/);
  });

  it("asks for the State's own seats and its PCs' Lok Sabha seats, open constituencies only; a PC or India only for their own", async () => {
    await getJurisdictionView("IN-KL", NOW);
    const open = { OR: [{ validTo: null }, { validTo: { gt: NOW } }] };
    expect(db.positions.mock.calls[0][0].where.jurisdiction).toEqual(open);
    expect(db.jurisdiction.mock.calls[0][0].select.children.where).toEqual(open);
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

  it("on: open; unknown code 404; a malformed code 400", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    const r = await get();
    expect([r.statusCode, r.headers["x-robots-tag"]]).toEqual([200, undefined]);
    db.jurisdiction.mockResolvedValue(null);
    expect((await get(undefined, "IN-XX")).statusCode).toBe(404);
    for (const code of ["in-kl", "IN_KL", "X".repeat(33)]) expect((await get(undefined, code)).statusCode, code).toBe(400);
  });
});
