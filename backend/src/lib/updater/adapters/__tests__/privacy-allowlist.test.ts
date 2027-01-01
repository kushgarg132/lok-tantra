import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { ADAPTERS } from "../index";
import { assertProposals, redactFreeText } from "../../contract";
import { scanProposals } from "./privacy-allowlist";
import { candidateUrl, pageOf, winnersOf } from "../myneta";
import { actPageOf, listingOf } from "../india-code";
import { sciJudgments, stripCounsel } from "../sci-judgments";
import * as prs from "../prs-bills";
import * as um from "../union-ministers";
import * as cm from "../council-members";
import * as dof from "../district-officers";
import * as so from "../state-offices";
import * as sr from "../state-rosters";
import * as ub from "../union-bodies";
import * as jd from "../judges";
import { affidavits } from "../affidavits";
import { eciResults } from "../eci-results";
import { HEADINGS, line, xlsx } from "./eci-report";
import type { Proposal, RawDoc } from "../../types";

const ext = (entityType: string, entityId: string, system: string, value: string) => ({ id: `x-${value}`, entityType, entityId, system, value });

/** Per adapter id: fixture docs and the DB rows parse() reads. A new adapter fails the first test until it is added here (P12). */
const FIXTURES: Record<string, { docs: RawDoc[]; seed: Record<string, unknown[]> }> = {
  "wikidata-offices": {
    docs: ["Q192711", "Q313383", "Q3344881", "Q3522413"].map((qid) => ({
      key: qid, url: `https://www.wikidata.org/wiki/${qid}`, contentType: "application/sparql-results+json",
      body: readFileSync(join(__dirname, "../__fixtures__/wikidata-offices", `${qid}.json`), "utf8"),
    })),
    seed: { externalId: [
      ext("position", "pos-pm", "wikidata", "Q192711"), ext("position", "pos-pres", "wikidata", "Q313383"),
      ext("position", "pos-spk", "wikidata", "Q3344881"), ext("position", "pos-cec", "wikidata", "Q3522413"),
    ] },
  },
  "commons-photos": {
    docs: [{ key: "wikidata-ids", url: "https://www.wikidata.org/", contentType: "application/json",
      body: JSON.stringify({ items: [{ state: null, seat: null, article: null, qid: "Q1", file: "Member%20on%202018-01-17.jpg" }], open: [] }) }],
    seed: { externalId: [ext("person", "p1", "wikidata", "Q1")], person: [{ id: "p1", name: "A Member", photoUrl: null }] },
  },
  // fetch() itself drops the API's contact fields: sansad-ls.test.ts proves it with raw rows that carry them.
  "sansad-ls": {
    docs: [{ key: "ls-18", url: "https://sansad.in/ls/members", contentType: "application/json", body: JSON.stringify({
      members: [
        { id: "1", name: "Asha Verma", nameHi: "आशा वर्मा", party: "Party A", state: "Kerala", seat: "Wayanad", status: "Sitting", dob: "1960-01-01", events: [{ period: "June 2024", text: "Elected to 18th Lok Sabha" }] },
        { id: "2", name: "Old Holder", nameHi: null, party: "Party B", state: "Kerala", seat: "Kannur", status: "Resigned", dob: null, events: [{ period: "June 2024", text: "Elected to 18th Lok Sabha" }, { period: "03 Nov 2026", text: "Resigned" }] },
      ], vacant: [{ state: "Kerala", seat: "Kannur" }] }) }],
    seed: { position: ["Wayanad", "Kannur"].map((name) => ({ id: `pos-${name}`, slug: "lok-sabha", seatNo: 1, jurisdiction: { name, parent: { name: "Kerala", stateUT: { code: "KL" } } } })) },
  },
  "rajya-sabha": {
    docs: [{ key: "rs-sitting", url: "https://sansad.in/rs/members", contentType: "application/json", body: JSON.stringify({
      members: [{ id: "5", name: "Asha Verma", nameHi: "आशा वर्मा", party: "Party A", state: "Kerala", start: "2024-04-03" }], left: [{ id: "6", state: "Kerala", reason: "Death", end: "2026-11-22" }] }) }],
    seed: { position: [1, 2].map((seatNo) => ({ id: `rs-${seatNo}`, slug: "rajya-sabha", seatNo, jurisdiction: { kind: "STATE", name: "Kerala", stateUT: { code: "KL" } } })) },
  },
  "sansad-ls-history": {
    docs: [{ key: "ls-1-18", url: "https://sansad.in/ls/members", contentType: "application/json", body: JSON.stringify({
      members: [{ id: "3", name: "Former Member", nameHi: "पूर्व सदस्य", dob: "1920-01-01", state: "Kerala", seat: "Kannur", terms: [2, 3] }], pending: [] }) }],
    seed: { stateUT: [{ id: "kl", name: "Kerala", code: "KL" }] },
  },
  "hand-entry": {
    docs: [{ key: "entry", url: "https://pib.gov.in/PressReleasePage.aspx?PRID=2252918", contentType: "application/json", body: JSON.stringify({ entries: [
      { op: "addTenure", office: "parliament.rajya-sabha-deputy-chairman", person: { wikidata: "Q21228917", name: "Harivansh" }, startDate: "2026-04-17" },
      { op: "addVacancy", office: "parliament.lok-sabha-deputy-speaker", startsOn: "2019-06-23" },
    ] }) }],
    seed: { position: [{ id: "pos-dc", catalogueKey: "parliament.rajya-sabha-deputy-chairman", title: "Deputy Chairman of the Rajya Sabha" },
      { id: "pos-ds", catalogueKey: "parliament.lok-sabha-deputy-speaker", title: "Deputy Speaker of the Lok Sabha" }] },
  },
  // fetch() keeps only the needed columns (activity.test.ts); this file still carries gender and education, which parse() drops.
  activity: {
    docs: [{ key: "ls-18", url: "https://prsindia.org/mptrack/18th-lok-sabha", contentType: "text/csv", body: readFileSync(join(__dirname, "../__fixtures__/activity/mp-track.csv"), "utf8") }],
    seed: {},
  },
  // Hand-written pages (no permission to fetch myneta.info) carrying a relative's name, age, address and PAN: fetch() drops them.
  myneta: {
    docs: [
      { key: "winners:LokSabha2024", url: "https://myneta.info/LokSabha2024/", contentType: "application/json", body: JSON.stringify({ rows: winnersOf(readFileSync(join(__dirname, "../__fixtures__/myneta/winners-ls.html"), "utf8")) }) },
      { key: "candidate:LokSabha2024:101", url: candidateUrl("LokSabha2024", "101"), contentType: "application/json", body: JSON.stringify(pageOf(readFileSync(join(__dirname, "../__fixtures__/myneta/candidate-full.html"), "utf8"))) },
    ],
    seed: { externalId: [ext("person", "p1", "myneta", "LokSabha2024:101")], person: [{ id: "p1", name: "Asha Verma" }], candidateRecord: [{ id: "c1", personId: "p1", result: "won", type: "lok_sabha", year: 2024, kind: "general" }] },
  },
  // Story 5.9: hand-written India Code pages (robots.txt answered 500), reduced as fetch() does.
  "india-code": {
    docs: [{ key: "act:123456789/19868", url: "https://indiacode.gov.in/handle/123456789/19868?view_type=browse", contentType: "application/json", body: JSON.stringify({
      ...listingOf(readFileSync(join(__dirname, "../__fixtures__/india-code/listing.html"), "utf8"))[0], year: 2023,
      longTitle: actPageOf(readFileSync(join(__dirname, "../__fixtures__/india-code/act-19868.html"), "utf8")).longTitle }) }],
    seed: {},
  },
  // Story 5.11: hand-written listing whose advocate cell carries a phone and an email; the reduced doc drops it.
  "sci-judgments": {
    docs: [{ key: "judgments", url: "https://www.sci.gov.in/judgements-judgement-date/", contentType: "application/json",
      body: sciJudgments.importBody!(readFileSync(join(__dirname, "../__fixtures__/sci-judgments/listing.html"), "utf8")) as string },
    // A fetched doc: rows carry PDF text, which stripCounsel() and redactPII() clean before it is stored (review patch 1).
    { key: "judgments", url: "https://www.sci.gov.in/judgements-judgement-date/", contentType: "application/json", body: JSON.stringify({ total: 1, rows: [{
      diaryNo: "1/2026", caseNo: null, parties: "A vs UNION OF INDIA", judges: 5, dateDecided: "2026-12-01", citation: null, pdfUrl: "https://api.sci.gov.in/j.pdf",
      text: stripCounsel("IN THE SUPREME COURT OF INDIA\nFor the Petitioner(s) Mr. X, Sr. Adv., Ph 98765 43210\nJ U D G M E N T\nMail raj@example.com. The reference is answered."),
    }] }) }],
    seed: {},
  },
  // Story 5.8: a saved PRS bill page, reduced as fetch() does; its description goes only into the AI request.
  "prs-bills": {
    docs: [{ key: "bill:t", url: prs.billUrl("the-tribunals-reforms-bill-2026"), contentType: "application/json", body: JSON.stringify(prs.pageOf(
      readFileSync(join(__dirname, "../__fixtures__/prs-bills/the-tribunals-reforms-bill-2026.html"), "utf8"),
      { slug: "the-tribunals-reforms-bill-2026", title: "", label: "Passed" }, prs.billUrl("the-tribunals-reforms-bill-2026"))) }],
    seed: {},
  },
  // Names and portfolios only: the Cabinet Secretariat list carries nothing personal beyond the name.
  "union-ministers": {
    docs: [{ key: "council", url: um.PAGE, contentType: "application/json",
      body: JSON.stringify(um.parseList(readFileSync(join(__dirname, "../__fixtures__/union-ministers/council-2026-11-30.html"), "utf8"))) }],
    seed: { position: Object.entries(um.RANKS).map(([rank, catalogueKey]) => ({ id: `pos-${rank}`, catalogueKey })) },
  },
  // Story 9.7: the holder's name only; the pages carry biographies and staff lists (not selected).
  "union-bodies": {
    docs: ub.BODIES.map((b) => ({ key: b.key, url: b.url, contentType: "application/json",
      body: JSON.stringify(ub.parseHolder(b, readFileSync(join(__dirname, `../__fixtures__/union-bodies/${b.key}-2026-12-20.html`), "utf8"))) })),
    seed: { position: ub.BODIES.map((b) => ({ id: `pos-${b.key}`, catalogueKey: b.catalogueKey })) },
  },
  // Story 11.1: hand-written from the column names; no real LGD file was read.
  lgd: {
    docs: [{ key: "districts", url: "https://lgdirectory.gov.in/downloadDirectory.do", contentType: "text/csv", body: readFileSync(join(__dirname, "../__fixtures__/lgd/districts.csv"), "utf8") }],
    seed: {},
  },
  // Story 11.2: codes only.
  "district-constituencies": {
    docs: [{ key: "mapping", url: "https://lgdirectory.gov.in/", contentType: "text/csv", body: "constituency,district\nAC-IN-RJ-1,9001\nPC-IN-RJ-1,9001\n" }],
    seed: { jurisdiction: [["AC", "AC-IN-RJ-1"], ["PC", "PC-IN-RJ-1"], ["DISTRICT", "LGD-9001"]].map(([kind, code]) => ({ id: code, kind, code, parentId: "rj", validTo: null })) },
  },
  // Story 9.9: names and dates only; the court pages carry biographies (not selected). Manual courts: a typed bench.
  ...Object.fromEntries(jd.COURT_CONFIGS.map((raw) => {
    const c = jd.configSchema.parse(raw);
    const bench = c.manual
      ? jd.parseBenchJson(c, JSON.stringify({ court: c.court, judges: [{ name: "Hon'ble Mr. Justice A. B. Rao", cj: true, appointedOn: "2024-01-02", dateOfBirth: "1965-05-06" }] }))
      : { court: c.court, rows: [{ name: "A. B. Rao", cj: true, dob: "1965-05-06", start: "2024-01-02" }, { name: "C. D. Singh", cj: false }] };
    return [`judges-${c.court}`, {
      docs: [{ key: "bench", url: c.url, contentType: "application/json", body: JSON.stringify(bench) }],
      seed: { position: [{ id: "pos-cj", catalogueKey: c.offices?.cj ?? `hc.${c.court}.chief-justice` }, { id: "pos-j", catalogueKey: c.offices?.judges ?? `hc.${c.court}.judges` }] },
    }];
  })),
  // Story 9.10: the holder's name and start date only.
  ...Object.fromEntries(so.STATE_OFFICES.map((c) => [`state-offices-${c.state.toLowerCase()}`, {
    docs: [{ key: "holders", url: "https://example.org/", contentType: "application/json", body: JSON.stringify(so.parseHoldersJson(c, JSON.stringify({ state: c.state, holders: [{ office: "state-election-commissioner", name: "Shri A. B. Example, IAS (Retd.)" }] }))) }],
    seed: { position: [{ id: "pos-sec", catalogueKey: `state.${c.state}.state-election-commissioner` }] },
  }])),
  // Story 10.12: name, party and electorate; the page's birth dates, addresses, phones and emails are not selected.
  ...Object.fromEntries(cm.COUNCILS.map((c) => [`council-members-${c.state.toLowerCase()}`, {
    docs: [{ key: "members", url: c.url, contentType: "application/json", body: JSON.stringify({ ...cm.parseNeva({ ...c, seats: 5 }, readFileSync(join(__dirname, "../__fixtures__/neva/council.html"), "utf8")) }) }],
    seed: { position: Array.from({ length: c.seats }, (_, i) => ({ id: `seat-${i}`, seatNo: i + 1, slug: "state-legislative-council", code: c.state })) },
  }])),
  // Stories 11.4, 11.5: the officer's name only; phones, emails and photos sit next to it on the pages (not selected).
  ...Object.fromEntries(dof.DISTRICT_CONFIGS.map((c) => [`district-officers-${c.state.toLowerCase()}`, {
    docs: [{ key: "LGD-9001", url: "https://example.org/", contentType: "application/json", body: JSON.stringify(dof.parseOfficersJson(c,
      JSON.stringify({ state: c.state, holders: [{ district: "LGD-9001", office: "collector", name: "Shri A. B. Example, IAS" }] }), [{ code: "LGD-9001", name: "Examplepur", names: new Set(["examplepur"]) }])) }],
    seed: { position: [{ id: "pos-dm", catalogueKey: "district.LGD-9001.collector" }] },
  }])),
  // Story 10.7: a saved result page (fictional names); one candidate's name carries a relative's, which is cut off.
  "eci-results": {
    docs: [{ key: "AC-IN-PY-9:assembly:2026:bye", url: "https://results.eci.gov.in/ResultAcByeOct2026/candidateswise-U079.htm", contentType: "application/json",
      body: eciResults.importBody!(readFileSync(join(__dirname, "../__fixtures__/eci-results/seat.html"), "utf8")) as string }],
    seed: { election: [{ id: "e1", type: "assembly", year: 2026, kind: "bye", status: "declared", code: "AC-IN-PY-9" }],
      position: [{ id: "pos-9", seatNo: 1, code: "AC-IN-PY-9", jurisdictionId: "j9", jurisdiction: { code: "AC-IN-PY-9", name: "Examplepur", parent: { name: "Puducherry", stateUT: { code: "PY" } } } }] },
  },
  // Story 10.10: case text with a phone, a PAN, an address and relatives' names; importBody() masks them (affidavits.test.ts).
  affidavits: {
    docs: [{ key: "IN-BR:assembly:2025:general", url: "https://affidavit.eci.gov.in/", contentType: "application/json",
      body: affidavits.importBody!(readFileSync(join(__dirname, "../__fixtures__/affidavits/pii.json"), "utf8")) as string }],
    seed: { election: [{ id: "e1", type: "assembly", year: 2025, kind: "general", code: "IN-BR" }],
      candidateRecord: [{ id: "c1", personId: "p1", electionId: "e1", status: "contested", partyName: null, code: "AC-IN-BR-1", jurisdiction: { code: "AC-IN-BR-1", name: "Alphapur" }, person: { name: "Asha Verma", aliases: [] } }] },
  },
  // Stories 10.8, 10.9: the report has sex, age and category beside each name (not read). A former seat, so no stored rows.
  "eci-stats": {
    docs: [{ key: "IN:lok_sabha:1999:general:IN-UP", url: "https://www.eci.gov.in/report.xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: "",
      bytes: xlsx([HEADINGS, line("Uttar Pradesh", 4, "Examplepur", 1, "Asha Devi S/O Ram Lal", "IND", 700)]) }],
    seed: { election: [{ id: "e1", type: "lok_sabha", year: 1999, kind: "general", status: "declared", code: "IN" }],
      jurisdiction: [{ id: "j-up", code: "IN-UP", name: "Uttar Pradesh", kind: "STATE", stateUT: { code: "UP" } }] },
  },
  // Story 9.5: names and portfolios only; the pages put phones, addresses and emails next to them (not selected).
  ...Object.fromEntries(sr.STATE_CONFIGS.map((raw) => {
    const c = sr.configSchema.parse(raw);
    return [`state-rosters-${c.state.toLowerCase()}`, {
      docs: [{ key: "roster", url: c.url, contentType: "application/json",
        body: JSON.stringify(c.manual
          // Story 9.6: a manual State's roster JSON (the shared fixture, re-labelled for each State)
          ? sr.parseRosterJson(c, readFileSync(join(__dirname, "../__fixtures__/state-rosters/roster-import.json"), "utf8").replace('"IN-KA"', `"${c.state}"`))
          : sr.parseRoster(c, readFileSync(join(__dirname, `../__fixtures__/state-rosters/${c.state}-2026-12-19.html`), "utf8"))) }],
      seed: { position: [{ id: "pos-cm", catalogueKey: `state.${c.state}.chief-minister` }, { id: "pos-min", catalogueKey: `state.${c.state}.minister` }] },
    }];
  })),
};

