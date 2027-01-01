import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";

// Story 8.5, AC 4 (the CI gate): every lib/data export is classified; every Fact reader, view endpoint, Fact API route,
// the discovery service, the Power Explorer graph and Ask leave out a hidden Fact. Hidden fixtures are named "HIDDEN";
// visible ones have ids "v-*". A new lib/data export fails until it is classified here.

// ── A Prisma stand-in: scalar-equality / `in` / NOT where, Prisma-like select/include projection, nothing else ─────
const fake = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const rows: Record<string, Row[]> = {};
  const isRel = (v: unknown) =>
    v !== null && typeof v === "object" && !(v instanceof Date) && !(Array.isArray(v) && v.every((x) => typeof x !== "object"));
  type Args = { where?: Row; select?: Row; include?: Row };
  const sub = (v: unknown, a: Args): unknown =>
    v == null ? v : Array.isArray(v) ? v.map((x) => project(x as Row, a)) : project(v as Row, a);
  const project = (r: Row, a: Args = {}): Row => {
    const out: Row = {};
    if (a.select) {
      for (const [k, v] of Object.entries(a.select)) if (v) out[k] = v === true ? r[k] : sub(r[k], v as Args);
      return out;
    }
    for (const [k, v] of Object.entries(r)) if (!isRel(v)) out[k] = v;
    for (const [k, v] of Object.entries(a.include ?? {})) if (v) out[k] = sub(r[k], v === true ? {} : (v as Args));
    return out;
  };
  const ok = (r: Row, w: Row = {}): boolean => Object.entries(w).every(([k, v]) => {
    if (v === undefined) return true;
    if (k === "NOT") return !ok(r, v as Row);
    if (k === "OR") return (v as Row[]).some((w) => ok(r, w));
    if (k === "AND") return (v as Row[]).every((w) => ok(r, w));
    if (v === null) return r[k] == null;
    if (typeof v !== "object" || v instanceof Date) return r[k] === v;
    if ("in" in (v as Row)) return ((v as { in: unknown[] }).in).includes(r[k]);
    if ("notIn" in (v as Row)) return !((v as { notIn: unknown[] }).notIn).includes(r[k]);
    return true; // contains, gt, relation filters: not modelled
  });
  const model = (name: string) => {
    const t = () => rows[name] ?? [];
    return {
      findMany: async (a: Args = {}) => t().filter((r) => ok(r, a.where)).map((r) => project(r, a)),
      findFirst: async (a: Args = {}) => { const r = t().find((x) => ok(x, a.where)); return r ? project(r, a) : null; },
      findUnique: async (a: Args = {}) => { const r = t().find((x) => ok(x, a.where)); return r ? project(r, a) : null; },
      count: async (a: Args = {}) => t().filter((r) => ok(r, a.where)).length,
      groupBy: async () => rows[`${name}Groups`] ?? [], // Stories 13.2, 11.3: counts only
    };
  };
  // Name search (Story 12.1) ranks in SQL: every row of the searched table comes back, hidden ones too, so the reader's
  // own suppression pass is what the test sees.
  const queryRaw = async (_: TemplateStringsArray, ...values: unknown[]) => {
    const sql = values.map((v) => (v as { sql?: string } | null)?.sql ?? "").join(" ");
    const table = sql.includes('"PersonAlias"') ? "person" : sql.includes('"JurisdictionAlias"') ? "jurisdiction" : null;
    const all = table ? rows[table] ?? [] : [];
    return all.map((r) => ({ id: r.id, matched: r.name, total: all.length }));
  };
  const prisma = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => name === "$transaction" ? (ops: Promise<unknown>[]) => Promise.all(ops)
      : name === "$queryRaw" ? queryRaw : model(name),
  });
  return { rows, prisma };
});
vi.mock("@/lib/db", () => ({ prisma: fake.prisma }));
// Ask: no Redis, no audit DB, no stored cards; generation and retrieval are the real offline path.
vi.mock("@/lib/security/rate-limiter", () => ({ enforceRateLimit: async () => ({ blocked: false, headers: {} }) }));
vi.mock("@/lib/data/gap", () => ({ writeGap: async () => ({ id: "g" }) }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: async () => undefined }));
vi.mock("@/lib/media/cache", () => ({ getCachedVariants: async () => ({ original: "cached.jpg" }), setCachedVariants: async () => undefined, invalidateMediaCache: async () => undefined }));
vi.mock("@/lib/answer/store", () => ({ findByKey: async () => null, findBySlug: async () => null, saveCard: async (_k: string, c: unknown) => c }));

import { sessionCookie, testApp } from "@/routes/__tests__/helpers";
import { DiscoveryService } from "@/lib/services/discovery.service";
import { GraphService } from "@/lib/services/graph.service";
import * as affidavit from "../affidavit";
import * as acts from "../acts";
import * as auditSample from "../audit-sample";
import * as bills from "../bills";
import * as constitution from "../constitution";
import * as coverage from "../coverage";
import * as elections from "../elections";
import * as group from "../group";
import * as hierarchy from "../hierarchy";
import * as photo from "../photo";
import * as pin from "../pin";
import * as institutions from "../institutions";
import * as judiciary from "../judiciary";
import * as jurisdiction from "../jurisdiction";
import * as nameSearch from "../name-search";
import * as office from "../office";
import * as parties from "../parties";
import * as person_ from "../person";
import * as power from "../power";
import * as profiles from "../profiles";
import * as provenance from "../provenance";
import * as representatives from "../representatives";
import * as tenure from "../tenure";
import * as timeline from "../timeline";

// ── Fixtures: a visible and a hidden row per Fact entity, linked across, plus field suppressions ─────────────────
const D = "2020-06-01";
const at = (y: number) => new Date(`${y}-01-01`);
const party = { v: { id: "v-party", name: "Visible party", abbreviation: "V", color: "#000", members: [] as unknown[], _count: { members: 2 } },
  h: { id: "h-party", name: "HIDDEN party", abbreviation: "H", color: "#000", members: [] as unknown[], _count: { members: 0 } } };
const inst = {
  v: { id: "v-inst", slug: "v", name: "Visible inst", type: "body", branch: "executive", level: "central", description: "d",
    establishedOn: null, abolishedOn: null, constitutionalBasis: null, powerStatements: null, appointedBy: null, removableBy: null,
    _count: { children: 1 }, children: [] as unknown[], parent: null as unknown, positions: [] as unknown[] },
  h: { id: "h-inst", slug: "h", name: "HIDDEN inst", type: "body", branch: "executive", level: "central", description: "HIDDEN",
    establishedOn: null, abolishedOn: null, constitutionalBasis: null, powerStatements: null, appointedBy: null, removableBy: null,
    _count: { children: 0 }, children: [], parent: null, positions: [] },
};
const pos = {
  // Both sit in the visible Jurisdiction, so getJurisdictionView meets the hidden Office too (Story 8.15).
  v: { id: "v-pos", title: "Visible office", seatNo: null, multiHolder: false, jurisdictionId: "v-j", layer: "national", tier: "1", institutionId: "v-inst", institution: inst.v,
    jurisdiction: { id: "v-state", kind: "STATE", code: "IN-V", name: "Visible state", validFrom: null, validTo: null, parent: null }, vacancies: [],
    constitutionalBasis: "HIDDEN basis", powerStatements: null, appointedBy: null, removableBy: null, tenures: [] as unknown[] },
  h: { id: "h-pos", title: "HIDDEN office", seatNo: null, multiHolder: false, jurisdictionId: "v-j", vacancies: [], layer: "national", tier: "1", institutionId: "v-inst", institution: inst.v,
    constitutionalBasis: null, powerStatements: null, appointedBy: null, removableBy: null, tenures: [] },
};
const personBase = { designation: "MP", state: "S", stateCode: "S", constituency: "C", chamber: "lok_sabha", thumbnailUrl: null,
  socialLinks: null, profile: null, level: "central",
  candidacies: [] as unknown[], partyHistory: [], roles: [], electionResults: [] };
