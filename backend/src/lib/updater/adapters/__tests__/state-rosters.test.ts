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

import { STATE_CONFIGS, configSchema, parseRoster, parseRosterJson, splitPortfolios, stateRosters, type Roster, type RosterConfig } from "../state-rosters";
import { ADAPTERS } from "../index";
import { runAdapter } from "../../run";
import { approve, reject } from "../../review";
import { ImportInvalid } from "../../contract";
import type { RawDoc } from "../../types";

const TODAY = new Date("2026-12-19T06:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const cfg = (state: string) => configSchema.parse(STATE_CONFIGS.find((c) => c.state === state));
const page = (state: string) => readFileSync(join(__dirname, `../__fixtures__/state-rosters/${state}-2026-12-19.html`), "utf8");
const roster = (state: string) => parseRoster(cfg(state), page(state));
const sikkim = stateRosters.find((a) => a.id === "state-rosters-in-sk")!;

let seq = 0;
/** The adapter with a fixed roster; `stored` changes each call so the run parses again. */
const withRoster = (r: Roster) => ({ ...sikkim, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url: cfg("IN-SK").url, body: JSON.stringify({ ...r, stored: [String(++seq)] }), contentType: "application/json" }] });

function seed(cmName = "Prem Singh Tamang", state = "IN-SK") {
  fake.current = fakePrisma({
    institution: [{ id: "inst-sk", slug: "sk-council" }],
    position: [
      { id: "pos-cm", catalogueKey: `state.${state}.chief-minister`, multiHolder: false, institutionId: "inst-sk" },
      { id: "pos-min", catalogueKey: `state.${state}.minister`, multiHolder: true, institutionId: "inst-sk" },
    ],
    person: [{ id: "p-cm", name: cmName, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null }],
    tenure: [{ id: "t-cm", personId: "p-cm", positionId: "pos-cm", startDate: d("2019-05-27"), endDate: null, startDateApproximate: false, mechanism: null }],
  } as never);
}
const rows = (t: string) => fake.current.rows(t);
const openMinisters = () => rows("tenure").filter((t) => t.positionId === "pos-min" && t.endDate === null);

/** First load: new people wait for review (reviewNewIds); the owner approves them, then the next run adds their Tenures and portfolios. */
async function load(r = roster("IN-SK")) {
  const first = await runAdapter(withRoster(r), { now: TODAY });
  for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1");
  const second = await runAdapter(withRoster(r), { now: TODAY });
  return { first, second };
}

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ now: TODAY, toFake: ["Date"] }); seed(); });
afterEach(() => { vi.useRealTimers(); });

