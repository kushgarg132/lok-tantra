import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";

// Story 12.2: Ask answers "who holds this Office" from stored Facts; everything else keeps the RAG path.
const m = vi.hoisted(() => ({
  positions: vi.fn(), getOfficeView: vi.fn(), askLlm: vi.fn(), findByKey: vi.fn(), findBySlug: vi.fn(), saveCard: vi.fn(), replaceCard: vi.fn(), isStale: vi.fn(), officeRefs: vi.fn(),
  takeAskLlmCall: vi.fn(), generateAnswerCard: vi.fn(), auditEvent: vi.fn(),
  writeGap: vi.fn(), searchPeople: vi.fn(), getDeclaredCases: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { position: { findMany: m.positions }, suppression: { findMany: async () => [] } } }));
vi.mock("@/lib/data/office", async (orig) => ({ ...(await orig<typeof import("@/lib/data/office")>()), getOfficeView: m.getOfficeView, officeRefs: m.officeRefs }));
vi.mock("@/lib/answer/generate", async (orig) => ({ ...(await orig<typeof import("@/lib/answer/generate")>()),
  generateAnswerCard: m.generateAnswerCard }));
vi.mock("@/lib/ai/ask-llm", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/ask-llm")>()), askLlm: m.askLlm }));
vi.mock("@/lib/answer/store", () => ({ findByKey: m.findByKey, findBySlug: m.findBySlug, saveCard: m.saveCard, replaceCard: m.replaceCard, isStale: m.isStale }));
vi.mock("@/lib/answer/cap", () => ({ takeAskLlmCall: m.takeAskLlmCall }));
vi.mock("@/lib/data/gap", () => ({ writeGap: m.writeGap }));
vi.mock("@/lib/data/name-search", async (orig) => ({ ...(await orig<typeof import("@/lib/data/name-search")>()), searchPeople: m.searchPeople }));
vi.mock("@/lib/data/affidavit", () => ({ getDeclaredCases: m.getDeclaredCases }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent }));
vi.mock("@/lib/security/rate-limiter", () => ({ enforceRateLimit: async () => ({ blocked: false, headers: {} }) }));

import { sessionCookie, testApp } from "@/routes/__tests__/helpers";
import { findOffice } from "@/lib/data/office";
import { routeByPattern } from "@/lib/answer/route-intent";

const place = (code: string, name: string, aliases: string[] = []) => ({ id: code, code, name, aliases: aliases.map((a) => ({ name: a })) });
const IN = place("IN", "India"), BR = place("IN-BR", "Bihar", ["बिहार"]), UP = place("IN-UP", "Uttar Pradesh"), JK = place("IN-JK", "Jammu & Kashmir");
const POSITIONS = [
  ["pm", "Prime Minister of India", IN], ["pres", "President of India", IN], ["vp", "Vice President of India", IN], ["cji", "Chief Justice of India", IN],
  ["spk", "Speaker of the Lok Sabha", IN], ["rbi", "Governor of the Reserve Bank of India", IN], ["cag", "Comptroller and Auditor General of India", IN],
  ["cm-br", "Chief Minister of Bihar", BR], ["gov-br", "Governor of Bihar", BR], ["spk-br", "Speaker of the Bihar Legislative Assembly", BR],
  ["dspk-br", "Deputy Speaker of the Bihar Legislative Assembly", BR], ["dgp-br", "Director General of Police, Bihar", BR],
  ["cj-pat", "Chief Justice of the Patna High Court", BR], ["cm-up", "Chief Minister of Uttar Pradesh", UP], ["cm-jk", "Chief Minister of Jammu & Kashmir", JK],
].map(([id, title, jurisdiction]) => ({ id, title, jurisdiction }));

const provenance = { source: { id: "wd", publisher: "Wikidata", url: "https://wikidata.org/Q1", licence: "CC0" }, sourceUpdated: "2026-12-20T00:00:00.000Z", lastChecked: "2026-12-25T00:00:00.000Z" };
const holder = { tenureId: "t1", person: { id: "p1", name: "Asha Verma", slug: "p1-asha-verma" }, party: "Party A", startDate: "2026-04-15",
  startDateApproximate: false, endDate: null, portfolios: [], stale: false, provenance };
const view = { id: "cm-br", title: "Chief Minister of Bihar", institution: { name: "Chief Minister", slug: "cm" }, layer: "STATE", current: [holder], vacancy: null };
const rag = { question: "q", shortAnswer: "RAG", why: "", block: { type: "article", ref: "Art. 1", quote: "x", highlight: "" }, citations: [], followUps: [],
  provenance: { asOf: "2026-12-25", sources: [], neutralityChecked: true } };
