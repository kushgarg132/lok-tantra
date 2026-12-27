import { beforeEach, describe, expect, it, vi } from "vitest";

// Story 12.3: "Who is my MP?" and "Tell me about X" route by pattern and answer from the views; nothing is guessed.
const m = vi.hoisted(() => ({ searchPeople: vi.fn(), lookupPlaces: vi.fn(), getJurisdictionView: vi.fn(), getOfficeView: vi.fn(), getPersonView: vi.fn(), getGroup: vi.fn(), findParties: vi.fn() }));
vi.mock("@/lib/data/group", () => ({ getGroup: m.getGroup, findParties: m.findParties }));
vi.mock("@/lib/data/name-search", async (orig) => ({ ...(await orig<typeof import("@/lib/data/name-search")>()), searchPeople: m.searchPeople, lookupPlaces: m.lookupPlaces }));
vi.mock("@/lib/data/jurisdiction", () => ({ getJurisdictionView: m.getJurisdictionView }));
vi.mock("@/lib/data/office", () => ({ findOffice: async () => ({ office: null, choices: [] }), getOfficeView: m.getOfficeView, officeRefs: async () => ["seat"] }));
vi.mock("@/lib/data/person", () => ({ getPersonView: m.getPersonView, personRefs: async (id: string) => [id, "t1"] }));

import type { AnswerCard, AskChoice } from "@/types/answer-card";
import { answerIntent, isFactCard, routeByPattern, routeOfCard, type RoutedIntent } from "../route-intent";

const TODAY = "2026-12-26";
const provenance = { source: { id: "s", publisher: "Digital Sansad", url: "https://sansad.in", licence: "open" }, sourceUpdated: null, lastChecked: "2026-12-25T00:00:00.000Z" };
const BR = { code: "IN-BR", name: "Bihar" }, UP = { code: "IN-UP", name: "Uttar Pradesh" }, HP = { code: "IN-HP", name: "Himachal Pradesh" }, SK = { code: "IN-SK", name: "Sikkim" };
const place = (code: string, name: string, kind: string, parent: object | null = null, matched: string | null = null) => ({ code, name, kind, parent, matched });
const PLACES = [place("IN-BR", "Bihar", "STATE"), place("IN-UP", "Uttar Pradesh", "STATE"), place("IN-SK", "Sikkim", "STATE"), place("PC-IN-SK-1", "Sikkim", "PC", SK),
  place("PC-IN-HP-3", "Hamirpur", "PC", HP), place("PC-IN-UP-47", "Hamirpur", "PC", UP), place("PC-IN-UP-77", "Varanasi", "PC", UP), place("PC-IN-CG-3", "Janjgir–Champa", "PC", BR)];
const seat = (id: string, name: string) => ({ id, constituency: { code: `PC-${id}`, name, reservation: null }, state: "unknown" });
const VIEWS: Record<string, object> = {
  IN: { code: "IN", name: "India", children: [{ ...BR, kind: "STATE" }, { ...UP, kind: "STATE" }], lokSabha: [] },
  "IN-BR": { ...BR, children: [], lokSabha: [seat("b1", "Araria"), seat("b2", "Gaya")] },
  "PC-IN-SK-1": { code: "PC-IN-SK-1", name: "Sikkim", children: [], lokSabha: [seat("sk", "Sikkim")] },
  "PC-IN-UP-47": { code: "PC-IN-UP-47", name: "Hamirpur", children: [], lokSabha: [seat("ham-up", "Hamirpur")] },
  "PC-IN-UP-77": { code: "PC-IN-UP-77", name: "Varanasi", children: [], lokSabha: [seat("vns", "Varanasi")] },
  "PC-IN-CG-3": { code: "PC-IN-CG-3", name: "Janjgir–Champa", children: [], lokSabha: [seat("jc", "Janjgir–Champa")] },
};
const who = (id: string, name: string, matched: string | null = null) => ({ id, slug: `${id}-x`, name, matched, designation: "MP", state: "Bihar" });
const people = (...results: object[]) => m.searchPeople.mockResolvedValue({ results });
const choices = (r: unknown) => (r as { choices: AskChoice[] }).choices;

beforeEach(() => {
  vi.resetAllMocks(); people(); m.findParties.mockResolvedValue([]);
  m.lookupPlaces.mockImplementation(async (q: string) => ({ results: PLACES.filter((p) => p.code === q.toUpperCase() || p.name.toLowerCase().replace("–", " ") === q || p.name.toLowerCase().startsWith(q)) }));
  m.getJurisdictionView.mockImplementation(async (code: string) => VIEWS[code] ?? null);
});