describe("parseRoster (pilot pages saved 2026-12-19)", () => {
  it("reads every pilot: one CM, names without honorifics, every minister with portfolios", () => {
    for (const [state, n, cm] of [["IN-TN", 35, "C. Joseph Vijay"], ["IN-SK", 12, "Prem Singh Tamang"], ["IN-ML", 12, "Conrad Kongkal Sangma"]] as const) {
      const r = roster(state);
      expect(r.rows).toHaveLength(n);
      expect(r.rows.filter((x) => x.cm).map((x) => x.name)).toEqual([cm]);
      expect(r.rows.every((x) => x.portfolios.length > 0)).toBe(true);
      expect(r.rows.some((x) => /^(shri|thiru|smt|dr)\b/i.test(x.name))).toBe(false);
    }
    expect(roster("IN-SK").rows[0]).toMatchObject({ name: "Prem Singh Tamang", alias: "Golay" }); // "SHRI PREM SINGH TAMANG (GOLAY)"
    expect(roster("IN-SK").rows[0].portfolios).toContain("Finance Department");
    // Commas inside parentheses stay in one portfolio; a Deputy CM title is not a portfolio.
    expect(roster("IN-TN").rows.find((x) => x.name === "Aadhav Arjuna")!.portfolios).toEqual(["Public Works (Buildings, Highways and Minor Ports)", "Sports Development"]);
    expect(roster("IN-ML").rows.flatMap((x) => x.portfolios).some((p) => /chief minister/i.test(p))).toBe(false);
  });

  it("fails on a page without a CM row, a row count outside the config, or two rows with one name key", () => {
    expect(() => parseRoster(cfg("IN-SK"), page("IN-SK").replace("Hon'ble Chief Minister", "Hon'ble Minister"))).toThrow(/0 Chief Minister rows/);
    expect(() => parseRoster({ ...cfg("IN-SK"), expect: [20, 40] } as RosterConfig, page("IN-SK"))).toThrow(/12 rows, expected 20-40/);
    const first = roster("IN-SK").rows[1].name.toUpperCase();
    expect(() => parseRoster(cfg("IN-SK"), page("IN-SK").replace(/SHRI TSHERING THENDUP BHUTIA/i, `SHRI ${first}`))).toThrow(/share the name key/);
    expect(() => parseRoster(cfg("IN-SK"), "<html><body>moved</body></html>")).toThrow(/0 rows/);
  });

  it("splits portfolios on commas, semicolons and line ends outside parentheses", () => {
    expect(splitPortfolios("Home (Police), Finance; Power\nRoads.")).toEqual(["Home (Police)", "Finance", "Power", "Roads"]);
    expect(splitPortfolios("Home (Police, Finance, Power")).toEqual(["Home Police", "Finance", "Power"]); // an unclosed "(" does not swallow the rest
    expect(splitPortfolios("Finance, Finance")).toEqual(["Finance"]);
  });

  it("keeps a soft-wrapped TN portfolio whole and drops catch-all lines (review 2026-12-19)", () => {
    const all = roster("IN-TN").rows.flatMap((r) => r.portfolios);
    expect(all).toContain("Prisons and Prevention of Corruption");
    expect(all.filter((p) => /^(Corruption|Development|Small)$|\b(of|and)$/i.test(p))).toEqual([]);
    expect(roster("IN-ML").rows.flatMap((r) => r.portfolios).some((p) => /not allotted/i.test(p))).toBe(false);
  });

  it("strips titles only, never the start of a name; a bare title, a contact line or a page with no portfolios is caught", () => {
    const one = (name: string) => {
      const html = page("IN-SK").replace(/SHRI TSHERING THENDUP BHUTIA/i, name);
      return parseRoster(cfg("IN-SK"), html).rows[2];
    };
    expect(one("Shrikant Rai").name).toBe("Shrikant Rai");
    expect(one("Shrimati Mrinal Rai").name).toBe("Mrinal Rai");
    expect(one("Mrs Agatha Rai").name).toBe("Agatha Rai");
    expect(one("Hon\u2019ble Shri Dronacharya Rai").name).toBe("Dronacharya Rai");
    expect(one("Thirumathi Geetha Rai (Retd.)")).toEqual(expect.objectContaining({ name: "Geetha Rai" }));
    expect(one("Thirumathi Geetha Rai (Retd.)").alias).toBeUndefined();
    const contact = parseRoster(cfg("IN-SK"), page("IN-SK").replace("Finance Department", "Finance Department<br>Phone: 03592-202 345<br>cm@sikkim.gov.in"));
    expect(contact.rows[0].portfolios.filter((p) => /phone|@/i.test(p))).toEqual([]); // D-7: contact data is never stored
    expect(parseRoster(cfg("IN-SK"), page("IN-SK").replace(/SHRI TSHERING THENDUP BHUTIA/i, "Shri")).rows).toHaveLength(11); // a bare title is no person
    const noPf = page("IN-SK").replace(/(<tr[^>]*>(?:(?!<\/tr>)[\s\S])*?<td[^>]*>(?:(?!<\/td>)[\s\S])*<\/td>\s*<td[^>]*>(?:(?!<\/td>)[\s\S])*<\/td>\s*<td[^>]*>(?:(?!<\/td>)[\s\S])*<\/td>\s*<td[^>]*>)(?:(?!<\/td>)[\s\S])*/g, "$1");
    expect(() => parseRoster(cfg("IN-SK"), noPf)).toThrow(/no row has a portfolio/);
  });

  it("two ministers who differ only by initials are two people", () => {
    const r = parseRoster(cfg("IN-SK"), page("IN-SK").replace(/SHRI TSHERING THENDUP BHUTIA/i, "R. Kumar").replace(/SHRI BHIM HANG LIMBOO/i, "S. Kumar"));
    expect(r.rows.map((x) => x.name)).toEqual(expect.arrayContaining(["R. Kumar", "S. Kumar"]));
  });

  it("every State has one adapter: 7 scraped (html imports, weekly), 24 manual (json imports, no schedule) (9.5 AC 1, 3; 9.6 AC 1, 2)", () => {
    const ids = ADAPTERS.filter((a) => a.id.startsWith("state-rosters-")).map((a) => a.id);
    expect(new Set(ids).size).toBe(31);
    const manual = stateRosters.filter((a) => a.importOnly).map((a) => a.id.slice(-2)).sort();
    expect(manual).toEqual(["ap", "as", "br", "cg", "dl", "ga", "gj", "hp", "hr", "jh", "jk", "ka", "kl", "mh", "mn", "mp", "mz", "od", "pb", "rj", "ts", "uk", "up", "wb"]);
    for (const a of stateRosters) {
      expect(a).toMatchObject({ expansion: true, reviewNewIds: true, scraperSource: "STATE_PORTAL", importTypes: a.importOnly ? ["json"] : ["html"] });
    }
    expect(() => configSchema.parse({ ...STATE_CONFIGS[0], extra: 1 })).toThrow(); // strict: a typo in a config fails the suite
    expect(() => configSchema.parse({ ...cfg("IN-KA"), row: "tr" })).toThrow(/manual config has no row/);
    expect(() => configSchema.parse({ ...cfg("IN-SK"), firstLoad: undefined })).toThrow(/needs row, name and firstLoad/);
  });

  it("reads batch 1 (9.6): Nagaland's title in the portfolio cell, Tripura's two-line name cell, Arunachal without portfolios, Puducherry's lists", () => {
    for (const [state, n, cm, pf] of [["IN-NL", 12, "Neiphiu Rio", 22], ["IN-TR", 12, "Manik Saha", 35], ["IN-AR", 12, "Pema Khandu", 0], ["IN-PY", 6, "N. Rangasamy", 45]] as const) {
      const r = roster(state);
      expect(r.rows).toHaveLength(n);
      expect(r.rows.filter((x) => x.cm).map((x) => x.name)).toEqual([cm]);
      expect(r.rows.flatMap((x) => x.portfolios)).toHaveLength(pf);
      expect(r.rows.some((x) => /^(shri|smti?|hon|prof|dr)\b/i.test(x.name))).toBe(false);
    }
    expect(roster("IN-NL").rows[1]).toMatchObject({ name: "T.R Zeliang", cm: false, portfolios: ["Planning and Transformation", "National Highway"] }); // a Deputy CM title is not a portfolio
    expect(roster("IN-NL").rows[0].portfolios).toEqual(["Finance", "Personnel and Administrative Reforms"]); // "Chief Minister" and the catch-all dropped
    expect(roster("IN-TR").rows.flatMap((x) => x.portfolios)).toContain("Science, Technology & Environment"); // one <li>, commas kept
    expect(roster("IN-TR").rows.map((x) => x.name)).not.toContain("Cabinet Ministers"); // the section row
    expect(roster("IN-PY").rows[0].portfolios).toContain("Science, Technology and Environment");
  });

  it("a manual roster JSON gets the page's cleaning and checks (9.6 D-3)", async () => {
    seed("Example Chief", "IN-KA");
    const json = readFileSync(join(__dirname, "../__fixtures__/state-rosters/roster-import.json"), "utf8");
    const r = parseRosterJson(cfg("IN-KA"), json);
    expect(r).toMatchObject({ state: "IN-KA", oathDate: "2023-05-20" });
    expect(r.rows.map((x) => [x.name, x.alias, x.cm])).toEqual([["Example Chief", undefined, true], ["A. Example Minister", undefined, false], ["Second Example", "Babu", false]]);
    expect(r.rows[0].portfolios).toEqual(["Finance", "Cabinet Affairs, Department of Personnel and Administrative Reforms"]);
    expect(r.rows[2].portfolios).toEqual(["Health and Family Welfare", "Medical Education"]);
    expect(() => parseRosterJson(cfg("IN-WB"), json)).toThrow(/a roster of IN-KA/);
    expect(() => parseRosterJson(cfg("IN-KA"), "{")).toThrow(/not JSON/);
    expect(() => parseRosterJson(cfg("IN-KA"), JSON.stringify({ state: "IN-KA", rows: [{ name: "X", portfolios: [], phone: "1" }] }))).toThrow(/rows\.0/);
    expect(() => parseRosterJson(cfg("IN-KA"), json.replace('"portfolios": ["Home"', '"cm": true, "portfolios": ["Home"'))).toThrow(/2 Chief Minister rows/);
    expect(() => parseRosterJson(cfg("IN-DL"), JSON.stringify({ state: "IN-DL", rows: Array.from({ length: 8 }, (_, i) => ({ name: `Person ${"abcdefgh"[i]}`, cm: i === 0, portfolios: ["Home"] })) }))).toThrow(/8 rows, expected 1-7/);
    const ka = stateRosters.find((a) => a.id === "state-rosters-in-ka")!;
    expect(JSON.parse(await ka.importBody!(json)).rows).toHaveLength(3);
    await expect(async () => ka.importBody!("<html></html>")).rejects.toThrow(ImportInvalid);
  });

  it("an import is the saved page with the same parse and the stored state; another page is refused", async () => {
    expect(JSON.parse(await sikkim.importBody!(page("IN-SK")))).toEqual({ ...roster("IN-SK"), stored: ["cm:t-cm"] });
    await expect(async () => sikkim.importBody!("<html></html>")).rejects.toThrow(ImportInvalid);
  });

  it("fetch reads the configured page", async () => {
    get.mockResolvedValue({ body: page("IN-SK") });
    const [doc] = await sikkim.fetch();
    expect(get).toHaveBeenCalledWith(cfg("IN-SK").url, "text/html");
    expect(JSON.parse(doc.body).rows).toHaveLength(12);
  });
});