const llm = (o: unknown) => m.askLlm.mockResolvedValue(typeof o === "string" ? o : JSON.stringify(o));

let app: FastifyInstance, cookie: string;
beforeAll(async () => { app = await testApp(); cookie = await sessionCookie("ADMIN"); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs(); delete process.env.COVERAGE_PUBLIC;
  m.positions.mockResolvedValue(POSITIONS); m.getOfficeView.mockResolvedValue(view); m.officeRefs.mockResolvedValue(["cm-br", "t1", "p1"]); m.isStale.mockResolvedValue(false); m.writeGap.mockResolvedValue({ id: "g" }); m.searchPeople.mockResolvedValue({ results: [] });
  m.findByKey.mockResolvedValue(null); m.takeAskLlmCall.mockResolvedValue(true); m.generateAnswerCard.mockResolvedValue(rag);
  m.saveCard.mockImplementation(async (_k: string, c: unknown) => c); m.replaceCard.mockImplementation(async (_k: string, c: unknown) => c);
});
afterEach(() => { vi.unstubAllEnvs(); delete process.env.COVERAGE_PUBLIC; });
const ask = async (payload: object, as: string | null = cookie) =>
  (await app.inject({ method: "POST", url: "/api/ask", headers: as ? { cookie: as } : {}, payload })).json();

describe("office lookup", () => {
  it.each([
    ["Who is the CM of Bihar?", "cm-br"], ["who is Bihar's chief minister", "cm-br"], ["Who's the current C.M. of Bihar?", "cm-br"],
    ["who is the cm of up", "cm-up"], ["Who is the CM of J&K?", "cm-jk"], ["who is the cm of बिहार", "cm-br"],
    ["Who is the PM?", "pm"], ["who is the Prime Minister of India", "pm"], ["what is the name of the president of India", "pres"],
    ["who is the vice-president", "vp"], ["Who is the Chief Justice of the Supreme Court?", "cji"], ["who is the lok sabha speaker", "spk"],
    ["Who is the governor of RBI?", "rbi"], ["who is the CAG", "cag"], ["who is the speaker of bihar vidhan sabha", "spk-br"],
    ["who is the dgp of bihar", "dgp-br"], ["who is chief justice of patna hc", "cj-pat"], ["Who is the governor of Bihar?", "gov-br"],
  ])("%s", async (q, id) => { expect(await routeByPattern(q)).toEqual({ intent: "office_holder", slots: { positionId: id } }); });

  it.each(["who was the first prime minister of india", "who is the pm of nepal", "who appoints the prime minister",
    "what are the powers of the president", "who is the president of the bjp", "who is the corrupt cm of bihar", "chief minister of bihar", "who is the state of india"])(
    "no match: %s", async (q) => { expect(await routeByPattern(q)).toBeNull(); });

  it.each([["Who is the chief minister?", ["Chief Minister of Bihar", "Chief Minister of Jammu & Kashmir", "Chief Minister of Uttar Pradesh"]],
    ["who is the vice president", null], ["who is the high court chief justice", ["Chief Justice of the Patna High Court"]], ["who is the deputy speaker", ["Deputy Speaker of the Bihar Legislative Assembly"]]])("choices, never a guess: %s", async (q, labels) => {
    const r = await routeByPattern(q);
    if (!labels) return expect(r).toMatchObject({ intent: "office_holder" });
    expect((r as { choices: { label: string }[] }).choices.map((c) => c.label)).toEqual(labels);
    // Picking one asks a question that names that Office alone.
    for (const c of (r as { choices: { question: string }[] }).choices) expect(await routeByPattern(c.question)).toMatchObject({ intent: "office_holder" });
  });

  it("leaves deputies out unless asked for", async () => {
    expect((await findOffice("speaker")).choices.map((c) => c.id).sort()).toEqual(["spk", "spk-br"]);
  });

  it("two Offices of one name are not guessed between", async () => {
    m.positions.mockResolvedValue([...POSITIONS, { id: "dup", title: "Prime Minister of India", jurisdiction: IN }]);
    expect(await findOffice("pm")).toEqual({ office: null, choices: [] });
  });
});