describe("my representatives", () => {
  it("without a place, offers the States, then a State's constituencies; each choice then answers", async () => {
    const states = choices(await routeByPattern("Who is my MP?"));
    expect(states).toEqual([{ label: "Bihar", question: "Who is the MP for Bihar?" }, { label: "Uttar Pradesh", question: "Who is the MP for Uttar Pradesh?" }]);
    expect(choices(await routeByPattern(states[0].question))).toEqual([{ label: "Araria, Bihar", question: "Who is the MP for Araria, Bihar?" }, { label: "Gaya, Bihar", question: "Who is the MP for Gaya, Bihar?" }]);
  });
  it.each([["Who is the MP for Varanasi?", "vns"], ["who is my mp in varanasi", "vns"], ["Who is the Member of Parliament from Varanasi", "vns"], ["who is the MP for Hamirpur, Uttar Pradesh?", "ham-up"],
    ["who is the mp of Sikkim", "sk"], ["who is the MP for Janjgir-Champa", "jc"]])("%s", async (q, positionId) => {
    expect(await routeByPattern(q)).toEqual({ intent: "my_reps", slots: { positionId } });
  });
  it("asks which of two constituencies of one name; an unknown place is no match", async () => {
    expect(choices(await routeByPattern("who is the MP for Hamirpur")).map((c) => c.label)).toEqual(["Hamirpur, Himachal Pradesh", "Hamirpur, Uttar Pradesh"]);
    expect(await routeByPattern("who is the MP for Atlantis")).toBeNull();
  });
  it("an MLA is not on record yet: says so, with the MP finder", async () => {
    const r = (await routeByPattern("Who is my MLA?")) as RoutedIntent;
    expect(await answerIntent(r, "q", TODAY, TODAY)).toMatchObject({ nearest: [{ href: "/me" }], missing: { layer: "STATE" } });
  });
  it("who are my MPs: the same choices", async () => { expect(choices(await routeByPattern("Who are my MPs?"))).toHaveLength(2); });
  it("answers with the seat's holder, as an Office card", async () => {
    m.getOfficeView.mockResolvedValue({ id: "vns", title: "Member of Lok Sabha, Varanasi (Uttar Pradesh)", institution: { name: "Lok Sabha", slug: "lok-sabha" }, layer: "PARLIAMENT", vacancy: null,
      current: [{ person: { id: "p1", name: "Asha Verma", slug: "p1-x" }, startDate: "2024-06-04", startDateApproximate: false, stale: false, provenance }] });
    const r = await answerIntent({ intent: "my_reps", slots: { positionId: "vns" } }, "q", TODAY, TODAY);
    expect(r).toMatchObject({ entityRefs: ["seat"], card: { shortAnswer: "Asha Verma is the Member of Lok Sabha for Varanasi, Uttar Pradesh.", block: { type: "holder", office: { id: "vns" } } } });
  });
});

