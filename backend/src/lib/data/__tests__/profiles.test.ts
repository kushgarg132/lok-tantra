import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  position: { findFirst: vi.fn() }, institution: { findUnique: vi.fn() }, person: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { getOfficeProfile, getPersonProfile } from "../profiles";
import type { OfficeProfile } from "@/types/power-explorer";

const d = (s: string) => new Date(s);
const ASSETS = { total: 12345678, affidavitYear: 2014, sourceUrl: "https://example.org/a", fetchedAt: "2026-12-01" };
const CASES = { count: 0, cases: [], affidavitYear: 2014, sourceUrl: "https://example.org/a", fetchedAt: "2026-12-01" };
const affidavit = { id: "a1", totalAssets: BigInt(12345678), caseCount: 0, filingUrl: "https://example.org/a", lastCheckedAt: d("2026-12-01"), updatedAt: d("2026-12-02"), cases: [], source: { publisher: "Election Commission of India" } };
const heads = { text: "Heads the Council", articles: ["74"], basis: "constitution", source: null };
const review = { text: "Judicial review", articles: ["13", "32"], basis: "constitution", source: null };
const inst = { name: "Union Executive", establishedOn: d("1950-01-26"), abolishedOn: null };
const holderTenure = (personId: string, name: string, start: string, end: string | null) => ({
  startDate: d(start), endDate: end ? d(end) : null, startDateApproximate: false,
  person: { id: personId, name, photoUrl: null, party: { abbreviation: "X" } },
});
const position = (tenures: ReturnType<typeof holderTenure>[]) => ({
  id: "pos-pm", title: "Prime Minister", constitutionalBasis: "Art. 75(1)", powerStatements: [heads],
  appointedBy: "President", removableBy: null, institution: inst, tenures,
});

beforeEach(() => { vi.clearAllMocks(); });

