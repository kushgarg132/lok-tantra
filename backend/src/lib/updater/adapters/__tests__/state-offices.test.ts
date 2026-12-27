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

import { officeCatalogue } from "../../../../../prisma/data/office-catalogue";
import { OFFICES, parseHoldersJson, parseSpeakers, sameName, stateOfficesAdapter, STATE_OFFICES, type StateConfig } from "../state-offices";
import { bareName } from "../neva";
import { runAdapter } from "../../run";
import { approve } from "../../review";

const C: StateConfig = { state: "IN-HR", stateName: "Haryana", neva: { host: "hrla.neva.gov.in", culture: "hi-IN" },
  pages: [{ office: "chief-secretary", url: "https://cs.example/", block: ".card", nameOf: "p", titleOf: "span", titleIs: /^Chief Secretary, Haryana$/i }] };
const adapter = stateOfficesAdapter(C);
const home = readFileSync(join(__dirname, "../__fixtures__/neva/home.html"), "utf8");
const cs = (name: string) => `<div class="card"><p>${name}</p><span>Chief Secretary, Haryana</span></div>`;
let csPage = cs("Sh. Secretario Example, IAS");
const rows = (t: string) => fake.current.rows(t);
const open = () => rows("tenure").filter((t) => t.endDate === null && t.positionId !== "pos-chief-minister");
const nameOf = (id: unknown) => rows("person").find((p) => p.id === id)?.name;
const approvePeople = async () => { for (const p of rows("changeProposal").filter((x) => x.status === "NEEDS_REVIEW" && x.entityType === "person")) await approve(p.id, "admin-1"); };

beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ now: new Date("2026-12-27T06:00:00Z"), toFake: ["Date"] });
  csPage = cs("Sh. Secretario Example, IAS");
  get.mockImplementation(async (url: string) => ({ body: url.startsWith("https://cs.example") ? csPage : home, contentType: "text/html" }));
  fake.current = fakePrisma({
    position: [...Object.keys(OFFICES), "chief-minister"].map((o) => ({ id: `pos-${o}`, catalogueKey: `state.IN-HR.${o}`, multiHolder: false, institutionId: "i" })),
    person: [{ id: "cm", name: "Naam Example Placeholder" }],
    tenure: [{ id: "t-cm", personId: "cm", positionId: "pos-chief-minister", startDate: new Date("2024-01-01"), endDate: null }],
  } as never);
});
afterEach(() => { vi.useRealTimers(); });

describe("the configs", () => {
  it("cover the 36 States and UTs once, and every scraped Office is in the catalogue", () => {
    expect(new Set(STATE_OFFICES.map((c) => c.state)).size).toBe(36);
    expect(STATE_OFFICES).toHaveLength(36);
    const keys = new Set(officeCatalogue.offices.map((o) => o.key));
    for (const c of STATE_OFFICES) for (const o of [...(c.neva ? ["speaker", "deputy-speaker"] : []), ...(c.pages ?? []).map((p) => p.office)]) expect(keys.has(`state.${c.state}.${o}`), `${c.state} ${o}`).toBe(true);
  });
});

describe("parsing", () => {
  it("reads the Speaker and Deputy Speaker, in English, without titles", () => {
    expect(parseSpeakers(C, home, "Naam Example Placeholder")).toEqual([
      { body: "speaker", name: "Speakerina Sample", url: "https://hrla.neva.gov.in/" }, { body: "deputy-speaker", name: "Deputy J.C.D. Tester", url: "https://hrla.neva.gov.in/" }]);
  });

  it("refuses a page that shows a former Chief Minister, no Speaker, or a name in another script", () => {
    expect(() => parseSpeakers(C, home, "Somebody Else")).toThrow(/out of date/);
    expect(() => parseSpeakers(C, "<p>moved</p>", null)).toThrow(/0 Speakers/);
    expect(() => parseSpeakers(C, home.replace(/Speakerina Sample/g, "स्पीकर"), null)).toThrow(/no name in English/);
  });

  it("compares names whatever their order, and drops service and honorifics", () => {
    expect(sameName("Chandra Example Naam", "Naam Chandra Example")).toBe(true);
    expect(sameName("Joseph Sample C.", "C. Joseph Sample")).toBe(true);
    expect(sameName("Conrad Example", "Mukul Example")).toBe(false);
    expect(sameName("Mononym", "Mononym")).toBe(true);
    expect(["Pu Ek Example, IPS", "Sh. Do Example, IAS (Retd)", "SHRI TEEN EXAMPLE IPS", "Smt.Char Example", "Shri Paanch Example, IAS(AGMUT:91)"].map(bareName))
      .toEqual(["Ek Example", "Do Example", "Teen Example", "Char Example", "Paanch Example"]);
  });

  it("a typed file names Offices once, of its own State, with no other keys", () => {
    const f = (holders: unknown[], state = "IN-HR") => () => parseHoldersJson(C, JSON.stringify({ state, holders }));
    expect(f([{ office: "police-head", name: "Shri Ek Example, IPS", since: "2026-01-02" }])()).toEqual({ state: "IN-HR", holders: [{ body: "police-head", name: "Ek Example", startDate: "2026-01-02" }] });
    expect(f([{ office: "governor", name: "X" }])).toThrow(/office/);
    expect(f([{ office: "speaker", name: "Ek" }, { office: "speaker", name: "Do" }])).toThrow(/twice/);
    expect(f([{ office: "speaker", name: "Ek", phone: "1" }])).toThrow(/Unrecognized key/);
    expect(f([{ office: "speaker", name: "Ek" }], "IN-UP")).toThrow(/a file of IN-UP/);
  });
});

describe("a run", () => {
  it("holds new people for review, then gives each Office its holder with the page it came from; Offices not named stay empty", async () => {
    await runAdapter(adapter);
    expect(open()).toHaveLength(0);
    await approvePeople(); await runAdapter(adapter);
    expect(open().map((t) => [t.positionId, nameOf(t.personId), t.mechanism, t.sourceUrl]).sort()).toEqual([
      ["pos-chief-secretary", "Secretario Example", "appointed", "https://cs.example/"],
      ["pos-deputy-speaker", "Deputy J.C.D. Tester", "elected", "https://hrla.neva.gov.in/"],
      ["pos-speaker", "Speakerina Sample", "elected", "https://hrla.neva.gov.in/"]]);
    expect(open().every((t) => t.sourceId && t.startDateApproximate)).toBe(true);
    expect(rows("vacancy")).toHaveLength(0); // no source calls the others vacant
  });

  it("a page that lags behind a typed import neither reopens the former holder nor closes the new one", async () => {
    await runAdapter(adapter); await approvePeople(); await runAdapter(adapter);
    vi.setSystemTime(new Date("2027-01-10T06:00:00Z"));
    const typed = JSON.stringify({ state: "IN-HR", holders: [{ office: "chief-secretary", name: "Nayi Example", since: "2027-01-05" }] });
    const imported = { ...adapter, fetch: async () => [{ key: "import", url: "https://example.org/order.pdf", body: await adapter.importBody!(typed), contentType: "application/json" }] };
    await runAdapter(imported); await approvePeople(); await runAdapter(imported);
    const now = () => open().filter((t) => t.positionId === "pos-chief-secretary").map((t) => [nameOf(t.personId), t.sourceUrl]);
    expect(now()).toEqual([["Nayi Example", "https://example.org/order.pdf"]]);
    await runAdapter(adapter); // still the old name on the page
    expect(now()).toEqual([["Nayi Example", "https://example.org/order.pdf"]]);
  });
});
