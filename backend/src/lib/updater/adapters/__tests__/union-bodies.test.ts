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

import { BODIES, parseHolder, unionBodies } from "../union-bodies";
import { runAdapter } from "../../run";
import { approve } from "../../review";

const TODAY = new Date("2026-12-20T06:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const page = (key: string) => readFileSync(join(__dirname, `../__fixtures__/union-bodies/${key}-2026-12-20.html`), "utf8");
const body = (key: string) => BODIES.find((b) => b.key === key)!;
const PAGES: Record<string, string> = {};
const serve = () => get.mockImplementation(async (url: string) => ({ body: PAGES[BODIES.find((b) => b.url === url)!.key], contentType: "text/html" }));

function seed(extra: Record<string, unknown[]> = {}) {
  fake.current = fakePrisma({
    institution: [{ id: "inst", slug: "bodies" }],
    position: BODIES.map((b) => ({ id: `pos-${b.key}`, catalogueKey: b.catalogueKey, multiHolder: false, institutionId: "inst" })),
    ...extra,
  } as never);
}
const rows = (t: string) => fake.current.rows(t);
const open = (key: string) => rows("tenure").filter((t) => t.positionId === `pos-${key}` && t.endDate === null);
const approvePeople = async () => { for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1"); };

beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ now: TODAY, toFake: ["Date"] });
  for (const b of BODIES) PAGES[b.key] = page(b.key);
  serve(); seed();
});
afterEach(() => { vi.useRealTimers(); });

describe("parseHolder (pages saved 2026-12-20)", () => {
  it("reads the holder and, where the page has one, the start date", () => {
    expect(parseHolder(body("cag"), page("cag"))).toEqual({ body: "cag", name: "K Sanjay Murthy", startDate: "2024-11-21" });
    expect(parseHolder(body("cabinet-secretary"), page("cabinet-secretary"))).toEqual({ body: "cabinet-secretary", name: "T. V. Somanathan", startDate: "2024-08-30" });
    expect(parseHolder(body("cic"), page("cic"))).toEqual({ body: "cic", name: "Raj Kumar Goyal" });
  });

  it("a changed page throws instead of emptying the Office", () => {
    expect(() => parseHolder(body("cag"), "<html><body>moved</body></html>")).toThrow(/0 blocks titled/);
    expect(() => parseHolder(body("cabinet-secretary"), page("cabinet-secretary").replace("CABINET SECRETARY", "SECRETARY"))).toThrow(/0 blocks titled/);
    expect(() => parseHolder(body("cag"), page("cag").replace("Shri K Sanjay Murthy", "Shri"))).toThrow(/no name/);
    expect(() => parseHolder(body("cag"), page("cag").replace("21st November", "31st November"))).toThrow(/not a date/);
    // Information Commissioners share the list: only the Chief is read.
    const two = page("cic").replace("</li></ul>", "</li><li><div class=\"views-field-title\">Shri X Y</div><div class=\"views-field-field-profile-designation\">Information Commissioner</div></li></ul>");
    expect(parseHolder(body("cic"), two).name).toBe("Raj Kumar Goyal");
  });
});

describe("union-bodies runs", () => {
  it("AC 2: the first load gives CAG and Cabinet Secretary sourced holders from the page's date, after review of the new people", async () => {
    const first = await runAdapter(unionBodies, { now: TODAY });
    expect(first.status).toBe("applied");
    expect(rows("tenure")).toHaveLength(0); // new people wait (reviewNewIds), their Tenures with them
    await approvePeople();
    await runAdapter(unionBodies, { now: TODAY });
    const holder = (key: string) => { const [t] = open(key); return t && { name: rows("person").find((p) => p.id === t.personId)!.name, start: t.startDate, approx: t.startDateApproximate }; };
    expect(holder("cag")).toEqual({ name: "K Sanjay Murthy", start: d("2024-11-21"), approx: false });
    expect(holder("cabinet-secretary")).toEqual({ name: "T. V. Somanathan", start: d("2024-08-30"), approx: false });
    expect(holder("cic")).toEqual({ name: "Raj Kumar Goyal", start: d("2026-12-20"), approx: true }); // no date on the page
    expect(open("cag")[0].sourceId).toBeTruthy();

    const again = await runAdapter(unionBodies, { now: TODAY }); // same pages, same people: nothing to do
    expect(rows("changeProposal").filter((p) => p.runId === again.runId)).toHaveLength(0);
  });

  it("a new holder closes the old Tenure on the new start date, once the new person is known", async () => {
    seed({
      person: [{ id: "p-old", name: "Girish Chandra Murmu", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null }],
      tenure: [{ id: "t-old", personId: "p-old", positionId: "pos-cag", startDate: d("2020-08-08"), endDate: null, startDateApproximate: false, mechanism: "appointed" }],
    });
    await runAdapter(unionBodies, { now: TODAY });
    expect(open("cag").map((t) => t.id)).toEqual(["t-old"]); // an unknown name never closes the holder
    await approvePeople();
    await runAdapter(unionBodies, { now: TODAY });
    expect(rows("tenure").find((t) => t.id === "t-old")!.endDate).toEqual(d("2024-11-21"));
    expect(open("cag").map((t) => rows("person").find((p) => p.id === t.personId)!.name)).toEqual(["K Sanjay Murthy"]);
  });

  it("the stored holder under the page's name is kept and only gets the id", async () => {
    seed({
      person: [{ id: "p-tv", name: "T. V. Somanathan", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null }],
      tenure: [{ id: "t-tv", personId: "p-tv", positionId: "pos-cabinet-secretary", startDate: d("2024-08-30"), endDate: null, startDateApproximate: false, mechanism: "appointed" }],
    });
    const run = await runAdapter(unionBodies, { now: TODAY });
    const mine = rows("changeProposal").filter((p) => p.runId === run.runId && JSON.stringify(p.after).includes("Somanathan") || (p.runId === run.runId && p.entityId === "p-tv"));
    expect(mine.map((p) => `${p.entityType}:${p.op}`)).toEqual(["person:update"]);
    expect(open("cabinet-secretary").map((t) => t.id)).toEqual(["t-tv"]);
  });
});