describe("getOfficeProfile", () => {
  it("maps a Position with its holder on the date", async () => {
    prisma.position.findFirst.mockResolvedValue(position([holderTenure("p1", "A", "2014-05-26", null)]));
    expect(await getOfficeProfile("pos-pm", "2020-01-01")).toEqual({
      id: "pos-pm", kind: "office", title: "Prime Minister", institutionName: "Union Executive",
      constitutionalBasisText: "Art. 75(1)", constitutionalArticles: ["75"], powers: [heads],
      appointedBy: "President", removableBy: null,
      holder: { personId: "p1", name: "A", photoUrl: null, partyAbbreviation: "X", tenureStartDate: "2014-05-26", startDateApproximate: false },
      source: "Constitution of India; LokTantra records",
    });
    expect(prisma.institution.findUnique).not.toHaveBeenCalled();
  });

  it("gives the absence reason for a Position whose Institution is outside its window on the date", async () => {
    prisma.position.findFirst.mockResolvedValue(position([]));
    expect(await getOfficeProfile("pos-pm", "1949-01-01")).toBe("not-established");
  });

  it("picks the holder on a boundary date per tenure-rules (both ends inclusive, latest start wins)", async () => {
    prisma.position.findFirst.mockResolvedValue(position([
      holderTenure("p0", "Old", "2004-05-22", "2014-05-26"),
      holderTenure("p1", "New", "2014-05-26", null),
    ]));
    const holder = async (date: string) => ((await getOfficeProfile("pos-pm", date)) as OfficeProfile).holder;
    expect((await holder("2014-05-26"))?.personId).toBe("p1");
    expect((await holder("2014-05-25"))?.personId).toBe("p0");
    expect(await holder("2004-05-21")).toBeNull();
  });

  it("loads only tenures overlapping the date (both ends inclusive)", async () => {
    prisma.position.findFirst.mockResolvedValue(position([]));
    await getOfficeProfile("pos-pm", "2020-01-01");
    const at = d("2020-01-01");
    expect(prisma.position.findFirst.mock.calls[0][0].select.tenures.where).toEqual({
      startDate: { lte: at }, OR: [{ endDate: null }, { endDate: { gte: at } }],
    });
  });

  it("falls back to an Institution with holder null", async () => {
    prisma.position.findFirst.mockResolvedValue(null);
    prisma.institution.findUnique.mockResolvedValue({
      id: "inst-sc", name: "Supreme Court", constitutionalBasis: "Articles 124 to 147", powerStatements: [review],
      appointedBy: null, removableBy: null, establishedOn: null, abolishedOn: null,
    });
    const p = await getOfficeProfile("inst-sc", "2020-01-01");
    expect(p).toMatchObject({ id: "inst-sc", kind: "institution", title: "Supreme Court", institutionName: null, holder: null, powers: [review] });
    expect((p as OfficeProfile).constitutionalArticles[0]).toBe("124");
  });

  it("gives the absence reason for an Institution outside its existence window on the date", async () => {
    prisma.position.findFirst.mockResolvedValue(null);
    const inst = { id: "inst-p", name: "Planning Commission", constitutionalBasis: null, powerStatements: [], appointedBy: null, removableBy: null,
      establishedOn: new Date("1950-03-15"), abolishedOn: new Date("2015-01-01") };
    prisma.institution.findUnique.mockResolvedValue(inst);
    expect(await getOfficeProfile("inst-p", "1949-01-01")).toBe("not-established");
    expect(await getOfficeProfile("inst-p", "2016-01-01")).toBe("discontinued");
    expect(await getOfficeProfile("inst-p", "2015-01-01")).toMatchObject({ id: "inst-p" }); // abolition day still shown
    // No constitutional article: the provenance doesn't claim the Constitution.
    expect(await getOfficeProfile("inst-p", "2015-01-01")).toMatchObject({ source: "LokTantra records" });
    // Basis "Preamble" names no Article, but a power that cites one credits the Constitution.
    prisma.institution.findUnique.mockResolvedValue({ ...inst, constitutionalBasis: "Preamble", powerStatements: [heads] });
    expect(await getOfficeProfile("inst-p", "2015-01-01")).toMatchObject({ source: "Constitution of India; LokTantra records" });
  });

  it("returns null when neither exists", async () => {
    prisma.position.findFirst.mockResolvedValue(null);
    prisma.institution.findUnique.mockResolvedValue(null);
    expect(await getOfficeProfile("nope", "2020-01-01")).toBeNull();
  });
});