const person = {
  // photoUrl is field-suppressed on the visible Person.
  v: { ...personBase, id: "v-person", name: "Visible person", photoUrl: "HIDDEN.jpg", thumbnailUrl: "HIDDEN-thumb.jpg", partyId: "h-party", party: party.h, tenures: [] as unknown[] },
  h: { ...personBase, id: "h-person", name: "HIDDEN person", constituency: "SECRET-SEAT", photoUrl: null, partyId: "v-party", party: party.v, tenures: [] as unknown[] },
};
type Linked = { id: string } & Record<string, unknown>;
const ten = (id: string, start: number, p: Linked, o: Linked, mechanism = "election") => ({
  id, personId: p.id, positionId: o.id, startDate: at(start), endDate: null, startDateApproximate: false, mechanism,
  sourceId: null, source: null, sourceUpdatedAt: null, lastCheckedAt: null, person: p, position: o,
});
const tenures = {
  v: ten("v-ten", 2000, person.v, pos.v),
  hiddenPerson: ten("v-ten2", 2010, person.h, pos.v), // a visible Tenure whose holder is hidden: must drop
  hiddenOffice: ten("v-ten3", 2001, person.v, pos.h), // a visible Tenure of a hidden Office: must drop
  h: ten("h-ten", 2015, person.v, pos.v, "HIDDEN"),
};
Object.assign(tenures.v, { partyName: "Visible party" }); Object.assign(tenures.h, { partyName: "HIDDEN party" }); // Story 12.8
person.v.tenures = [tenures.v, tenures.hiddenOffice, tenures.h];
const act = (id: string, legislature: string) => ({ id, personId: "v-person", legislature, session: "term", kind: "QUESTIONS", value: 3, note: null,
  periodFrom: null, periodTo: null, sourceId: null, source: null, sourceUpdatedAt: null, lastCheckedAt: null });
Object.assign(person.v, { activity: [act("v-act", "LS-18"), act("h-act", "HIDDEN")] }); // Story 8.16
// Story 10.3: a visible candidacy, a hidden one, and one in a hidden constituency.
// Story 10.4: their affidavits, latest first; one of them hidden itself, and a hidden case in the visible one.
const aff = (id: string, totalAssets: number, cases: unknown[] = []) => ({ id, totalAssets: BigInt(totalAssets), caseCount: 2, filingUrl: "https://example.org/a", lastCheckedAt: at(2026), updatedAt: at(2026), cases });
const cand = (id: string, j: string, name: string, year: number, affidavit: unknown) => ({ id, result: "won", votes: 1, updatedAt: at(2024), election: { id: `e-${year}`, year, type: "lok_sabha" }, jurisdictionId: j, jurisdiction: { id: j, name }, affidavit });
person.v.candidacies = [cand("h-cand", "v-j", "HIDDEN candidacy", 2026, aff("v-aff1", 1)), cand("v-cand2", "h-j", "HIDDEN seat", 2025, aff("v-aff2", 2)), cand("v-cand3", "v-j", "Visible seat", 2024, aff("h-aff", 3)),
  cand("v-cand", "v-j", "Visible seat", 2019, aff("v-aff", 500, [{ id: "v-affcase", text: "Visible text", sections: "Visible sections", status: "Visible status" }, { id: "h-affcase", text: "HIDDEN text" }]))];
// Story 10.11: the same rows as the table the place and Person pages read, plus one of a hidden Person.
const candidateRows = [...(person.v.candidacies as Linked[]).map((c) => ({ ...c, personId: "v-person", person: person.v })), { ...cand("v-cand4", "v-j", "Visible seat", 2026, null), partyName: "HIDDEN holder", personId: "h-person", person: person.h }].map((c) => ({ ...c, status: "contested" }));
person.h.tenures = [tenures.hiddenPerson];
pos.v.tenures = [tenures.v, tenures.hiddenPerson, tenures.h];
inst.v.children = [inst.h];
inst.v.parent = inst.h;
inst.v.positions = [pos.v, pos.h];
party.v.members = [person.v, person.h];
const court = { v: { id: "v-court", name: "Visible court", type: "supreme", cases: [] as unknown[] }, h: { id: "h-court", name: "HIDDEN court", type: "high", cases: [] } };
const lcase = {
  v: { id: "v-case", name: "Visible case", year: 1973, summary: "s", citation: "c", significance: "s", impact: "i", court: court.h, articlesInterpreted: [] },
  h: { id: "h-case", name: "HIDDEN case", year: 1980, summary: "HIDDEN", citation: "c", significance: "s", impact: "i", court: court.v, articlesInterpreted: [] },
};
court.v.cases = [lcase.v, lcase.h];
const pair = (fields: (v: boolean) => Record<string, unknown>, model: string) =>
  [{ id: `v-${model}`, ...fields(true) }, { id: `h-${model}`, ...fields(false) }];
const N = (v: boolean) => (v ? "Visible" : "HIDDEN");