describe("POST /api/ask, office holder", () => {
  it("answers from the record with Source dates, and stores the newest build", async () => {
    const r = await ask({ question: "Who is the CM of Bihar?" });
    expect(r).toMatchObject({ status: "answered", card: {
      shortAnswer: "Asha Verma is the Chief Minister of Bihar.", why: "", sources: [provenance],
      block: { type: "holder", office: { id: "cm-br" }, beta: false, vacant: null, holders: [{ name: "Asha Verma", since: "2026-04-15" }] } } });
    expect(r.card.slug).toMatch(/^fact-who-is-the-cm-of-bihar-/);
    expect(m.replaceCard).toHaveBeenCalledTimes(1);
    expect(m.replaceCard).toHaveBeenCalledWith(expect.stringMatching(/^fact:/), r.card, ["cm-br", "t1", "p1"], expect.any(Date));
    expect(JSON.stringify(r)).not.toContain("entityRefs");
    expect(m.generateAnswerCard).not.toHaveBeenCalled();
  });

  it("uses the past tense for an earlier date and beta for a District Office", async () => {
    m.getOfficeView.mockResolvedValue({ ...view, layer: "DISTRICT" });
    const r = await ask({ question: "Who is the CM of Bihar?", on: "2026-05-01" });
    expect(r.card).toMatchObject({ shortAnswer: "Asha Verma was the Chief Minister of Bihar.", block: { beta: true } });
    expect(m.getOfficeView).toHaveBeenCalledWith("cm-br", new Date("2026-05-01"), expect.any(Date));
  });

  it("says vacant only from a sourced Vacancy; else no sourced answer with the Office page", async () => {
    m.getOfficeView.mockResolvedValue({ ...view, current: [], vacancy: { since: "2026-10-01", stale: false, provenance } });
    expect((await ask({ question: "who is the cm of bihar" })).card).toMatchObject({ shortAnswer: "The office of Chief Minister of Bihar is vacant.", block: { vacant: { since: "2026-10-01" } } });
    for (const v of [{ ...view, current: [] }, { ...view, current: [{ ...holder, provenance: null }] }]) {
      m.getOfficeView.mockResolvedValue(v);
      expect(await ask({ question: "who is the cm of bihar" })).toMatchObject({ status: "no_sourced_answer", nearest: [{ label: "Chief Minister of Bihar", href: "/o/cm-br" }] });
    }
  });

  it("while COVERAGE_PUBLIC is off, only an ADMIN gets it; others keep the RAG path", async () => {
    for (const c of [null, await sessionCookie("USER" as never)]) expect((await ask({ question: "who is the cm of bihar" }, c)).card?.block?.type).not.toBe("holder");
    expect(m.positions).not.toHaveBeenCalled();
    process.env.COVERAGE_PUBLIC = "true";
    expect((await ask({ question: "who is the cm of bihar" }, null)).card.block.type).toBe("holder");
  });

  it("a future or impossible date is not answered from today's record", async () => {
    for (const on of ["2999-01-01", "2026-13-45"]) await ask({ question: "who is the cm of bihar", on });
    expect(m.getOfficeView).not.toHaveBeenCalled();
  });

  it("GET /answers/:slug hides a stored holder card while the flag is off", async () => {
    m.findBySlug.mockResolvedValue({ card: { block: { type: "holder" } } });
    const get = (headers = {}) => app.inject({ method: "GET", url: "/api/answers/fact-x", headers });
    expect((await get()).statusCode).toBe(404);
    expect((await get({ cookie })).statusCode).toBe(200);
  });
});

