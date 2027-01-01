import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { AreaView } from "@/types/views/area";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: vi.fn() }, position: { findMany: vi.fn() }, person: { findMany: vi.fn() }, politicalParty: { findMany: vi.fn() }, mediaAsset: { findMany: vi.fn() },
}));
const m = vi.hoisted(() => ({ place: vi.fn(), pin: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/data/jurisdiction", async (real) => ({ ...(await real<object>()), getJurisdictionView: m.place }));
vi.mock("@/lib/data/pin", async (real) => ({ ...(await real<object>()), lookupPin: m.pin }));
import { testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
afterEach(() => { vi.unstubAllEnvs(); });

const seat = (code: string, name: string, state: string, mp: string | null, stateCode = `IN-${state.slice(0, 2).toUpperCase()}`) => ({
  id: `pos-${code}`, institution: { id: "ls" },
  jurisdiction: { id: code, code, name, parent: { id: stateCode, code: stateCode, name: state } },
  tenures: mp ? [{ id: `t-${code}`, person: { id: `p-${code}`, name: mp } }] : [],
});
const provenance = { source: { id: "s", publisher: "Lok Sabha", url: "https://sansad.in/ls", licence: "x" }, sourceUpdated: null, lastChecked: "2026-12-28T00:00:00Z" };
const holder = (id: string, name: string, party: string | null) => ({ tenureId: `t-${id}`, person: { id, name, slug: `${id}-slug` }, party, stale: false, provenance });
const state = (over: object = {}) => ({
  code: "IN-KE", name: "Kerala", kind: "STATE",
  leadership: [
    { id: "g", title: "Governor of Kerala", role: "governor", holders: [{ ...holder("gov", "R. V. Arlekar", null), startDate: "2025-01-02", startDateApproximate: false }], vacancy: null },
    { id: "c", title: "Chief Minister of Kerala", role: "chief-minister", holders: [], vacancy: { since: "2026-12-01", stale: false, provenance } },
  ], ...over,
});
const pc = { code: "PC-IN-KE-20", name: "Thiruvananthapuram", kind: "PC", lokSabha: [{ id: "x", constituency: null, state: "held", holder: { ...holder("mp", "Shashi Tharoor", "Indian National Congress"), since: "2024-06-04", sinceApproximate: false } }] };

beforeEach(() => {
  vi.resetAllMocks();
  prisma.suppression.findMany.mockResolvedValue([]);
  prisma.politicalParty.findMany.mockResolvedValue([]);
  prisma.mediaAsset.findMany.mockResolvedValue([]);
  prisma.person.findMany.mockResolvedValue([]);
  prisma.position.findMany.mockResolvedValue([
    seat("PC-IN-KE-20", "Thiruvananthapuram", "Kerala", "Shashi Tharoor"), seat("PC-IN-KE-18", "Kollam", "Kerala", "N. K. Premachandran"),
    seat("PC-IN-CH-1", "Chandigarh", "Chandigarh", "Manish Tewari"), seat("PC-IN-RA-9", "Jhalawar–Baran", "Rajasthan", null),
  ]);
  m.place.mockImplementation(async (code: string) => (code.startsWith("PC") ? { ...pc, code } : state()));
  m.pin.mockResolvedValue({ total: 0, results: [] });
});
const town = (over: object = {}) => ({
  id: "town", title: "Chairperson, Abu Road Nagar Palika", layer: "LOCAL_BODY", tier: "B", multiHolder: false, catalogueKey: "local.ULB-IN-RJ-ABU-ROAD.head", jurisdictionId: "ulb",
  institution: { id: "ulbs", establishedOn: null, abolishedOn: null }, vacancies: [],
  tenures: [{ id: "t-town", positionId: "town", startDate: new Date("2026-09-21"), endDate: null, startDateApproximate: true, partyName: "Bharatiya Janata Party", sourceUpdatedAt: null, lastCheckedAt: new Date(),
    sourceUrl: "https://example.in/news", source: { id: "s", name: "hand-entry", publisher: "x", url: "https://example.in", licence: "x", permissionStatus: null }, person: { id: "chair", name: "Bhavna Agarwal" }, portfolios: [] }], ...over,
});
/** The seats for the seat query, `rows` for the query by Office key. */
const withTown = (rows: object[]) => {
  const seats = prisma.position.findMany.getMockImplementation()!;
  prisma.position.findMany.mockImplementation(async (a) => (a.where.catalogueKey ? rows : seats(a)));
  m.pin.mockResolvedValue({ total: 1, results: [{ code: "PC-IN-KE-20" }] });
};
const get = async (q = "") => (await app.inject(`/api/views/area${q}`)).json<AreaView>();
const card = (v: AreaView, role: string) => v.cards.find((c) => c.role === role);

describe("GET /api/views/area", () => {
  it("lists the States and nothing else without a question", async () => {
    expect(await get()).toEqual({ states: [{ code: "IN-CH", name: "Chandigarh" }, { code: "IN-KE", name: "Kerala" }, { code: "IN-RA", name: "Rajasthan" }], choices: [], partial: false, place: null, cards: [] });
  });

  it("offers a choice, never cards, when a constituency of the PIN code cannot be shown", async () => {
    m.pin.mockResolvedValue({ total: 2, results: [{ code: "PC-IN-KE-20" }] }); // the other one is hidden
    expect(await get("?pin=695001")).toMatchObject({ place: null, cards: [], partial: true, choices: [{ code: "PC-IN-KE-20" }] });
    m.pin.mockResolvedValue({ total: 2, results: [{ code: "PC-IN-KE-20" }, { code: "PC-IN-XX-1" }] }); // the other one is not among our seats
    expect(await get("?pin=695001")).toMatchObject({ place: null, cards: [], partial: true, choices: [{ code: "PC-IN-KE-20" }] });
  });

  it("says which seat of a list is vacant", async () => {
    const list = (await get("?q=a")).choices;
    expect(list.find((c) => c.code === "PC-IN-RA-9")).toMatchObject({ mp: null, vacant: true });
    expect(list.find((c) => c.code === "PC-IN-KE-18")).toMatchObject({ vacant: false });
    prisma.suppression.findMany.mockResolvedValue([{ entityType: "Tenure", entityId: "t-PC-IN-KE-18", field: "*" }]);
    expect((await get("?state=IN-KE")).choices.find((c) => c.code === "PC-IN-KE-18")).toMatchObject({ mp: null, vacant: false }); // hidden is not vacant
  });

  it("gives four cards for one constituency", async () => {
    m.pin.mockResolvedValue({ total: 1, results: [{ code: "PC-IN-KE-20" }] });
    const v = await get("?pin=695001");
    expect(v.place).toEqual({ code: "PC-IN-KE-20", name: "Thiruvananthapuram", state: "Kerala", stateCode: "IN-KE" });
    expect(v.choices).toEqual([]);
    expect(v.cards.map((c) => [c.role, c.status, c.name])).toEqual([["mp", "held", "Shashi Tharoor"], ["mla", "unpublished", null], ["cm", "vacant", null], ["governor", "held", "R. V. Arlekar"]]);
    expect(card(v, "mp")).toMatchObject({ party: "Indian National Congress", since: "2024-06-04", sourceUrl: "https://sansad.in/ls", slug: "mp-slug" });
    expect(card(v, "governor")).toMatchObject({ title: "Governor of Kerala", party: null, since: "2025-01-02" });
  });

  it("adds the head of the town for a PIN code of its post office, and for no other question", async () => {
    withTown([town()]);
    const v = await get("?pin=307026");
    expect(v.cards.map((c) => c.role)).toEqual(["mp", "mla", "cm", "governor", "local"]);
    expect(card(v, "local")).toMatchObject({ title: "Chairperson, Abu Road Nagar Palika", status: "held", name: "Bhavna Agarwal", party: "Bharatiya Janata Party", since: null, sourceUrl: "https://example.in/news" });
    for (const q of ["?pin=695001", "?pc=PC-IN-KE-20"]) expect(card(await get(q), "local"), q).toBeUndefined();
  });

  it("says a town's head is not on record or vacant, and never names a hidden one", async () => {
    withTown([town({ tenures: [] })]);
    expect(card(await get("?pin=307026"), "local")).toMatchObject({ status: "unknown", name: null });
    withTown([town({ tenures: [], vacancies: [{ startsOn: new Date("2026-10-01"), sourceId: "s" }] })]);
    expect(card(await get("?pin=307026"), "local")).toMatchObject({ status: "vacant" });
    withTown([town()]);
    for (const [entityType, entityId] of [["Person", "chair"], ["Tenure", "t-town"]]) {
      prisma.suppression.findMany.mockResolvedValue([{ entityType, entityId, field: "*" }]);
      expect(card(await get("?pin=307026"), "local"), entityType).toMatchObject({ status: "unknown", name: null });
    }
    for (const [entityType, entityId] of [["Position", "town"], ["Jurisdiction", "ulb"], ["Institution", "ulbs"]]) {
      prisma.suppression.findMany.mockResolvedValue([{ entityType, entityId, field: "*" }]);
      expect(card(await get("?pin=307026"), "local"), entityType).toBeUndefined();
    }
  });

  it("gives choices, in the order of the PIN area, and no cards for two", async () => {
    m.pin.mockResolvedValue({ total: 2, results: [{ code: "PC-IN-KE-20" }, { code: "PC-IN-KE-18" }] });
    const v = await get("?pin=695001");
    expect(v.cards).toEqual([]);
    expect(v.choices).toEqual([{ code: "PC-IN-KE-20", name: "Thiruvananthapuram", state: "Kerala", mp: "Shashi Tharoor", vacant: false }, { code: "PC-IN-KE-18", name: "Kollam", state: "Kerala", mp: "N. K. Premachandran", vacant: false }]);
  });

  it("keeps the PIN code when one of its constituencies is picked, so its town still shows", async () => {
    withTown([town()]);
    m.pin.mockResolvedValue({ total: 2, results: [{ code: "PC-IN-KE-20" }, { code: "PC-IN-KE-18" }] });
    const v = await get("?pin=307026&pc=PC-IN-KE-18");
    expect(v).toMatchObject({ place: { code: "PC-IN-KE-18" }, choices: [], partial: false });
    expect(card(v, "local")).toMatchObject({ name: "Bhavna Agarwal" });
    expect(await get("?pin=307026&pc=PC-IN-CH-1")).toMatchObject({ place: null, cards: [] }); // not a constituency of this PIN code
  });

  it("gives neither for an unknown PIN, constituency or name", async () => {
    for (const q of ["?pin=999999", "?pc=PC-IN-ZZ-1", "?q=zzz", "?state=IN-ZZ"]) expect(await get(q), q).toMatchObject({ choices: [], cards: [], place: null });
  });

  it("finds by State, by constituency (hyphen or dash) and by member", async () => {
    expect((await get("?state=IN-KE")).choices.map((c) => c.name)).toEqual(["Kollam", "Thiruvananthapuram"]);
    expect((await get("?state=IN-CH")).place?.name).toBe("Chandigarh"); // its only constituency
    expect((await get("?q=jhalawar-baran")).place?.code).toBe("PC-IN-RA-9");
    expect((await get("?q=tharoor")).place?.code).toBe("PC-IN-KE-20");
  });

  it("has no MLA and no Chief Minister card in a Union Territory without an assembly", async () => {
    m.place.mockImplementation(async (code: string) => (code.startsWith("PC") ? pc : state({ leadership: [{ id: "a", title: "Administrator of Chandigarh", role: "governor", holders: [], vacancy: null }] })));
    const v = await get("?pc=PC-IN-CH-1");
    expect(v.cards.map((c) => [c.role, c.status, c.title])).toEqual([["mp", "held", "Member of the Lok Sabha"], ["governor", "unknown", "Administrator of Chandigarh"]]);
  });

  it("after launch the MLA card asks for the assembly constituency", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect(card(await get("?pc=PC-IN-KE-20"), "mla")).toMatchObject({ status: "choose", name: null });
  });

  it("does not name a hidden person or a hidden party", async () => {
    prisma.suppression.findMany.mockResolvedValue([{ entityType: "Person", entityId: "p-PC-IN-KE-18", field: "*" }, { entityType: "PoliticalParty", entityId: "inc", field: "*" }]);
    prisma.politicalParty.findMany.mockResolvedValue([{ name: "Indian National Congress" }]);
    expect((await get("?state=IN-KE")).choices.find((c) => c.name === "Kollam")?.mp).toBeNull();
    expect((await get("?q=premachandran")).place).toBeNull();
    expect(card(await get("?pc=PC-IN-KE-20"), "mp")).toMatchObject({ name: "Shashi Tharoor", party: null });
  });

  it.each(["?pin=12", "?pin=012345", "?pc=x y", "?state=<", `?q=${"x".repeat(101)}`, "?pin=695001&q=a", "?pc=PC-IN-KE-20&q=a", "?pin=695001&pc=PC-IN-KE-20&q=a", "?zip=1"])("400 on %s", async (q) => expect((await app.inject(`/api/views/area${q}`)).statusCode).toBe(400));
});