const HIDDEN_WHOLE: [string, string][] = [
  ["Person", "h-person"], ["Tenure", "h-ten"], ["Position", "h-pos"], ["Institution", "h-inst"], ["PoliticalParty", "h-party"],
  ["Court", "h-court"], ["LandmarkCase", "h-case"], ["ElectionSummary", "h-es"], ["PartyElectionResult", "h-per"],
  ["StateElectionResult", "h-ser"], ["StateAssemblyElection", "h-sae"], ["StateUT", "h-sut"], ["TimelineEvent", "h-ev"],
  ["Ministry", "h-min"], ["BureaucraticLevel", "h-bl"], ["CivilService", "h-cs"], ["Jurisdiction", "h-j"],
  ["ActivityRecord", "h-act"], ["Act", "h-actx"],
  ["Bill", "h-bill"], // Story 5.8
  ["CandidateRecord", "h-cand"], // Story 10.3
  ["Affidavit", "h-aff"], ["AffidavitCase", "h-affcase"], // Story 10.4
];
Object.assign(fake.rows, {
  candidateRecord: candidateRows,
  suppression: [
    ...HIDDEN_WHOLE.map(([entityType, entityId]) => ({ entityType, entityId, field: "*" })),
    { entityType: "Person", entityId: "v-person", field: "photoUrl" },
    { entityType: "Position", entityId: "v-pos", field: "constitutionalBasis" },
    { entityType: "Act", entityId: "v-actf", field: "enactedOn" },
  ],
  // Story 12.10: one PIN area in a visible and a hidden place.
  pinCodeConstituency: [true, false].map((v) => ({ share: 50, lastCheckedAt: at(2026), source: null, jurisdiction: { id: v ? "v-j" : "h-j", code: "PC-IN-V-1", name: N(v), kind: "PC", validTo: null, parent: null } })),
  politicalParty: [party.v, party.h], institution: [inst.v, inst.h], position: [pos.v, pos.h], person: [person.v, person.h],
  tenure: Object.values(tenures), court: [court.v, court.h], landmarkCase: [lcase.v, lcase.h],
  constitutionArticle: [{ id: "a1", number: "1", title: "Art", text: "t", relatedArticles: [], category: "c", cases: [lcase.v, lcase.h], amendments: [], part: { id: "p1", number: 1 } }],
  electionSummary: pair((v) => ({ type: "lok_sabha", year: 2024, majorWinner: N(v), totalSeats: 543, majorSeats: 1, turnout: 1 }), "es"),
  partyElectionResult: pair((v) => ({ type: "lok_sabha", year: 2024, party: N(v), color: "#000", seats: 1, voteShare: 1 }), "per"),
  stateElectionResult: pair((v) => ({ type: "lok_sabha", year: 2024, state: N(v), code: "X", seats: 1, alliance: "NDA" }), "ser"),
  stateAssemblyElection: pair((v) => ({ state: N(v), year: 2024, totalSeats: 1, winner: N(v) }), "sae"),
  stateUT: pair((v) => ({ code: v ? "VS" : "HS", name: N(v), lsSeats: 1, assemblySeats: 1 }), "sut"),
  timelineEvent: pair((v) => ({ title: N(v), date: at(1950), displayDate: "1950", description: "d", category: "constitution", significance: "s" }), "ev"),
  ministry: pair((v) => ({ name: N(v) }), "min"),
  bureaucraticLevel: pair((v) => ({ hierarchy: "central_secretariat", level: 1, title: N(v), description: "d" }), "bl"),
  civilService: pair((v) => ({ name: N(v), description: "d", exam: "e", cadre: "c" }), "cs"),
  jurisdiction: pair((v) => ({ code: v ? "IN-VJ" : "IN-HJ", name: N(v), aliases: [] }), "j"),
  act: [...pair((v) => ({ title: `${N(v)} Act, 2023`, year: 2023, enactedOn: at(2023), summary: v ? "s" : "HIDDEN" }), "actx"), // Story 5.9
    { id: "v-actf", title: "Visible Act, 2024", year: 2024, enactedOn: at(2024), summary: "HIDDEN date" }], // enactedOn hidden: the whole row goes
  // Story 13.1: a snapshot taken before the State was hidden still names it; the reader drops it.
  coverageSnapshot: [{ id: "cs1", takenAt: at(2026), report: { generatedAt: "2026-12-21T00:00:00.000Z", layers: [], tiers: [], states: [true, false].map((v) => ({
    layer: "PARLIAMENT", tier: "A", state: { code: v ? "IN-VJ" : "IN-HJ", name: N(v) }, positions: 1, vacant: 0, covered: 0, coverage: 0 })) } }],
  // Story 13.2: drawn before the hides. The visible row keeps its claim; the hidden Person's, term's and Office's do not.
  auditSample: [["v-as", "v-person", "v-ten", "v-pos"], ["as2", "h-person", "v-ten2", "v-pos"], ["as3", "v-person", "h-ten", "v-pos"], ["as4", "v-person", "v-ten3", "h-pos"]]
    .map(([id, personId, tenureId, positionId]) => ({ id, personId, tenureId, positionId, month: "2026-12", drawnAt: at(2026), layer: "UNION", tier: "A", jurisdictionId: null, startDate: at(2020),
      startDateApproximate: false, holderName: id === "v-as" ? "Visible person" : "HIDDEN person", office: id === "v-as" ? "Visible office" : "HIDDEN office", sourceUrl: id === "v-as" ? "https://a.in" : "https://a.in/HIDDEN",
      secondSourceUrl: id === "v-as" ? null : "https://b.in/HIDDEN", note: id === "v-as" ? null : "HIDDEN", verdict: null, checkedBy: null, checkedAt: null })),
  bill: pair((v) => ({ title: `${N(v)} Bill, 2026`, type: "bill", introducedIn: "Lok Sabha", introducedOn: at(2026), status: "introduced", summary: null, ministry: N(v) }), "bill"),
  dataProvenance: [...(["v-actx", "h-actx"].map((entityId) => ({ id: `dp-${entityId}`, entityType: "act", entityId, fetchedAt: at(2026),
    rawData: { sourceUrl: `https://indiacode.gov.in/handle/${entityId}` }, source: { name: "india-code", publisher: "India Code", url: "https://indiacode.gov.in" } }))),
    { id: "v-prov", entityType: "bill", entityId: "v-bill", fetchedAt: at(2026), rawData: { sourceUrl: "https://prsindia.org/billtrack/v" }, source: { name: "prs-bills", publisher: "PRS", url: "https://prsindia.org/billtrack" } }],
});