describe("GET /api/answers/:slug, stale card (Story 12.7)", () => {
  const stored = { key: "fact:h", question: "Who is the CM of Bihar?", asOf: "2026-12-20", entityRefs: ["cm-br"], builtAt: new Date(0),
    card: { slug: "fact-x", shortAnswer: "Old Name is the Chief Minister of Bihar.", block: { type: "holder", office: { id: "cm-br" } } } };
  const get = (headers: Record<string, string> = { cookie }) => app.inject({ method: "GET", url: "/api/answers/fact-x", headers });
  beforeEach(() => { m.findBySlug.mockResolvedValue(stored); m.isStale.mockResolvedValue(true); });

  it("a fresh card is served as stored", async () => {
    m.isStale.mockResolvedValue(false);
    expect((await get()).json()).toEqual(stored.card);
    expect(m.replaceCard).not.toHaveBeenCalled();
  });

  it("a stale card is rebuilt for its own date, under the same key and slug", async () => {
    const r = (await get()).json();
    expect(r).toMatchObject({ slug: "fact-x", question: stored.question, shortAnswer: "Asha Verma was the Chief Minister of Bihar.", provenance: { asOf: "2026-12-20" } });
    expect(m.getOfficeView).toHaveBeenCalledWith("cm-br", new Date("2026-12-20"), expect.any(Date));
    expect(m.replaceCard).toHaveBeenCalledWith("fact:h", r, ["cm-br", "t1", "p1"], expect.any(Date));
  });

  it("404, never the old text, when the holder or the Office is hidden", async () => {
    for (const v of [{ ...view, current: [] }, null]) {
      m.getOfficeView.mockResolvedValue(v);
      const r = await get();
      expect(r.statusCode).toBe(404);
      expect(r.body).not.toContain("Old Name");
    }
    expect(m.replaceCard).not.toHaveBeenCalled();
  });

  it("the public gets a 404 without a rebuild while the flag is off", async () => {
    expect((await get({})).statusCode).toBe(404);
    expect(m.isStale).not.toHaveBeenCalled();
    expect(m.getOfficeView).not.toHaveBeenCalled();
  });

  it("a RAG card from before 12.7 becomes the template card, with no model call", async () => {
    for (const k of ["URL", "API_KEY", "MODEL"]) vi.stubEnv(`OMNIROUTE_${k}`, "x");
    m.findBySlug.mockResolvedValue({ key: "offline:h", question: "Who appoints the Prime Minister?", asOf: "2026-12-15", entityRefs: [], builtAt: null,
      card: { ...rag, slug: "offline-x", shortAnswer: "Old" } });
    const r = (await get({})).json();
    expect(r).toMatchObject({ slug: "offline-x", question: "Who appoints the Prime Minister?", block: { type: "article" }, provenance: { asOf: "2026-12-15" } });
    expect(r.shortAnswer).not.toBe("Old");
    expect(m.replaceCard).toHaveBeenCalledWith("offline:h", r, [], expect.any(Date));
    expect(m.askLlm).not.toHaveBeenCalled(); expect(m.takeAskLlmCall).not.toHaveBeenCalled();
  });
});

describe("choices, Gaps and declines (Story 12.6)", () => {
  const person = (id: string, name: string, matched: string | null = null) => ({ id, slug: `${id}-x`, name, matched, designation: "MP", state: "Bihar" });
  const people = (...results: object[]) => m.searchPeople.mockResolvedValue({ results });
  const cases = { person: { name: "Asha Verma", slug: "p1-asha-verma" }, cases: { count: 2, year: 2024, sourceUrl: "https://affidavit.example/1" } };
  const row = () => m.writeGap.mock.calls[0]?.[0];

  it("an ambiguous Office returns choices and writes no Gap", async () => {
    const r = await ask({ question: "who is the chief minister" });
    expect(r).toMatchObject({ status: "choices", options: [{ label: "Chief Minister of Bihar", question: "Who is the Chief Minister of Bihar?" }, {}, {}] });
    expect(m.writeGap).not.toHaveBeenCalled();
  });

  it("an Office without a sourced holder is named and logged, without who asked", async () => {
    m.getOfficeView.mockResolvedValue({ ...view, current: [] });
    const r = await ask({ question: "who is the cm of bihar" });
    expect(r).toMatchObject({ status: "no_sourced_answer", missing: { office: "Chief Minister of Bihar", layer: "STATE" } });
    expect(row()).toEqual({ question: "who is the cm of bihar", intent: "office_holder", slots: { positionId: "cm-br" }, office: "Chief Minister of Bihar", layer: "STATE" });
  });

  it("an irrelevant nearest text is no answer: the Layer is named, no model is asked", async () => {
    m.generateAnswerCard.mockImplementation(async (_q: string, _on: string, chunks: unknown[]) => (chunks.length ? rag : null));
    const r = await ask({ question: "Who is current pm" }, null);
    expect(r).toEqual({ status: "no_sourced_answer", question: "Who is current pm", nearest: [], missing: { office: null, layer: "UNION" } });
    expect(row()).toMatchObject({ intent: null, slots: {}, office: null, layer: "UNION" });
  });

  it("a failed Gap write does not fail the answer", async () => {
    m.getOfficeView.mockResolvedValue({ ...view, current: [] }); m.writeGap.mockRejectedValue(new Error("db"));
    expect((await ask({ question: "who is the cm of bihar" })).status).toBe("no_sourced_answer");
  });

  it("opinion and prediction are declined before the cache, for everyone", async () => {
    m.findByKey.mockResolvedValue({ ...rag, slug: "old" });
    for (const [question, reason] of [["Who is the best chief minister?", "opinion"], ["Who will win the next election?", "prediction"]]) {
      const r = await ask({ question }, null);
      expect(r).toMatchObject({ status: "declined", reason }); expect(r.related).toHaveLength(3);
    }
    expect(m.findByKey).not.toHaveBeenCalled(); expect(m.writeGap).not.toHaveBeenCalled(); expect(m.generateAnswerCard).not.toHaveBeenCalled();
  });

  it("'Is X corrupt?' gives the declaration for the one Person of that name", async () => {
    people(person("p1", "Asha Verma"), person("p2", "Asha Vermani")); m.getDeclaredCases.mockResolvedValue(cases);
    const question = "Is Asha Verma corrupt?";
    expect(await ask({ question })).toEqual({ status: "declared_cases", question, ...cases });
    expect(m.getDeclaredCases).toHaveBeenCalledWith("p1");
  });

  it("asks which Person when several match, or the name is partial; a pick answers, a foreign pick does not", async () => {
    people(person("p1", "Asha Verma"), person("p2", "Asha Verma")); m.getDeclaredCases.mockResolvedValue({ ...cases, cases: null });
    const question = "is asha verma a criminal";
    expect(await ask({ question })).toMatchObject({ status: "choices", options: [{ pick: "p1", question, detail: "MP, Bihar" }, { pick: "p2" }] });
    expect(await ask({ question, pick: "p2" })).toMatchObject({ status: "declared_cases", cases: null });
    expect(m.getDeclaredCases).toHaveBeenCalledWith("p2");
    expect((await ask({ question, pick: "p9" })).status).toBe("choices");
    people(person("p1", "Asha Verma"));
    expect((await ask({ question: "is verma corrupt" })).status).toBe("choices");
    // The search's spelling guesses never put a name next to an accusation.
    expect((await ask({ question: "is vrma corrupt" })).status).toBe("declined");
  });

  it("an unknown name is declined; the public is declined without a lookup while the flag is off", async () => {
    people();
    expect(await ask({ question: "is john doe corrupt" })).toMatchObject({ status: "declined", reason: "judgement" });
    m.searchPeople.mockClear();
    expect(await ask({ question: "is asha verma corrupt" }, null)).toMatchObject({ status: "declined", reason: "judgement" });
    expect(m.searchPeople).not.toHaveBeenCalled();
  });
});