describe("runAdapter with batch-1 and manual States (9.6)", () => {
  it("Arunachal loads Tenures only, from the oath date", async () => {
    seed("Pema Khandu", "IN-AR");
    const ar = stateRosters.find((a) => a.id === "state-rosters-in-ar")!;
    const run = { ...ar, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url: cfg("IN-AR").url, body: JSON.stringify({ ...roster("IN-AR"), stored: [String(++seq)] }), contentType: "application/json" }] };
    await runAdapter(run, { now: TODAY });
    for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1");
    await runAdapter(run, { now: TODAY });
    expect(openMinisters()).toHaveLength(11);
    expect(openMinisters().every((t) => +(t.startDate as Date) === +d("2024-06-13"))).toBe(true);
    expect(rows("portfolio")).toEqual([]);
  });

  it("a manual import starts at its oathDate and cites the document it came from", async () => {
    seed("Example Chief", "IN-KA");
    const ka = stateRosters.find((a) => a.id === "state-rosters-in-ka")!;
    const body = await ka.importBody!(readFileSync(join(__dirname, "../__fixtures__/state-rosters/roster-import.json"), "utf8"));
    const gazette = "https://example.gov.in/gazette-2023-05-20.pdf";
    let n = 0;
    const run = { ...ka, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url: gazette, body: JSON.stringify({ ...JSON.parse(body), stored: [String(++n)] }), contentType: "application/json" }] };
    await runAdapter(run, { now: TODAY });
    for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1");
    await runAdapter(run, { now: TODAY });
    expect(openMinisters()).toHaveLength(2);
    expect(openMinisters().every((t) => +(t.startDate as Date) === +d("2023-05-20"))).toBe(true);
    expect(rows("changeProposal").every((p) => p.sourceUrl === gazette)).toBe(true);
    expect(rows("portfolio").filter((p) => p.tenureId === "t-cm").map((p) => p.ministry)).toEqual(["Finance", "Cabinet Affairs, Department of Personnel and Administrative Reforms"]);
  });

  it("the CM's portfolios never start before the CM's own Tenure", async () => {
    seed("Example Chief", "IN-KA");
    rows("tenure").find((t) => t.id === "t-cm")!.startDate = d("2026-06-03"); // a CM sworn in after the council's oath date
    const ka = stateRosters.find((a) => a.id === "state-rosters-in-ka")!;
    const body = await ka.importBody!(readFileSync(join(__dirname, "../__fixtures__/state-rosters/roster-import.json"), "utf8"));
    await runAdapter({ ...ka, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url: cfg("IN-KA").url, body, contentType: "application/json" }] }, { now: TODAY });
    const cmPf = rows("portfolio").filter((p) => p.tenureId === "t-cm");
    expect(cmPf).toHaveLength(2);
    expect(cmPf.every((p) => +(p.startDate as Date) === +d("2026-06-03"))).toBe(true);
  });
});

