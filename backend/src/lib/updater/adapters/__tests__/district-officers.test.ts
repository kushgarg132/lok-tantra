import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const { get, warn } = vi.hoisted(() => ({ get: vi.fn(), warn: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/neo4j/sync-queue", () => ({ publishTenureSync: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: get }));

import { DISTRICT_CONFIGS, districtOfficersAdapter, matchSites, officerName, parseOfficersJson, readCards, readDistrict, roleOf, type DistrictConfig } from "../district-officers";
import { STATE_OFFICES } from "../state-offices";
import { runAdapter } from "../../run";
import { approve } from "../../review";

interface Fixture { district: string; officers: Record<string, string>; pages: Record<string, string> }
const fixture = (state: string): Fixture => JSON.parse(readFileSync(join(__dirname, `../__fixtures__/district-officers/${state}.json`), "utf8"));
/** Serves these pages; any other address answers 404. */
const serve = (pages: Record<string, string>) => get.mockImplementation(async (url: string) => {
  if (!(url in pages)) throw new Error(`GET ${url} failed: HTTP 404`);
  return { body: pages[url], contentType: "text/html" };
});
const card = (name: string, title: string) => `<div><span class="Pname">${name}</span><span class="Pdesg">${title}</span></div>`;
const NOW = new Date("2026-12-27T06:00:00Z");

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("the configs", () => {
  it("name States once, spread over the week, and no name or host twice in a State", () => {
    const known = new Map(STATE_OFFICES.map((s) => [s.state, s.stateName]));
    expect(new Set(DISTRICT_CONFIGS.map((c) => c.state)).size).toBe(DISTRICT_CONFIGS.length);
    expect(new Set(DISTRICT_CONFIGS.map((c) => c.cadence)).size).toBe(DISTRICT_CONFIGS.length);
    const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
    for (const c of DISTRICT_CONFIGS) {
      expect(known.get(c.state), c.state).toBe(c.stateName);
      const names = c.sites.flatMap((s) => Array.from(new Set(s.names.map(letters)))), hosts = c.sites.flatMap((s) => [s.site, s.court].filter(Boolean));
      expect(names.filter((n, i) => names.indexOf(n) !== i), c.state).toEqual([]);
      expect(hosts.filter((h, i) => hosts.indexOf(h) !== i), c.state).toEqual([]);
    }
    const all = DISTRICT_CONFIGS.flatMap((c) => c.sites.flatMap((s) => [s.site, s.court].filter(Boolean)));
    expect(all.filter((h, i) => all.indexOf(h) !== i)).toEqual([]); // a host serves one State only
  });

  it.each(DISTRICT_CONFIGS.map((c) => [c.state, c] as const))("%s: reads the officers on its saved pages", async (state, c) => {
    const f = fixture(state), errors: Error[] = [];
    serve(f.pages);
    const got = await readDistrict(c, c.sites.find((s) => s.names.includes(f.district))!, errors);
    expect(errors).toEqual([]);
    expect(Object.fromEntries(got.map((o) => [o.office, o.name]))).toEqual(f.officers);
    for (const o of got) { expect(f.pages).toHaveProperty([o.url!]); if (!/who/i.test(o.url!)) expect(o.updated).toMatch(/^202[56]-\d\d-\d\d$/); else expect(o.updated).toBeUndefined(); }
  });
});

describe("titles and names", () => {
  it("takes the head of the District only", () => {
    const n = ["Examplepur"];
    for (const t of ["District Magistrate", "Collector & District Magistrate", "Deputy Commissioner cum District Election Officer", "DM Examplepur", "D.C."]) expect(roleOf(t, n), t).toBe("collector");
    for (const t of ["Superintendent of Police", "S.P.", "SSP Examplepur", "Senior Superintendent of Police, Examplepur", "Commissioner of Police"]) expect(roleOf(t, n), t).toBe("police-head");
    for (const t of ["Principal District and Sessions Judge", "District & Sessions Judge", "Hon'ble Prl. District and Sessions Judge"]) expect(roleOf(t, n), t).toBe("principal-judge");
    for (const t of ["Additional Collector", "Sub Collector", "Deputy Collector", "Joint Commissioner", "Divisional Commissioner", "Municipal Commissioner", "Addl. SP", "Superintendent of Police (South)", "SP, Otherpur",
      "Commissioner of Police, Otherpur City", "Deputy Superintendent of Police", "Additional District and Sessions Judge", "FAC District and Sessions Judge", "Collector (I/C)", "PA to Collector", "Administrative Judge", ""]) expect(roleOf(t, n), t).toBeNull();
  });

  it("keeps the bare name, or nothing", () => {
    expect(["Shri Ek Example, IAS", "Smt. DO EXAMPLE I.A.S.", "Hon'ble Judge Dr. Teen Example", "Tmt.K.Example M.A.,M.L.,", "Sh. Paanch Example-II", "Chhe Example -IPS"].map(officerName))
      .toEqual(["Ek Example", "Do Example", "Teen Example", "K.Example", "Paanch Example", "Chhe Example"]);
    expect(["Ek Example APCS", "Do Example, JKAS", "Teen Example NPS", "IPS. Chaar Example", "Tr.Paanch Example", "Kum Chhe Example", "Pi Saat Example", "Aath Example-Vii", "Kum Kum Example", "Nau Example P S"].map(officerName))
      .toEqual(["Ek Example", "Do Example", "Teen Example", "Chaar Example", "Paanch Example", "Chhe Example", "Saat Example", "Aath Example", "Kum Kum Example", "Nau Example P S"]);
    for (const s of ["Vacant", "", "SP Examplepur", "District Magistrate", "उदाहरण", "-"]) expect(officerName(s), s).toBeNull();
  });

  it("a page that names two people for one Office names nobody; swapped cards are read", async () => {
    const c = { ...DISTRICT_CONFIGS[0], sites: [{ names: ["Examplepur"], site: "examplepur.nic.in" }] };
    serve({ "https://examplepur.nic.in/": card("Ek Example", "Collector") + card("Do Sample", "District Magistrate") });
    expect(await readDistrict(c, c.sites[0], [])).toEqual([]);
    expect(readCards(cheerio.load(card("District Magistrate", "Shri Ek Example")), {}, ["Examplepur"])).toEqual([{ role: "collector", name: "Ek Example" }]);
  });
});

describe("a District's pages", () => {
  const c: DistrictConfig = { state: "IN-BR", stateName: "Bihar", cadence: "0 0 * * 0", sites: [{ names: ["Examplepur"], site: "examplepur.nic.in", court: "examplepur.dcourts.gov.in" }] };
  const list = (collector: string) => `<div class="whoswho"><table><thead><tr><th>Name</th><th>Designation</th><th>Phone</th></tr></thead><tbody>
    <tr><td>${collector}</td><td>District Magistrate</td><td>x</td></tr><tr><td>Police Example, IPS</td><td>Superintendent of Police</td><td>x</td></tr></tbody></table></div>`;
  const home = `<title>Examplepur</title><a href="/whos-who/">Who's Who</a>${card("Ek Example, IAS", "District Magistrate")}`;

  it("reads the head of police from the list only while it names the same Collector", async () => {
    serve({ "https://examplepur.nic.in/": home, "https://examplepur.nic.in/whos-who/": list("Shri Ek Example"), "https://examplepur.dcourts.gov.in/": "" });
    expect((await readDistrict(c, c.sites[0], [])).map((o) => [o.office, o.name])).toEqual([["collector", "Ek Example"]]); // "Police" is a title word, not a name
    serve({ "https://examplepur.nic.in/": home, "https://examplepur.nic.in/whos-who/": list("Shri Ek Example").replace("Police Example", "Teen Example"), "https://examplepur.dcourts.gov.in/": "" });
    expect((await readDistrict(c, c.sites[0], [])).map((o) => [o.office, o.name])).toEqual([["collector", "Ek Example"], ["police-head", "Teen Example"]]);
    serve({ "https://examplepur.nic.in/": home, "https://examplepur.nic.in/whos-who/": list("Purana Example").replace("Police Example", "Teen Example"), "https://examplepur.dcourts.gov.in/": "" });
    expect((await readDistrict(c, c.sites[0], [])).map((o) => o.office)).toEqual(["collector"]);
  });

  it("refuses a site of another State, keeps the other page's officer, and drops a date in the future", async () => {
    const errors: Error[] = [];
    serve({ "https://examplepur.nic.in/": home.replace("<title>Examplepur", "<title>Examplepur, Government of Himachal Pradesh"),
      "https://examplepur.dcourts.gov.in/": `${card("District and Sessions Judge", "Char Example")}<p>Last Updated: <strong>01.02.2031</strong></p>` });
    expect(await readDistrict(c, c.sites[0], errors)).toEqual([{ office: "principal-judge", name: "Char Example", url: "https://examplepur.dcourts.gov.in/" }]);
    expect(errors.map((e) => e.message)).toEqual([expect.stringContaining("a site of Himachal Pradesh")]);
  });
});

describe("the feed", () => {
  const c: DistrictConfig = { state: "IN-BR", stateName: "Bihar", cadence: "0 0 * * 0", sites: [
    { names: ["Examplepur", "Old Examplepur"], site: "examplepur.nic.in" }, { names: ["Samplepur"], site: "samplepur.nic.in" }, { names: ["Nowhere"], site: "nowhere.nic.in" }] };
  const adapter = districtOfficersAdapter(c);
  const rows = (t: string) => fake.current.rows(t);
  const open = () => rows("tenure").filter((t) => t.endDate === null).map((t) => [t.positionId, rows("person").find((p) => p.id === t.personId)?.name]).sort();
  const page = (name: string, day = "20.12.2026") => `${card(`Shri ${name}, IAS`, "District Magistrate")}<p>Last Updated: <strong>${day}</strong></p>`;
  const district = (n: number, name: string, alias = name) => ({ id: `j-${n}`, kind: "DISTRICT", code: `LGD-${n}`, name, validTo: null, parent: { code: "IN-BR" }, aliases: [{ name: alias }] });
  const seed = (districts: unknown[]) => { fake.current = fakePrisma({ jurisdiction: districts,
    position: [9001, 9002].map((n) => ({ id: `dm-${n}`, catalogueKey: `district.LGD-${n}.collector`, multiHolder: false, institutionId: "i" })) } as never); };
  const approvePeople = async () => { for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1"); };

  it("does nothing while the State has no Districts", async () => {
    seed([]);
    expect(await adapter.due!()).toBe(false);
    expect(await adapter.fetch()).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it("holds new people for review, then stores the terms, and stores the page's date on a later look", async () => {
    seed([district(9001, "Renamedpur", "Old Examplepur"), district(9002, "Samplepur")]);
    serve({ "https://examplepur.nic.in/": page("Ek Example"), "https://samplepur.nic.in/": page("Do Sample") });
    expect(await adapter.due!()).toBe(true);
    await runAdapter(adapter, {});
    expect(open()).toEqual([]);
    expect(new Set(rows("changeProposal").map((p) => p.reviewGroup))).toEqual(new Set(["Bihar"]));
    await approvePeople();
    await runAdapter(adapter, {});
    expect(open()).toEqual([["dm-9001", "Ek Example"], ["dm-9002", "Do Sample"]]);
    await runAdapter(adapter, {});
    expect(rows("tenure").map((t) => t.sourceUpdatedAt)).toEqual([new Date("2026-12-20"), new Date("2026-12-20")]);
  });

  it("a transfer closes the former Collector once the new one is a known person; a site that is down changes nothing", async () => {
    seed([district(9001, "Examplepur"), district(9002, "Samplepur")]);
    serve({ "https://examplepur.nic.in/": page("Ek Example"), "https://samplepur.nic.in/": page("Do Sample") });
    await runAdapter(adapter, {}); await approvePeople(); await runAdapter(adapter, {});
    serve({ "https://examplepur.nic.in/": page("Naya Example") });
    await runAdapter(adapter, {});
    expect(warn).toHaveBeenCalledWith("districts not read", expect.objectContaining({ unread: ["Samplepur"] }));
    await approvePeople(); vi.setSystemTime(new Date("2027-01-03T06:00:00Z"));
    await runAdapter(adapter, {});
    for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW")) await approve(p.id, "admin-1");
    expect(open()).toEqual([["dm-9001", "Naya Example"], ["dm-9002", "Do Sample"]]);
  });

  // Story 11.4, D-6: a run held only for new people confirms what it saw; a run stopped by a guard does not.
  it("confirms only the terms a held run saw, and nothing of a changed page when a guard stops the run", async () => {
    seed([district(9001, "Examplepur"), district(9002, "Samplepur")]);
    serve({ "https://examplepur.nic.in/": page("Ek Example"), "https://samplepur.nic.in/": page("Do Sample") });
    await runAdapter(adapter, {}); await approvePeople(); await runAdapter(adapter, {}); await runAdapter(adapter, {});
    const checked = () => rows("tenure").filter((t) => t.endDate === null).map((t) => [t.positionId, (t.lastCheckedAt as Date).toISOString().slice(0, 10)]).sort();
    expect(checked()).toEqual([["dm-9001", "2026-12-27"], ["dm-9002", "2026-12-27"]]);

    vi.setSystemTime(new Date("2027-01-03T06:00:00Z"));
    serve({ "https://examplepur.nic.in/": page("Ek Example", "01.01.2027"), "https://samplepur.nic.in/": page("Naya Sample", "01.01.2027") });
    expect((await runAdapter(adapter, {})).status).toBe("held");
    expect(checked()).toEqual([["dm-9001", "2027-01-03"], ["dm-9002", "2026-12-27"]]); // Do Sample was not named

    await approvePeople();
    vi.setSystemTime(new Date("2027-01-10T06:00:00Z"));
    serve({ "https://examplepur.nic.in/": page("Ek Example", "08.01.2027"), "https://samplepur.nic.in/": page("Naya Sample", "08.01.2027") });
    const stopped = await runAdapter({ ...adapter, recordCounts: async () => ({ active: NaN, total: 0 }) }, {});
    expect(stopped.heldReason).toContain("counts_invalid");
    expect(checked()).toEqual([["dm-9001", "2027-01-03"], ["dm-9002", "2026-12-27"]]);
    expect(rows("tenure").map((t) => t.sourceUpdatedAt)).not.toContainEqual(new Date("2027-01-08"));
  });

  it("fails when no District's site can be read", async () => {
    seed([district(9001, "Examplepur")]); serve({});
    await expect(adapter.fetch()).rejects.toThrow(/404/);
  });

  it("matches a site by a name or alias of exactly one District", () => {
    const d = (code: string, ...names: string[]) => ({ code, name: names[0], names: new Set(names.map((n) => n.toLowerCase())) });
    expect(matchSites(c.sites, [d("LGD-1", "Samplepur"), d("LGD-2", "Nowhere"), d("LGD-3", "Other", "Nowhere")]).map((m) => m.district.code)).toEqual(["LGD-1"]);
  });

  it("a typed file names Districts on record, by code or name, each Office once", () => {
    const districts = [{ code: "LGD-9001", name: "Examplepur", names: new Set(["examplepur"]) }];
    const f = (holders: unknown[], state = "IN-BR") => () => parseOfficersJson(c, JSON.stringify({ state, holders }), districts);
    const dm = { district: "Examplepur", office: "collector", name: "Shri Ek Example, IAS", since: "2026-01-02" };
    expect(f([dm])()).toEqual({ state: "IN-BR", holders: [{ district: "LGD-9001", office: "collector", name: "Ek Example", startDate: "2026-01-02" }] });
    expect(f([{ ...dm, district: "Nowhere" }])).toThrow(/no District on record/);
    expect(f([dm, { ...dm, district: "LGD-9001" }])).toThrow(/named twice/);
    expect(f([{ ...dm, phone: "1" }])).toThrow(/phone/);
    expect(f([dm], "IN-UP")).toThrow(/a file of IN-UP/);
  });
});
