import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: get }));

import { councilAdapter, parseCouncilJson, parseNeva, type CouncilConfig } from "../council-members";
import { runAdapter } from "../../run";
import { approve } from "../../review";

// A made-up Council of five seats; one is empty on the page.
const C: CouncilConfig = { state: "IN-BR", stateName: "Bihar", seats: 5, host: "blc.neva.gov.in", culture: "hi-IN", url: "https://blc.neva.gov.in/ContactDirectory/MenuContactDirec" };
const adapter = councilAdapter(C);
const page = readFileSync(join(__dirname, "../__fixtures__/neva/council.html"), "utf8");
const rows = (t: string) => fake.current.rows(t);
const open = () => rows("tenure").filter((t) => t.endDate === null);
const approvePeople = async () => { for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1"); };
let html = page;

beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ now: new Date("2026-12-27T06:00:00Z"), toFake: ["Date"] });
  html = page;
  get.mockImplementation(async (url: string) => ({ body: url.includes("FetchMembersList") ? html : "", contentType: "text/html" }));
  fake.current = fakePrisma({
    institution: [{ id: "council", slug: "state-legislative-council" }],
    jurisdiction: [{ id: "br", code: "IN-BR" }],
    position: Array.from({ length: 5 }, (_, i) => ({ id: `seat-${i + 1}`, institutionId: "council", jurisdictionId: "br", seatNo: i + 1, multiHolder: false, slug: "state-legislative-council", code: "IN-BR" /* the fake reads relation filters off the row */ })),
  } as never);
});
afterEach(() => { vi.useRealTimers(); });

describe("parseNeva", () => {
  it("reads name, party and electorate, and none of the contact data next to them", () => {
    const c = parseNeva(C, page);
    expect(c.rows).toEqual([
      { id: "11", name: "Asha Exampleji", seat: "Testpur Graduates", party: "Janata Dal (United)" },
      { id: "12", name: "Bimal Sampleton", seat: "Nominated", party: "Independent", nominated: true },
      { id: "13", name: "Chetan Placeholder", seat: "Munger Local Bodies", party: "Example Party" },
      { id: "14", name: "Chetan Placeholder", seat: "Saharsa Local Bodies", party: "Example Party" },
    ]);
    expect(JSON.stringify(c)).not.toMatch(/98765|Sample Road|1960|\[at\]/);
  });

  it("refuses a page that no longer reads: too few or too many members, a name not in English", () => {
    expect(() => parseNeva(C, "<div id='tblDataList'></div>")).toThrow(/0 members, expected 4-5/);
    expect(() => parseNeva({ ...C, seats: 3 }, page)).toThrow(/4 members, expected 3-3/);
    expect(() => parseNeva(C, page.replace(/Asha Exampleji/g, "आशा"))).toThrow(/without a name in English/);
  });
});

describe("a run", () => {
  it("asks for the list in English within one session", async () => {
    await adapter.fetch();
    expect(get.mock.calls.map((c) => c[0])).toEqual(["https://blc.neva.gov.in/", "https://blc.neva.gov.in/Home/ChangeInEngCulture?langCulCode=hi-IN",
      "https://blc.neva.gov.in/ContactDirectory/FetchMembersList?MLT=16&MSLT=1&Assemblyid="]);
    expect(new Set(get.mock.calls.map((c) => c[3])).size).toBe(1);
  });

  it("holds new people for review, then gives each member one seat with party and Source; a second run changes nothing", async () => {
    await runAdapter(adapter);
    expect(open()).toHaveLength(0);
    await approvePeople();
    await runAdapter(adapter);
    expect(open().map((t) => [t.positionId, t.partyName, t.mechanism, t.startDateApproximate]).sort()).toEqual([
      ["seat-1", "Janata Dal (United)", "elected", true], ["seat-2", "Independent", "nominated", true], ["seat-3", "Example Party", "elected", true], ["seat-4", "Example Party", "elected", true]]);
    expect(new Set(open().map((t) => t.personId)).size).toBe(4); // the two namesakes are two people
    expect(open().every((t) => t.sourceId && t.sourceUrl === C.url)).toBe(true);
    const before = JSON.stringify(rows("tenure").map((t) => [t.id, t.positionId, t.endDate]));
    await runAdapter(adapter);
    expect(JSON.stringify(rows("tenure").map((t) => [t.id, t.positionId, t.endDate]))).toBe(before);
  });

  it("closes a member no longer listed only once every listed member is a known person", async () => {
    await runAdapter(adapter); await approvePeople(); await runAdapter(adapter);
    html = page.replace("/Member/Details/12?", "/Member/Details/20?").replace(/Bimal Sampleton/g, "Deepa Newcomer");
    vi.setSystemTime(new Date("2027-01-10T06:00:00Z"));
    await runAdapter(adapter);
    expect(open()).toHaveLength(4); // the new name waits
    await approvePeople(); await runAdapter(adapter);
    const gone = rows("tenure").find((t) => t.positionId === "seat-2")!;
    expect((gone.endDate as Date).toISOString().slice(0, 10)).toBe("2027-01-10");
    expect(open().map((t) => t.positionId).sort()).toEqual(["seat-1", "seat-3", "seat-4", "seat-5"]);
  });
});

describe("manual import", () => {
  const file = (members: unknown[], state = "IN-BR") => JSON.stringify({ state, members });
  const four = [{ name: "Shri Ek Example", party: "Example Party", since: "2024-06-01" }, { name: "Do Example", nominated: true }, { name: "Teen Example" }, { name: "Char Example" }];

  it("reads the typed list and refuses another State, unknown keys, twins and contact data", () => {
    expect(parseCouncilJson(C, file(four)).rows[0]).toEqual({ name: "Ek Example", party: "Example Party", since: "2024-06-01" });
    expect(() => parseCouncilJson(C, file(four, "IN-UP"))).toThrow(/a list of IN-UP/);
    expect(() => parseCouncilJson(C, file([{ ...four[0], phone: "1" }]))).toThrow(/Unrecognized key/);
    expect(() => parseCouncilJson(C, file([...four, four[0]]))).toThrow(/share the key/);
    expect(() => parseCouncilJson(C, file([...four, { name: "Paanch 98765" }]))).toThrow(/contact data/);
  });

  it("takes the members' NeVA numbers, so namesakes stay two and a later scrape finds the same people", () => {
    expect(parseCouncilJson(C, file(parseNeva(C, page).rows)).rows).toEqual(parseNeva(C, page).rows);
  });

  it("uses the typed date and cites the imported document", async () => {
    const body = await adapter.importBody!(file(four));
    const ps = await adapter.parse({ key: "i", url: "https://example.org/list", body, contentType: "application/json" });
    expect(ps.filter((p) => p.entityType === "tenure").map((p) => [p.after.startDate, p.after.startDateApproximate, p.sourceUrl])[0]).toEqual(["2024-06-01", false, "https://example.org/list"]);
  });
});