// ── Classification ───────────────────────────────────────────────────────────────────────────────────────────────
type Check = { visible: (() => Promise<unknown>)[]; hidden?: (() => Promise<unknown>)[]; absentKeys?: string[] };
const map = async (m: Promise<Map<string, unknown>>) => Object.fromEntries(await m);
const FACT_READERS: Record<string, Check> = {
  "bills.getBillsView": { visible: [() => bills.getBillsView()] }, // Story 5.8
  "constitution.getArticles": { visible: [() => constitution.getArticles()] },
  "constitution.getArticleByNumber": { visible: [() => constitution.getArticleByNumber("1")] },
  "constitution.searchArticles": { visible: [() => constitution.searchArticles("x")] },
  "constitution.getLandmarkCases": { visible: [() => constitution.getLandmarkCases()] },
  "constitution.searchCases": { visible: [() => constitution.searchCases("x")] },
  "constitution.listLandmarkCases": { visible: [() => constitution.listLandmarkCases(undefined, 10, 0)] },
  "constitution.getLandmarkCaseList": { visible: [() => constitution.getLandmarkCaseList(10)] },
  "constitution.searchCasesBrief": { visible: [() => constitution.searchCasesBrief("x")] },
  "constitution.getLandmarkCasesForView": { visible: [() => constitution.getLandmarkCasesForView()] },
  "constitution.getConstitutionIndex": { visible: [() => constitution.getConstitutionIndex()] },
  "constitution.getConstitutionArticle": { visible: [() => constitution.getConstitutionArticle("1")] },
  "constitution.withVisibleCases": { visible: [() => constitution.withVisibleCases([{ id: "v-a", cases: [{ id: "v-case", name: "Visible case" }, { id: "h-case", name: "HIDDEN case" }] }])] },
  // The holders of v-pos are a Tenure with no Source and hidden ones, so only its counts and State name show.
  "coverage.getCoverage": { visible: [() => coverage.getCoverage(), () => coverage.getCoverage({ institution: "v" })], hidden: [() => coverage.getCoverage({ institution: "h" })] },
  "audit-sample.listAuditSamples": { visible: [() => auditSample.listAuditSamples({ limit: 10, offset: 0 })] }, // Story 13.2
  "coverage.getCoverageSnapshot": { visible: [() => coverage.getCoverageSnapshot()] }, // Story 13.1
  "elections.getElectionSummaries": { visible: [() => elections.getElectionSummaries()] },
  "elections.getPartyElectionResults": { visible: [() => elections.getPartyElectionResults()] },
  "elections.getLatestPartyResults": { visible: [() => elections.getLatestPartyResults()] },
  "elections.getRecentPartyResults": { visible: [() => elections.getRecentPartyResults(10)] },
  "elections.getStateUTs": { visible: [() => elections.getStateUTs()] },
  "elections.getStateByCode": { visible: [() => elections.getStateByCode("VS")], hidden: [() => elections.getStateByCode("HS")] },
  // Story 12.8: hidden holders, Offices and a hidden State; with Sources and case data: group.test.ts.
  "group.getGroup": { visible: [() => group.getGroup("mps", "IN-VJ", { limit: 50, offset: 0 })], hidden: [() => group.getGroup("mps", "IN-HJ", { limit: 50, offset: 0 })] },
  "group.findParties": { visible: [() => group.findParties("Visible party")], hidden: [() => group.findParties("HIDDEN party")] },
  "institutions.listInstitutions": { visible: [() => institutions.listInstitutions({}, 10, 0)] },
  "institutions.getInstitutionBySlug": { visible: [() => institutions.getInstitutionBySlug("v")], hidden: [() => institutions.getInstitutionBySlug("h")] },
  "institutions.getInstitutionTree": { visible: [() => institutions.getInstitutionTree()] },
  "institutions.getMinistries": { visible: [() => institutions.getMinistries()] },
  "institutions.getBureaucraticLevels": { visible: [() => institutions.getBureaucraticLevels("central_secretariat")] },
  "institutions.getCivilServices": { visible: [() => institutions.getCivilServices()] },
  "institutions.getBureaucracyViewData": { visible: [() => institutions.getBureaucracyViewData()] },
  "judiciary.getCourts": { visible: [() => judiciary.getCourts()] },
  "judiciary.getCourtsForView": { visible: [() => judiciary.getCourtsForView()] },
  "judiciary.getCourtByName": { visible: [() => judiciary.getCourtByName("Visible court")], hidden: [() => judiciary.getCourtByName("HIDDEN court")] },
  "jurisdiction.getJurisdictionByCode": { visible: [() => jurisdiction.getJurisdictionByCode("IN-VJ")], hidden: [() => jurisdiction.getJurisdictionByCode("IN-HJ")] },
  "jurisdiction.getJurisdictionChildren": { visible: [() => jurisdiction.getJurisdictionChildren("IN")] },
  "jurisdiction.getJurisdictionView": { visible: [() => jurisdiction.getJurisdictionView("IN-VJ")], hidden: [() => jurisdiction.getJurisdictionView("IN-HJ")] },
  // Story 9.11: v-pos is held by a visible Person and by a hidden one, and has a hidden Tenure; its basis is field-hidden.
  "office.getOfficeView": { visible: [() => office.getOfficeView("v-pos", new Date(D))], hidden: [() => office.getOfficeView("h-pos", new Date(D))] },
  // Stories 12.2, 12.6: the phrase of a hidden Office finds nothing, neither as the Office nor as a choice.
  "office.findOffice": { visible: [() => office.findOffice("Visible office"), () => office.findOffice("office")],
    hidden: [async () => { const r = await office.findOffice("HIDDEN office"); return r.office ?? r.choices; }] },
  "affidavit.getDeclaredCases": { visible: [() => affidavit.getDeclaredCases("v-person")], hidden: [() => affidavit.getDeclaredCases("h-person")] },
  "parties.getAllParties": { visible: [() => parties.getAllParties()] },
  "parties.getPartyByAbbreviation": { visible: [() => parties.getPartyByAbbreviation("V")], hidden: [() => parties.getPartyByAbbreviation("H")] },
  "parties.getPartyWithMembers": { visible: [() => parties.getPartyWithMembers("V")], hidden: [() => parties.getPartyWithMembers("H")] },
  "parties.listParties": { visible: [() => parties.listParties(10, 0)] },
  "person.getPersonView": { visible: [() => person_.getPersonView("v-person")], hidden: [() => person_.getPersonView("h-person")] }, // field hides: person-view.test.ts
  "photo.photoOf": { visible: [], hidden: [() => photo.photoOf("h-person"), () => photo.photoOf("v-person")] }, // v-person's photoUrl is hidden; visible ones: media.test.ts
  "hierarchy.getCourtsView": { visible: [] }, // hidden people and terms left out: views-courts.test.ts
  "hierarchy.getHierarchy": { visible: [] }, // hidden people and terms left out: views-hierarchy.test.ts
  "house-parties.getHouseParties": { visible: [] }, // hidden terms, people, States and parties left out: views-elections.test.ts
  "my-area.getMyArea": { visible: [] }, // hidden people, places and parties not named: views-area.test.ts
  "house-parties.findLsSeats": { visible: [] }, // hidden people not named: views-elections.test.ts
  "hierarchy.getStateHierarchy": { visible: [], hidden: [() => hierarchy.getStateHierarchy("h-IN-TN")] },
  "photo.getPhotoCredits": { visible: [] }, // lists and hidden ones left out: views-photo-credits.test.ts
  "power.getPowerView": { visible: [() => power.getPowerView()] }, // offices, terms and photos: views-power.test.ts
  "profiles.getOfficeProfile": {
    visible: [() => profiles.getOfficeProfile("v-pos", D), () => profiles.getOfficeProfile("v-inst", D)],
    hidden: [() => profiles.getOfficeProfile("h-pos", D), () => profiles.getOfficeProfile("h-inst", D)],
  },
  "profiles.getPersonProfile": { visible: [() => profiles.getPersonProfile("v-person", D, true)], hidden: [() => profiles.getPersonProfile("h-person", D, true)] },
  "provenance.tenureProvenance": { visible: [() => map(provenance.tenureProvenance(["v-ten", "h-ten"]))], absentKeys: ["h-ten"] },
  "representatives.getRepresentativeById": {
    visible: [() => representatives.getRepresentativeById("v-person")], hidden: [() => representatives.getRepresentativeById("h-person")],
  },
  "representatives.findPartyId": { visible: [() => representatives.findPartyId("V")], hidden: [() => representatives.findPartyId("H")] },
  "representatives.listRepresentatives": { visible: [() => representatives.listRepresentatives({}, 10, 0)] },
  "tenure.getTenuresForPerson": { visible: [() => tenure.getTenuresForPerson("v-person")], hidden: [() => tenure.getTenuresForPerson("h-person")] },
  "tenure.getActiveTenuresForPositions": { visible: [() => map(tenure.getActiveTenuresForPositions(["v-pos"], new Date(D)))] },
  "tenure.getActivePositionForPerson": {
    visible: [() => tenure.getActivePositionForPerson("v-person", new Date(D))], hidden: [() => tenure.getActivePositionForPerson("h-person", new Date(D))],
  },
  "timeline.getTimelineEvents": { visible: [() => timeline.getTimelineEvents()] },
  "timeline.listTimelineEvents": { visible: [() => timeline.listTimelineEvents(undefined, 10, 0)] },
  "timeline.getTimelineViewEvents": { visible: [() => timeline.getTimelineViewEvents()] },
  "acts.getActsView": { visible: [() => acts.getActsView(10, 0)] },
  "name-search.searchPeople": { visible: [() => nameSearch.searchPeople("Visible", 10, 0)] }, // Story 12.1
  "pin.lookupPin": { visible: [() => pin.lookupPin("800001")] },
  "name-search.lookupPlaces": { visible: [() => nameSearch.lookupPlaces("Visible", 10, 0)] },
};
const EDITORIAL = "editorial explainer written by the project (not a Fact, Open Question 1)";
const NOT_FACT: Record<string, string> = {
  "house-parties.hiddenPartyNames": "names used to leave parties out, never sent",
  "citizen.getCitizenActions": EDITORIAL, "citizen.getCitizenActionBySlug": EDITORIAL,
  "learn.getLearningPaths": EDITORIAL, "learn.getLearningPathBySlug": EDITORIAL,
  "simulator.getGovernanceProcesses": EDITORIAL, "simulator.getGovernanceProcessBySlug": EDITORIAL,
  "constitution.getConstitutionParts": EDITORIAL, "constitution.getAmendments": EDITORIAL,
  "constitution.searchAmendments": EDITORIAL, "constitution.getWrits": EDITORIAL,
  "parties.getIdeologySpectrum": EDITORIAL,
  "affidavit.affidavitView": "takes the caller's suppressions; tested through getPersonView (Story 10.11)",
  "candidates.latestCandidates": "takes the caller's suppressions; tested through getJurisdictionView (Story 10.11)",
  "candidates.candidaciesOf": "takes the caller's suppressions; tested through getPersonView (Story 10.11)",
  "affidavit.latestAffidavit": "takes the caller's suppressions; tested through getPersonProfile and the discovery service (Story 10.4)",
  "affidavit.latestAssets": "takes the caller's suppressions; tested in routes/__tests__/groups.test.ts",
  "power-statements.parseStatements": "parser of raw JSON; profiles.getOfficeProfile applies Position field suppression first",
  "tenure-rules.isActiveOn": "pure date rule", "tenure-rules.resolvePersonActiveTenure": "pure date rule",
  "tenure-rules.resolveActiveTenure": "pure date rule", "tenure-rules.windowState": "pure date rule",
  "tenure-rules.resolveOfficeState": "pure date rule", "tenure.resolvePersonActiveTenure": "pure (re-export of tenure-rules)",
  "tenure.resolveActiveTenure": "pure (re-export)", "tenure.resolveOfficeState": "pure (re-export)", "tenure.windowState": "pure (re-export)",
  "hierarchy.ministryOf": "reads the ministry out of a portfolio text",
  "hierarchy.ministryOfDepartment": "reads the ministry out of a portfolio text",
  "photo.photosOf": "keyed by photoUrl of rows the caller already passed through withSuppression: person-photos.test.ts",
  "person.personSlug": "pure: a URL from an id and a name",
  "name-search.foldName": "pure: string fold (Story 12.1)", "name-search.skeleton": "pure: string fold (Story 12.1)",
  "group-csv.csvCell": "escapes one cell",
  "group-csv.groupCsv": "writes the rows of getGroup, which drops hidden ones (Story 12.9; tests in groups.test.ts)",
  "office.currentHolders": "picks today's terms from rows its callers read; drops hidden ones itself (Story 12.8)",
  "office.currentOfficeSelect": "a Prisma select, no data (Story 12.8)",
  "office.officeHolders": "maps Tenure rows its callers read; applies withSuppression itself (Story 9.12)",
  "office.officeWords": "pure: string fold (Story 12.2)",
  "person.personRefs": "ids only, hidden ones included, as office.officeRefs (Story 12.3)",
  "office.officeRefs": "ids only, hidden ones included, stored with an Ask card to spot changes (Story 12.7); never sent to a client",
  "derived.retirementDate": "pure: date arithmetic (Story 9.8)", "derived.RETIREMENT_AGE": "constant (Story 9.8)", "derived.retirementAgeOf": "pure: a table lookup (Story 9.9)",
  "provenance.buildProvenance": "pure: builds a Provenance from a row the caller already read",
  "jurisdiction.closeJurisdiction": "a write, not a reader",
  "coverage.saveCoverageSnapshot": "a write (Story 13.1); returns getCoverage's report, which is classified above",
  "audit-sample.drawAuditSamples": "a write (Story 13.2) that returns counts; it draws no hidden holder (audit-sample.test.ts)",
  "audit-sample.setAuditVerdict": "a write (ADMIN, Story 13.2); its row goes through the same filter as listAuditSamples (audit-sample.test.ts)",
  "audit-sample.drawDistrictSample": "a write (ADMIN, Story 11.3) that returns a count; what may be drawn is as in drawAuditSamples (district-gate.integration.test.ts)",
  "audit-sample.listDistrictGates": "counts per State (ADMIN, Story 11.3), no Fact",
  "district-gate.*": "which District holders may be shown (Story 11.3): States, counts and ids, no Fact; tested in district-gate.integration.test.ts",
  "audit-sample.getAccuracy": "counts per Layer and month (Story 13.2), no Fact", "audit-sample.wilson": "pure: arithmetic (Story 13.2)",
  "judiciary.getCaseSources": "source link and date of case ids the caller already filtered (Story 5.11); returns no Fact",
  "gap.*": "questions people asked (Story 12.6), read by an ADMIN; the Office named is one Ask could show",
  "elections.listElections": "ADMIN API (Story 10.1): Election is not a suppressible Fact entity; never on a public page",
  "elections.createElection": "a write (ADMIN, Story 10.7), not a reader",
  "elections.setElectionStatus": "a write (ADMIN, Story 10.1), not a reader",
  "suppression.*": "the suppression layer itself",
  "suppression-admin.*": "writer / admin API (Story 8.6): returns Suppression rows and an entityFound flag, no Fact",
};

