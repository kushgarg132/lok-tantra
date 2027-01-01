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

import { COURT_CONFIGS, configSchema, judges, judgeName, parseBenchJson, parseDay, proseDates, readBench, type CourtConfig } from "../judges";
import { runAdapter } from "../../run";
import { approve } from "../../review";

// Story 9.9: High Court pilots, pages saved 2026-12-20 (trimmed to names and date phrases).
const TODAY = new Date("2026-12-20T06:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const FX = join(__dirname, "../__fixtures__/judges");
const fx = (f: string) => readFileSync(join(FX, f), "utf8");
const cfg = (court: string) => configSchema.parse(COURT_CONFIGS.find((c) => c.court === court));
const adapter = (court: string) => judges.find((a) => a.id === `judges-${court}`)!;
/** The saved pages by URL: list pages, then profiles named after their slug or id. */
function serve(court: string) {
  get.mockImplementation(async (url: string) => {
    const c = cfg(court);
    if (url === c.url) return { body: fx(`hc-${court}-2026-12-20.html`), contentType: "text/html" };
    if (c.pages?.includes(url)) return { body: "<html><body></body></html>", contentType: "text/html" };
    const key = url.includes("showJudgeProfile") ? url.split("=").pop() : url.split("/").pop();
    return { body: fx(`hc-${court}-profile-${key}.html`), contentType: "text/html" };
  });
}
const bench = async (court: string, c: CourtConfig = cfg(court)) => {
  serve(court);
  const pages = [(await get(c.url)).body];
  return readBench(c, pages, async (href) => (await get(new URL(href, c.url).toString())).body);
};

function seed(court: string, extra: Record<string, unknown[]> = {}) {
  fake.current = fakePrisma({
    institution: [{ id: "inst", slug: "high-courts" }],
    position: [
      { id: "pos-cj", catalogueKey: `hc.${court}.chief-justice`, multiHolder: false, institutionId: "inst" },
      { id: "pos-j", catalogueKey: `hc.${court}.judges`, multiHolder: true, institutionId: "inst" },
    ],
    ...extra,
  } as never);
}
const rows = (t: string) => fake.current.rows(t);
const open = (pos: string) => rows("tenure").filter((t) => t.positionId === pos && t.endDate === null);
const nameOf = (personId: unknown) => rows("person").find((p) => p.id === personId)!.name;
const approvePeople = async () => { for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1"); };
const person = (id: string, name: string, dob: string | null = null) => ({ id, name, dateOfBirth: dob ? d(dob) : null, photoUrl: null, stateCode: null, constituency: null });

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ now: TODAY, toFake: ["Date"] }); seed("meghalaya"); });
afterEach(() => { vi.useRealTimers(); });

describe("dates and names", () => {
  it("reads every date form the court pages use", () => {
    expect(["17/04/1965", "01.01.2026", "24-03-2022", "07th August 1969", "26th of August 2019", "April 30, 1967", "August 18th 1967", "15th May, 2017", "31/02/2020", "2017"].map(parseDay))
      .toEqual(["1965-04-17", "2026-01-01", "2022-03-24", "1969-08-07", "2019-08-26", "1967-04-30", "1967-08-18", "2017-05-15", null, null]);
  });
  it("strips the titles of the bench, keeps initials", () => {
    expect(judgeName("HONOURABLE THE ACTING CHIEF JUSTICE P. SAM KOSHY")).toBe("P. Sam Koshy");
    expect(judgeName("Hon\u2019ble Mrs Justice Revati Mohite Dere, Chief Justice")).toBe("Revati Mohite Dere");
    expect(judgeName("HONOURABLE SMT. JUSTICE JUVVADI SRIDEVI")).toBe("Juvvadi Sridevi");
    expect(judgeName("Justice Prathiba M. Singh")).toBe("Prathiba M. Singh");
  });
  it("the start is the earliest appointment at this court, not at another", () => {
    const c = cfg("delhi");
    expect(proseDates(c, "Born on December 19, 1967. Elevated as an Additional Judge of the Bombay High Court on January 06, 2014. Judge of Delhi High Court on July 21, 2025."))
      .toEqual({ dob: "1967-12-19", start: "2025-07-21" });
    expect(proseDates(c, "was born in 1965. designated Senior Advocate by the Delhi High Court on 14th February 2014")).toEqual({});
  });
});