describe("person", () => {
  it("one Person of the full name is the answer; a partial or shared name is asked about; a pick decides", async () => {
    people(who("p1", "Asha Verma"), who("p2", "Asha Vermani"));
    expect(await routeByPattern("Tell me about Asha Verma")).toEqual({ intent: "person", slots: { personId: "p1" } });
    expect(await routeByPattern("who is Asha Verma?")).toMatchObject({ slots: { personId: "p1" } });
    expect(choices(await routeByPattern("who is verma"))).toEqual([{ label: "Asha Verma", detail: "MP, Bihar", question: "Tell me about Asha Verma", pick: "p1" }]);
    people(who("p1", "Asha Verma"), who("p3", "Asha Verma"));
    expect(choices(await routeByPattern("about asha verma"))).toHaveLength(2);
    expect(await routeByPattern("Tell me about Asha Verma", "p3")).toMatchObject({ slots: { personId: "p3" } });
  });
  it.each(["Tell me about Article 21", "about vrma", "What does Asha Verma think?"])("no match: %s", async (q) => {
    people(who("p1", "Asha Verma"));
    expect(await routeByPattern(q)).toBeNull();
  });

  const term = (o: object) => ({ id: "t", positionId: "o1", title: "Chief Minister of Bihar", startDate: "2026-04-15", startDateApproximate: false, endDate: null, stale: false, provenance, ...o });
  const view = (...tenures: object[]) => m.getPersonView.mockResolvedValue({ id: "p1", slug: "p1-x", name: { value: "Asha Verma", provenance: null }, rank: "STATE", tenures });
  const answer = async (on = TODAY) => (await answerIntent({ intent: "person", slots: { personId: "p1" } }, "q", on, TODAY)) as unknown as { card: AnswerCard };

  it("Story 11.6: a District term carries the beta label, others do not", async () => {
    view(term({ title: "District Magistrate, Examplepur", layer: "DISTRICT" }), term({ layer: "STATE" }));
    const { block } = (await answer()).card;
    expect(block.type === "record" && block.rows.map((r) => r.beta)).toEqual([true, undefined]);
  });

  it("lists sourced Offices, current first, with the card's own Sources", async () => {
    view(term({}), term({ title: "Member of Lok Sabha, Gaya (Bihar)", positionId: "o2", startDate: "2019-05-23", endDate: "2024-06-04" }), term({ title: "Unsourced", provenance: null }));
    const { card } = await answer();
    expect(card.shortAnswer).toBe("Asha Verma is the Chief Minister of Bihar.");
    expect(card.block).toMatchObject({ type: "record", kind: "person", id: "p1", href: "/p/p1-x", more: 0, rows: [{ label: "Chief Minister of Bihar", href: "/o/o1", to: null }, { to: "2024-06-04" }] });
    expect(JSON.stringify(card)).not.toContain("Unsourced"); expect(card.sources).toEqual([provenance]);
    expect(routeOfCard(card as AnswerCard)).toEqual({ intent: "person", slots: { personId: "p1" } }); expect(isFactCard(card)).toBe(true);
  });
  it("on a past date shows only what was so then", async () => {
    view(term({}), term({ title: "Member of Lok Sabha, Gaya (Bihar)", startDate: "2019-05-23", endDate: "2024-06-04" }));
    const { card } = await answer("2020-01-01");
    expect(card.shortAnswer).toBe("Asha Verma was the Member of Lok Sabha for Gaya, Bihar.");
    expect(card.block).toMatchObject({ rows: [{ from: "2019-05-23", to: null }] });
  });
  it("says when no current Office is on record; no sourced term is no answer", async () => {
    view(term({ endDate: "2026-06-01" }));
    expect((await answer()).card.shortAnswer).toBe("Asha Verma was the Chief Minister of Bihar. We have no current office on record.");
    view(term({ provenance: null }));
    expect(await answer()).toMatchObject({ nearest: [{ href: "/p/p1-x" }], missing: { office: null } });
  });
});

describe("place", () => {
  const office = (o: object) => ({ id: "g", title: "Governor of Bihar", role: "governor", vacancy: null, holders: [], ...o });
  const holder = (name: string) => ({ person: { id: name, name, slug: name }, startDate: "2025-01-02", startDateApproximate: false, stale: false, provenance });
  it("routes a State or constituency by its exact name, and asks when two share it", async () => {
    expect(await routeByPattern("Tell me about Bihar")).toEqual({ intent: "place", slots: { code: "IN-BR" } });
    expect(await routeByPattern("tell me about the state of Sikkim")).toMatchObject({ slots: { code: "IN-SK" } });
    expect(choices(await routeByPattern("tell me about Hamirpur")).map((c) => c.question)).toEqual(["Tell me about Hamirpur, Himachal Pradesh", "Tell me about Hamirpur, Uttar Pradesh"]);
  });
  it("lists the State's Offices with a sourced holder; the rest are counted, never called vacant", async () => {
    m.getJurisdictionView.mockResolvedValue({ ...BR, kind: "STATE", parent: null, lokSabha: [], leadership: [office({ holders: [holder("Ravi Rao")] }),
      office({ id: "cm", role: "chief-minister", title: "Chief Minister of Bihar", holders: [holder("Asha Verma")] }), office({ id: "dgp", role: "dgp", title: "DGP of Bihar" }),
      office({ id: "min", role: "minister", title: "Minister", holders: [holder("Mina Das")] })] });
    const { card } = (await answerIntent({ intent: "place", slots: { code: "IN-BR" } }, "q", TODAY, TODAY)) as unknown as { card: AnswerCard };
    expect(card.shortAnswer).toBe("Ravi Rao is the Governor of Bihar, and Asha Verma is the Chief Minister of Bihar.");
    expect(card.block).toMatchObject({ type: "record", kind: "place", id: "IN-BR", href: "/place/IN-BR", more: 2, rows: [{ value: "Ravi Rao", href: "/o/g" }, { value: "Asha Verma" }] });
    expect(JSON.stringify(card)).not.toMatch(/vacant|DGP/i);
    expect(routeOfCard(card)).toEqual({ intent: "place", slots: { code: "IN-BR" } });
  });
  it("without a sourced holder there is no answer, and the place is linked", async () => {
    m.getJurisdictionView.mockResolvedValue({ ...BR, kind: "STATE", parent: null, lokSabha: [], leadership: [office({})] });
    expect(await answerIntent({ intent: "place", slots: { code: "IN-BR" } }, "q", TODAY, TODAY)).toMatchObject({ nearest: [{ href: "/place/IN-BR" }] });
  });
});