const DATA_DIR = join(__dirname, "..");
const SRC = join(__dirname, "../../..");
const FACT_MODELS = ["candidateRecord", "affidavit", "affidavitCase", "person", "tenure", "position", "institution", "politicalParty", "electionSummary", "partyElectionResult",
  "stateElectionResult", "stateAssemblyElection", "stateUT", "court", "landmarkCase", "timelineEvent", "ministry",
  "bureaucraticLevel", "civilService", "jurisdiction", "act",
  "bill"]; // Story 5.8
const noLeak = (label: string, result: unknown) => {
  const json = JSON.stringify(result ?? null);
  expect(json, `${label} leaks a hidden Fact`).not.toContain("HIDDEN");
  return json;
};

describe("lib/data exports are all classified", () => {
  const files = readdirSync(DATA_DIR).filter((f) => f.endsWith(".ts"));
  it.each(files)("%s", async (file) => {
    const name = file.replace(/\.ts$/, "");
    const mod = await import(`../${name}`);
    for (const [exp, v] of Object.entries(mod)) {
      if (typeof v !== "function") continue;
      const key = `${name}.${exp}`;
      expect(key in FACT_READERS || key in NOT_FACT || `${name}.*` in NOT_FACT,
        `classify ${key} in suppression.contract.test.ts`).toBe(true);
    }
  });
});