describe("9.6 review fixes", () => {
  const ka = () => stateRosters.find((a) => a.id === "state-rosters-in-ka")!;
  const json = () => readFileSync(join(__dirname, "../__fixtures__/state-rosters/roster-import.json"), "utf8");
  const runDoc = (a: ReturnType<typeof ka>, body: string, url = "https://example.gov.in/list.pdf") =>
    runAdapter({ ...a, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url, body, contentType: "application/json" }] }, { now: TODAY });

  it("the same roster uploaded again after the owner approves its new people is a new document, and loads the waiting rows", async () => {
    seed("Example Chief", "IN-KA");
    const first = await ka().importBody!(json());
    expect(await ka().importBody!(json())).toBe(first); // before any review: unchanged, refused as already processed
    await runDoc(ka(), first);
    for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1");
    const again = await ka().importBody!(json());
    expect(again).not.toBe(first);
    await runDoc(ka(), again);
    expect(openMinisters()).toHaveLength(2);
  });

  it("a typed minister's own start date wins over the oath date and is exact", async () => {
    seed("Example Chief", "IN-KA");
    const ka = stateRosters.find((x) => x.id === "state-rosters-in-ka")!;
    const json = JSON.stringify({ state: "IN-KA", oathDate: "2023-05-20", rows: [{ name: "Example Chief", cm: true, portfolios: [] },
      { name: "Early Example", portfolios: ["Home"] }, { name: "Late Example", since: "2024-08-01", portfolios: ["Health"] }] });
    const body = await ka.importBody!(json);
    await runAdapter({ ...ka, fetch: async (): Promise<RawDoc[]> => [{ key: "roster", url: "https://example.gov.in/list", body, contentType: "application/json" }] }, { now: TODAY });
    const start = (type: string, who: string) => { const a = rows("changeProposal").find((p) => p.entityType === type && String((p.after as { label?: string }).label).startsWith(who))!.after as Record<string, unknown>; return [a.startDate, a.startDateApproximate]; };
    expect([start("tenure", "Early"), start("tenure", "Late")]).toEqual([["2023-05-20", true], ["2024-08-01", false]]);
    expect([start("portfolio", "Early"), start("portfolio", "Late")]).toEqual([["2023-05-20", true], ["2024-08-01", true]]);
    await expect(async () => ka.importBody!(json.replace("2024-08-01", "2999-01-01"))).rejects.toThrow(ImportInvalid);
  });

  it("a manual first load needs its oathDate; impossible and future dates are refused", async () => {
    seed("Example Chief", "IN-KA");
    const noDate = JSON.stringify({ ...JSON.parse(json()), oathDate: undefined });
    await expect(runDoc(ka(), await ka().importBody!(noDate))).rejects.toThrow(/oathDate is required/);
    expect(() => parseRosterJson(cfg("IN-KA"), json().replace("2023-05-20", "2023-02-30"))).toThrow(/not a calendar date/);
    expect(() => parseRosterJson(cfg("IN-KA"), json().replace("2023-05-20", "2027-01-01"))).toThrow(/in the future/);
    expect(() => parseRosterJson(cfg("IN-KA"), json().replace('"state": "IN-KA"', '"state": "Karnataka"'))).toThrow(/state/);
  });

  it("contact-shaped names or aliases are refused; a names-only typed roster is fine", () => {
    expect(() => parseRosterJson(cfg("IN-KA"), json().replace("Shri Example Chief", "Example Chief 98450 12345"))).toThrow(/contact data/);
    expect(() => parseRosterJson(cfg("IN-KA"), json().replace('"name": "Dr. Second Example (Babu)"', '"name": "Dr. Second Example", "alias": "second@ka.gov.in"'))).toThrow(/contact data/);
    expect(parseRosterJson(cfg("IN-KA"), json().replace('"Dr. Second Example (Babu)"', '"Dr. Second Example", "alias": "Shri Babu"')).rows[2].alias).toBe("Babu");
    const names = JSON.stringify({ state: "IN-DL", oathDate: "2025-02-20", rows: [{ name: "A Chief", cm: true, portfolios: [] }, { name: "B Minister", portfolios: [] }] });
    expect(parseRosterJson(cfg("IN-DL"), names).rows).toHaveLength(2);
  });

  it("a minister's portfolios never start before their open Tenure from another source", async () => {
    seed();
    const r = roster("IN-SK");
    fake.current.rows("person").push({ id: "p-x", name: r.rows[1].name, dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null });
    fake.current.rows("tenure").push({ id: "t-x", personId: "p-x", positionId: "pos-min", startDate: d("2025-01-01"), endDate: null, startDateApproximate: false, mechanism: null });
    await load(r);
    const mine = rows("portfolio").filter((p) => p.tenureId === "t-x");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((p) => +(p.startDate as Date) === +d("2025-01-01"))).toBe(true);
  });

  it("a name cell without the configured line fails the parse instead of dropping the minister", () => {
    const tr = cfg("IN-TR");
    expect(() => parseRoster({ ...tr, nameLine: 3 } as RosterConfig, page("IN-TR"))).toThrow(/nameLine 3 is outside it/);
  });
});