describe("readBench (pilot pages saved 2026-12-20)", () => {
  it("Meghalaya: the Chief Justice and the judges with dates of birth and start dates from the table", async () => {
    const b = await bench("meghalaya");
    expect(b.rows).toEqual([
      { name: "Revati Mohite Dere", cj: true, dob: "1965-04-17", start: "2026-01-10" },
      { name: "Hamarsan Singh Thangkhiew", cj: false, dob: "1966-12-24", start: "2018-11-19" },
      { name: "Wanlura Diengdoh", cj: false, dob: "1965-11-04", start: "2019-11-15" },
      { name: "Biswadeep Bhattacharjee", cj: false, dob: "1968-03-26", start: "2023-08-01" },
    ]);
  });
  it("Delhi: an Acting Chief Justice is a judge; dates come from each profile", async () => {
    const b = await bench("delhi", { ...cfg("delhi"), expect: [1, 65] });
    expect(b.rows).toEqual([
      { name: "Nitin Wasudeo Sambre", cj: false, dob: "1967-12-19", start: "2025-07-21" },
      { name: "Navin Chawla", cj: false, dob: "1969-08-07", start: "2017-05-15" },
      { name: "Anup Jairam Bhambhani", cj: false, start: "2018-10-22" },
      { name: "Avneesh Jhingan", cj: false, dob: "1969-01-29", start: "2025-10-28" },
    ]);
  });
  it("Telangana: the Acting Chief Justice's block and the cards", async () => {
    const b = await bench("telangana", { ...cfg("telangana"), expect: [1, 45] });
    expect(b.rows.map((r) => [r.name, r.cj, r.dob ?? null, r.start ?? null])).toEqual([
      ["P. Sam Koshy", false, "1967-04-30", "2023-07-27"],
      ["Moushumi Bhattacharya", false, null, "2024-03-28"],
      ["K.Lakshman", false, "1966-06-08", "2019-08-26"],
      ["B.Vijaysen Reddy", false, "1970-08-22", "2020-05-02"],
      ["Natcharaju Shravan Kumar Venkat", false, "1967-08-18", "2022-03-24"],
    ]);
  });
  it("batch 2 (T4): each court's markup, Chief Justice and dates", async () => {
    const read = (court: string) => readBench({ ...cfg(court), expect: [1, 200] }, [fx(`hc-${court}-2026-12-20.html`)], async () => "");
    // AP: a heading names the Chief Justice; the start is the transfer here, not the first appointment elsewhere.
    expect((await read("andhra-pradesh")).rows).toEqual([
      { name: "Lisa Gill", cj: true, dob: "1966-11-17", start: "2026-03-13", cjStart: "2026-04-25" },
      { name: "Ravi Nath Tilhari", cj: false, dob: "1969-02-09" },
      { name: "Battu Devanand", cj: false, dob: "1966-04-14", start: "2020-01-13" },
    ]);
    // J&K: dates in a modal on the same page; an Acting Chief Justice term in the past is not a Chief Justice.
    expect((await read("jammu-kashmir-ladakh")).rows).toEqual([
      { name: "Pushpendra Singh Bhati", cj: true, dob: "1970-09-21", cjStart: "2026-09-05" },
      { name: "Sanjeev Kumar", cj: false, dob: "1966-04-08" }, // his Acting Chief Justice date is not read
      { name: "Sindhu Sharma", cj: false, start: "2017-02-21" },
    ]);
    // Manipur: a commented-out older date is not read.
    expect((await read("manipur")).rows).toEqual([
      { name: "M. Sundar", cj: true, dob: "1966-07-19", cjStart: "2025-09-15" },
      { name: "A. Bimol Singh", cj: false, dob: "1966-02-01", start: "2020-03-18" },
      { name: "A. Guneshwar Sharma", cj: false, dob: "1967-03-01", start: "2023-02-06" },
    ]);
    expect((await read("rajasthan")).rows.map((r) => [r.name, r.cj])).toEqual([["Sanjay K. Agrawal", true], ["Vinit Kumar Mathur", false], ["Inderjeet Singh", false]]);
    expect((await read("uttarakhand")).rows.map((r) => [r.name, r.cj])).toEqual([["Manoj Kumar Tiwari", false], ["Ravindra Maithani", false], ["Rakesh Thapliyal", false]]);
    expect((await read("allahabad")).rows.map((r) => r.name)).toEqual(["Arindam Sinha", "Rajan Roy", "Yashwant Varma"]);
  });

  it("a Chief Justice's own term starts on the page's Chief Justice date; their judge term on the judge date", async () => {
    seed("andhra-pradesh", { person: [person("p-g", "Lisa Gill")], externalId: [{ id: "x", entityType: "person", entityId: "p-g", system: "hc-andhra-pradesh", value: "lisagill" }] });
    const one = { court: "andhra-pradesh", rows: [{ name: "Lisa Gill", cj: true, start: "2026-03-13", cjStart: "2026-04-25" }] };
    await runAdapter({ ...adapter("andhra-pradesh"), fetch: async () => [{ key: "bench", url: "u", contentType: "application/json", body: JSON.stringify(one) }] }, { now: TODAY });
    const creates = rows("changeProposal").filter((p) => p.entityType === "tenure").map((p) => [(p.after as { positionId: string }).positionId, (p.after as { startDate: string }).startDate]);
    expect(creates).toEqual([["pos-j", "2026-03-13"], ["pos-cj", "2026-04-25"]]);
  });

  it("a page that no longer reads fails: the count, two Chief Justices, a shared name", async () => {
    await expect(bench("meghalaya", { ...cfg("meghalaya"), expect: [10, 20] })).rejects.toThrow(/4 judges, expected 10-20/);
    serve("meghalaya");
    const two = fx("hc-meghalaya-2026-12-20.html").replace("Hamarsan Singh Thangkhiew", "Hamarsan Singh Thangkhiew, Chief Justice");
    await expect(readBench(cfg("meghalaya"), [two], async () => "")).rejects.toThrow(/more than one Chief Justice/);
    await expect(readBench(cfg("meghalaya"), ["<html><body>moved</body></html>"], async () => "")).rejects.toThrow(/0 judges/);
  });
});