describe("getPersonProfile", () => {
  const personRow = (over: Record<string, unknown> = {}) => ({
    id: "p1", name: "A", photoUrl: "https://x/a.jpg", party: { abbreviation: "X" },
    tenures: [
      { positionId: "pos-mp", startDate: d("2009-05-16"), endDate: d("2014-05-25"), startDateApproximate: true, mechanism: "elected",
        position: { title: "MP", institution: { name: "Lok Sabha" } } },
      { positionId: "pos-pm", startDate: d("2014-05-26"), endDate: null, startDateApproximate: false, mechanism: "appointed",
        position: { title: "Prime Minister", institution: { name: "Union Executive" } } },
    ],
    candidacies: [{ id: "c0", result: null, updatedAt: new Date(), jurisdictionId: "j0", jurisdiction: { id: "j0", name: "Undeclared" }, affidavit: null, election: { year: 2024 } },
                { id: "c1", result: "won", jurisdictionId: "j1", affidavit: { ...affidavit }, updatedAt: new Date("2026-11-02T10:00:00Z"), jurisdiction: { id: "j1", name: "Varanasi" }, election: { year: 2014 } },
                { id: "c2", result: "lost", jurisdictionId: "j2", affidavit: { ...affidavit, id: "a2", totalAssets: BigInt(1), caseCount: 3 }, updatedAt: new Date("2026-11-05T10:00:00Z"), jurisdiction: { id: "j2", name: "Vadodara" }, election: { year: 2009 } }],
    ...over,
  });

  it("maps tenures earliest first, elections, accountability and current office", async () => {
    prisma.person.findUnique.mockResolvedValue(personRow());
    prisma.position.findFirst.mockResolvedValue(position([holderTenure("p1", "A", "2014-05-26", null)]));
    const p = await getPersonProfile("p1", "2020-01-01", true);
    const select = prisma.person.findUnique.mock.calls[0][0].select;
    expect(select.tenures.orderBy).toEqual({ startDate: "asc" });
    expect(select.candidacies).toMatchObject({ where: { status: "contested" }, orderBy: { election: { year: "desc" } } });
    expect(select.updatedAt).toBeUndefined();
    expect(p?.tenures).toEqual([
      { positionId: "pos-mp", positionTitle: "MP", institutionName: "Lok Sabha", startDate: "2009-05-16", endDate: "2014-05-25", startDateApproximate: true, mechanism: "elected" },
      { positionId: "pos-pm", positionTitle: "Prime Minister", institutionName: "Union Executive", startDate: "2014-05-26", endDate: null, startDateApproximate: false, mechanism: "appointed" },
    ]);
    expect(p?.accountability).toEqual({
      assets: ASSETS, criminalCases: CASES, source: "Election Commission of India",
      electionsSource: "Election Commission of India", electionsUpdatedAt: "2026-11-05",
      elections: [{ constituency: "Varanasi", year: 2014, result: "won" }, { constituency: "Vadodara", year: 2009, result: "lost" }],
    });
    expect(p?.currentOffices.map((o) => o.id)).toEqual(["pos-pm"]);
    expect(prisma.position.findFirst.mock.calls[0][0].where).toEqual({ id: "pos-pm", seatNo: null, layer: { not: "DISTRICT" } });
    expect(p).toMatchObject({ id: "p1", name: "A", photoUrl: "https://x/a.jpg", partyAbbreviation: "X" });
  });

  it("missing accountability gives nulls and [] elections; no active tenure gives currentOffices []", async () => {
    prisma.person.findUnique.mockResolvedValue(personRow({ party: null, candidacies: [] }));
    const p = await getPersonProfile("p1", "2000-01-01");
    expect(p?.partyAbbreviation).toBeNull();
    expect(p?.accountability).toMatchObject({ assets: null, criminalCases: null, elections: [], electionsUpdatedAt: null });
    expect(p?.currentOffices).toEqual([]);
    expect(prisma.position.findFirst).not.toHaveBeenCalled();
  });

  it("lists every Office held on the date, earliest start first (PM and renewed MP)", async () => {
    prisma.person.findUnique.mockResolvedValue(personRow({ tenures: [
      { positionId: "pos-pm", startDate: d("2014-05-26"), endDate: null, startDateApproximate: false, mechanism: "appointed",
        position: { title: "Prime Minister", institution: { name: "Union Executive" } } },
      { positionId: "pos-mp", startDate: d("2019-05-23"), endDate: null, startDateApproximate: false, mechanism: "elected",
        position: { title: "MP", institution: { name: "Lok Sabha" } } },
    ] }));
    prisma.position.findFirst.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "pos-pm"
        ? position([holderTenure("p1", "A", "2014-05-26", null)])
        : { ...position([holderTenure("p1", "A", "2019-05-23", null)]), id: "pos-mp", title: "MP" });
    const p = await getPersonProfile("p1", "2020-01-01");
    expect(p?.currentOffices.map((o) => o.id)).toEqual(["pos-pm", "pos-mp"]);
  });

  it("drops an Office whose holder on the date is someone else", async () => {
    prisma.person.findUnique.mockResolvedValue(personRow());
    prisma.position.findFirst.mockResolvedValue(position([holderTenure("p9", "Other", "2019-01-01", null)]));
    expect((await getPersonProfile("p1", "2020-01-01"))?.currentOffices).toEqual([]);
  });

  it("returns null for an unknown person", async () => {
    prisma.person.findUnique.mockResolvedValue(null);
    expect(await getPersonProfile("nope", "2020-01-01")).toBeNull();
  });
});