describe("runAdapter with state-rosters-in-sk", () => {
  it("first load: new people wait for review; once approved, every minister and portfolio loads from the oath date (AC 2)", async () => {
    const first = await runAdapter(withRoster(roster("IN-SK")), { now: TODAY });
    expect(first.status).not.toBe("failed");
    const people = rows("changeProposal").filter((p) => p.entityType === "person");
    expect(people).toHaveLength(11);
    expect(people.every((p) => p.status === "NEEDS_REVIEW" && (p.failedChecks as string[]).includes("new_mapping"))).toBe(true);
    expect(openMinisters()).toEqual([]);
    // Their Tenures wait for the person (RuleContext.newIdsWait), not FAILED as unresolved.
    const tenures = rows("changeProposal").filter((p) => p.entityType === "tenure");
    expect(tenures).toHaveLength(11);
    expect(tenures.every((p) => p.status === "NEEDS_REVIEW" && (p.failedChecks as string[]).includes("person_pending"))).toBe(true);
    // The CM's portfolios go straight onto the stored CM Tenure.
    expect(rows("portfolio").filter((p) => p.tenureId === "t-cm").map((p) => p.ministry)).toEqual(roster("IN-SK").rows[0].portfolios);

    await load();
    expect(openMinisters()).toHaveLength(11);
    expect(openMinisters().every((t) => +(t.startDate as Date) === +d("2024-06-10") && t.startDateApproximate === true)).toBe(true);
    expect(rows("portfolio").filter((p) => p.endDate === null)).toHaveLength(39);
    // Minister portfolios start on the oath date too, though the CM's landed in run 1.
    expect(rows("portfolio").filter((p) => p.tenureId !== "t-cm").every((p) => +(p.startDate as Date) === +d("2024-06-10"))).toBe(true);
    expect(rows("person").map((p) => p.name)).toContain("Puran Kumar Gurung");
    expect(rows("changeProposal").filter((p) => p.status === "FAILED" && !String(p.reviewNote).startsWith("superseded"))).toEqual([]);
  });

  it("reshuffle: a portfolio moves, a minister leaves, one joins; closed rows end today and nothing is rewritten", async () => {
    await load();
    const r = roster("IN-SK");
    const [a, b] = [r.rows[1], r.rows[2]];
    const moved = a.portfolios.pop()!;
    b.portfolios.push(moved);
    const gone = r.rows.splice(3, 1)[0];
    r.rows.push({ cm: false, name: "Pema Lhamu Bhutia", portfolios: ["Tourism Department"] });
    await runAdapter(withRoster(r), { now: TODAY });
    for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1");
    await runAdapter(withRoster(r), { now: TODAY });

    const by = (name: string) => rows("person").find((p) => p.name === name)!.id;
    const pf = (name: string, ministry: string) => rows("portfolio").filter((p) => p.ministry === ministry && rows("tenure").find((t) => t.id === p.tenureId)?.personId === by(name));
    expect(pf(a.name, moved)).toMatchObject([{ endDate: d("2026-12-19") }]);
    expect(pf(b.name, moved)).toMatchObject([{ endDate: null, startDate: d("2026-12-19"), startDateApproximate: true }]);
    expect(rows("tenure").find((t) => t.personId === by(gone.name))).toMatchObject({ endDate: d("2026-12-19") });
    expect(openMinisters().map((t) => t.personId)).toContain(by("Pema Lhamu Bhutia"));
  });

  it("a listed minister spelled differently is a new person in review, and nobody is closed meanwhile", async () => {
    await load();
    const r = roster("IN-SK");
    r.rows[1].name = `${r.rows[1].name}a`; // a typo on the page
    await runAdapter(withRoster(r), { now: TODAY });
    expect(rows("changeProposal").filter((p) => p.op === "close" && p.status !== "FAILED")).toEqual([]);
    expect(openMinisters()).toHaveLength(11);
  });

  it("a rejected new person stops blocking closes: departed ministers close (review decision 2026-12-19)", async () => {
    await load();
    const r = roster("IN-SK");
    r.rows[1].name = `${r.rows[1].name}a`; // a typo on the page
    const gone = r.rows.splice(2, 1)[0];
    await runAdapter(withRoster(r), { now: TODAY });
    const typo = rows("changeProposal").find((p) => p.status === "NEEDS_REVIEW" && p.entityType === "person")!;
    await reject(typo.id, "admin-1");
    await runAdapter(withRoster(r), { now: TODAY });
    const by = (name: string) => rows("person").find((p) => p.name === name)!.id;
    // The close is proposed again (held here by the close ratio, as any batch of closes would be).
    const goneTenure = rows("tenure").find((t) => t.personId === by(gone.name))!;
    expect(rows("changeProposal").filter((p) => p.matchKey === `state-rosters-in-sk:end:${goneTenure.id}` && p.status !== "FAILED")).toHaveLength(1);
  });

  it("another CM with the same surname fails the run", async () => {
    seed("Pawan Tamang");
    await expect(runAdapter(withRoster(roster("IN-SK")), { now: TODAY })).rejects.toThrow(/update the CM first/);
  });

  it("a CM row naming someone other than the stored CM fails the run instead of filing portfolios under the wrong person", async () => {
    seed("Pawan Chamling");
    await expect(runAdapter(withRoster(roster("IN-SK")), { now: TODAY })).rejects.toThrow(/Chief Minister is Prem Singh Tamang, the stored one Pawan Chamling/);
    expect(rows("updateRun").map((r) => r.status)).toEqual(["failed"]);
    expect(rows("portfolio")).toEqual([]);
  });
});