describe("privacy allow-list", () => {
  it("has fixtures for every registered adapter", () => {
    expect(Object.keys(FIXTURES).sort()).toEqual(ADAPTERS.map((a) => a.id).sort());
  });

  for (const adapter of ADAPTERS) {
    it(`${adapter.id}: parsed proposals pass their schema and carry no personal data`, async () => {
      const fx = FIXTURES[adapter.id];
      fake.current = fakePrisma(fx.seed as never);
      for (const doc of fx.docs) {
        const ps = await adapter.parse(doc);
        expect(ps.length).toBeGreaterThan(0); // an empty parse proves nothing
        assertProposals(adapter, doc.key, ps);
        expect(scanProposals(ps, adapter.freeTextFields)).toEqual([]);
      }
    });
  }

  const pii = "Call 98765 43210 or mail raj@example.com. PAN ABCDE1234F. Aadhaar 1234 5678 9012.\nFlat 4, Gandhi Nagar, Jaipur 302001\nHeld the seat since 2019.";
  const withNote = (): Proposal[] => [{ entityType: "person", op: "update", matchKey: "t:1", after: { note: pii }, sourceUrl: "https://example.org/x" }];

  it("free-text fields are redacted by the runner path, and the scan catches them when not declared", () => {
    expect(scanProposals(withNote()).length).toBeGreaterThan(0);
    expect(scanProposals(withNote(), ["note"])).toEqual([]);
    const ps = withNote();
    redactFreeText({ freeTextFields: ["note"] }, ps);
    const note = ps[0].after.note as string;
    for (const bad of ["98765", "raj@", "ABCDE1234F", "5678 9012", "Gandhi", "302001"]) expect(note).not.toContain(bad);
    expect(note).toContain("Held the seat since 2019");
    expect(scanProposals(ps)).toEqual([]);
  });

  it("a free-text key is skipped only as a top-level after string, and place names pass", () => {
    const ps: Proposal[] = [{ entityType: "person", op: "update", matchKey: "t:1", after: { note: "x", nested: { note: "PAN ABCDE1234F" }, constituency: "Bidhan Nagar" }, sourceUrl: "https://example.org/x" }];
    expect(scanProposals(ps, ["note"])).toEqual([expect.stringContaining("after.nested.note: looks like pan")]);
  });

  it("the gate can fail: a leaking adapter is caught", () => {
    const leak: Proposal[] = [{ entityType: "person", op: "update", matchKey: "t:1", after: { phone: "x", remark: "id 1234 5678 9012" }, sourceUrl: "https://example.org/x" }];
    expect(scanProposals(leak)).toEqual(expect.arrayContaining([expect.stringContaining("key name"), expect.stringContaining("aadhaar")]));
  });
});