describe("Fact readers leave out hidden Facts", () => {
  it.each(Object.keys(FACT_READERS))("%s", async (key) => {
    const { visible, hidden = [], absentKeys = [] } = FACT_READERS[key];
    for (const call of visible) {
      const result = await call();
      const json = noLeak(key, result);
      expect(json, `${key} returned no visible row`).toMatch(/v-|Visible/);
      for (const k of absentKeys) expect(result).not.toHaveProperty(k);
    }
    for (const call of hidden) {
      const r = await call();
      expect(r === null || r === false || (Array.isArray(r) && r.length === 0), `${key} on a hidden row: ${JSON.stringify(r)}`).toBe(true);
    }
  });
});

describe("field suppression", () => {
  it("Story 5.9: a hidden Act date hides the whole Act, without a 500", async () => {
    const { acts: rows } = await acts.getActsView(10, 0);
    expect(rows.map((a) => a.id)).toEqual(["v-actx"]);
  });

  it("Stories 10.3, 10.4: a hidden candidacy, seat, affidavit or case is not on the profile", async () => {
    const latest = { assets: { total: 500, affidavitYear: 2019 }, criminalCases: { count: 2, cases: [{ summary: "Visible text" }], affidavitYear: 2019 } };
    expect((await profiles.getPersonProfile("v-person", D, true))?.accountability).toMatchObject({ ...latest, elections: [2024, 2019].map((year) => ({ constituency: "Visible seat", year, result: "won" })) });
    const rep = await DiscoveryService.getRepresentativeProfile("v-person", true);
    expect(rep).toMatchObject(latest);
    expect(JSON.stringify(rep)).not.toMatch(/HIDDEN|candidacies/); // and it has no BigInt left
    expect(await affidavit.getDeclaredCases("v-person")).toMatchObject({ cases: { count: 2, year: 2019 } });
  });

  const hiding = async (rows: [string, string, string][], check: () => Promise<void>) => {
    fake.rows.suppression.push(...rows.map(([entityType, entityId, field]) => ({ entityType, entityId, field })));
    try { await check(); } finally { fake.rows.suppression.splice(-rows.length); }
  };

  it("Story 10.11: the Person page leaves out a hidden candidacy, seat, affidavit or case, and each hidden field of them", async () => {
    const shown = async () => (await person_.getPersonView("v-person"))!.candidacies;
    noLeak("candidacies", await shown());
    expect((await shown()).map((c) => [c.id, c.affidavit?.id ?? null])).toEqual([["v-cand3", null], ["v-cand", "v-aff"]]);
    expect((await shown())[1].affidavit).toMatchObject({ totalAssets: 500, declaredCases: { count: 2, cases: [{ id: "v-affcase", text: "Visible text", sections: "Visible sections", status: "Visible status" }] } });
    await hiding([["CandidateRecord", "v-cand", "votes"], ["CandidateRecord", "v-cand", "voteShare"], ["Affidavit", "v-aff", "totalAssets"], ["Affidavit", "v-aff", "totalLiabilities"], ["Affidavit", "v-aff", "education"],
      ["AffidavitCase", "v-affcase", "sections"], ["AffidavitCase", "v-affcase", "status"]], async () => {
      expect((await shown())[1]).toMatchObject({ votes: null, voteShare: null, affidavit: { totalAssets: null, totalLiabilities: null, education: null, declaredCases: { count: 2, cases: [{ sections: null, status: null }] } } });
    });
    await hiding([["AffidavitCase", "v-affcase", "text"]], async () => { expect((await shown())[1].affidavit!.declaredCases).toEqual({ count: 2, cases: [] }); });
  });

  it.each(["caseCount", "filingUrl"])("Story 10.11: a hidden Affidavit.%s takes the declared cases off the page and out of Ask", async (field) => {
    await hiding([["Affidavit", "v-aff", field]], async () => {
      expect((await person_.getPersonView("v-person"))!.candidacies[1].affidavit!.declaredCases).toBeNull();
      expect((await affidavit.getDeclaredCases("v-person"))!.cases).toBeNull();
    });
  });

  it("Story 10.11: the place page leaves out a hidden candidacy and a hidden candidate", async () => {
    const ac = { id: "v-j", kind: "AC", code: "AC-IN-V-1", name: "Visible seat", reservation: null, parent: null, children: [] };
    fake.rows.jurisdiction.push(ac);
    try {
      const list = async () => (await jurisdiction.getJurisdictionView("AC-IN-V-1"))!.candidates;
      noLeak("candidates", await list());
      expect(await list()).toMatchObject({ year: 2024, candidates: [{ id: "v-cand3", votes: 1, person: { name: "Visible person" } }] });
      await hiding([["CandidateRecord", "v-cand3", "votes"]], async () => { expect((await list())!.candidates[0].votes).toBeNull(); });
    } finally { fake.rows.jurisdiction.pop(); }
  });

  it("a hidden photo is null with its thumbnail; a hidden basis is null", async () => {
    const p = await profiles.getPersonProfile("v-person", D);
    expect(p?.photoUrl).toBeNull();
    const { rows } = await representatives.listRepresentatives({}, 10, 0);
    expect(rows.find((r) => r.id === "v-person")).toMatchObject({ photoUrl: null, thumbnailUrl: null, party: null });
    const o = await profiles.getOfficeProfile("v-pos", D);
    expect(o && typeof o === "object" && o.constitutionalBasisText).toBeNull();
    expect((await office.getOfficeView("v-pos", new Date(D)))?.citation).toBeNull(); // Story 9.11: not filled from the Institution
  });
});