describe("LLM routing", () => {
  const q = "Bihar ka mukhyamantri kaun hai?";
  beforeEach(() => { for (const k of ["URL", "API_KEY", "MODEL"]) vi.stubEnv(`OMNIROUTE_${k}`, "x"); });

  it("resolves the model's phrase through the same lookup", async () => {
    llm({ intent: "office_holder", slots: { phrase: "Chief Minister of Bihar" } });
    expect((await ask({ question: q })).card.block).toMatchObject({ type: "holder", office: { id: "cm-br" } });
    expect(m.takeAskLlmCall).toHaveBeenCalledWith("intent");
  });

  it("a repeat question reuses the stored routing but rebuilds the Facts", async () => {
    m.findByKey.mockImplementation(async (k: string) => (k.startsWith("fact:") ? { block: { type: "holder", office: { id: "cm-br" } }, shortAnswer: "old" } : null));
    expect((await ask({ question: q })).card.shortAnswer).toBe("Asha Verma is the Chief Minister of Bihar.");
    expect(m.askLlm).not.toHaveBeenCalled();
  });

  it.each([["not JSON", "oops"], ["unknown intent", { intent: "overthrow", slots: { phrase: "x" } }], ["none", { intent: "none", slots: { phrase: "" } }],
    ["an Office we do not have", { intent: "office_holder", slots: { phrase: "King of Bihar" } }]])("%s falls through to RAG", async (_, out) => {
    llm(out);
    expect((await ask({ question: "who appoints the prime minister" })).card.block.type).toBe("article");
    expect(m.generateAnswerCard).toHaveBeenCalledTimes(1);
  });

  it("a failed call or a spent cap falls through to RAG", async () => {
    m.askLlm.mockRejectedValue(new Error("timeout"));
    expect((await ask({ question: "who appoints the prime minister" })).status).toBe("answered");
    m.askLlm.mockClear(); m.takeAskLlmCall.mockResolvedValue(false);
    expect((await ask({ question: "who appoints the prime minister" })).status).toBe("answered");
    expect(m.askLlm).not.toHaveBeenCalled();
  });
});