describe("group (Story 12.8)", () => {
  it.each([["Bihar council of ministers", "council", "IN-BR"], ["Who are the ministers of Bihar?", "council", "IN-BR"], ["Bihar's cabinet", "council", "IN-BR"], ["Union cabinet", "council", "IN"], ["Who is in the cabinet of Bihar?", "council", "IN-BR"],
    ["list the ministers", "council", "IN"], ["List all Chief Ministers", "offices", "chief-minister"], ["Chief ministers of all states", "offices", "chief-minister"], ["who are the governors of India", "offices", "governor"],
    ["MPs from Bihar", "mps", "IN-BR"], ["Bihar MPs", "mps", "IN-BR"], ["Lok Sabha MPs", "mps", "lok-sabha"], ["members of the Rajya Sabha", "mps", "rajya-sabha"], ["Lok Sabha members", "mps", "lok-sabha"], ["list all members of parliament from Bihar", "mps", "IN-BR"]])(
    "%s", async (q, kind, id) => { expect(await routeByPattern(q)).toEqual({ intent: "group", slots: { kind, id } }); });
  it("a party's MPs, by name; several parties are asked about", async () => {
    m.findParties.mockResolvedValue([{ id: "bharatiya-janata-party", name: "Bharatiya Janata Party" }]);
    expect(await routeByPattern("List BJP MPs")).toEqual({ intent: "group", slots: { kind: "party", id: "bharatiya-janata-party" } });
    m.findParties.mockResolvedValue([{ id: "a", name: "A Congress" }, { id: "b", name: "B Congress" }]);
    expect(choices(await routeByPattern("Congress MPs"))).toEqual([{ label: "A Congress", question: "List the MPs of A Congress" }, { label: "B Congress", question: "List the MPs of B Congress" }]);
  });
  it.each(["What does the council of ministers do?", "Council of Ministers", "How do MPs vote for the President?", "Who appoints governors?", "How are ministers appointed?", "What is a cabinet?", "Can MPs be ministers?", "tell me about the cabinet", "Who appoints the Chief Justices?", "How many MPs are there?"])(
    "still a civics question: %s", async (q) => { expect(await routeByPattern(q)).toBeNull(); });

  const row = (id: string, held = true) => ({ id, office: { id: `o-${id}`, title: "Minister, Government of Bihar" }, place: BR, vacancy: null, assets: null, attendance: null,
    holder: held ? { tenureId: id, person: { id: `p-${id}`, name: `Person ${id}`, slug: "s" }, party: "P", startDate: "2025-01-02", startDateApproximate: false, endDate: null, portfolios: [], stale: false, provenance } : null });
  const answer = async () => (await answerIntent({ intent: "group", slots: { kind: "council", id: "IN-BR" } }, "q", TODAY, TODAY)) as unknown as { card: AnswerCard; entityRefs: string[] };
  it("the first rows with their Sources, the total and a link to the page", async () => {
    m.getGroup.mockResolvedValue({ kind: "council", id: "IN-BR", title: "Council of Ministers of Bihar", order: "protocol", held: 24, missing: ["Chief Minister of Bihar"], total: 25, data: [row("t1"), row("t2", false)] });
    const { card, entityRefs } = await answer();
    expect(card).toMatchObject({ shortAnswer: "Council of Ministers of Bihar: 24 on record. Not available: Chief Minister of Bihar.", sources: [provenance], block: { type: "table", href: "/groups/council/IN-BR", total: 25, rows: [{ id: "t1" }, { id: "t2" }] } });
    expect(entityRefs).toEqual(["o-t1", "t1", "p-t1", "o-t2"]);
    expect(routeOfCard(card)).toEqual({ intent: "group", slots: { kind: "council", id: "IN-BR" } }); expect(isFactCard(card)).toBe(true);
  });
  it("nobody on record is no answer, not a table of gaps", async () => {
    m.getGroup.mockResolvedValue({ kind: "council", id: "IN-BR", title: "Council of Ministers of Bihar", order: "protocol", held: 0, missing: [], total: 2, data: [row("t1", false)] });
    expect(await answer()).toMatchObject({ nearest: [{ href: "/groups/council/IN-BR" }], missing: { layer: "STATE" } });
  });
});