describe("State leadership (Story 9.12)", () => {
  // A State of its own, so each kind of hide meets getJurisdictionView; every Tenure has a Source, or it would not show at all.
  const source = { id: "src", name: "s", publisher: "P", url: "https://example.org", licence: null, permissionStatus: "unknown" };
  const held = (id: string, p: Linked, o = {}) => ({ ...ten(id, 2010, p, pos.v), positionId: undefined as unknown, source, lastCheckedAt: at(2026), portfolios: [{ ministry: `Portfolio of ${id}` }], ...o });
  const office = (id: string, key: string, tenuresOf: ReturnType<typeof held>[], o = {}) => ({
    ...pos.v, id, title: id, jurisdictionId: "v-place", catalogueKey: `state.IN-VP.${key}`, institution: inst.v, tenures: tenuresOf.map((t) => ({ ...t, positionId: id })), ...o });
  const rows = [
    office("v-cm", "chief-minister", [held("v-older", person.v), held("h-ten", person.v, { startDate: at(2015), portfolios: [{ ministry: "HIDDEN tenure" }] })]),
    office("v-gov", "governor", [held("v-held-by-hidden", person.h, { portfolios: [{ ministry: "HIDDEN person" }] })]),
    office("v-min", "minister", [held("v-min-1", person.v), held("v-min-2", person.h), held("h-ten", person.v)], { multiHolder: true }),
    office("h-pos", "speaker", [held("v-x", person.v, { portfolios: [{ ministry: "HIDDEN position" }] })], { title: "HIDDEN office" }),
    office("v-cs", "chief-secretary", [held("v-y", person.v)], { title: "HIDDEN office of a hidden inst", institution: inst.h }),
  ];
  const place = { id: "v-place", kind: "STATE", code: "IN-VP", name: "Visible place", reservation: null, parent: null, children: [] };
  beforeAll(() => { fake.rows.position.push(...rows); fake.rows.jurisdiction.push(place); });
  afterAll(() => { fake.rows.position.splice(-rows.length); fake.rows.jurisdiction.pop(); });

  it.each([["today", undefined], ["a past date", new Date(D)]])("%s: a hidden Person, Tenure, Position or Institution is absent", async (_, on) => {
    const v = await jurisdiction.getJurisdictionView("IN-VP", on);
    noLeak("leadership", v);
    // A hidden Tenure or holder leaves the Office listed, not vacant; a hidden Position or Institution takes the Office with it.
    expect(v!.leadership.map((o) => [o.id, o.holders.map((h) => h.tenureId), o.vacancy])).toEqual([
      ["v-gov", [], null], ["v-cm", ["v-older"], null], ["v-min", ["v-min-1"], null],
    ]);
  });
});

describe("a District's page (Story 11.6)", () => {
  // The State's gate is open, so only the Suppressions keep a holder off the page.
  const src = { id: "src", name: "s", publisher: "P", url: "https://example.org", licence: null, permissionStatus: "unknown" };
  const state = { id: "v-dstate", kind: "STATE", code: "IN-VD", name: "Visible State" };
  const place = { id: "v-district", kind: "DISTRICT", code: "LGD-1", name: "Visible District", reservation: null, parent: state, children: [] };
  const held = (id: string, p: Linked) => ({ ...ten(id, 2010, p, pos.v), source: src, lastCheckedAt: new Date(), portfolios: [] });
  const office = (id: string, key: string, t: ReturnType<typeof held>[], o = {}) =>
    ({ ...pos.v, id, title: id, layer: "DISTRICT", tier: "B", jurisdictionId: place.id, jurisdiction: { ...place, parentId: state.id }, catalogueKey: `district.LGD-1.${key}`, tenures: t.map((x) => ({ ...x, positionId: id })), ...o });
  const rows = [
    office("v-dm", "collector", [held("v-dm-1", person.v)]), office("v-sp", "police-head", [held("v-sp-1", person.h)]),
    office("h-pos", "principal-judge", [held("v-pj-1", person.v)], { title: "HIDDEN office" }),
  ];
  beforeAll(() => {
    fake.rows.position.push(...rows); fake.rows.jurisdiction.push(place);
    fake.rows.districtConstituency = [];
    fake.rows.auditSampleGroups = [{ jurisdictionId: state.id, drawnAt: at(2026), verdict: "CORRECT", _count: { _all: 30 } }];
  });
  afterAll(() => { fake.rows.position.splice(-rows.length); fake.rows.jurisdiction.pop(); delete fake.rows.auditSampleGroups; });
  const shown = async () => { const v = await jurisdiction.getJurisdictionView("LGD-1"); noLeak("district", v); return v!.leadership.map((o) => [o.id, o.holders.map((h) => h.tenureId), o.vacancy]); };

  it("a hidden officer, Tenure or Office is absent, and the Office does not read vacant", async () => {
    expect(await shown()).toEqual([["v-dm", ["v-dm-1"], null], ["v-sp", [], null]]);
    fake.rows.suppression.push({ entityType: "Tenure", entityId: "v-dm-1", field: "*" });
    try { expect((await shown())[0]).toEqual(["v-dm", [], null]); } finally { fake.rows.suppression.pop(); }
  });

  it("nobody is named while the State's sample has not passed (Story 11.3)", async () => {
    const [draw] = fake.rows.auditSampleGroups;
    fake.rows.auditSampleGroups = [{ ...draw, verdict: "WRONG" }];
    try { expect(await shown()).toEqual([["v-dm", [], null], ["v-sp", [], null]]); } finally { fake.rows.auditSampleGroups = [draw]; }
  });
});

describe("search", () => {
  it("drops hits of hidden rows by doc id, keeps the rest", async () => {
    const { visibleHits } = await import("@/lib/search/retriever");
    const hits = ["person-h-person", "person-v-person", "case-h-case", "inst-db-h-inst", "article-21"].map((id) => ({ id })) as never[];
    expect((await visibleHits(hits)).map((h: { id: string }) => h.id)).toEqual(["person-v-person", "article-21"]);
  });
});

