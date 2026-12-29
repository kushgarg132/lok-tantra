import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ElectionsView, LsSeatPage } from "@/types/views/elections";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: vi.fn() }, position: { findMany: vi.fn() }, election: { findMany: vi.fn() }, person: { findMany: vi.fn() }, politicalParty: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));
import { testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const member = (id: string, partyName: string | null) => ({ id, partyName, lastCheckedAt: new Date("2026-12-28T03:30:00Z"), person: { id: `p-${id}` } });
const seat = (id: string, ...tenures: ReturnType<typeof member>[]) => ({ id, tenures });
const won = (id: string, jurisdictionId: string, partyName: string | null) => ({ id, jurisdictionId, partyName, sourceUrl: "https://www.eci.gov.in/x.xlsx", person: { id: `p-${id}`, name: "SECRET MLA" } });
const election = (id: string, code: string, name: string, year: number, totalSeats: number, candidates: ReturnType<typeof won>[]) =>
  ({ id, year, totalSeats, jurisdiction: { id: `j-${code}`, code, name }, candidates });
const hide = (...rows: [string, string, string?][]) => prisma.suppression.findMany.mockResolvedValue(rows.map(([entityType, entityId, field = "*"]) => ({ entityType, entityId, field })));

beforeEach(() => {
  vi.resetAllMocks();
  hide();
  prisma.person.findMany.mockResolvedValue([]);
  prisma.politicalParty.findMany.mockResolvedValue([]);
  prisma.position.findMany.mockResolvedValue([seat("s1", member("a", "Bharatiya Janata Party")), seat("s2", member("b", "Bharatiya Janata Party")), seat("s3", member("c", "UNITED PEOPLES PARTY (LIBERAL)")), seat("s4")]);
  prisma.election.findMany.mockResolvedValue([
    election("e2", "IN-GA", "Goa", 2022, 3, [won("1", "ac1", "Indian National Congress"), won("2", "ac2", "Bharatiya Janata Party"), won("3", "ac3", "Bharatiya Janata Party")]),
    election("e1", "IN-GA", "Goa", 2017, 3, [won("9", "ac1", "Old Party")]),
  ]);
});
const view = async () => (await app.inject("/api/views/elections/overview")).json<ElectionsView>();
const seats = (q: string) => app.inject(`/api/views/elections/seats${q}`);

describe("GET /api/views/elections/overview", () => {
  it("counts the Rajya Sabha by party, with vacant seats as vacant", async () => {
    const { rs } = await view();
    expect(rs).toEqual({ parties: [{ name: "Bharatiya Janata Party", seats: 2 }, { name: "United Peoples Party (Liberal)", seats: 1 }], total: 4, vacant: 1, asOf: "2026-12-28" });
  });

  it("does not count a hidden term or person, and does not call the seat vacant", async () => {
    hide(["Tenure", "a"], ["Person", "p-b"]);
    const { rs } = await view();
    expect(rs.parties).toEqual([{ name: "United Peoples Party (Liberal)", seats: 1 }]);
    expect(rs.vacant).toBe(1);
  });

  it("counts a seat once when two members are on record for it", async () => {
    prisma.position.findMany.mockResolvedValue([seat("s1", member("a", "A"), member("b", "B"))]);
    const { rs } = await view();
    expect(rs.parties).toEqual([{ name: "A", seats: 1 }]);
  });

  it("shows the latest general election of each assembly, without a name", async () => {
    const res = await app.inject("/api/views/elections/overview");
    expect(res.json<ElectionsView>().assemblies).toEqual([
      { code: "IN-GA", state: "Goa", year: 2022, total: 3, parties: [{ name: "Bharatiya Janata Party", seats: 2 }, { name: "Indian National Congress", seats: 1 }], source: "https://www.eci.gov.in/x.xlsx" },
    ]);
    expect(res.body).not.toContain("SECRET");
  });

  it("leaves out a hidden result, a hidden State and the name of a hidden party", async () => {
    hide(["CandidateRecord", "1"], ["PoliticalParty", "bjp"]);
    prisma.politicalParty.findMany.mockResolvedValue([{ name: "Bharatiya Janata Party" }]);
    const v = await view();
    expect(v.assemblies[0].parties).toEqual([]);
    expect(v.rs.parties).toEqual([{ name: "United Peoples Party (Liberal)", seats: 1 }]);
    expect(v.ls.parties.some((p) => p.name === "Bharatiya Janata Party")).toBe(false);
    hide(["Jurisdiction", "j-IN-GA"]);
    expect((await view()).assemblies).toEqual([]);
  });

  it("never gives a House more members than seats", async () => {
    const { ls, rs, assemblies } = await view();
    const sum = (rows: { seats: number }[]) => rows.reduce((n, r) => n + r.seats, 0);
    expect(sum(ls.parties)).toBe(543);
    expect(sum(rs.parties) + rs.vacant).toBeLessThanOrEqual(rs.total);
    for (const a of assemblies) expect(sum(a.parties)).toBeLessThanOrEqual(a.total);
    expect(ls).not.toHaveProperty("seats");
  });
});

describe("GET /api/views/elections/seats", () => {
  it("finds a seat by name or winner, always with its State", async () => {
    const page = (await seats("?q=aurangabad")).json<LsSeatPage>();
    expect(page.items.map((s) => s.state).sort()).toEqual(["Bihar", "Maharashtra"]);
    expect((await seats("?q=kumaraswamy")).json<LsSeatPage>().items).toEqual([expect.objectContaining({ name: "Mandya", state: "Karnataka", votes: 851881 })]);
  });

  it("filters by State and pages", async () => {
    const page = (await seats("?state=Goa&limit=1&offset=1")).json<LsSeatPage>();
    expect([page.total, page.items.length, page.items[0].name]).toEqual([2, 1, "South Goa"]);
    expect((await seats("")).json<LsSeatPage>()).toMatchObject({ total: 543, items: { length: 50 } });
  });

  it.each(["?limit=101", "?limit=0", "?offset=-1", `?q=${"x".repeat(101)}`, "?party=BJP"])("400 on %s", async (q) => expect((await seats(q)).statusCode).toBe(400));

  it("does not name a hidden person, as winner or as runner-up", async () => {
    hide(["Person", "p1"]);
    prisma.person.findMany.mockResolvedValue([{ name: "H. D. Kumaraswamy" }]);
    const res = await seats("?state=Karnataka&limit=100");
    expect(res.body.toLowerCase()).not.toContain("kumaraswamy\"");
    expect(res.json<LsSeatPage>().items.find((s) => s.name === "Mandya")).toMatchObject({ winner: null, votes: 851881 });
    expect((await seats("?q=kumaraswamy")).json<LsSeatPage>().total).toBe(0);
  });

  it("hides the winner by the seat won in 2024, however the report spells the name", async () => {
    hide(["Person", "p1"]);
    const won = (state: string, no: number) => ({ position: { jurisdiction: { code: `PC-IN-XX-${no}`, parent: { name: state } } } });
    prisma.person.findMany.mockResolvedValue([{ name: "Rajesh Ranjan", tenures: [won("Bihar", 12)] }]);
    const { items } = (await seats("?state=Bihar&limit=100")).json<LsSeatPage>();
    expect(items.filter((s) => s.winner === null).map((s) => s.name)).toEqual(["Purnia"]);
    expect((await seats("?state=Bihar&q=pappu")).json<LsSeatPage>().total).toBe(0);
    expect(prisma.person.findMany.mock.calls[0][0].select.tenures.where).toMatchObject({ startDate: { lt: new Date("2024-08-01") } }); // not a bye-election's winner
  });

  it("does not name a hidden party", async () => {
    hide(["PoliticalParty", "jds"]);
    prisma.politicalParty.findMany.mockResolvedValue([{ name: "Janata Dal (Secular)" }]);
    expect((await seats("?q=mandya")).json<LsSeatPage>().items[0]).toMatchObject({ winner: "H.D. Kumaraswamy", party: null });
  });
});