describe("judges runs", () => {
  it("first load: new people wait, then every judge and the Chief Justice get sourced Tenures dated from the page, with the date of birth", async () => {
    serve("meghalaya");
    await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(rows("tenure")).toHaveLength(0);
    await approvePeople();
    await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(open("pos-j").map((t) => [nameOf(t.personId), t.startDate, t.startDateApproximate]).sort()).toEqual([
      ["Biswadeep Bhattacharjee", d("2023-08-01"), false], ["Hamarsan Singh Thangkhiew", d("2018-11-19"), false],
      ["Revati Mohite Dere", d("2026-01-10"), false], ["Wanlura Diengdoh", d("2019-11-15"), false]]);
    expect(open("pos-cj").map((t) => [nameOf(t.personId), t.startDate])).toEqual([["Revati Mohite Dere", d("2026-01-10")]]); // AC 2 Tier A
    expect(rows("person").find((p) => p.name === "Revati Mohite Dere")!.dateOfBirth).toEqual(d("1965-04-17"));
    expect(rows("person").find((p) => p.name === "Revati Mohite Dere")!.fieldProvenance).toMatchObject({ dateOfBirth: { sourceId: expect.any(String) } }); // D-3
    const again = await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(rows("changeProposal").filter((p) => p.runId === again.runId)).toHaveLength(0);
  });

  it("a judge no longer listed is closed; a new Chief Justice closes the old one on the page's date", async () => {
    seed("meghalaya", {
      person: [person("p-old", "S. Vaidyanathan"), person("p-gone", "W. Diengdoh Retired")],
      tenure: [
        { id: "t-cj", personId: "p-old", positionId: "pos-cj", startDate: d("2024-01-01"), endDate: null, startDateApproximate: false, mechanism: "appointed" },
        { id: "t-gone", personId: "p-gone", positionId: "pos-j", startDate: d("2015-01-01"), endDate: null, startDateApproximate: false, mechanism: "appointed" },
      ],
    });
    serve("meghalaya");
    await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(rows("tenure").filter((t) => t.endDate)).toHaveLength(0); // unresolved names: nobody is closed yet
    await approvePeople();
    await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(rows("tenure").find((t) => t.id === "t-cj")!.endDate).toEqual(d("2026-01-10"));
    expect(rows("tenure").find((t) => t.id === "t-gone")!.endDate).toEqual(d("2026-12-20"));
  });

  it("an Acting Chief Justice leaves the Chief Justice Office as it is", async () => {
    seed("delhi", {
      person: [person("p-cj", "D. K. Upadhyaya")],
      tenure: [{ id: "t-cj", personId: "p-cj", positionId: "pos-cj", startDate: d("2024-01-01"), endDate: null, startDateApproximate: false, mechanism: "appointed" }],
    });
    serve("delhi");
    await runAdapter({ ...adapter("delhi"), fetch: async () => [{ key: "bench", url: cfg("delhi").url, contentType: "application/json",
      body: JSON.stringify({ ...(await bench("delhi", { ...cfg("delhi"), expect: [1, 65] })), stored: ["x"] }) }] }, { now: TODAY });
    expect(rows("changeProposal").filter((p) => String(p.matchKey).includes(":cj"))).toEqual([]);
  });

  it("a stored DOB is never overwritten; an empty one is filled", async () => {
    seed("meghalaya", { person: [person("p-a", "Wanlura Diengdoh", "1965-11-05"), person("p-b", "Biswadeep Bhattacharjee")],
      externalId: [{ id: "x1", entityType: "person", entityId: "p-a", system: "hc-meghalaya", value: "wanluradiengdoh" }, { id: "x2", entityType: "person", entityId: "p-b", system: "hc-meghalaya", value: "biswadeepbhattacharjee" }] });
    serve("meghalaya");
    await runAdapter(adapter("meghalaya"), { now: TODAY });
    expect(rows("person").find((p) => p.id === "p-a")!.dateOfBirth).toEqual(d("1965-11-05"));
    // The fill is proposed (the run guard holds updates while the court has no stored Tenures yet).
    expect(rows("changeProposal").filter((p) => p.op === "update").map((p) => [p.entityId, p.after])).toEqual([["p-b", { dateOfBirth: "1968-03-26" }]]);
  });
});