describe("services", () => {
  it("DiscoveryService leaves out hidden Persons and parties, nulls hidden fields", async () => {
    for (const r of [
      await DiscoveryService.findRepresentativesByState("S"),
      await DiscoveryService.findRepresentativesByConstituency("C"),
      await DiscoveryService.getRepresentativeProfile("v-person", true),
    ]) expect(noLeak("discovery", r)).toContain("v-person");
    expect(await DiscoveryService.getRepresentativeProfile("h-person", true)).toBeNull();
  });

  it("GraphService drops hidden Offices, Institutions, Tenures and holders after the query, nulls hidden fields", async () => {
    // executeQuery's cache sits before the filter: a fresh row set per call stands for cached or live data alike.
    const spy = vi.spyOn(GraphService as unknown as { executeQuery: (c: string) => Promise<unknown[]> }, "executeQuery")
      .mockImplementation(async (cypher: string) => {
        if (cypher.includes("HOLDS_POSITION")) return [
          { positionId: "v-pos", personId: "v-person", personName: "Visible person", photoUrl: "HIDDEN.jpg", partyAbbreviation: "H", partyId: "h-party", startDate: "2000-01-01", endDate: null, startDateApproximate: false, mechanism: null, tenureId: "v-ten" },
          { positionId: "v-pos", personId: "h-person", personName: "HIDDEN person", photoUrl: null, partyAbbreviation: null, startDate: "2010-01-01", endDate: null, startDateApproximate: false, mechanism: null, tenureId: "v-ten2" },
          { positionId: "v-pos", personId: "v-person", personName: "Visible person", photoUrl: null, partyAbbreviation: null, startDate: "2015-01-01", endDate: null, startDateApproximate: false, mechanism: "HIDDEN", tenureId: "h-ten" },
        ];
        if (cypher.includes("type(r) AS rel")) return [
          { source: "v-pos", rel: "PART_OF", target: "pm", basis: null }, { source: "h-pos", rel: "PART_OF", target: "pm", basis: null },
          { source: "x-pos", rel: "PART_OF", target: "h-inst", basis: null }, { source: "h-inst", rel: "REPORTS_TO", target: "pm", basis: null },
        ];
        return [
          { id: "pm", kind: "institution", label: "Visible PMO", basis: null, establishedOn: null, abolishedOn: null, slug: "pm" },
          { id: "v-pos", kind: "office", label: "Visible office", basis: "HIDDEN basis", establishedOn: null, abolishedOn: null },
          { id: "h-pos", kind: "office", label: "HIDDEN office", basis: null, establishedOn: null, abolishedOn: null },
          { id: "h-inst", kind: "institution", label: "HIDDEN inst", basis: null, establishedOn: null, abolishedOn: null },
          { id: "x-pos", kind: "office", label: "HIDDEN office of a hidden inst", basis: null, establishedOn: null, abolishedOn: null },
          { id: "y-pos", kind: "office", label: "HIDDEN office, owner outside the subgraph", basis: null, establishedOn: null, abolishedOn: null, ownerId: "h-inst" },
        ];
      });
    const g = await GraphService.getTemporalSubgraph(D);
    expect(noLeak("graph", g)).toContain("v-pos");
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["pm", "v-pos"]);
    expect(await GraphService.expandNode("h-pos", D)).toBeNull();
    // A hide written after a first read applies on the next read (no cache before the filter).
    fake.rows.suppression.push({ entityType: "Position", entityId: "v-pos", field: "*" });
    try {
      expect((await GraphService.getTemporalSubgraph(D)).nodes.map((n) => n.id)).toEqual(["pm"]);
    } finally {
      fake.rows.suppression.pop();
      spy.mockRestore();
    }
  });
});

describe("routes", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await testApp(); });
  afterAll(async () => { await app.close(); });

  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === "__tests__" ? [] : walk(p)) : p.endsWith(".ts") ? [p] : [];
  });
  const factAccess = new RegExp(`prisma\\.(${FACT_MODELS.join("|")})\\.`);

  // Outside lib/data, Fact tables are read only by these, each filtering through suppression.ts or writing, not serving.
  const ALLOW: Record<string, string> = {
    "lib/services/discovery.service.ts": "reader for /representatives/discover and /:id; filters itself (tested above)",
    "lib/services/tenure.service.ts": "writes Tenures (admin), returns no Fact to a page",
    "lib/search/indexers/constitution.indexer.ts": "filters rows with withSuppression before indexing",
    "lib/search/indexers/elections.indexer.ts": "filters rows with withSuppression before indexing",
    "lib/search/indexers/institutions.indexer.ts": "filters rows with withSuppression before indexing",
    "lib/search/indexers/representatives.indexer.ts": "filters rows with withSuppression before indexing",
  };
  it("no route, service or search module queries a Fact table outside lib/data, except the allowlist (P3)", () => {
    const offenders = ["routes", "lib/services", "lib/search"].flatMap((d) => walk(join(SRC, d)))
      .filter((f) => factAccess.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(SRC.length + 1))
      .filter((f) => !(f in ALLOW));
    expect(offenders).toEqual([]);
  });

  const views = readdirSync(join(SRC, "routes/views")).filter((f) => f !== "index.ts").map((f) => `/api/views/${f.replace(/\.ts$/, "")}${({ "person.ts": "/v-person", "jurisdiction.ts": "/IN-VJ", "office.ts": "/v-pos", "elections.ts": "/overview", "constitution.ts": "/parts" } as Record<string, string>)[f] ?? ""}`);
  const API = ["/api/representatives", "/api/representatives?party=H", "/api/parties", "/api/parties?abbr=V",
    "/api/parties?abbr=H", "/api/institutions", "/api/institutions?slug=v", "/api/timeline", "/api/judiciary", "/api/judiciary?type=cases",
    "/api/elections", "/api/elections?type=current", "/api/bureaucracy", "/api/constitution?type=cases", "/api/views/constitution/article/1",
    "/api/representatives/discover?state=S", "/api/representatives/v-person", "/api/graph/office/v-pos", "/api/graph/person/v-person",
    "/api/views/area?state=IN-VJ", "/api/views/area?q=Visible",
    "/api/coverage", // Story 13.1
    "/api/search?type=people&q=Visible", "/api/places/lookup?q=Visible", "/api/places/lookup?pin=800001"]; // Story 12.1
  it.each([...views, ...API])("GET %s leaves out hidden Facts", async (url) => {
    const res = await app.inject({ method: "GET", url, headers: { cookie: await sessionCookie("ADMIN") } });
    expect(res.statusCode, res.body).toBe(200);
    noLeak(url, res.body);
  });

  it("a hidden party lists no one", async () => {
    expect((await app.inject({ method: "GET", url: "/api/representatives?party=H" })).json()).toMatchObject({ data: [], total: 0 });
  });

  it.each(["person/h-person", "person/v-person", "party/h-party", "court/h-court"])("GET /api/media/entity/%s is 404 (hidden entity or photo), cache or not", async (path) => {
    expect((await app.inject({ method: "GET", url: `/api/media/entity/${path}` })).statusCode).toBe(404);
  });

  it("Ask reads no Fact table; its answer carries no hidden Fact", async () => {
    const files = [join(SRC, "routes/ask.ts"), ...walk(join(SRC, "lib/answer")), ...walk(join(SRC, "lib/rag"))];
    // Only an intent (Story 12.2) reads Facts, and only through the lib/data readers classified above.
    const offenders = files.filter((f) => factAccess.test(readFileSync(f, "utf8"))
      || (!f.includes("/intents/") && /lib\/data\/(?!gap")/.test(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
    // The question names a hidden Person; the answer must add nothing the DB holds about them.
    const res = await app.inject({ method: "POST", url: "/api/ask", payload: { question: "which seat does HIDDEN person represent" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("SECRET-SEAT");
  });

  it("the office-holder intent never names a hidden holder or Office (Story 12.2)", async () => {
    const cookie = await sessionCookie("ADMIN");
    const ask = (question: string) => app.inject({ method: "POST", url: "/api/ask", headers: { cookie }, payload: { question } });
    const visible = await ask("Who is the Visible office?"); // held by a hidden Person, a hidden Tenure and an unsourced one
    expect(visible.json()).toMatchObject({ status: "no_sourced_answer", nearest: [{ href: "/o/v-pos" }] });
    noLeak("ask visible office", visible.json());
    expect((await ask("Who is the HIDDEN office?")).body).not.toContain("h-pos");
  });
});