describe("review fixes (9.9 code review)", () => {
  const run = (court: string, rows: object[]) => runAdapter({ ...adapter(court), fetch: async () => [{ key: "bench", url: "u", contentType: "application/json", body: JSON.stringify({ court, rows, stored: [String(Math.random())] }) }] }, { now: TODAY });
  const tenure = (id: string, personId: string, positionId: string, start: string) => ({ id, personId, positionId, startDate: d(start), endDate: null, startDateApproximate: false, mechanism: "appointed" });

  it("a rejected person create still blocks closes: that row may be a stored judge under another spelling", async () => {
    seed("meghalaya", { person: [person("p-ak", "Ajay Kumar")], tenure: [tenure("t-ak", "p-ak", "pos-j", "2015-01-01")],
      changeProposal: [{ id: "rej", source: "judges-meghalaya", status: "REJECTED", entityType: "person", op: "create", matchKey: "judges-meghalaya:person:ajaykr", after: {} }] });
    await run("meghalaya", [{ name: "Ajay Kr.", cj: false }]);
    expect(rows("changeProposal").filter((p) => p.op === "close")).toEqual([]);
  });

  it("the old Chief Justice is closed once the new one resolves, also when the new one's Tenure is already in", async () => {
    seed("meghalaya", { person: [person("p-old", "Old Cj"), person("p-gr", "Gita Rao")],
      externalId: [{ id: "x", entityType: "person", entityId: "p-gr", system: "hc-meghalaya", value: "gitarao" }],
      tenure: [tenure("t-old", "p-old", "pos-cj", "2020-01-01"), tenure("t-gr", "p-gr", "pos-cj", "2026-05-01"), tenure("t-grj", "p-gr", "pos-j", "2026-05-01")] });
    await run("meghalaya", [{ name: "Gita Rao", cj: true }]);
    const closes = rows("changeProposal").filter((p) => p.op === "close");
    expect(closes.map((p) => [p.entityId, (p.after as { endDate: string }).endDate])).toEqual([["t-old", "2026-05-01"]]);
    expect(rows("changeProposal").filter((p) => p.op === "create" && p.entityType === "tenure")).toEqual([]);
  });

  it("an Acting Chief Justice date is not the start as Chief Justice", () => {
    expect(proseDates(cfg("delhi"), "Acting Chief Justice of Delhi High Court on 01.02.2024. Appointed Chief Justice of Delhi High Court on 15.05.2024.").cjStart).toBe("2024-05-15");
  });

  it("a typed bench gives the Chief Justice date separately; without it the CJ Tenure start is approximate", async () => {
    const c = configSchema.parse(COURT_CONFIGS.find((x) => x.court === "madras"));
    expect(parseBenchJson(c, JSON.stringify({ court: "madras", judges: [{ name: "X Y", cj: true, appointedOn: "2015-01-01", cjSince: "2022-03-01" }] })).rows)
      .toEqual([{ name: "X Y", cj: true, start: "2015-01-01", cjStart: "2022-03-01" }]);
    seed("meghalaya", { person: [person("p-x", "X Y")], externalId: [{ id: "x", entityType: "person", entityId: "p-x", system: "hc-meghalaya", value: "xy" }] });
    await run("meghalaya", [{ name: "X Y", cj: true, start: "2015-01-01" }]);
    const cjc = rows("changeProposal").find((p) => p.op === "create" && (p.after as { positionId: string }).positionId === "pos-cj")!;
    expect([(cjc.after as { startDate: string }).startDate, (cjc.after as { startDateApproximate: boolean }).startDateApproximate]).toEqual(["2015-01-01", true]);
  });
});

describe("manual courts (typed bench)", () => {
  const madras = () => configSchema.parse(COURT_CONFIGS.find((c) => c.court === "madras"));
  it("reads a typed bench and refuses another court's or a bad date", () => {
    expect(parseBenchJson(madras(), JSON.stringify({ court: "madras", judges: [{ name: "Hon'ble Mr. Justice A. B. Rao", cj: true, appointedOn: "2024-01-02", dateOfBirth: "1965-05-06" }] })).rows)
      .toEqual([{ name: "A. B. Rao", cj: true, dob: "1965-05-06", start: "2024-01-02" }]);
    expect(() => parseBenchJson(madras(), JSON.stringify({ court: "bombay", judges: [{ name: "X Y" }] }))).toThrow(/another court/);
    expect(() => parseBenchJson(madras(), JSON.stringify({ court: "madras", judges: [{ name: "X Y", appointedOn: "2024-02-30" }] }))).toThrow(/not a calendar date/);
  });
  it("is import-only with a json upload; scraped courts take a saved html page", () => {
    expect([adapter("madras").importOnly, adapter("madras").importTypes, adapter("delhi").importOnly, adapter("delhi").importTypes, adapter("telangana").importOnly, adapter("telangana").importTypes])
      .toEqual([true, ["json"], undefined, ["html"], true, ["html"]]); // Telangana: robots.txt answers 400
  });
});

// Story 9.8: the page saved in a browser on 2027-01-01 (trimmed to names and dates; sci.gov.in refuses this VM).
describe("Supreme Court (union.* Offices, import-only)", () => {
  const page = fx("supreme-court-2027-01-01.html");
  const cjTerm = (personId: string) => ({ id: "t-cj", personId, positionId: "pos-cj", startDate: d("2025-11-24"), endDate: null, sourceId: "src-wd", sourceUrl: "https://www.wikidata.org/wiki/Q3243690" });
  const seedSc = (name = "Surya Kant") => {
    fake.current = fakePrisma({
      position: [
        { id: "pos-cj", catalogueKey: "union.chief-justice", multiHolder: false, institutionId: "inst" },
        { id: "pos-j", catalogueKey: "union.supreme-court-judge", multiHolder: true, institutionId: "inst" },
      ],
      person: [person("p-cj", name, "1962-02-10")], tenure: [cjTerm("p-cj")],
    } as never);
  };
  const load = async (html: string, key: string) => {
    const a = adapter("supreme-court");
    return runAdapter(a, { docs: [{ key, url: cfg("supreme-court").url, body: await a.importBody!(html), contentType: "application/json" }] } as never);
  };
  beforeEach(() => { vi.setSystemTime(new Date("2027-01-02T06:00:00Z")); seedSc(); });

  it("reads 38 judges; the labelled dates win over the biography's", async () => {
    const { rows: r } = await readBench(cfg("supreme-court"), [page], async () => "");
    expect(r).toHaveLength(38);
    expect(r.filter((x) => x.cj)).toEqual([{ name: "Surya Kant", cj: true, dob: "1962-02-10", start: "2019-05-24" }]);
    expect(r[1]).toEqual({ name: "Vikram Nath", cj: false, dob: "1962-09-24", start: "2021-08-31" });
    expect(r.filter((x) => !x.start || !x.dob).map((x) => x.name)).toEqual(["Ashwani Kumar Mishra", "K. M. Nataraj"]);
  });

  it("gives the bench its terms and leaves the Chief Justice Office to its own feed (AC 3)", async () => {
    await load(page, "bench");
    await approvePeople();
    await load(page, "bench-2");
    expect(open("pos-j")).toHaveLength(38);
    expect(open("pos-j").find((t) => t.personId === "p-cj")!.startDate).toEqual(d("2019-05-24"));
    expect(rows("person").filter((p) => p.name === "Surya Kant")).toHaveLength(1);
    expect(rows("tenure").filter((t) => t.positionId === "pos-cj")).toEqual([expect.objectContaining(cjTerm("p-cj"))]);
  });

  it("refuses a page that names another Chief Justice than the record", async () => {
    seedSc("Vikram Nath");
    await load(page, "bench").catch(() => {});
    expect(rows("updateRun").at(-1)).toMatchObject({ status: "failed" });
    expect(open("pos-j")).toHaveLength(0);
  });
});
